import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { RequestAuthContext } from '../../common/types/authz-context.ts';
import {
  assertCanManageAssignments,
  assertCanReadAssignment,
  assertCanStudentRead,
  assertCanWriteAssignmentPair,
  requireSchoolTenantContext,
} from './assignments.policy.ts';
import { AssignmentsRepository } from './assignments.repository.ts';
import {
  assertKeyMatchesPrefix,
  assertValidAttachmentMetadata,
  buildStoragePrefix,
  createPresignedDownloadUrl,
  createPresignedUploadUrl,
  sanitizeFileName,
} from './assignments.storage.ts';
import { SubmissionsRepository } from './submissions.repository.ts';
import type { AssignmentAuditService } from './audit.service.ts';
import type { AssignmentSettingsService } from './settings.service.ts';
import type { AssignmentWorkerDispatcher } from './workers/assignment.workers.ts';
import type {
  AssignmentActorMeta,
  AssignmentAttachmentRecord,
  AssignmentSubmissionRecord,
  AttachmentContext,
  RosterSubmissionItem,
  SubmissionAttachmentRecord,
  SubmissionStatus,
} from './assignments.types.ts';
import type {
  AttachmentMetadataInput,
  BulkReviewSubmissionsInput,
  PresignUploadInput,
  ReviewSubmissionInput,
  SubmitAssignmentInput,
} from './assignments.validation.ts';

export class SubmissionsService {
  private readonly assignmentsRepo: AssignmentsRepository;
  private readonly submissionsRepo: SubmissionsRepository;

  constructor(
    private readonly db: DarasaDatabase,
    private readonly settingsService: AssignmentSettingsService,
    private readonly auditService: AssignmentAuditService,
    private readonly dispatcher: AssignmentWorkerDispatcher
  ) {
    this.assignmentsRepo = new AssignmentsRepository(db);
    this.submissionsRepo = new SubmissionsRepository(db);
  }

  private ensureTeacherAccess(
    scope: ReturnType<typeof requireSchoolTenantContext>,
    assignment: {
      academicTermId: string;
      classSectionId: string;
      subjectId: string;
      campusId: string | null;
      coveredByTeacherId?: string | null;
    }
  ): { isTeacherAssigned: boolean; isCoveringTeacher: boolean; classCampusId: string } {
    const term = this.assignmentsRepo.findTermInSchool(
      scope.schoolId,
      scope.organizationId,
      assignment.academicTermId
    );
    const classSection = this.assignmentsRepo.findClassInSchool(
      scope.schoolId,
      scope.organizationId,
      assignment.classSectionId
    );
    if (!term || !classSection) {
      throw new ApiError(404, 'ASSIGNMENT_RELATION_NOT_FOUND', 'Referenced term or class section not found.');
    }
    const isTeacherAssigned =
      scope.roleTier === 'teacher'
        ? this.assignmentsRepo.isTeacherAssignedToPair({
            schoolId: scope.schoolId,
            organizationId: scope.organizationId,
            userId: scope.userId,
            academicYearId: term.academicYearId,
            classSectionId: assignment.classSectionId,
            subjectId: assignment.subjectId,
          })
        : false;
    const isCoveringTeacher =
      scope.roleTier === 'teacher' && assignment.coveredByTeacherId === scope.userId;

    return { isTeacherAssigned, isCoveringTeacher, classCampusId: classSection.campusId };
  }

  private ensureSubmissionForStudent(input: {
    schoolId: string;
    organizationId: string;
    assignmentId: string;
    studentId: string;
  }): AssignmentSubmissionRecord {
    const existing = this.submissionsRepo.findSubmissionByAssignmentAndStudent(
      input.schoolId,
      input.organizationId,
      input.assignmentId,
      input.studentId
    );
    if (existing) return existing;

    const now = new Date().toISOString();
    const fresh: AssignmentSubmissionRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      assignmentId: input.assignmentId,
      studentId: input.studentId,
      status: 'pending',
      textResponse: null,
      submittedAt: null,
      isLate: false,
      lateWaived: false,
      teacherFeedback: null,
      score: null,
      rubricRating: null,
      reviewedByTeacherId: null,
      reviewedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.submissionsRepo.insertSubmissionIfMissing(fresh);
    return (
      this.submissionsRepo.findSubmissionByAssignmentAndStudent(
        input.schoolId,
        input.organizationId,
        input.assignmentId,
        input.studentId
      ) ?? fresh
    );
  }

