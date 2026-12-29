import type { RequestAuthContext } from '../../common/types/authz-context.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import {
  assertCanAccessCampus,
  assertCanManageAssignments,
  requireSchoolTenantContext,
} from './assignments.policy.ts';
import { AssignmentsRepository } from './assignments.repository.ts';
import type { ExportTermSummaryQueryInput } from './assignments.validation.ts';
import { SCHOOL_TIMEZONE } from './workers/assignment.workers.ts';

const CSV_HEADERS = [
  'Assignment Title',
  'Category',
  'Class/Stream',
  'Subject',
  'Teacher',
  'Submission Mode',
  'Evaluation Mode',
  'Due Date (EAT)',
  'Admission No',
  'Student Name',
  'Status',
  'Submitted At (EAT)',
  'Is Late',
  'Late Waived',
  'Rubric Rating',
  'Score',
  'Max Score',
  'Reviewed At (EAT)',
] as const;

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatEatDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: SCHOOL_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hour = String(Number(pick('hour')) % 24).padStart(2, '0');
  return `${pick('year')}-${pick('month')}-${pick('day')} ${hour}:${pick('minute')} EAT`;
}

export class AssignmentExportService {
  private readonly repo: AssignmentsRepository;

  constructor(private readonly db: DarasaDatabase) {
    this.repo = new AssignmentsRepository(db);
  }

  public *generateTermSummaryCsvChunks(
    ctx: RequestAuthContext,
    query: ExportTermSummaryQueryInput
  ): Generator<string> {
    const scope = requireSchoolTenantContext(ctx);
    assertCanManageAssignments(scope);

    if (query.campusId && scope.roleTier === 'campus_admin') {
      assertCanAccessCampus(scope, query.campusId);
    }

    let assignments = this.repo.listBySchool(scope.schoolId, scope.organizationId, {
      academicTermId: query.academicTermId,
      campusId: query.campusId,
      classSectionId: query.classSectionId,
      subjectId: query.subjectId,
      category: query.category,
      holidayOnly: query.holidayOnly,
    });

    // Exclude draft assignments from term summary exports unless explicitly needed
    assignments = assignments.filter((a) => a.status !== 'draft');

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

    assignments = assignments.filter((a) => {
      if (scope.roleTier === 'school_admin') return true;
      if (scope.roleTier === 'campus_admin') {
        return Boolean(a.campusId && scope.allowedCampusIds?.includes(a.campusId));
      }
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

    yield `${CSV_HEADERS.join(',')}\n`;

    const classesById = new Map(
      this.db.tables.classes
        .filter((c) => c.schoolId === scope.schoolId)
        .map((c) => [c.id, c.name])
    );
    const subjectsById = new Map(
      this.db.tables.subjects
        .filter((s) => s.schoolId === scope.schoolId)
        .map((s) => [s.id, s.name])
    );
    const usersById = new Map(this.db.tables.users.map((u) => [u.id, u.fullName]));
    const studentsById = new Map(
      this.db.tables.students
        .filter((s) => s.schoolId === scope.schoolId)
        .map((s) => [
          s.id,
          {
            admissionNumber: s.admissionNumber,
            fullName: [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' '),
          },
        ])
    );

    const buffer: string[] = [];
    const FLUSH_SIZE = 200;

    for (const assignment of assignments) {
      const subs = this.db.tables.assignmentSubmissions.filter(
        (s) =>
          s.schoolId === scope.schoolId &&
          s.organizationId === scope.organizationId &&
          s.assignmentId === assignment.id
      );
      const className = classesById.get(assignment.classSectionId) ?? '';
      const subjectName = subjectsById.get(assignment.subjectId) ?? '';
      const teacherName =
        usersById.get(assignment.coveredByTeacherId ?? assignment.createdByTeacherId) ?? '';
      const dueEat = formatEatDateTime(assignment.dueAt);

      for (const sub of subs) {
        const student = studentsById.get(sub.studentId);
        const row = [
          assignment.title,
          assignment.category,
          className,
          subjectName,
          teacherName,
          assignment.submissionMode,
          assignment.evaluationMode,
          dueEat,
          student?.admissionNumber ?? '',
          student?.fullName ?? '',
          sub.status,
          formatEatDateTime(sub.submittedAt),
          sub.isLate ? 'true' : 'false',
          sub.lateWaived ? 'true' : 'false',
          sub.rubricRating ?? '',
          sub.score ?? '',
          assignment.maxScore ?? '',
          formatEatDateTime(sub.reviewedAt),
        ]
          .map(escapeCsvCell)
          .join(',');
        buffer.push(row);

        if (buffer.length >= FLUSH_SIZE) {
          yield `${buffer.join('\n')}\n`;
          buffer.length = 0;
        }
      }
    }

    if (buffer.length > 0) {
      yield `${buffer.join('\n')}\n`;
    }
  }

  public buildTermSummaryCsv(
    ctx: RequestAuthContext,
    query: ExportTermSummaryQueryInput
  ): string {
    let output = '';
    for (const chunk of this.generateTermSummaryCsvChunks(ctx, query)) {
      output += chunk;
    }
    return output;
  }
}
