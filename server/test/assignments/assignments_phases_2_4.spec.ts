import assert from 'node:assert/strict';
import test, { describe } from 'node:test';
import { DarasaDatabase } from '../../src/core/db.ts';
import { generateUuid } from '../../src/core/crypto.ts';
import { DomainEventBus } from '../../src/core/eventBus.ts';
import { ApiError } from '../../src/core/errors.ts';
import { AuditService } from '../../src/modules/audit/index.ts';
import {
  AssignmentAuditService,
  AssignmentExportService,
  AssignmentRosterSyncListener,
  AssignmentsAnalyticsService,
  AssignmentSettingsService,
  AssignmentsService,
  AssignmentWorkerDispatcher,
  escapeCsvCell,
  isWithinQuietHours,
  nextAllowedDispatchTime,
  SubmissionsService,
  toEatDateString,
} from '../../src/modules/assignments/index.ts';
import {
  createAssignmentSchema,
  presignUploadSchema,
  reviewSubmissionSchema,
  updateAssignmentSettingsSchema,
} from '../../src/modules/assignments/assignments.validation.ts';
import type { RequestAuthContext } from '../../src/common/types/authz-context.ts';

function futureIso(hoursAhead = 48): string {
  return new Date(Date.now() + hoursAhead * 3_600_000).toISOString();
}

