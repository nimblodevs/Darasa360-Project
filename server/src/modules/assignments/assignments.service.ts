import { generateUuid } from '../../core/crypto.ts';
import { DbConstraintError, type DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { RequestAuthContext } from '../../common/types/authz-context.ts';
import type { AuditService } from '../audit/index.ts';
import { verifyGuardianLink } from '../parent/index.ts';
import {
  assertCanAccessCampus,
  assertCanManageAssignments,
  assertCanReadAssignment,
  assertCanReassignAssignment,
  assertCanStudentRead,
  assertCanWriteAssignmentPair,
  requireSchoolTenantContext,
  resolveParentAssignmentScope,
} from './assignments.policy.ts';
import { AssignmentsRepository } from './assignments.repository.ts';
import {
  assertDueAtInFuture,
  validateEvaluationIntegrity,
  type AuditLogsQueryInput,
  type CreateAssignmentInput,
  type ListAssignmentsQueryInput,
  type ReassignAssignmentInput,
  type StudentAssignmentsQueryInput,
  type UpdateAssignmentInput,
} from './assignments.validation.ts';
import type {
  AssignmentActorMeta,
  AssignmentAuditLogRecord,
  AssignmentRecord,
  AssignmentStatus,
  AssignmentWithRelations,
  PaginatedAssignmentsResult,
  PublishAssignmentResult,
  StudentAssignmentViewItem,
  WorkloadCheckResult,
} from './assignments.types.ts';
import { AssignmentsAnalyticsService } from './analytics.service.ts';
import { AssignmentAuditService } from './audit.service.ts';
import { AssignmentSettingsService } from './settings.service.ts';
import { AssignmentWorkerDispatcher } from './workers/assignment.workers.ts';
import { z } from 'zod';

const ALLOWED_STATUS_TRANSITIONS: Record<AssignmentStatus, AssignmentStatus[]> = {
  draft: ['published'],
  published: ['closed'],
  closed: [],
};

export interface AssignmentsServiceDeps {
  settingsService?: AssignmentSettingsService;
  auditService?: AssignmentAuditService;
  dispatcher?: AssignmentWorkerDispatcher;
  analyticsService?: AssignmentsAnalyticsService;
}

export class AssignmentsService {
  private readonly repo: AssignmentsRepository;
  private readonly settingsService: AssignmentSettingsService;
  private readonly assignmentAudit: AssignmentAuditService;
  private readonly dispatcher: AssignmentWorkerDispatcher;
  private readonly analyticsService: AssignmentsAnalyticsService;

  constructor(
    private readonly db: DarasaDatabase,
    private readonly audit: AuditService,
    deps: AssignmentsServiceDeps = {}
  ) {
    this.repo = new AssignmentsRepository(db);
    this.settingsService = deps.settingsService ?? new AssignmentSettingsService(db);
    this.assignmentAudit = deps.auditService ?? new AssignmentAuditService(db);
    this.dispatcher =
      deps.dispatcher ?? new AssignmentWorkerDispatcher(db, this.settingsService);
    this.analyticsService =
      deps.analyticsService ?? new AssignmentsAnalyticsService(db, this.settingsService);
  }

  private toActorRole(roleTier: string): 'school_admin' | 'campus_admin' | 'teacher' {
    if (roleTier === 'teacher') return 'teacher';
    if (roleTier === 'campus_admin') return 'campus_admin';
    return 'school_admin';
  }

  private maybeBuildWorkloadWarning(input: {
    schoolId: string;
    organizationId: string;
    classSectionId: string;
    dueAt: string;
    excludeAssignmentId?: string;
  }): WorkloadCheckResult | undefined {
    const check = this.analyticsService.computeWorkloadForDate({
      schoolId: input.schoolId,
      organizationId: input.organizationId,
      classSectionId: input.classSectionId,
      dueDate: input.dueAt,
      excludeAssignmentId: input.excludeAssignmentId,
    });
    return check.currentCount > check.maxDaily ? check : undefined;
  }

  public createAssignment(
    ctx: RequestAuthContext,
    input: CreateAssignmentInput,
    meta: AssignmentActorMeta
  ): AssignmentWithRelations & { workloadWarning?: WorkloadCheckResult } {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);

    const term = this.repo.findTermInSchool(
      scope.schoolId,
      scope.organizationId,
      input.academicTermId
    );
    if (!term) {
      throw new ApiError(404, 'TERM_NOT_FOUND', 'Academic term not found in this school.');
    }

    const subject = this.repo.findSubjectInSchool(
      scope.schoolId,
      scope.organizationId,
      input.subjectId
    );
    if (!subject) {
      throw new ApiError(404, 'SUBJECT_NOT_FOUND', 'Subject not found in this school.');
    }

    const classSection = this.repo.findClassInSchool(
      scope.schoolId,
      scope.organizationId,
      input.classSectionId
    );
    if (!classSection) {
      throw new ApiError(404, 'CLASS_NOT_FOUND', 'Class section not found in this school.');
    }

    const resolvedCampusId = input.campusId ?? classSection.campusId;
    if (resolvedCampusId) {
      const campus = this.repo.findCampusInSchool(
        scope.schoolId,
        scope.organizationId,
        resolvedCampusId
      );
      if (!campus) {
        throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found in this school.');
      }
      if (classSection.campusId && classSection.campusId !== resolvedCampusId) {
        throw new ApiError(
          400,
          'CAMPUS_CLASS_MISMATCH',
          'Selected class section does not belong to the specified campus.'
        );
      }
    }

    const isTeacherAssigned =
      scope.roleTier === 'teacher'
        ? this.repo.isTeacherAssignedToPair({
            schoolId: scope.schoolId,
            organizationId: scope.organizationId,
            userId: scope.userId,
            academicYearId: term.academicYearId,
            classSectionId: classSection.id,
            subjectId: subject.id,
          })
        : true;

    assertCanWriteAssignmentPair({
      scope,
      classCampusId: classSection.campusId,
      isTeacherAssigned,
    });

    const now = new Date().toISOString();
    let created: AssignmentRecord;
    try {
      created = this.repo.create({
        id: generateUuid(),
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: resolvedCampusId,
        academicTermId: term.id,
        subjectId: subject.id,
        classSectionId: classSection.id,
        createdByTeacherId: scope.userId,
        coveredByTeacherId: null,
        isCbcPortfolio: Boolean(input.isCbcPortfolio || input.category === 'cbc_activity'),
        title: input.title,
        instructions: input.instructions ?? null,
        category: input.category,
        submissionMode: input.submissionMode,
        evaluationMode: input.evaluationMode,
        maxScore: input.maxScore ?? null,
        rubricJson: input.rubricJson ?? null,
        dueAt: input.dueAt,
        allowLate: input.allowLate,
        status: 'draft',
        publishedAt: null,
        createdAt: now,
        updatedAt: now,
      });
    } catch (err) {
      if (err instanceof DbConstraintError) {
        throw new ApiError(400, 'CONSTRAINT_VIOLATION', err.message);
      }
      throw err;
    }

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: created.campusId,
      actorUserId: meta.actorUserId,
      action: 'assignment.created',
      entityType: 'assignment',
      entityId: created.id,
      metadata: {
        title: created.title,
        category: created.category,
        submissionMode: created.submissionMode,
        evaluationMode: created.evaluationMode,
        classSectionId: created.classSectionId,
        subjectId: created.subjectId,
      },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    const workloadWarning = this.maybeBuildWorkloadWarning({
      schoolId: scope.schoolId,
      organizationId: scope.organizationId,
      classSectionId: created.classSectionId,
      dueAt: created.dueAt,
    });

    const hydrated = this.repo.hydrate(created);
    return workloadWarning ? { ...hydrated, workloadWarning } : hydrated;
  }

  public listAssignments(
    ctx: RequestAuthContext,
    query: ListAssignmentsQueryInput
  ): PaginatedAssignmentsResult<AssignmentWithRelations> {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);

    if (query.campusId && scope.roleTier === 'campus_admin') {
      assertCanAccessCampus(scope, query.campusId);
    }

    const candidates = this.repo.listBySchool(scope.schoolId, scope.organizationId, query);

    const teacherPairs =
      scope.roleTier === 'teacher'
        ? this.repo.getTeacherAssignedPairsForSchool({
            schoolId: scope.schoolId,
            organizationId: scope.organizationId,
            userId: scope.userId,
          })
        : null;

    const termsById =
      scope.roleTier === 'teacher'
        ? new Map(
            this.db.tables.terms
              .filter((t) => t.schoolId === scope.schoolId && t.organizationId === scope.organizationId)
              .map((t) => [t.id, t])
          )
        : null;

    const filtered = candidates.filter((a) => {
      if (scope.roleTier === 'school_admin') return true;
      if (scope.roleTier === 'campus_admin') {
        return Boolean(a.campusId && scope.allowedCampusIds?.includes(a.campusId));
      }
      // teacher: own assignments OR covering teacher OR assigned to class+subject in that term's academic year
      if (a.createdByTeacherId === scope.userId || a.coveredByTeacherId === scope.userId) {
        return true;
      }
      const term = termsById?.get(a.academicTermId);
      if (!term || !teacherPairs) return false;
      return (
        teacherPairs.has(`${term.academicYearId}|${a.classSectionId}|*`) ||
        teacherPairs.has(`${term.academicYearId}|${a.classSectionId}|${a.subjectId}`)
      );
    });

    const total = filtered.length;
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const items = filtered.slice(offset, offset + limit).map((a) => this.repo.hydrate(a));

    return { items, total, limit, offset };
  }

  public getAssignmentById(ctx: RequestAuthContext, assignmentId: string): AssignmentWithRelations {
    const scope = requireSchoolTenantContext(ctx);
    const assignment = this.repo.findById(scope.schoolId, scope.organizationId, assignmentId);
    if (!assignment) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }

    const term = this.repo.findTermInSchool(
      scope.schoolId,
      scope.organizationId,
      assignment.academicTermId
    );
    const isTeacherAssigned =
      scope.roleTier === 'teacher' && term
        ? this.repo.isTeacherAssignedToPair({
            schoolId: scope.schoolId,
            organizationId: scope.organizationId,
            userId: scope.userId,
            academicYearId: term.academicYearId,
            classSectionId: assignment.classSectionId,
            subjectId: assignment.subjectId,
          })
        : false;

    assertCanReadAssignment({ scope, assignment, isTeacherAssigned });
    const hydrated = this.repo.hydrate(assignment);
    const attachments = this.repo.listAssignmentAttachments(
      scope.schoolId,
      scope.organizationId,
      assignment.id
    );
    return { ...hydrated, attachments };
  }

  public updateAssignment(
    ctx: RequestAuthContext,
    assignmentId: string,
    patch: UpdateAssignmentInput,
    meta: AssignmentActorMeta
  ): AssignmentWithRelations & { workloadWarning?: WorkloadCheckResult } {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);

    const existing = this.repo.findById(scope.schoolId, scope.organizationId, assignmentId);
    if (!existing) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }

    const term = this.repo.findTermInSchool(
      scope.schoolId,
      scope.organizationId,
      existing.academicTermId
    );
    const classSection = this.repo.findClassInSchool(
      scope.schoolId,
      scope.organizationId,
      existing.classSectionId
    );
    if (!term || !classSection) {
      throw new ApiError(
        404,
        'ASSIGNMENT_RELATION_NOT_FOUND',
        'Referenced term or class section not found.'
      );
    }

    const isTeacherAssigned =
      scope.roleTier === 'teacher'
        ? this.repo.isTeacherAssignedToPair({
            schoolId: scope.schoolId,
            organizationId: scope.organizationId,
            userId: scope.userId,
            academicYearId: term.academicYearId,
            classSectionId: existing.classSectionId,
            subjectId: existing.subjectId,
          })
        : true;
    const isCoveringTeacher =
      scope.roleTier === 'teacher' && existing.coveredByTeacherId === scope.userId;

    assertCanWriteAssignmentPair({
      scope,
      classCampusId: classSection.campusId,
      isTeacherAssigned,
      isCoveringTeacher,
    });

    if (patch.status && patch.status !== existing.status) {
      if (patch.status === 'published' && existing.status === 'draft') {
        const effectiveDueAt = patch.dueAt ?? existing.dueAt;
        if (!assertDueAtInFuture(effectiveDueAt)) {
          throw new ApiError(
            400,
            'INVALID_DUE_DATE',
            'dueAt must be in the future when publishing an assignment.'
          );
        }
        const { status: _ignoredStatus, ...otherPatch } = patch;
        if (Object.keys(otherPatch).length > 0) {
          this.applyValidatedUpdate(scope.schoolId, scope.organizationId, existing, otherPatch);
        }
        const published = this.publishAssignment(ctx, assignmentId, meta);
        return published.workloadWarning
          ? { ...published.assignment, workloadWarning: published.workloadWarning }
          : published.assignment;
      }

      const allowed = ALLOWED_STATUS_TRANSITIONS[existing.status];
      if (!allowed.includes(patch.status)) {
        throw new ApiError(
          409,
          'INVALID_STATUS_TRANSITION',
          `Cannot transition assignment from "${existing.status}" to "${patch.status}".`
        );
      }
    }

    const updated = this.applyValidatedUpdate(scope.schoolId, scope.organizationId, existing, patch);

    // Record immutable Phase 4 assignment audit log for post-publish edits and close actions
    const actorRole = this.toActorRole(scope.roleTier);
    const diff = this.assignmentAudit.buildDiff(
      {
        title: existing.title,
        instructions: existing.instructions,
        category: existing.category,
        submissionMode: existing.submissionMode,
        evaluationMode: existing.evaluationMode,
        maxScore: existing.maxScore,
        rubricJson: existing.rubricJson,
        isCbcPortfolio: existing.isCbcPortfolio ?? false,
        dueAt: existing.dueAt,
        allowLate: existing.allowLate,
        status: existing.status,
      },
      {
        title: updated.title,
        instructions: updated.instructions,
        category: updated.category,
        submissionMode: updated.submissionMode,
        evaluationMode: updated.evaluationMode,
        maxScore: updated.maxScore,
        rubricJson: updated.rubricJson,
        isCbcPortfolio: updated.isCbcPortfolio ?? false,
        dueAt: updated.dueAt,
        allowLate: updated.allowLate,
        status: updated.status,
      }
    );

    if (patch.status === 'closed' && existing.status !== 'closed') {
      this.assignmentAudit.record({
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: updated.campusId,
        assignmentId: updated.id,
        actorUserId: meta.actorUserId,
        actorRole,
        action: 'closed',
        changesJson: diff,
        reason: patch.reason ?? null,
      });
    } else if (existing.status === 'published' && Object.keys(diff).length > 0) {
      this.assignmentAudit.record({
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: updated.campusId,
        assignmentId: updated.id,
        actorUserId: meta.actorUserId,
        actorRole,
        action: 'updated_after_publish',
        changesJson: diff,
        reason: patch.reason ?? null,
      });
    }

    this.audit.record({
      organizationId: scope.organizationId,
      schoolId: scope.schoolId,
      campusId: updated.campusId,
      actorUserId: meta.actorUserId,
      action: 'assignment.updated',
      entityType: 'assignment',
      entityId: updated.id,
      metadata: {
        updatedFields: Object.keys(patch),
        status: updated.status,
      },
      requestId: meta.requestId,
      ip: meta.ip,
      userAgent: meta.userAgent,
    });

    const workloadWarning =
      patch.dueAt !== undefined
        ? this.maybeBuildWorkloadWarning({
            schoolId: scope.schoolId,
            organizationId: scope.organizationId,
            classSectionId: updated.classSectionId,
            dueAt: updated.dueAt,
          })
        : undefined;

    const hydrated = this.repo.hydrate(updated);
    return workloadWarning ? { ...hydrated, workloadWarning } : hydrated;
  }

  private applyValidatedUpdate(
    schoolId: string,
    organizationId: string,
    existing: AssignmentRecord,
    patch: UpdateAssignmentInput
  ): AssignmentRecord {
    const nextEvaluationMode = patch.evaluationMode ?? existing.evaluationMode;
    const nextMaxScore = patch.maxScore !== undefined ? patch.maxScore : existing.maxScore;
    const nextRubricJson = patch.rubricJson !== undefined ? patch.rubricJson : existing.rubricJson;

    const mergedCheck = z
      .object({
        evaluationMode: z.enum(['none', 'feedback_only', 'rubric', 'scored']),
        maxScore: z.number().nullable(),
        rubricJson: z
          .array(
            z.object({
              code: z.string(),
              label: z.string(),
              description: z.string().optional(),
              order: z.number().optional(),
            })
          )
          .nullable(),
      })
      .superRefine((data, ctx) => validateEvaluationIntegrity(data, ctx))
      .safeParse({
        evaluationMode: nextEvaluationMode,
        maxScore: nextMaxScore ?? null,
        rubricJson: nextRubricJson ?? null,
      });

    if (!mergedCheck.success) {
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        mergedCheck.error.issues[0]?.message ?? 'Invalid evaluation configuration.',
        mergedCheck.error.issues
      );
    }

    const updated = this.repo.update(schoolId, organizationId, existing.id, {
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.instructions !== undefined ? { instructions: patch.instructions } : {}),
      ...(patch.category !== undefined ? { category: patch.category } : {}),
      ...(patch.submissionMode !== undefined ? { submissionMode: patch.submissionMode } : {}),
      ...(patch.isCbcPortfolio !== undefined ? { isCbcPortfolio: patch.isCbcPortfolio } : {}),
      evaluationMode: nextEvaluationMode,
      maxScore: nextMaxScore ?? null,
      rubricJson: nextRubricJson ?? null,
      ...(patch.dueAt !== undefined ? { dueAt: patch.dueAt } : {}),
      ...(patch.allowLate !== undefined ? { allowLate: patch.allowLate } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
    });

    if (!updated) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }
    return updated;
  }

  public publishAssignment(
    ctx: RequestAuthContext,
    assignmentId: string,
    meta: AssignmentActorMeta
  ): PublishAssignmentResult {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);

    const result = this.db.transaction(() => {
      const existing = this.repo.findById(scope.schoolId, scope.organizationId, assignmentId);
      if (!existing) {
        throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
      }

      const term = this.repo.findTermInSchool(
        scope.schoolId,
        scope.organizationId,
        existing.academicTermId
      );
      const classSection = this.repo.findClassInSchool(
        scope.schoolId,
        scope.organizationId,
        existing.classSectionId
      );
      if (!term || !classSection) {
        throw new ApiError(
          404,
          'ASSIGNMENT_RELATION_NOT_FOUND',
          'Referenced term or class section not found.'
        );
      }

      const isTeacherAssigned =
        scope.roleTier === 'teacher'
          ? this.repo.isTeacherAssignedToPair({
              schoolId: scope.schoolId,
              organizationId: scope.organizationId,
              userId: scope.userId,
              academicYearId: term.academicYearId,
              classSectionId: existing.classSectionId,
              subjectId: existing.subjectId,
            })
          : true;
      const isCoveringTeacher =
        scope.roleTier === 'teacher' && existing.coveredByTeacherId === scope.userId;

      assertCanWriteAssignmentPair({
        scope,
        classCampusId: classSection.campusId,
        isTeacherAssigned,
        isCoveringTeacher,
      });

      if (existing.status !== 'draft') {
        throw new ApiError(
          409,
          'INVALID_STATUS_TRANSITION',
          `Only draft assignments can be published (current status: "${existing.status}").`
        );
      }

      if (!assertDueAtInFuture(existing.dueAt)) {
        throw new ApiError(
          400,
          'INVALID_DUE_DATE',
          'dueAt must be in the future when publishing an assignment.'
        );
      }

      const nowIso = new Date().toISOString();
      const studentIds = this.repo.listActiveStudentIdsForClassTerm({
        schoolId: scope.schoolId,
        organizationId: scope.organizationId,
        classSectionId: existing.classSectionId,
        academicTermId: existing.academicTermId,
        academicYearId: term.academicYearId,
      });

      const submissionsCreated = this.repo.bulkInsertPendingSubmissionsOnConflictDoNothing({
        schoolId: scope.schoolId,
        organizationId: scope.organizationId,
        assignmentId: existing.id,
        studentIds,
        nowIso,
      });

      const updated = this.repo.update(scope.schoolId, scope.organizationId, existing.id, {
        status: 'published',
        publishedAt: nowIso,
      });
      if (!updated) {
        throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
      }

      this.assignmentAudit.record({
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: updated.campusId,
        assignmentId: updated.id,
        actorUserId: meta.actorUserId,
        actorRole: this.toActorRole(scope.roleTier),
        action: 'published',
        changesJson: {
          status: { old: 'draft', new: 'published' },
          totalEligibleStudents: studentIds.length,
          submissionsCreated,
        },
      });

      this.audit.record({
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: updated.campusId,
        actorUserId: meta.actorUserId,
        action: 'assignment.published',
        entityType: 'assignment',
        entityId: updated.id,
        metadata: {
          totalEligibleStudents: studentIds.length,
          submissionsCreated,
          dueAt: updated.dueAt,
        },
        requestId: meta.requestId,
        ip: meta.ip,
        userAgent: meta.userAgent,
      });

      const workloadWarning = this.maybeBuildWorkloadWarning({
        schoolId: scope.schoolId,
        organizationId: scope.organizationId,
        classSectionId: updated.classSectionId,
        dueAt: updated.dueAt,
      });

      return {
        assignment: this.repo.hydrate(updated),
        submissionsCreated,
        totalEligibleStudents: studentIds.length,
        ...(workloadWarning ? { workloadWarning } : {}),
      };
    });

    // Enqueue notification fan-out AFTER transaction commits
    this.dispatcher.enqueueAssignmentPublished({
      schoolId: scope.schoolId,
      organizationId: scope.organizationId,
      assignmentId: result.assignment.id,
    });

    return result;
  }

  public closeAssignment(
    ctx: RequestAuthContext,
    assignmentId: string,
    meta: AssignmentActorMeta
  ): AssignmentWithRelations {
    return this.updateAssignment(ctx, assignmentId, { status: 'closed' }, meta);
  }

  public reassignAssignment(
    ctx: RequestAuthContext,
    assignmentId: string,
    input: ReassignAssignmentInput,
    meta: AssignmentActorMeta
  ): AssignmentWithRelations {
    const scope = requireSchoolTenantContext(ctx);
    const existing = this.repo.findById(scope.schoolId, scope.organizationId, assignmentId);
    if (!existing) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }

    assertCanReassignAssignment(scope, existing.campusId);

    const targetTeacher = this.repo.findUserInSchool(
      scope.schoolId,
      scope.organizationId,
      input.newTeacherId
    );
    if (!targetTeacher) {
      throw new ApiError(
        404,
        'TEACHER_NOT_FOUND',
        'Target teacher was not found in this school.'
      );
    }

    const previousCovering = existing.coveredByTeacherId ?? null;
    const updated = this.db.transaction(() => {
      const next = this.repo.update(scope.schoolId, scope.organizationId, existing.id, {
        coveredByTeacherId: input.newTeacherId,
      });
      if (!next) {
        throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
      }
      this.assignmentAudit.record({
        organizationId: scope.organizationId,
        schoolId: scope.schoolId,
        campusId: next.campusId,
        assignmentId: next.id,
        actorUserId: meta.actorUserId,
        actorRole: this.toActorRole(scope.roleTier),
        action: 'reassigned',
        changesJson: {
          coveredByTeacherId: { old: previousCovering, new: input.newTeacherId },
          createdByTeacherId: existing.createdByTeacherId,
        },
        reason: input.reason,
      });
      return next;
    });

    return this.repo.hydrate(updated);
  }

  public listAuditLogs(
    ctx: RequestAuthContext,
    assignmentId: string,
    query: AuditLogsQueryInput
  ): PaginatedAssignmentsResult<AssignmentAuditLogRecord & { actorName: string | null }> {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);
    const assignment = this.repo.findById(scope.schoolId, scope.organizationId, assignmentId);
    if (!assignment) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
    }
    const term = this.repo.findTermInSchool(
      scope.schoolId,
      scope.organizationId,
      assignment.academicTermId
    );
    const isTeacherAssigned =
      scope.roleTier === 'teacher' && term
        ? this.repo.isTeacherAssignedToPair({
            schoolId: scope.schoolId,
            organizationId: scope.organizationId,
            userId: scope.userId,
            academicYearId: term.academicYearId,
            classSectionId: assignment.classSectionId,
            subjectId: assignment.subjectId,
          })
        : false;
    assertCanReadAssignment({ scope, assignment, isTeacherAssigned });

    return this.assignmentAudit.listByAssignment({
      schoolId: scope.schoolId,
      organizationId: scope.organizationId,
      assignmentId: assignment.id,
      limit: query.limit,
      offset: query.offset,
    });
  }

  public closeTermAssignments(
    schoolId: string,
    organizationId: string,
    academicTermId: string,
    options?: { keepHolidayWorkOpen?: boolean; actorUserId?: string }
  ): { closedCount: number; keptOpenHolidayCount: number } {
    const keepHolidayOpen = options?.keepHolidayWorkOpen ?? true;
    const candidates = this.repo.listBySchool(schoolId, organizationId, {
      academicTermId,
      status: 'published',
    });

    let closedCount = 0;
    let keptOpenHolidayCount = 0;
    for (const assignment of candidates) {
      if (keepHolidayOpen && assignment.category === 'holiday_work') {
        keptOpenHolidayCount += 1;
        continue;
      }
      const next = this.repo.update(schoolId, organizationId, assignment.id, {
        status: 'closed',
      });
      if (next) {
        closedCount += 1;
        if (options?.actorUserId) {
          this.assignmentAudit.record({
            organizationId,
            schoolId,
            campusId: next.campusId,
            assignmentId: next.id,
            actorUserId: options.actorUserId,
            actorRole: 'school_admin',
            action: 'closed',
            changesJson: { status: { old: 'published', new: 'closed' } },
            reason: 'Term rollover closure',
          });
        }
      }
    }

    return { closedCount, keptOpenHolidayCount };
  }

  public listStudentAssignments(
    ctx: RequestAuthContext,
    query: StudentAssignmentsQueryInput
  ): PaginatedAssignmentsResult<StudentAssignmentViewItem> {
    const scope = requireSchoolTenantContext(ctx);
    assertCanStudentRead(scope);

    const student = this.repo.findStudentByUserId(
      scope.schoolId,
      scope.organizationId,
      scope.userId
    );
    if (!student) {
      return { items: [], total: 0, limit: query.limit ?? 50, offset: query.offset ?? 0 };
    }

    return this.listPublishedAssignmentsForStudent({
      schoolId: scope.schoolId,
      organizationId: scope.organizationId,
      studentId: student.id,
      query,
    });
  }

  public listStudentCbcPortfolio(
    ctx: RequestAuthContext,
    query: StudentAssignmentsQueryInput
  ): PaginatedAssignmentsResult<StudentAssignmentViewItem> {
    const scope = requireSchoolTenantContext(ctx);
    assertCanStudentRead(scope);

    const student = this.repo.findStudentByUserId(
      scope.schoolId,
      scope.organizationId,
      scope.userId
    );
    if (!student) {
      return { items: [], total: 0, limit: query.limit ?? 50, offset: query.offset ?? 0 };
    }

    return this.listCbcPortfolioForStudent({
      schoolId: scope.schoolId,
      organizationId: scope.organizationId,
      studentId: student.id,
      query,
    });
  }

  private verifyAssignmentGuardianLink(input: {
    schoolId: string;
    organizationId: string;
    parentUserId: string;
    studentId: string;
  }): void {
    try {
      verifyGuardianLink(this.db, input, { requireAcademics: true });
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.code === 'GUARDIAN_LINK_REQUIRED' || err.code === 'GUARDIAN_LINK_NOT_ACTIVE')
      ) {
        throw new ApiError(403, 'FORBIDDEN_GUARDIAN_LINK', err.message);
      }
      throw err;
    }
  }

  public listParentChildAssignments(
    ctx: RequestAuthContext,
    studentId: string,
    query: StudentAssignmentsQueryInput
  ): PaginatedAssignmentsResult<StudentAssignmentViewItem> {
    const { scope, enforceChildLink } = resolveParentAssignmentScope(ctx, this.db);

    if (enforceChildLink) {
      this.verifyAssignmentGuardianLink({
        schoolId: scope.schoolId,
        organizationId: scope.organizationId,
        parentUserId: scope.userId,
        studentId,
      });
    }

    const student = this.repo.findStudentByIdInSchool(
      scope.schoolId,
      scope.organizationId,
      studentId
    );
    if (!student) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in this school.');
    }

    return this.listPublishedAssignmentsForStudent({
      schoolId: scope.schoolId,
      organizationId: scope.organizationId,
      studentId: student.id,
      query,
    });
  }

  public listParentChildCbcPortfolio(
    ctx: RequestAuthContext,
    studentId: string,
    query: StudentAssignmentsQueryInput
  ): PaginatedAssignmentsResult<StudentAssignmentViewItem> {
    const { scope, enforceChildLink } = resolveParentAssignmentScope(ctx, this.db);

    if (enforceChildLink) {
      this.verifyAssignmentGuardianLink({
        schoolId: scope.schoolId,
        organizationId: scope.organizationId,
        parentUserId: scope.userId,
        studentId,
      });
    }

    const student = this.repo.findStudentByIdInSchool(
      scope.schoolId,
      scope.organizationId,
      studentId
    );
    if (!student) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in this school.');
    }

    return this.listCbcPortfolioForStudent({
      schoolId: scope.schoolId,
      organizationId: scope.organizationId,
      studentId: student.id,
      query,
    });
  }

  private listPublishedAssignmentsForStudent(input: {
    schoolId: string;
    organizationId: string;
    studentId: string;
    query: StudentAssignmentsQueryInput;
  }): PaginatedAssignmentsResult<StudentAssignmentViewItem> {
    const activeClassIds = this.repo.getActiveClassIdsForStudent({
      schoolId: input.schoolId,
      organizationId: input.organizationId,
      studentId: input.studentId,
      academicTermId: input.query.academicTermId,
    });

    const published = this.repo.listBySchool(input.schoolId, input.organizationId, {
      academicTermId: input.query.academicTermId,
      subjectId: input.query.subjectId,
      category: input.query.category,
      holidayOnly: input.query.holidayOnly,
      status: 'published',
      dueFrom: input.query.dueFrom,
      dueTo: input.query.dueTo,
    });

    const joined: StudentAssignmentViewItem[] = [];
    for (const a of published) {
      const submission = this.repo.findSubmissionForStudent(
        input.schoolId,
        input.organizationId,
        a.id,
        input.studentId
      );
      if (!activeClassIds.has(a.classSectionId) && !submission) {
        continue;
      }
      if (input.query.submissionStatus) {
        const effectiveStatus = submission?.status ?? 'pending';
        if (effectiveStatus !== input.query.submissionStatus) continue;
      }
      const { submissionCounts: _omitCounts, ...assignmentView } = this.repo.hydrate(a);
      const assignmentAttachments = this.repo.listAssignmentAttachments(
        input.schoolId,
        input.organizationId,
        a.id
      );
      const subAttachments = submission
        ? this.repo.listSubmissionAttachments(input.schoolId, input.organizationId, submission.id)
        : [];
      joined.push({
        assignment: { ...assignmentView, attachments: assignmentAttachments },
        submission: submission ? { ...submission, attachments: subAttachments } : null,
      });
    }

    const total = joined.length;
    const limit = input.query.limit ?? 50;
    const offset = input.query.offset ?? 0;

    return {
      items: joined.slice(offset, offset + limit),
      total,
      limit,
      offset,
    };
  }

  private listCbcPortfolioForStudent(input: {
    schoolId: string;
    organizationId: string;
    studentId: string;
    query: StudentAssignmentsQueryInput;
  }): PaginatedAssignmentsResult<StudentAssignmentViewItem> {
    const candidates = this.repo.listBySchool(input.schoolId, input.organizationId, {
      academicTermId: input.query.academicTermId,
      subjectId: input.query.subjectId,
      cbcPortfolioOnly: true,
      dueFrom: input.query.dueFrom,
      dueTo: input.query.dueTo,
    });

    const joined: StudentAssignmentViewItem[] = [];
    for (const a of candidates) {
      if (a.status === 'draft') continue;
      const submission = this.repo.findSubmissionForStudent(
        input.schoolId,
        input.organizationId,
        a.id,
        input.studentId
      );
      if (!submission) continue;
      if (submission.status !== 'submitted' && submission.status !== 'reviewed' && submission.status !== 'completed') {
        continue;
      }
      const { submissionCounts: _omitCounts, ...assignmentView } = this.repo.hydrate(a);
      const assignmentAttachments = this.repo.listAssignmentAttachments(
        input.schoolId,
        input.organizationId,
        a.id
      );
      const subAttachments = this.repo.listSubmissionAttachments(
        input.schoolId,
        input.organizationId,
        submission.id
      );
      joined.push({
        assignment: { ...assignmentView, attachments: assignmentAttachments },
        submission: { ...submission, attachments: subAttachments },
      });
    }

    const total = joined.length;
    const limit = input.query.limit ?? 50;
    const offset = input.query.offset ?? 0;

    return {
      items: joined.slice(offset, offset + limit),
      total,
      limit,
      offset,
    };
  }
}