  public presignUpload(ctx: RequestAuthContext, input: PresignUploadInput) {
    const scope = requireSchoolTenantContext(ctx);
    const settings = this.settingsService.getOrDefault(scope.schoolId, scope.organizationId);

    const assignment = this.assignmentsRepo.findById(
      scope.schoolId,
      scope.organizationId,
      input.targetId
    );
    if (!assignment) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }

    let ownerId = assignment.id;
    if (input.context === 'assignment') {
      assertCanManageAssignments(scope);
      const { isTeacherAssigned, isCoveringTeacher, classCampusId } = this.ensureTeacherAccess(
        scope,
        assignment
      );
      assertCanWriteAssignmentPair({
        scope,
        classCampusId,
        isTeacherAssigned,
        isCoveringTeacher,
      });
    } else {
      // submission context: student owning the digital assignment
      if (scope.roleTier !== 'student') {
        throw new ApiError(
          403,
          'FORBIDDEN_PERMISSION',
          'Only students can request submission upload URLs.'
        );
      }
      if (assignment.submissionMode !== 'digital') {
        throw new ApiError(
          400,
          'INVALID_SUBMISSION_MODE',
          `File uploads are only permitted for digital assignments (mode: "${assignment.submissionMode}").`
        );
      }
      if (assignment.status !== 'published') {
        throw new ApiError(
          400,
          'ASSIGNMENT_NOT_OPEN',
          'Uploads are only permitted while the assignment is published.'
        );
      }
      const student = this.assignmentsRepo.findStudentByUserId(
        scope.schoolId,
        scope.organizationId,
        scope.userId
      );
      if (!student) {
        throw new ApiError(403, 'STUDENT_PROFILE_REQUIRED', 'No active student profile linked to this account.');
      }
      const activeClasses = this.assignmentsRepo.getActiveClassIdsForStudent({
        schoolId: scope.schoolId,
        organizationId: scope.organizationId,
        studentId: student.id,
        academicTermId: assignment.academicTermId,
      });
      const existingSub = this.submissionsRepo.findSubmissionByAssignmentAndStudent(
        scope.schoolId,
        scope.organizationId,
        assignment.id,
        student.id
      );
      if (!activeClasses.has(assignment.classSectionId) && !existingSub) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'You are not enrolled in this assignment class.');
      }
      const sub = existingSub ?? this.ensureSubmissionForStudent({
        schoolId: scope.schoolId,
        organizationId: scope.organizationId,
        assignmentId: assignment.id,
        studentId: student.id,
      });
      ownerId = sub.id;
    }

    const signed = createPresignedUploadUrl({
      schoolId: scope.schoolId,
      context: input.context,
      ownerId,
      fileName: input.fileName,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      maxUploadSizeMb: settings.maxUploadSizeMb,
    });

    return {
      uploadUrl: signed.uploadUrl,
      fileKey: signed.fileKey,
      fileName: signed.sanitizedFileName,
      expiresIn: signed.expiresIn,
      ownerId,
    };
  }

  public addAssignmentAttachment(
    ctx: RequestAuthContext,
    assignmentId: string,
    attachment: AttachmentMetadataInput
  ): AssignmentAttachmentRecord {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);

    const assignment = this.assignmentsRepo.findById(
      scope.schoolId,
      scope.organizationId,
      assignmentId
    );
    if (!assignment) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }
    const { isTeacherAssigned, isCoveringTeacher, classCampusId } = this.ensureTeacherAccess(
      scope,
      assignment
    );
    assertCanWriteAssignmentPair({
      scope,
      classCampusId,
      isTeacherAssigned,
      isCoveringTeacher,
    });

    const settings = this.settingsService.getOrDefault(scope.schoolId, scope.organizationId);
    assertValidAttachmentMetadata({
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      maxUploadSizeMb: settings.maxUploadSizeMb,
    });

    const expectedPrefix = buildStoragePrefix(scope.schoolId, 'assignment', assignment.id);
    assertKeyMatchesPrefix(attachment.fileKey, expectedPrefix);

    return this.submissionsRepo.insertAssignmentAttachment({
      id: generateUuid(),
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      assignmentId: assignment.id,
      fileKey: attachment.fileKey,
      fileName: sanitizeFileName(attachment.fileName),
      mimeType: attachment.mimeType,
      sizeBytes: attachment.sizeBytes,
      uploadedBy: scope.userId,
      createdAt: new Date().toISOString(),
    });
  }

  public presignDownload(
    ctx: RequestAuthContext,
    type: AttachmentContext,
    attachmentId: string
  ) {
    const scope = requireSchoolTenantContext(ctx);

    if (type === 'assignment') {
      const attachment = this.submissionsRepo.findAssignmentAttachmentById(
        scope.schoolId,
        scope.organizationId,
        attachmentId
      );
      if (!attachment) {
        throw new ApiError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found.');
      }
      const assignment = this.assignmentsRepo.findById(
        scope.schoolId,
        scope.organizationId,
        attachment.assignmentId
      );
      if (!assignment) {
        throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
      }

      if (scope.roleTier === 'student') {
        if (assignment.status !== 'published' && assignment.status !== 'closed') {
          throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Assignment is not published.');
        }
        const student = this.assignmentsRepo.findStudentByUserId(
          scope.schoolId,
          scope.organizationId,
          scope.userId
        );
        if (!student) throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Student profile not found.');
        const activeClasses = this.assignmentsRepo.getActiveClassIdsForStudent({
          schoolId: scope.schoolId,
          organizationId: scope.organizationId,
          studentId: student.id,
          academicTermId: assignment.academicTermId,
        });
        const sub = this.submissionsRepo.findSubmissionByAssignmentAndStudent(
          scope.schoolId,
          scope.organizationId,
          assignment.id,
          student.id
        );
        if (!activeClasses.has(assignment.classSectionId) && !sub) {
          throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this attachment.');
        }
      } else if (scope.roleTier === 'parent') {
        if (assignment.status !== 'published' && assignment.status !== 'closed') {
          throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Assignment is not published.');
        }
        const hasLinkedChildInClass = this.db.tables.students.some((s) => {
          if (s.schoolId !== scope.schoolId || s.deletedAt !== null) return false;
          if (
            !this.assignmentsRepo.isParentLinkedToStudent({
              schoolId: scope.schoolId,
              organizationId: scope.organizationId,
              parentUserId: scope.userId,
              studentId: s.id,
            })
          ) {
            return false;
          }
          const classes = this.assignmentsRepo.getActiveClassIdsForStudent({
            schoolId: scope.schoolId,
            organizationId: scope.organizationId,
            studentId: s.id,
            academicTermId: assignment.academicTermId,
          });
          return (
            classes.has(assignment.classSectionId) ||
            Boolean(
              this.submissionsRepo.findSubmissionByAssignmentAndStudent(
                scope.schoolId,
                scope.organizationId,
                assignment.id,
                s.id
              )
            )
          );
        });
        if (!hasLinkedChildInClass) {
          throw new ApiError(403, 'FORBIDDEN_GUARDIAN_LINK', 'Access denied for this attachment.');
        }
      } else {
        const { isTeacherAssigned } = this.ensureTeacherAccess(scope, assignment);
        try {
          assertCanReadAssignment({ scope, assignment, isTeacherAssigned });
        } catch (err) {
          const hasLinkedChildInClass =
            (assignment.status === 'published' || assignment.status === 'closed') &&
            this.db.tables.students.some((s) => {
              if (s.schoolId !== scope.schoolId || s.deletedAt !== null) return false;
              if (
                !this.assignmentsRepo.isParentLinkedToStudent({
                  schoolId: scope.schoolId,
                  organizationId: scope.organizationId,
                  parentUserId: scope.userId,
                  studentId: s.id,
                })
              ) {
                return false;
              }
              const classes = this.assignmentsRepo.getActiveClassIdsForStudent({
                schoolId: scope.schoolId,
                organizationId: scope.organizationId,
                studentId: s.id,
                academicTermId: assignment.academicTermId,
              });
              return (
                classes.has(assignment.classSectionId) ||
                Boolean(
                  this.submissionsRepo.findSubmissionByAssignmentAndStudent(
                    scope.schoolId,
                    scope.organizationId,
                    assignment.id,
                    s.id
                  )
                )
              );
            });
          if (!hasLinkedChildInClass) throw err;
        }
      }

      const signed = createPresignedDownloadUrl({
        fileKey: attachment.fileKey,
        mimeType: attachment.mimeType,
      });
      return {
        downloadUrl: signed.downloadUrl,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        expiresIn: signed.expiresIn,
      };
    }

    // submission attachment
    const attachment = this.submissionsRepo.findSubmissionAttachmentById(
      scope.schoolId,
      scope.organizationId,
      attachmentId
    );
    if (!attachment) {
      throw new ApiError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found.');
    }
    const submission = this.submissionsRepo.findSubmissionById(
      scope.schoolId,
      scope.organizationId,
      attachment.submissionId
    );
    if (!submission) {
      throw new ApiError(404, 'SUBMISSION_NOT_FOUND', 'Submission not found.');
    }
    const assignment = this.assignmentsRepo.findById(
      scope.schoolId,
      scope.organizationId,
      submission.assignmentId
    );
    if (!assignment) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }

    if (scope.roleTier === 'student') {
      const student = this.assignmentsRepo.findStudentByUserId(
        scope.schoolId,
        scope.organizationId,
        scope.userId
      );
      if (!student || student.id !== submission.studentId) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'You can only download your own submission files.');
      }
    } else if (scope.roleTier === 'parent') {
      const linked = this.assignmentsRepo.isParentLinkedToStudent({
        schoolId: scope.schoolId,
        organizationId: scope.organizationId,
        parentUserId: scope.userId,
        studentId: submission.studentId,
      });
      if (!linked) {
        throw new ApiError(403, 'FORBIDDEN_GUARDIAN_LINK', 'You are not linked to this student.');
      }
    } else {
      const { isTeacherAssigned } = this.ensureTeacherAccess(scope, assignment);
      try {
        assertCanReadAssignment({ scope, assignment, isTeacherAssigned });
      } catch (err) {
        const linked = this.assignmentsRepo.isParentLinkedToStudent({
          schoolId: scope.schoolId,
          organizationId: scope.organizationId,
          parentUserId: scope.userId,
          studentId: submission.studentId,
        });
        if (!linked) throw err;
      }
    }

    const signed = createPresignedDownloadUrl({
      fileKey: attachment.fileKey,
      mimeType: attachment.mimeType,
    });
    return {
      downloadUrl: signed.downloadUrl,
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      expiresIn: signed.expiresIn,
    };
  }

  public submitDigitalAssignment(
    ctx: RequestAuthContext,
    assignmentId: string,
    input: SubmitAssignmentInput
  ) {
    const scope = requireSchoolTenantContext(ctx);
    assertCanStudentRead(scope);
    if (scope.roleTier !== 'student') {
      throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Only students can submit assignments.');
    }

    const assignment = this.assignmentsRepo.findById(
      scope.schoolId,
      scope.organizationId,
      assignmentId
    );
    if (!assignment) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }
    if (assignment.submissionMode === 'physical') {
      throw new ApiError(400, 'PHYSICAL_SUBMISSION_ONLY', 'Physical assignments are collected in class.');
    }
    if (assignment.submissionMode === 'no_submission') {
      throw new ApiError(
        400,
        'NO_SUBMISSION_TASK',
        'Use the /complete endpoint to acknowledge a no-submission task.'
      );
    }
    if (assignment.status !== 'published') {
      throw new ApiError(
        400,
        'ASSIGNMENT_NOT_OPEN',
        `Cannot submit to an assignment with status "${assignment.status}".`
      );
    }

    const student = this.assignmentsRepo.findStudentByUserId(
      scope.schoolId,
      scope.organizationId,
      scope.userId
    );
    if (!student) {
      throw new ApiError(403, 'STUDENT_PROFILE_REQUIRED', 'No active student profile linked to this account.');
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const dueMs = Date.parse(assignment.dueAt);
    const isLate = Number.isFinite(dueMs) && nowMs > dueMs;
    if (isLate && !assignment.allowLate) {
      throw new ApiError(
        400,
        'LATE_SUBMISSION_DISALLOWED',
        'This assignment is past its deadline and does not allow late submissions.'
      );
    }

    const text = input.textResponse?.trim() || null;
    const incomingAttachments = input.attachments ?? [];
    if (!text && incomingAttachments.length === 0) {
      throw new ApiError(
        400,
        'EMPTY_SUBMISSION',
        'Provide a non-empty textResponse or at least one uploaded attachment.'
      );
    }

    const settings = this.settingsService.getOrDefault(scope.schoolId, scope.organizationId);
    for (const att of incomingAttachments) {
      assertValidAttachmentMetadata({
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        maxUploadSizeMb: settings.maxUploadSizeMb,
      });
    }

    return this.db.transaction(() => {
      const submission = this.ensureSubmissionForStudent({
        schoolId: scope.schoolId,
        organizationId: scope.organizationId,
        assignmentId: assignment.id,
        studentId: student.id,
      });

      if (submission.status !== 'pending' && submission.status !== 'returned') {
        throw new ApiError(
          409,
          'INVALID_SUBMISSION_STATE',
          `Cannot submit when submission status is "${submission.status}".`
        );
      }

      const expectedPrefix = buildStoragePrefix(scope.schoolId, 'submission', submission.id);
      for (const att of incomingAttachments) {
        assertKeyMatchesPrefix(att.fileKey, expectedPrefix);
      }

      const newAttachmentRows: SubmissionAttachmentRecord[] = incomingAttachments.map((att) => ({
        id: generateUuid(),
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        submissionId: submission.id,
        fileKey: att.fileKey,
        fileName: sanitizeFileName(att.fileName),
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        uploadedBy: scope.userId,
        createdAt: nowIso,
      }));

      if (input.replaceAttachments && submission.status === 'returned') {
        const replaced = this.submissionsRepo.replaceSubmissionAttachments(
          scope.schoolId,
          scope.organizationId,
          submission.id,
          newAttachmentRows
        );
        for (const old of replaced) {
          this.submissionsRepo.queueOrphanedKey(scope.schoolId, old.fileKey, nowIso);
        }
      } else {
        for (const row of newAttachmentRows) {
          this.submissionsRepo.insertSubmissionAttachment(row);
        }
      }

      const updated = this.submissionsRepo.updateSubmission(
        scope.schoolId,
        scope.organizationId,
        submission.id,
        {
          status: 'submitted',
          textResponse: text,
          submittedAt: nowIso,
          isLate,
        }
      )!;

      const attachments = this.submissionsRepo.listSubmissionAttachments(
        scope.schoolId,
        scope.organizationId,
        updated.id
      );

      return { submission: updated, attachments };
    });
  }

  public completeNoSubmissionAssignment(
    ctx: RequestAuthContext,
    assignmentId: string,
    payload?: { attachments?: unknown[] }
  ) {
    const scope = requireSchoolTenantContext(ctx);
    assertCanStudentRead(scope);
    if (scope.roleTier !== 'student') {
      throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Only students can mark tasks completed.');
    }

    if (payload?.attachments && payload.attachments.length > 0) {
      throw new ApiError(
        400,
        'ATTACHMENTS_NOT_ALLOWED',
        'No-submission tasks do not accept file attachments.'
      );
    }

    const assignment = this.assignmentsRepo.findById(
      scope.schoolId,
      scope.organizationId,
      assignmentId
    );
    if (!assignment) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }
    if (assignment.submissionMode === 'physical') {
      throw new ApiError(400, 'PHYSICAL_SUBMISSION_ONLY', 'Physical assignments are collected in class.');
    }
    if (assignment.submissionMode !== 'no_submission') {
      throw new ApiError(
        400,
        'INVALID_SUBMISSION_MODE',
        'Only no-submission tasks can be marked completed directly.'
      );
    }
    if (assignment.status !== 'published') {
      throw new ApiError(
        400,
        'ASSIGNMENT_NOT_OPEN',
        `Cannot complete an assignment with status "${assignment.status}".`
      );
    }

    const student = this.assignmentsRepo.findStudentByUserId(
      scope.schoolId,
      scope.organizationId,
      scope.userId
    );
    if (!student) {
      throw new ApiError(403, 'STUDENT_PROFILE_REQUIRED', 'No active student profile linked to this account.');
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const isLate = Number.isFinite(Date.parse(assignment.dueAt)) && nowMs > Date.parse(assignment.dueAt);

    return this.db.transaction(() => {
      const submission = this.ensureSubmissionForStudent({
        schoolId: scope.schoolId,
        organizationId: scope.organizationId,
        assignmentId: assignment.id,
        studentId: student.id,
      });
      const updated = this.submissionsRepo.updateSubmission(
        scope.schoolId,
        scope.organizationId,
        submission.id,
        {
          status: 'completed',
          submittedAt: nowIso,
          isLate,
        }
      )!;
      return { submission: updated };
    });
  }

  public listRosterSubmissions(
    ctx: RequestAuthContext,
    assignmentId: string,
    query: { status?: SubmissionStatus; search?: string }
  ): { items: RosterSubmissionItem[]; total: number } {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);

    const assignment = this.assignmentsRepo.findById(
      scope.schoolId,
      scope.organizationId,
      assignmentId
    );
    if (!assignment) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }
    const { isTeacherAssigned } = this.ensureTeacherAccess(scope, assignment);
    assertCanReadAssignment({ scope, assignment, isTeacherAssigned });

    const subs = this.submissionsRepo.listSubmissionsForAssignment(
      scope.schoolId,
      scope.organizationId,
      assignment.id
    );
    const searchLower = query.search?.trim().toLowerCase() ?? '';

    const items: RosterSubmissionItem[] = [];
    for (const sub of subs) {
      if (query.status && sub.status !== query.status) continue;
      const student = this.db.tables.students.find(
        (s) => s.id === sub.studentId && s.schoolId === scope.schoolId
      );
      if (!student) continue;
      const fullName = [student.firstName, student.middleName, student.lastName]
        .filter(Boolean)
        .join(' ');
      if (
        searchLower &&
        !fullName.toLowerCase().includes(searchLower) &&
        !student.admissionNumber.toLowerCase().includes(searchLower)
      ) {
        continue;
      }
      const attachments = this.submissionsRepo.listSubmissionAttachments(
        scope.schoolId,
        scope.organizationId,
        sub.id
      );
      items.push({
        submission: sub,
        student: {
          id: student.id,
          admissionNumber: student.admissionNumber,
          fullName,
          gradeLevel: student.gradeLevel,
          stream: student.stream,
        },
        attachments,
        attachmentCount: attachments.length,
      });
    }

    items.sort((a, b) => a.student.fullName.localeCompare(b.student.fullName));
    return { items, total: items.length };
  }

  public bulkReviewSubmissions(
    ctx: RequestAuthContext,
    assignmentId: string,
    input: BulkReviewSubmissionsInput,
    meta: AssignmentActorMeta
  ): { updatedCount: number; submissions: AssignmentSubmissionRecord[] } {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);

    const assignment = this.assignmentsRepo.findById(
      scope.schoolId,
      scope.organizationId,
      assignmentId
    );
    if (!assignment) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }

    const { isTeacherAssigned, isCoveringTeacher, classCampusId } = this.ensureTeacherAccess(
      scope,
      assignment
    );
    assertCanWriteAssignmentPair({
      scope,
      classCampusId,
      isTeacherAssigned,
      isCoveringTeacher,
    });

    const studentSet = new Set(input.studentIds);
    const nowIso = new Date().toISOString();

    const updatedRows = this.db.transaction(() => {
      const updated: AssignmentSubmissionRecord[] = [];
      for (const studentId of studentSet) {
        const sub = this.submissionsRepo.findSubmissionByAssignmentAndStudent(
          scope.schoolId,
          scope.organizationId,
          assignment.id,
          studentId
        );
        if (!sub) continue;

        const patch: Partial<AssignmentSubmissionRecord> = {
          status: input.status,
          ...(input.teacherFeedback !== undefined
            ? { teacherFeedback: input.teacherFeedback }
            : {}),
          ...(input.waiveLate ? { lateWaived: true } : {}),
          ...(input.status === 'submitted' && !sub.submittedAt ? { submittedAt: nowIso } : {}),
          ...(input.status === 'reviewed'
            ? { reviewedByTeacherId: meta.actorUserId, reviewedAt: nowIso }
            : {}),
        };
        const next = this.submissionsRepo.updateSubmission(
          scope.schoolId,
          scope.organizationId,
          sub.id,
          patch
        );
        if (!next) continue;
        updated.push(next);

        if (input.waiveLate && !sub.lateWaived) {
          this.auditService.record({
            organizationId: scope.organizationId,
            schoolId: scope.schoolId,
            campusId: assignment.campusId,
            assignmentId: assignment.id,
            submissionId: next.id,
            actorUserId: meta.actorUserId,
            actorRole: scope.roleTier === 'teacher' ? 'teacher' : scope.roleTier === 'campus_admin' ? 'campus_admin' : 'school_admin',
            action: 'late_waived',
            changesJson: { lateWaived: { old: sub.lateWaived, new: true } },
            reason: 'Bulk review late waiver',
          });
        }
      }
      return updated;
    });

    // Notify after commit when feedback is attached during bulk review
    if (input.teacherFeedback && input.status === 'reviewed') {
      for (const sub of updatedRows) {
        this.dispatcher.enqueueSubmissionReviewed({
          schoolId: scope.schoolId,
          organizationId: scope.organizationId,
          assignmentId: assignment.id,
          submissionId: sub.id,
          status: sub.status,
        });
      }
    }

    return { updatedCount: updatedRows.length, submissions: updatedRows };
  }

  public reviewSubmission(
    ctx: RequestAuthContext,
    submissionId: string,
    input: ReviewSubmissionInput,
    meta: AssignmentActorMeta
  ): AssignmentSubmissionRecord {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);

    const existing = this.submissionsRepo.findSubmissionById(
      scope.schoolId,
      scope.organizationId,
      submissionId
    );
    if (!existing) {
      throw new ApiError(404, 'SUBMISSION_NOT_FOUND', 'Submission not found.');
    }

    const assignment = this.assignmentsRepo.findById(
      scope.schoolId,
      scope.organizationId,
      existing.assignmentId
    );
    if (!assignment) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }

    const { isTeacherAssigned, isCoveringTeacher, classCampusId } = this.ensureTeacherAccess(
      scope,
      assignment
    );
    assertCanWriteAssignmentPair({
      scope,
      classCampusId,
      isTeacherAssigned,
      isCoveringTeacher,
    });

    // Strict evaluation mode guardrails
    const hasScore = input.score !== undefined && input.score !== null;
    const hasRubricRating = input.rubricRating !== undefined && input.rubricRating !== null;

    if (assignment.evaluationMode === 'none') {
      if (hasScore || hasRubricRating) {
        throw new ApiError(
          400,
          'EVALUATION_NOT_ALLOWED',
          'Scores and rubric ratings are not allowed when evaluationMode is "none".'
        );
      }
    } else if (assignment.evaluationMode === 'feedback_only') {
      if (hasScore || hasRubricRating) {
        throw new ApiError(
          400,
          'EVALUATION_NOT_ALLOWED',
          'Only teacherFeedback is allowed when evaluationMode is "feedback_only".'
        );
      }
    } else if (assignment.evaluationMode === 'rubric') {
      if (hasScore) {
        throw new ApiError(
          400,
          'SCORE_NOT_ALLOWED',
          'Scores are not allowed on rubric-based assignments.'
        );
      }
      if (input.status === 'reviewed') {
        if (!hasRubricRating) {
          throw new ApiError(
            400,
            'RUBRIC_RATING_REQUIRED',
            'A valid rubricRating is required when reviewing a rubric assignment.'
          );
        }
        const allowedCodes = new Set(
          (assignment.rubricJson ?? []).map((l) => l.code.trim().toUpperCase())
        );
        if (!allowedCodes.has(input.rubricRating!.trim().toUpperCase())) {
          throw new ApiError(
            400,
            'INVALID_RUBRIC_RATING',
            `rubricRating "${input.rubricRating}" does not match the assignment rubric codes.`
          );
        }
      }
    } else if (assignment.evaluationMode === 'scored') {
      if (hasRubricRating) {
        throw new ApiError(
          400,
          'RUBRIC_NOT_ALLOWED',
          'Rubric ratings are not allowed on scored assignments.'
        );
      }
      if (input.status === 'reviewed') {
        if (!hasScore) {
          throw new ApiError(
            400,
            'SCORE_REQUIRED',
            'A numeric score is required when reviewing a scored assignment.'
          );
        }
        if (
          assignment.maxScore !== null &&
          (input.score! < 0 || input.score! > assignment.maxScore)
        ) {
          throw new ApiError(
            400,
            'SCORE_OUT_OF_RANGE',
            `score must be between 0 and ${assignment.maxScore}.`
          );
        }
      }
    }

    const nowIso = new Date().toISOString();
    const actorRole =
      scope.roleTier === 'teacher'
        ? 'teacher'
        : scope.roleTier === 'campus_admin'
          ? 'campus_admin'
          : 'school_admin';

    const updated = this.db.transaction(() => {
      const next = this.submissionsRepo.updateSubmission(
        scope.schoolId,
        scope.organizationId,
        existing.id,
        {
          status: input.status,
          ...(input.teacherFeedback !== undefined
            ? { teacherFeedback: input.teacherFeedback }
            : {}),
          ...(input.score !== undefined ? { score: input.score } : {}),
          ...(input.rubricRating !== undefined ? { rubricRating: input.rubricRating } : {}),
          ...(input.lateWaived !== undefined ? { lateWaived: input.lateWaived } : {}),
          reviewedByTeacherId: meta.actorUserId,
          reviewedAt: nowIso,
        }
      )!;

      // Record immutable audit trail when modifying an already-reviewed submission or waiving late flag
      const wasReviewed = existing.status === 'reviewed';
      if (input.lateWaived === true && !existing.lateWaived) {
        this.auditService.record({
          organizationId: scope.organizationId,
          schoolId: scope.schoolId,
          campusId: assignment.campusId,
          assignmentId: assignment.id,
          submissionId: next.id,
          actorUserId: meta.actorUserId,
          actorRole,
          action: 'late_waived',
          changesJson: { lateWaived: { old: existing.lateWaived, new: true } },
          reason: input.reason ?? null,
        });
      }

      if (
        wasReviewed &&
        (existing.status !== next.status ||
          existing.score !== next.score ||
          existing.rubricRating !== next.rubricRating ||
          existing.teacherFeedback !== next.teacherFeedback)
      ) {
        this.auditService.record({
          organizationId: scope.organizationId,
          schoolId: scope.schoolId,
          campusId: assignment.campusId,
          assignmentId: assignment.id,
          submissionId: next.id,
          actorUserId: meta.actorUserId,
          actorRole,
          action: 'review_updated',
          changesJson: this.auditService.buildDiff(
            {
              status: existing.status,
              score: existing.score,
              rubricRating: existing.rubricRating,
              teacherFeedback: existing.teacherFeedback,
            },
            {
              status: next.status,
              score: next.score,
              rubricRating: next.rubricRating,
              teacherFeedback: next.teacherFeedback,
            }
          ),
          reason: input.reason ?? null,
        });
      }

      return next;
    });

    // Notify after transaction commit
    if (
      updated.status === 'returned' ||
      (updated.status === 'reviewed' &&
        (updated.teacherFeedback || updated.rubricRating || updated.score !== null))
    ) {
      this.dispatcher.enqueueSubmissionReviewed({
        schoolId: scope.schoolId,
        organizationId: scope.organizationId,
        assignmentId: assignment.id,
        submissionId: updated.id,
        status: updated.status,
      });
    }

    return updated;
  }
}