function makeFullFixture() {
  const db = new DarasaDatabase({ persistPath: null });
  const events = new DomainEventBus();
  const audit = new AuditService(db);
  const settingsService = new AssignmentSettingsService(db);
  const assignmentAudit = new AssignmentAuditService(db);
  const dispatcher = new AssignmentWorkerDispatcher(db, settingsService);
  const analyticsService = new AssignmentsAnalyticsService(db, settingsService);
  const exportService = new AssignmentExportService(db);
  const assignments = new AssignmentsService(db, audit, {
    settingsService,
    auditService: assignmentAudit,
    dispatcher,
    analyticsService,
  });
  const submissions = new SubmissionsService(db, settingsService, assignmentAudit, dispatcher);
  const rosterSync = new AssignmentRosterSyncListener(db, events);
  rosterSync.register();

  const now = new Date().toISOString();

  const seedSchool = (codeSuffix: string) => {
    const orgId = generateUuid();
    db.insertOrganization({
      id: orgId,
      name: `Org ${codeSuffix}`,
      slug: `org-${codeSuffix.toLowerCase()}-${generateUuid().slice(0, 6)}`,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const schoolId = generateUuid();
    db.insertSchool({
      id: schoolId,
      organizationId: orgId,
      name: `School ${codeSuffix}`,
      code: `SCH-${codeSuffix}`,
      operatingModel: 'MULTI_CAMPUS',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const campus1Id = generateUuid();
    const campus2Id = generateUuid();
    db.insertCampus({
      id: campus1Id,
      organizationId: orgId,
      schoolId,
      name: `Campus 1 ${codeSuffix}`,
      code: `C1-${codeSuffix}`,
      isDefault: true,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    db.insertCampus({
      id: campus2Id,
      organizationId: orgId,
      schoolId,
      name: `Campus 2 ${codeSuffix}`,
      code: `C2-${codeSuffix}`,
      isDefault: false,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const yearId = generateUuid();
    db.insertAcademicYear({
      id: yearId,
      organizationId: orgId,
      schoolId,
      code: `AY2026-${codeSuffix}`,
      name: '2026 Academic Year',
      startDate: '2026-01-05',
      endDate: '2026-11-30',
      status: 'ACTIVE',
      isCurrent: true,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const termId = generateUuid();
    db.insertTerm({
      id: termId,
      organizationId: orgId,
      schoolId,
      academicYearId: yearId,
      code: `T1-${codeSuffix}`,
      name: 'Term 1 2026',
      sequenceOrder: 1,
      startDate: '2026-01-05',
      endDate: '2026-04-10',
      status: 'ACTIVE',
      isCurrent: true,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const gradeId = generateUuid();
    db.insertGradeLevel({
      id: gradeId,
      organizationId: orgId,
      schoolId,
      name: 'Grade 7',
      code: `G7-${codeSuffix}`,
      curriculumCode: 'CBE',
      sequenceOrder: 7,
      createdAt: now,
      deletedAt: null,
    });

    const class1Id = generateUuid();
    const class2Id = generateUuid();
    db.insertClass({
      id: class1Id,
      organizationId: orgId,
      schoolId,
      campusId: campus1Id,
      gradeLevelId: gradeId,
      name: 'Grade 7 East',
      streamName: 'East',
      code: `G7E-${codeSuffix}`,
      capacity: 45,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    db.insertClass({
      id: class2Id,
      organizationId: orgId,
      schoolId,
      campusId: campus2Id,
      gradeLevelId: gradeId,
      name: 'Grade 7 West',
      streamName: 'West',
      code: `G7W-${codeSuffix}`,
      capacity: 45,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const mathId = generateUuid();
    const sciId = generateUuid();
    db.insertSubject({
      id: mathId,
      organizationId: orgId,
      schoolId,
      name: 'Mathematics',
      code: `MAT-${codeSuffix}`,
      curriculumCode: 'CBE',
      syllabusRef: null,
      isElective: false,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    db.insertSubject({
      id: sciId,
      organizationId: orgId,
      schoolId,
      name: 'Integrated Science',
      code: `SCI-${codeSuffix}`,
      curriculumCode: 'CBE',
      syllabusRef: null,
      isElective: false,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const createUser = (label: string, roleKey: string) => {
      const userId = generateUuid();
      db.insertUser({
        id: userId,
        email: `${label.toLowerCase()}-${codeSuffix.toLowerCase()}-${userId.slice(0, 6)}@test.darasa360.local`,
        passwordHash: 'hashed',
        fullName: `${label} ${codeSuffix}`,
        status: 'ACTIVE',
        roleKey,
        emailVerified: true,
        emailVerifiedAt: now,
        emailVerificationTokenHash: null,
        emailVerificationExpiresAt: null,
        twoFactorEnabled: false,
        twoFactorSecretEncrypted: null,
        twoFactorRecoveryCodesHash: [],
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      return userId;
    };

    const schoolAdminUserId = createUser('SchoolAdmin', 'school_admin');
    const campus1AdminUserId = createUser('Campus1Admin', 'campus_admin');
    const teacher1UserId = createUser('Teacher1', 'teacher');
    const coverTeacherUserId = createUser('CoverTeacher', 'teacher');
    const student1UserId = createUser('Student1', 'student');
    const student2UserId = createUser('Student2', 'student');
    const student3UserId = createUser('Student3', 'student');
    const parent1UserId = createUser('Parent1', 'parent');
    const parent2UserId = createUser('Parent2', 'parent');

    const staff1Id = generateUuid();
    db.insertStaffProfile({
      id: staff1Id,
      organizationId: orgId,
      schoolId,
      campusId: campus1Id,
      userId: teacher1UserId,
      staffNumber: `STF-${codeSuffix}-001`,
      fullName: `Teacher1 ${codeSuffix}`,
      email: `teacher1-${codeSuffix.toLowerCase()}@test.darasa360.local`,
      phone: null,
      department: 'Mathematics',
      designation: 'Subject Teacher',
      employmentType: 'PERMANENT',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    const coverStaffId = generateUuid();
    db.insertStaffProfile({
      id: coverStaffId,
      organizationId: orgId,
      schoolId,
      campusId: campus1Id,
      userId: coverTeacherUserId,
      staffNumber: `STF-${codeSuffix}-002`,
      fullName: `CoverTeacher ${codeSuffix}`,
      email: `cover-${codeSuffix.toLowerCase()}@test.darasa360.local`,
      phone: null,
      department: 'Science',
      designation: 'Subject Teacher',
      employmentType: 'PERMANENT',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    db.insertTeacherAssignment({
      id: generateUuid(),
      organizationId: orgId,
      schoolId,
      campusId: campus1Id,
      staffId: staff1Id,
      academicYearId: yearId,
      classId: class1Id,
      subjectId: mathId,
      roleType: 'SUBJECT_TEACHER',
      createdAt: now,
      deletedAt: null,
    });

    const student1Id = generateUuid();
    const student2Id = generateUuid();
    const student3Id = generateUuid();
    const seedStudent = (
      id: string,
      campusId: string,
      classId: string,
      adm: string,
      firstName: string,
      userId: string | null
    ) => {
      db.insertStudent({
        id,
        organizationId: orgId,
        schoolId,
        campusId,
        userId,
        admissionNumber: adm,
        firstName,
        middleName: null,
        lastName: codeSuffix,
        dateOfBirth: '2013-04-12',
        gender: 'FEMALE',
        gradeLevel: 'Grade 7',
        stream: classId === class1Id ? 'East' : 'West',
        admissionDate: '2026-01-05',
        status: 'ACTIVE',
        nationalNemisUpi: null,
        medicalNotes: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      db.insertStudentEnrollment({
        id: generateUuid(),
        organizationId: orgId,
        schoolId,
        campusId,
        studentId: id,
        academicYearId: yearId,
        classId,
        status: 'ENROLLED',
        enrolledAt: now,
        endedAt: null,
        notes: null,
        createdAt: now,
        updatedAt: now,
      });
    };

    seedStudent(student1Id, campus1Id, class1Id, `ADM-${codeSuffix}-001`, 'Amina', student1UserId);
    seedStudent(student2Id, campus1Id, class1Id, `ADM-${codeSuffix}-002`, 'Brian', student2UserId);
    seedStudent(student3Id, campus2Id, class2Id, `ADM-${codeSuffix}-003`, 'Chloe', student3UserId);

    // Link Parent1 -> BOTH Student1 and Student2 (for consolidated overdue digest tests)
    const guardian1Id = generateUuid();
    db.insertGuardian({
      id: guardian1Id,
      organizationId: orgId,
      schoolId,
      userId: parent1UserId,
      fullName: `Parent1 ${codeSuffix}`,
      phone: '+254700000001',
      email: `parent1-${codeSuffix.toLowerCase()}@test.darasa360.local`,
      occupation: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    for (const sId of [student1Id, student2Id]) {
      db.insertStudentGuardian({
        id: generateUuid(),
        organizationId: orgId,
        schoolId,
        studentId: sId,
        guardianId: guardian1Id,
        relationship: 'MOTHER',
        isPrimary: true,
        isEmergencyContact: true,
        createdAt: now,
        deletedAt: null,
      });
    }

    const makeCtx = (
      userId: string,
      roleKey: string,
      opts?: { campusId?: string | null; authorizedCampusIds?: string[] }
    ): RequestAuthContext => ({
      userId,
      sessionId: generateUuid(),
      email: `${roleKey}@test.local`,
      fullName: roleKey,
      twoFactorEnabled: false,
      organizationId: orgId,
      schoolId,
      campusId: opts?.campusId ?? null,
      scope: opts?.campusId ? 'CAMPUS' : 'SCHOOL',
      roleKeys: [roleKey],
      permissions: [],
      authorizedCampusIds:
        opts?.authorizedCampusIds ?? (opts?.campusId ? [opts.campusId] : [campus1Id, campus2Id]),
      authorizedSchoolIds: [schoolId],
      requestId: generateUuid(),
      ip: '127.0.0.1',
      userAgent: 'node-test',
    });

    return {
      orgId,
      schoolId,
      campus1Id,
      campus2Id,
      yearId,
      termId,
      class1Id,
      class2Id,
      mathId,
      sciId,
      teacher1UserId,
      coverTeacherUserId,
      student1Id,
      student2Id,
      student3Id,
      parent1UserId,
      schoolAdminCtx: makeCtx(schoolAdminUserId, 'school_admin'),
      campus1AdminCtx: makeCtx(campus1AdminUserId, 'campus_admin', { campusId: campus1Id }),
      teacher1Ctx: makeCtx(teacher1UserId, 'teacher', { campusId: campus1Id }),
      coverTeacherCtx: makeCtx(coverTeacherUserId, 'teacher', { campusId: campus1Id }),
      student1Ctx: makeCtx(student1UserId, 'student', { campusId: campus1Id }),
      student2Ctx: makeCtx(student2UserId, 'student', { campusId: campus1Id }),
      student3Ctx: makeCtx(student3UserId, 'student', { campusId: campus2Id }),
      parent1Ctx: makeCtx(parent1UserId, 'parent'),
      parent2Ctx: makeCtx(parent2UserId, 'parent'),
    };
  };

  const meta = (ctx: RequestAuthContext) => ({
    actorUserId: ctx.userId,
    requestId: ctx.requestId,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });

  return {
    db,
    events,
    settingsService,
    assignmentAudit,
    dispatcher,
    analyticsService,
    exportService,
    assignments,
    submissions,
    rosterSync,
    meta,
    schoolA: seedSchool('A'),
    schoolB: seedSchool('B'),
  };
}

describe('Assignment Module Phase 2: Storage, Submissions & Teacher Review', () => {
  test('presigned upload validates MIME types, upload size limit, and school-scoped prefix', () => {
    const f = makeFullFixture();
    const { schoolA } = f;

    const draft = f.assignments.createAssignment(
      schoolA.teacher1Ctx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Fractions Worksheet',
        submissionMode: 'digital',
        evaluationMode: 'feedback_only',
        dueAt: futureIso(48),
      }),
      f.meta(schoolA.teacher1Ctx)
    );
    f.assignments.publishAssignment(schoolA.teacher1Ctx, draft.id, f.meta(schoolA.teacher1Ctx));

    // Reject disallowed MIME type via Zod
    assert.equal(
      presignUploadSchema.safeParse({
        context: 'submission',
        targetId: draft.id,
        fileName: 'evil.exe',
        mimeType: 'application/x-msdownload',
        sizeBytes: 1000,
      }).success,
      false
    );

    // Reject oversized file (> default 10MB)
    assert.throws(
      () =>
        f.submissions.presignUpload(schoolA.student1Ctx, {
          context: 'submission',
          targetId: draft.id,
          fileName: 'huge.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 11 * 1024 * 1024,
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400
    );

    // Reject cross-tenant presign request
    assert.throws(
      () =>
        f.submissions.presignUpload(f.schoolB.schoolAdminCtx, {
          context: 'assignment',
          targetId: draft.id,
          fileName: 'guide.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1024,
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 404
    );

    // Valid student presign starts with schools/{schoolId}/submissions/
    const signed = f.submissions.presignUpload(schoolA.student1Ctx, {
      context: 'submission',
      targetId: draft.id,
      fileName: 'page 1 (final)!.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 250_000,
    });
    assert.ok(signed.fileKey.startsWith(`schools/${schoolA.schoolId}/submissions/${signed.ownerId}/`));
    assert.equal(signed.expiresIn, 300);

    // Spoofed fileKey outside student submission prefix must be rejected
    assert.throws(
      () =>
        f.submissions.submitDigitalAssignment(schoolA.student1Ctx, draft.id, {
          textResponse: 'Here is my work',
          attachments: [
            {
              fileKey: `schools/${f.schoolB.schoolId}/submissions/other/hack.jpg`,
              fileName: 'hack.jpg',
              mimeType: 'image/jpeg',
              sizeBytes: 1000,
            },
          ],
          replaceAttachments: false,
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400
    );
  });

  test('digital submit, return, resubmit with orphan cleanup, and RBAC download checks', () => {
    const f = makeFullFixture();
    const { schoolA } = f;

    const assignment = f.assignments.createAssignment(
      schoolA.teacher1Ctx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Algebra Photo Work',
        submissionMode: 'digital',
        evaluationMode: 'scored',
        maxScore: 20,
        dueAt: futureIso(48),
      }),
      f.meta(schoolA.teacher1Ctx)
    );
    f.assignments.publishAssignment(schoolA.teacher1Ctx, assignment.id, f.meta(schoolA.teacher1Ctx));

    const firstPresign = f.submissions.presignUpload(schoolA.student1Ctx, {
      context: 'submission',
      targetId: assignment.id,
      fileName: 'draft1.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 50_000,
    });
    const firstSubmit = f.submissions.submitDigitalAssignment(schoolA.student1Ctx, assignment.id, {
      textResponse: 'First attempt',
      attachments: [
        {
          fileKey: firstPresign.fileKey,
          fileName: 'draft1.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 50_000,
        },
      ],
      replaceAttachments: false,
    });
    assert.equal(firstSubmit.submission.status, 'submitted');
    assert.equal(firstSubmit.attachments.length, 1);

    // Linked parent can download; unlinked parent & other student cannot
    const dl = f.submissions.presignDownload(
      schoolA.parent1Ctx,
      'submission',
      firstSubmit.attachments[0].id
    );
    assert.equal(dl.expiresIn, 300);

    assert.throws(
      () =>
        f.submissions.presignDownload(
          schoolA.parent2Ctx,
          'submission',
          firstSubmit.attachments[0].id
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );
    assert.throws(
      () =>
        f.submissions.presignDownload(
          schoolA.student2Ctx,
          'submission',
          firstSubmit.attachments[0].id
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Teacher returns submission for redo
    const returned = f.submissions.reviewSubmission(
      schoolA.teacher1Ctx,
      firstSubmit.submission.id,
      { status: 'returned', teacherFeedback: 'Please show working for Q3.' },
      f.meta(schoolA.teacher1Ctx)
    );
    assert.equal(returned.status, 'returned');

    // Student resubmits replacing old attachment -> old key queued for cleanup
    const secondPresign = f.submissions.presignUpload(schoolA.student1Ctx, {
      context: 'submission',
      targetId: assignment.id,
      fileName: 'final.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 60_000,
    });
    const resubmitted = f.submissions.submitDigitalAssignment(schoolA.student1Ctx, assignment.id, {
      textResponse: 'Revised working',
      attachments: [
        {
          fileKey: secondPresign.fileKey,
          fileName: 'final.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 60_000,
        },
      ],
      replaceAttachments: true,
    });
    assert.equal(resubmitted.submission.status, 'submitted');
    assert.equal(resubmitted.attachments.length, 1);
    assert.equal(
      f.db.tables.orphanedStorageKeys.some(
        (k) => k.fileKey === firstPresign.fileKey && k.deletedAt === null
      ),
      true
    );

    // Weekly orphan cleanup marks queued keys deleted
    const cleanup = f.dispatcher.runOrphanStorageCleanup(new Date());
    assert.equal(cleanup.processedCount, 1);

    // Strict score guardrails on scored assignment
    assert.throws(
      () =>
        f.submissions.reviewSubmission(
          schoolA.teacher1Ctx,
          resubmitted.submission.id,
          { status: 'reviewed', score: 25 },
          f.meta(schoolA.teacher1Ctx)
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400
    );
    assert.throws(
      () =>
        f.submissions.reviewSubmission(
          schoolA.teacher1Ctx,
          resubmitted.submission.id,
          { status: 'reviewed', rubricRating: 'EE' },
          f.meta(schoolA.teacher1Ctx)
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400
    );

    const reviewed = f.submissions.reviewSubmission(
      schoolA.teacher1Ctx,
      resubmitted.submission.id,
      { status: 'reviewed', score: 18, teacherFeedback: 'Great improvement!' },
      f.meta(schoolA.teacher1Ctx)
    );
    assert.equal(reviewed.score, 18);
  });

  test('no_submission completion, physical read-only guard, bulk review, and rubric validation', () => {
    const f = makeFullFixture();
    const { schoolA } = f;

    const physical = f.assignments.createAssignment(
      schoolA.teacher1Ctx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Exercise Book Check',
        submissionMode: 'physical',
        evaluationMode: 'none',
        dueAt: futureIso(24),
      }),
      f.meta(schoolA.teacher1Ctx)
    );
    f.assignments.publishAssignment(schoolA.teacher1Ctx, physical.id, f.meta(schoolA.teacher1Ctx));

    assert.throws(
      () =>
        f.submissions.submitDigitalAssignment(schoolA.student1Ctx, physical.id, {
          textResponse: 'Tried uploading',
          attachments: [],
          replaceAttachments: false,
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400
    );

    // Bulk mark physical submissions + waiveLate
    const bulk = f.submissions.bulkReviewSubmissions(
      schoolA.teacher1Ctx,
      physical.id,
      {
        studentIds: [schoolA.student1Id, schoolA.student2Id],
        status: 'reviewed',
        teacherFeedback: 'Book checked',
        waiveLate: true,
      },
      f.meta(schoolA.teacher1Ctx)
    );
    assert.equal(bulk.updatedCount, 2);

    const roster = f.submissions.listRosterSubmissions(schoolA.teacher1Ctx, physical.id, {
      status: 'reviewed',
      search: 'Amina',
    });
    assert.equal(roster.total, 1);

    // No-submission task rejects attachments and accepts direct completion
    const reading = f.assignments.createAssignment(
      schoolA.teacher1Ctx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Read Chapter 4',
        submissionMode: 'no_submission',
        evaluationMode: 'none',
        dueAt: futureIso(24),
      }),
      f.meta(schoolA.teacher1Ctx)
    );
    f.assignments.publishAssignment(schoolA.teacher1Ctx, reading.id, f.meta(schoolA.teacher1Ctx));
    assert.throws(
      () =>
        f.submissions.completeNoSubmissionAssignment(schoolA.student1Ctx, reading.id, {
          attachments: [{ fileKey: 'x', fileName: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 1 }],
        }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400
    );
    const completed = f.submissions.completeNoSubmissionAssignment(schoolA.student1Ctx, reading.id);
    assert.equal(completed.submission.status, 'completed');

    // Rubric validation checks allowed codes
    const rubricTask = f.assignments.createAssignment(
      schoolA.teacher1Ctx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'CBC Practical Model',
        category: 'cbc_activity',
        submissionMode: 'digital',
        evaluationMode: 'rubric',
        rubricJson: [
          { code: 'EE', label: 'Exceeds Expectations' },
          { code: 'ME', label: 'Meets Expectations' },
        ],
        dueAt: futureIso(24),
      }),
      f.meta(schoolA.teacher1Ctx)
    );
    f.assignments.publishAssignment(schoolA.teacher1Ctx, rubricTask.id, f.meta(schoolA.teacher1Ctx));
    const sub = f.submissions.submitDigitalAssignment(schoolA.student1Ctx, rubricTask.id, {
      textResponse: 'Model complete',
      attachments: [],
      replaceAttachments: false,
    });
    assert.throws(
      () =>
        f.submissions.reviewSubmission(
          schoolA.teacher1Ctx,
          sub.submission.id,
          reviewSubmissionSchema.parse({ status: 'reviewed', rubricRating: 'INVALID' }),
          f.meta(schoolA.teacher1Ctx)
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400
    );
    const okRubric = f.submissions.reviewSubmission(
      schoolA.teacher1Ctx,
      sub.submission.id,
      reviewSubmissionSchema.parse({ status: 'reviewed', rubricRating: 'EE' }),
      f.meta(schoolA.teacher1Ctx)
    );
    assert.equal(okRubric.rubricRating, 'EE');
  });
});

describe('Assignment Module Phase 3: Settings, Workload, Analytics & Workers', () => {
  test('settings default lazily and only school_admin can PATCH', () => {
    const f = makeFullFixture();
    const { schoolA } = f;

    const defaults = f.settingsService.getSettings(schoolA.teacher1Ctx);
    assert.equal(defaults.maxDailyAssignmentsPerClass, 3);
    assert.equal(defaults.maxUploadSizeMb, 10);
    assert.equal(defaults.quietHoursStart, '20:00');
    assert.equal(defaults.quietHoursEnd, '06:30');

    assert.throws(
      () =>
        f.settingsService.updateSettings(
          schoolA.campus1AdminCtx,
          updateAssignmentSettingsSchema.parse({ maxDailyAssignmentsPerClass: 2 })
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    const updated = f.settingsService.updateSettings(
      schoolA.schoolAdminCtx,
      updateAssignmentSettingsSchema.parse({
        maxDailyAssignmentsPerClass: 2,
        maxUploadSizeMb: 15,
      })
    );
    assert.equal(updated.maxDailyAssignmentsPerClass, 2);
    assert.equal(updated.maxUploadSizeMb, 15);
  });

  test('quiet hours helper defers overnight EAT notifications to 06:30 EAT', () => {
    // 21:15 EAT = 18:15 UTC
    const night = new Date('2026-06-10T18:15:00.000Z');
    assert.equal(isWithinQuietHours(night, '20:00', '06:30'), true);
    const deferred = nextAllowedDispatchTime(night, '20:00', '06:30');
    assert.equal(deferred.deferredForQuietHours, true);
    // 06:30 EAT = 03:30 UTC next day
    assert.equal(deferred.scheduledFor, '2026-06-11T03:30:00.000Z');

    // 10:00 EAT = 07:00 UTC (outside quiet hours)
    const daytime = new Date('2026-06-10T07:00:00.000Z');
    assert.equal(isWithinQuietHours(daytime, '20:00', '06:30'), false);
    assert.equal(nextAllowedDispatchTime(daytime, '20:00', '06:30').deferredForQuietHours, false);
  });

  test('idempotent due reminder cron and consolidated parent overdue digest across multiple children', () => {
    const f = makeFullFixture();
    const { schoolA } = f;

    // 1) Assignment due in 10 hours (within 24h reminder window)
    const upcoming = f.assignments.createAssignment(
      schoolA.teacher1Ctx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Holiday Fractions Pack',
        category: 'holiday_work',
        dueAt: futureIso(10),
      }),
      f.meta(schoolA.teacher1Ctx)
    );
    f.assignments.publishAssignment(schoolA.teacher1Ctx, upcoming.id, f.meta(schoolA.teacher1Ctx));
    f.dispatcher.clearDispatchedForTests();

    const firstReminder = f.dispatcher.runDueReminderCron(new Date());
    assert.equal(firstReminder.notificationsSent, 2); // student1 + student2
    const secondReminder = f.dispatcher.runDueReminderCron(new Date());
    assert.equal(secondReminder.notificationsSent, 0);
    assert.equal(secondReminder.skippedDuplicates, 2);

    // 2) Overdue digest consolidates BOTH children (student1 & student2) into ONE notification for parent1
    const overdueDue = new Date(Date.now() - 2 * 3_600_000).toISOString();
    f.db.updateAssignment(upcoming.id, schoolA.schoolId, schoolA.orgId, {
      dueAt: overdueDue,
    });
    const digestRun = f.dispatcher.runOverdueDigestCron(new Date());
    assert.equal(digestRun.notificationsSent, 1);
    const parentNotif = f.dispatcher.dispatchedNotifications.find(
      (n) => n.recipientUserId === schoolA.parent1UserId && n.notificationType === 'overdue'
    );
    assert.ok(parentNotif);
    assert.equal(parentNotif.metadata?.consolidated, true);
    assert.equal(parentNotif.metadata?.itemCount, 2);

    // Re-running digest produces zero duplicates
    const digestRerun = f.dispatcher.runOverdueDigestCron(new Date(Date.now() + 3_600_000));
    assert.equal(digestRerun.notificationsSent, 0);
  });

  test('workload overload guardrail warns on create and role-scopes analytics', () => {
    const f = makeFullFixture();
    const { schoolA } = f;

    f.settingsService.updateSettings(schoolA.schoolAdminCtx, {
      maxDailyAssignmentsPerClass: 2,
    });
    const due = futureIso(72);
    const eatDay = toEatDateString(due);

    for (let i = 1; i <= 3; i += 1) {
      const created = f.assignments.createAssignment(
        schoolA.teacher1Ctx,
        createAssignmentSchema.parse({
          academicTermId: schoolA.termId,
          subjectId: schoolA.mathId,
          classSectionId: schoolA.class1Id,
          title: `Task ${i}`,
          dueAt: due,
        }),
        f.meta(schoolA.teacher1Ctx)
      );
      if (i === 3) {
        assert.ok(created.workloadWarning);
        assert.equal(created.workloadWarning.isOverloaded, true);
        assert.equal(created.workloadWarning.currentCount, 3);
      }
    }

    const check = f.analyticsService.checkWorkload(schoolA.teacher1Ctx, {
      classSectionId: schoolA.class1Id,
      dueDate: eatDay,
    });
    assert.equal(check.isOverloaded, true);
    assert.equal(check.currentCount, 3);

    // Teachers cannot call class-workload endpoint
    assert.throws(
      () => f.analyticsService.getClassWorkload(schoolA.teacher1Ctx, {}),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    const heatmap = f.analyticsService.getClassWorkload(schoolA.schoolAdminCtx, {});
    assert.equal(heatmap.classes.length, 1);
    assert.deepEqual(heatmap.classes[0].overloadedDays, [eatDay]);

    const overview = f.analyticsService.getOverview(schoolA.teacher1Ctx, {});
    assert.equal(typeof overview.overallCompletionRate, 'number');
  });
});

describe('Assignment Module Phase 4: Audit Logs, Reassign, Roster Sync, CSV Export & Portfolio', () => {
  test('immutable audit logs, teacher reassignment, and covering teacher access', () => {
    const f = makeFullFixture();
    const { schoolA } = f;

    const task = f.assignments.createAssignment(
      schoolA.teacher1Ctx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Geometry Angles',
        dueAt: futureIso(48),
      }),
      f.meta(schoolA.teacher1Ctx)
    );
    f.assignments.publishAssignment(schoolA.teacher1Ctx, task.id, f.meta(schoolA.teacher1Ctx));

    // Post-publish edit recorded in audit log
    f.assignments.updateAssignment(
      schoolA.teacher1Ctx,
      task.id,
      { title: 'Geometry Angles (Updated)', reason: 'Fixed typo' },
      f.meta(schoolA.teacher1Ctx)
    );

    // Teacher cannot reassign; campus_admin can reassign with reason
    assert.throws(
      () =>
        f.assignments.reassignAssignment(
          schoolA.teacher1Ctx,
          task.id,
          { newTeacherId: schoolA.coverTeacherUserId, reason: 'Sick leave cover' },
          f.meta(schoolA.teacher1Ctx)
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    // Cover teacher initially blocked from reading
    assert.throws(
      () => f.assignments.getAssignmentById(schoolA.coverTeacherCtx, task.id),
      (err: unknown) => err instanceof ApiError && err.statusCode === 403
    );

    const reassigned = f.assignments.reassignAssignment(
      schoolA.campus1AdminCtx,
      task.id,
      { newTeacherId: schoolA.coverTeacherUserId, reason: 'Medical leave cover' },
      f.meta(schoolA.campus1AdminCtx)
    );
    assert.equal(reassigned.coveredByTeacherId, schoolA.coverTeacherUserId);

    // Cover teacher now has access to read and list
    const fetched = f.assignments.getAssignmentById(schoolA.coverTeacherCtx, task.id);
    assert.equal(fetched.id, task.id);
    const list = f.assignments.listAssignments(schoolA.coverTeacherCtx, { limit: 50, offset: 0 });
    assert.equal(list.items.some((a) => a.id === task.id), true);

    const logs = f.assignments.listAuditLogs(schoolA.schoolAdminCtx, task.id, {
      limit: 50,
      offset: 0,
    });
    const actions = logs.items.map((l) => l.action);
    assert.ok(actions.includes('published'));
    assert.ok(actions.includes('updated_after_publish'));
    assert.ok(actions.includes('reassigned'));
  });

  test('mid-term enrollment & transfer roster sync preserves submitted history', () => {
    const f = makeFullFixture();
    const { schoolA } = f;

    const class1Pending = f.assignments.createAssignment(
      schoolA.teacher1Ctx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Class 1 Unstarted Task',
        dueAt: futureIso(48),
      }),
      f.meta(schoolA.teacher1Ctx)
    );
    f.assignments.publishAssignment(schoolA.teacher1Ctx, class1Pending.id, f.meta(schoolA.teacher1Ctx));

    const class1Submitted = f.assignments.createAssignment(
      schoolA.teacher1Ctx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Class 1 Completed Task',
        submissionMode: 'digital',
        dueAt: futureIso(48),
      }),
      f.meta(schoolA.teacher1Ctx)
    );
    f.assignments.publishAssignment(schoolA.teacher1Ctx, class1Submitted.id, f.meta(schoolA.teacher1Ctx));

    const class2Task = f.assignments.createAssignment(
      schoolA.schoolAdminCtx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.sciId,
        classSectionId: schoolA.class2Id,
        title: 'Class 2 Active Task',
        dueAt: futureIso(48),
      }),
      f.meta(schoolA.schoolAdminCtx)
    );
    f.assignments.publishAssignment(schoolA.schoolAdminCtx, class2Task.id, f.meta(schoolA.schoolAdminCtx));

    // Student1 submits one assignment in Class 1 before transferring to Class 2
    f.submissions.submitDigitalAssignment(schoolA.student1Ctx, class1Submitted.id, {
      textResponse: 'Submitted before transfer',
      attachments: [],
      replaceAttachments: false,
    });

    const transfer = f.rosterSync.handleStudentTransferredSection({
      organizationId: schoolA.orgId,
      schoolId: schoolA.schoolId,
      studentId: schoolA.student1Id,
      oldClassSectionId: schoolA.class1Id,
      newClassSectionId: schoolA.class2Id,
      academicTermId: schoolA.termId,
      removePendingFromOldSection: true,
    });

    assert.equal(transfer.submissionsCreated, 1);
    assert.equal(transfer.pendingRemovedFromOldSection, 1);

    // Submitted historical row preserved
    const preserved = f.db.tables.assignmentSubmissions.find(
      (s) => s.assignmentId === class1Submitted.id && s.studentId === schoolA.student1Id
    );
    assert.equal(preserved?.status, 'submitted');

    // Pending row removed from old class
    const removedPending = f.db.tables.assignmentSubmissions.find(
      (s) => s.assignmentId === class1Pending.id && s.studentId === schoolA.student1Id
    );
    assert.equal(removedPending, undefined);
  });

  test('CSV export neutralizes formula injection, holidayOnly filter, CBC portfolio, and closeTermAssignments', () => {
    const f = makeFullFixture();
    const { schoolA } = f;

    assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
    assert.equal(escapeCsvCell('+cmd|calc'), "'+cmd|calc");
    assert.equal(escapeCsvCell('@danger'), "'@danger");

    const holiday = f.assignments.createAssignment(
      schoolA.teacher1Ctx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: '=Holiday Work Pack',
        category: 'holiday_work',
        dueAt: futureIso(96),
      }),
      f.meta(schoolA.teacher1Ctx)
    );
    f.assignments.publishAssignment(schoolA.teacher1Ctx, holiday.id, f.meta(schoolA.teacher1Ctx));

    const cbc = f.assignments.createAssignment(
      schoolA.teacher1Ctx,
      createAssignmentSchema.parse({
        academicTermId: schoolA.termId,
        subjectId: schoolA.mathId,
        classSectionId: schoolA.class1Id,
        title: 'Water Filtration Portfolio',
        category: 'cbc_activity',
        isCbcPortfolio: true,
        submissionMode: 'digital',
        evaluationMode: 'rubric',
        rubricJson: [{ code: 'EE', label: 'Exceeds' }],
        dueAt: futureIso(48),
      }),
      f.meta(schoolA.teacher1Ctx)
    );
    f.assignments.publishAssignment(schoolA.teacher1Ctx, cbc.id, f.meta(schoolA.teacher1Ctx));

    f.submissions.submitDigitalAssignment(schoolA.student1Ctx, cbc.id, {
      textResponse: 'Portfolio evidence',
      attachments: [],
      replaceAttachments: false,
    });

    // holidayOnly filter returns strictly holiday_work
    const holidayList = f.assignments.listStudentAssignments(schoolA.student1Ctx, {
      holidayOnly: true,
      limit: 50,
      offset: 0,
    });
    assert.equal(holidayList.items.length, 1);
    assert.equal(holidayList.items[0].assignment.id, holiday.id);

    // CBC portfolio endpoints return submitted CBC evidence
    const portfolioStudent = f.assignments.listStudentCbcPortfolio(schoolA.student1Ctx, {
      limit: 50,
      offset: 0,
    });
    assert.equal(portfolioStudent.items.length, 1);
    const portfolioParent = f.assignments.listParentChildCbcPortfolio(
      schoolA.parent1Ctx,
      schoolA.student1Id,
      { limit: 50, offset: 0 }
    );
    assert.equal(portfolioParent.items.length, 1);

    // CSV export includes EAT headers and escapes formula injection
    const csv = f.exportService.buildTermSummaryCsv(schoolA.schoolAdminCtx, {
      academicTermId: schoolA.termId,
    });
    assert.ok(csv.startsWith('Assignment Title,Category,Class/Stream,Subject,Teacher,Submission Mode,Evaluation Mode,Due Date (EAT),'));
    assert.ok(csv.includes("'=Holiday Work Pack"));
    assert.ok(csv.includes(' EAT'));

    // closeTermAssignments closes regular CBC assignment while keeping holiday_work open
    const closedResult = f.assignments.closeTermAssignments(
      schoolA.schoolId,
      schoolA.orgId,
      schoolA.termId,
      { keepHolidayWorkOpen: true, actorUserId: schoolA.schoolAdminCtx.userId }
    );
    assert.equal(closedResult.closedCount, 1);
    assert.equal(closedResult.keptOpenHolidayCount, 1);
    assert.equal(
      f.assignments.getAssignmentById(schoolA.schoolAdminCtx, holiday.id).status,
      'published'
    );
    assert.equal(
      f.assignments.getAssignmentById(schoolA.schoolAdminCtx, cbc.id).status,
      'closed'
    );
  });
});
