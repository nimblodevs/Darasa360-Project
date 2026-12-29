import type { RequestAuthContext } from '../../common/types/authz-context.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import {
  assertCanAccessCampus,
  assertCanManageAssignments,
  assertCanViewClassWorkload,
  requireSchoolTenantContext,
} from './assignments.policy.ts';
import { AssignmentsRepository } from './assignments.repository.ts';
import { AssignmentsAnalyticsRepository } from './analytics.repository.ts';
import type {
  AnalyticsOverviewResult,
  ClassWorkloadEntry,
  WorkloadCheckResult,
} from './assignments.types.ts';
import type {
  AnalyticsOverviewQueryInput,
  ClassWorkloadQueryInput,
  WorkloadCheckQueryInput,
} from './assignments.validation.ts';
import type { AssignmentSettingsService } from './settings.service.ts';
import { SCHOOL_TIMEZONE, toEatDateString } from './workers/assignment.workers.ts';

function roundPct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 10000) / 100;
}

export class AssignmentsAnalyticsService {
  private readonly analyticsRepo: AssignmentsAnalyticsRepository;
  private readonly assignmentsRepo: AssignmentsRepository;

  constructor(
    private readonly db: DarasaDatabase,
    private readonly settingsService: AssignmentSettingsService
  ) {
    this.analyticsRepo = new AssignmentsAnalyticsRepository(db);
    this.assignmentsRepo = new AssignmentsRepository(db);
  }

  public computeWorkloadForDate(input: {
    schoolId: string;
    organizationId: string;
    classSectionId: string;
    dueDate: string; // YYYY-MM-DD (EAT) or ISO string
    excludeAssignmentId?: string;
  }): WorkloadCheckResult {
    const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)
      ? input.dueDate
      : toEatDateString(input.dueDate);
    const settings = this.settingsService.getOrDefault(input.schoolId, input.organizationId);
    const existing = this.analyticsRepo.listAssignmentsDueOnDate({
      schoolId: input.schoolId,
      organizationId: input.organizationId,
      classSectionId: input.classSectionId,
      dueDate,
      excludeAssignmentId: input.excludeAssignmentId,
    });

    return {
      classSectionId: input.classSectionId,
      dueDate,
      timezone: SCHOOL_TIMEZONE,
      currentCount: existing.length,
      maxDaily: settings.maxDailyAssignmentsPerClass,
      isOverloaded: existing.length >= settings.maxDailyAssignmentsPerClass,
      existingSubjects: existing.map((a) => ({
        subjectId: a.subjectId,
        subjectName: this.analyticsRepo.getSubjectName(input.schoolId, a.subjectId),
        title: a.title,
      })),
    };
  }

  public checkWorkload(
    ctx: RequestAuthContext,
    query: WorkloadCheckQueryInput
  ): WorkloadCheckResult {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);
    return this.computeWorkloadForDate({
      schoolId: scope.schoolId,
      organizationId: scope.organizationId,
      classSectionId: query.classSectionId,
      dueDate: query.dueDate,
      excludeAssignmentId: query.excludeAssignmentId,
    });
  }

  public getOverview(
    ctx: RequestAuthContext,
    query: AnalyticsOverviewQueryInput
  ): AnalyticsOverviewResult {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);

    if (query.campusId && scope.roleTier === 'campus_admin') {
      assertCanAccessCampus(scope, query.campusId);
    }

    let assignments = this.analyticsRepo.listScopedAssignments({
      schoolId: scope.schoolId,
      organizationId: scope.organizationId,
      campusId: query.campusId,
      allowedCampusIds: scope.roleTier === 'campus_admin' ? scope.allowedCampusIds : null,
      academicTermId: query.academicTermId,
      category: query.category,
      includeStatuses: ['published', 'closed'],
    });

    if (scope.roleTier === 'teacher') {
      const teacherPairs = this.assignmentsRepo.getTeacherAssignedPairsForSchool({
        schoolId: scope.schoolId,
        organizationId: scope.organizationId,
        userId: scope.userId,
      });
      const termsById = new Map(
        this.db.tables.terms
          .filter((t) => t.schoolId === scope.schoolId && t.organizationId === scope.organizationId)
          .map((t) => [t.id, t])
      );
      assignments = assignments.filter((a) => {
        if (a.createdByTeacherId === scope.userId || a.coveredByTeacherId === scope.userId) {
          return true;
        }
        const term = termsById.get(a.academicTermId);
        if (!term) return false;
        return (
          teacherPairs.has(`${term.academicYearId}|${a.classSectionId}|*`) ||
          teacherPairs.has(`${term.academicYearId}|${a.classSectionId}|${a.subjectId}`)
        );
      });
    }

    const assignmentIds = new Set(assignments.map((a) => a.id));
    const assignmentsById = new Map(assignments.map((a) => [a.id, a]));
    const submissions = this.analyticsRepo.listSubmissionsForAssignments(
      scope.schoolId,
      scope.organizationId,
      assignmentIds
    );

    const nowMs = Date.now();
    let completedOrSubmitted = 0;
    let overdueCount = 0;
    let pendingReviews = 0;
    let holidayExpected = 0;
    let holidayDone = 0;

    for (const s of submissions) {
      const parent = assignmentsById.get(s.assignmentId);
      const isDone = s.status === 'submitted' || s.status === 'completed' || s.status === 'reviewed';
      if (isDone) completedOrSubmitted += 1;
      if (s.status === 'submitted') pendingReviews += 1;
      if (parent && s.status === 'pending' && Date.parse(parent.dueAt) < nowMs) {
        overdueCount += 1;
      }
      if (parent?.category === 'holiday_work') {
        holidayExpected += 1;
        if (isDone) holidayDone += 1;
      }
    }

    const holidayWorkCount = assignments.filter((a) => a.category === 'holiday_work').length;

    return {
      totalPublishedAssignments: assignments.length,
      totalExpectedSubmissions: submissions.length,
      overallCompletionRate: roundPct(completedOrSubmitted, submissions.length),
      overdueRate: roundPct(overdueCount, submissions.length),
      pendingTeacherReviewsCount: pendingReviews,
      holidayWorkCompletionRate: roundPct(holidayDone, holidayExpected),
      holidayWorkCount,
    };
  }

  public getClassWorkload(
    ctx: RequestAuthContext,
    query: ClassWorkloadQueryInput
  ): { maxDaily: number; timezone: string; classes: ClassWorkloadEntry[] } {
    const scope = requireSchoolTenantContext(ctx);
    assertCanViewClassWorkload(scope);

    if (query.campusId && scope.roleTier === 'campus_admin') {
      assertCanAccessCampus(scope, query.campusId);
    }

    const settings = this.settingsService.getOrDefault(scope.schoolId, scope.organizationId);
    const assignments = this.analyticsRepo.listScopedAssignments({
      schoolId: scope.schoolId,
      organizationId: scope.organizationId,
      campusId: query.campusId,
      allowedCampusIds: scope.roleTier === 'campus_admin' ? scope.allowedCampusIds : null,
      academicTermId: query.academicTermId,
      includeStatuses: ['published', 'draft'],
    });

    // Optional 7-day window filter starting from weekStart
    const filtered = query.weekStart
      ? (() => {
          const startMs = Date.parse(`${query.weekStart}T00:00:00+03:00`);
          const endMs = startMs + 7 * 24 * 60 * 60 * 1000;
          return assignments.filter((a) => {
            const ms = Date.parse(a.dueAt);
            return ms >= startMs && ms < endMs;
          });
        })()
      : assignments;

    const byClass = new Map<string, typeof filtered>();
    for (const a of filtered) {
      const list = byClass.get(a.classSectionId) ?? [];
      list.push(a);
      byClass.set(a.classSectionId, list);
    }

    const classes: ClassWorkloadEntry[] = [];
    for (const [classSectionId, classAssignments] of byClass.entries()) {
      const cls = this.db.tables.classes.find(
        (c) => c.id === classSectionId && c.schoolId === scope.schoolId
      );
      const campusId = cls?.campusId ?? classAssignments[0]?.campusId ?? null;
      const campus = campusId
        ? this.db.tables.campuses.find((c) => c.id === campusId && c.schoolId === scope.schoolId)
        : null;

      const dailyBreakdown: Record<string, number> = {};
      for (const a of classAssignments) {
        const day = toEatDateString(a.dueAt);
        dailyBreakdown[day] = (dailyBreakdown[day] ?? 0) + 1;
      }

      const dayEntries = Object.entries(dailyBreakdown);
      const peakDailyCount = dayEntries.reduce((max, [, count]) => Math.max(max, count), 0);
      const overloadedDays = dayEntries
        .filter(([, count]) => count > settings.maxDailyAssignmentsPerClass)
        .map(([day]) => day)
        .sort();

      const ids = new Set(classAssignments.map((a) => a.id));
      const subs = this.analyticsRepo.listSubmissionsForAssignments(
        scope.schoolId,
        scope.organizationId,
        ids
      );
      const done = subs.filter(
        (s) => s.status === 'submitted' || s.status === 'completed' || s.status === 'reviewed'
      ).length;

      classes.push({
        classSectionId,
        classSectionName: cls?.name ?? 'Unknown Class',
        campusId,
        campusName: campus?.name ?? null,
        totalAssignments: classAssignments.length,
        dailyBreakdown,
        peakDailyCount,
        overloadedDays,
        completionRate: roundPct(done, subs.length),
      });
    }

    classes.sort((a, b) => b.peakDailyCount - a.peakDailyCount || a.classSectionName.localeCompare(b.classSectionName));

    return {
      maxDaily: settings.maxDailyAssignmentsPerClass,
      timezone: SCHOOL_TIMEZONE,
      classes,
    };
  }
}
