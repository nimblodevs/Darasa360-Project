import type { AuthzContext } from '../../common/types/authz-context.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';

export type AttendanceRoleTier =
  | 'school_admin'
  | 'campus_admin'
  | 'teacher'
  | 'gate_security'
  | 'nurse'
  | 'student'
  | 'parent'
  | 'unauthorized';

export interface AttendanceScopeContext {
  organizationId: string;
  schoolId: string;
  userId: string;
  roleTier: Exclude<AttendanceRoleTier, 'unauthorized'>;
  roleKey: string;
  /** `null` = school-wide access; `string[]` = restricted to those campusIds */
  allowedCampusIds: string[] | null;
}

const SCHOOL_WIDE_ROLES = new Set([
  'platform_admin',
  'organization_admin',
  'school_admin',
  'academic_head',
]);

export function resolveAttendanceRoleTier(ctx: AuthzContext): AttendanceRoleTier {
  if (ctx.isPlatformAdmin) return 'school_admin';
  const roles = new Set((ctx.roleKeys ?? []).map((r) => r.toLowerCase()));
  if ([...SCHOOL_WIDE_ROLES].some((r) => roles.has(r))) return 'school_admin';
  if (roles.has('campus_admin')) return 'campus_admin';
  if (roles.has('teacher')) return 'teacher';
  if (roles.has('gate_security')) return 'gate_security';
  if (roles.has('nurse')) return 'nurse';
  if (roles.has('student')) return 'student';
  if (roles.has('parent')) return 'parent';

  if (ctx.permissions.includes('attendance.settings.manage') || ctx.permissions.includes('attendance.monitor.read')) {
    return ctx.scope === 'CAMPUS' ? 'campus_admin' : 'school_admin';
  }
  if (ctx.permissions.includes('attendance.take')) return 'teacher';
  if (ctx.permissions.includes('attendance.override')) return 'gate_security';
  if (ctx.permissions.includes('attendance.self.read') || ctx.permissions.includes('student.self.read')) {
    return 'student';
  }
  if (ctx.permissions.includes('student.guardian.self.read')) return 'parent';
  return 'unauthorized';
}

export function resolveAttendanceScope(ctx: AuthzContext): AttendanceScopeContext {
  if (!ctx.organizationId || !ctx.schoolId) {
    throw new ApiError(
      400,
      'SCHOOL_CONTEXT_REQUIRED',
      'Select an active school context before accessing Attendance.'
    );
  }
  const roleTier = resolveAttendanceRoleTier(ctx);
  if (roleTier === 'unauthorized') {
    throw new ApiError(
      403,
      'FORBIDDEN_ATTENDANCE_ROLE',
      'You do not have permission to access the Attendance module in this school.'
    );
  }

  const isSchoolWide =
    roleTier === 'school_admin' ||
    Boolean(ctx.isPlatformAdmin) ||
    ctx.roleKeys.includes('organization_admin');

  let allowedCampusIds: string[] | null = null;
  if (!isSchoolWide) {
    if (ctx.authorizedCampusIds && ctx.authorizedCampusIds.length > 0) {
      allowedCampusIds = ctx.authorizedCampusIds.slice();
    } else if (ctx.campusId) {
      allowedCampusIds = [ctx.campusId];
    } else if (roleTier === 'campus_admin' || roleTier === 'gate_security' || roleTier === 'nurse') {
      allowedCampusIds = [];
    }
  }

  return {
    organizationId: ctx.organizationId,
    schoolId: ctx.schoolId,
    userId: ctx.userId,
    roleTier,
    roleKey: ctx.roleKeys[0] ?? roleTier,
    allowedCampusIds,
  };
}

export function assertCanAccessCampusForAttendance(
  scope: AttendanceScopeContext,
  campusId: string | null | undefined
): void {
  if (scope.allowedCampusIds === null) return;
  if (!campusId || !scope.allowedCampusIds.includes(campusId)) {
    throw new ApiError(
      403,
      'FORBIDDEN_CAMPUS_SCOPE',
      'You do not have attendance access to this campus.'
    );
  }
}

export function assertCanManageAttendanceSettings(scope: AttendanceScopeContext): void {
  if (scope.roleTier !== 'school_admin') {
    throw new ApiError(
      403,
      'FORBIDDEN_PERMISSION',
      'Only school administrators can update school attendance rules.'
    );
  }
}

export function assertCanManageCalendarExceptions(
  scope: AttendanceScopeContext,
  campusId: string | null
): void {
  if (scope.roleTier === 'school_admin') return;
  if (scope.roleTier === 'campus_admin') {
    if (!campusId) {
      throw new ApiError(
        403,
        'FORBIDDEN_CAMPUS_SCOPE',
        'Campus Administrators must specify an assigned campusId for calendar exceptions.'
      );
    }
    assertCanAccessCampusForAttendance(scope, campusId);
    return;
  }
  throw new ApiError(
    403,
    'FORBIDDEN_PERMISSION',
    'Only administrators can create or remove non-school calendar exceptions.'
  );
}

export function assertTeacherCanAccessClass(
  db: DarasaDatabase,
  scope: AttendanceScopeContext,
  classSectionId: string,
  classCampusId: string,
  subjectId: string | null
): void {
  if (scope.roleTier === 'school_admin') return;
  if (scope.roleTier === 'campus_admin') {
    assertCanAccessCampusForAttendance(scope, classCampusId);
    return;
  }
  if (scope.roleTier !== 'teacher') {
    throw new ApiError(
      403,
      'FORBIDDEN_PERMISSION',
      'Only assigned teachers or administrators can open and submit class attendance registers.'
    );
  }

  const staffProfile = db.tables.staffProfiles.find(
    (s) => s.schoolId === scope.schoolId && s.userId === scope.userId && s.deletedAt === null
  );
  if (!staffProfile) {
    throw new ApiError(
      403,
      'FORBIDDEN_TEACHER_ASSIGNMENT',
      'Teacher staff profile not found in this school.'
    );
  }

  const assignments = db.tables.teacherAssignments.filter(
    (ta) =>
      ta.schoolId === scope.schoolId &&
      ta.staffId === staffProfile.id &&
      ta.classId === classSectionId &&
      ta.deletedAt === null
  );

  if (assignments.length === 0) {
    throw new ApiError(
      403,
      'FORBIDDEN_TEACHER_ASSIGNMENT',
      'Teachers can only open or submit attendance registers for their assigned classes.'
    );
  }

  if (subjectId) {
    const hasSubjectOrClassTeacher = assignments.some(
      (ta) => ta.roleType === 'CLASS_TEACHER' || ta.subjectId === subjectId
    );
    if (!hasSubjectOrClassTeacher) {
      throw new ApiError(
        403,
        'FORBIDDEN_TEACHER_ASSIGNMENT',
        'Teacher is not assigned to this subject in the selected class.'
      );
    }
  }
}

export function assertCanPerformGateOperation(
  scope: AttendanceScopeContext,
  studentCampusId: string
): void {
  if (scope.roleTier === 'school_admin') return;
  if (
    scope.roleTier === 'campus_admin' ||
    scope.roleTier === 'gate_security' ||
    scope.roleTier === 'nurse'
  ) {
    assertCanAccessCampusForAttendance(scope, studentCampusId);
    return;
  }
  throw new ApiError(
    403,
    'FORBIDDEN_PERMISSION',
    'Only administrators, gate security officers, or the school nurse can record gate check-ins.'
  );
}

export function assertCanViewMonitorOrAnalytics(scope: AttendanceScopeContext): void {
  if (scope.roleTier !== 'school_admin' && scope.roleTier !== 'campus_admin') {
    throw new ApiError(
      403,
      'FORBIDDEN_PERMISSION',
      'Attendance monitoring and analytics are restricted to administrators.'
    );
  }
}

export function assertCanReadOwnAttendance(scope: AttendanceScopeContext): void {
  if (scope.roleTier !== 'student' && scope.roleTier !== 'school_admin') {
    throw new ApiError(
      403,
      'FORBIDDEN_PERMISSION',
      'This endpoint is restricted to student accounts.'
    );
  }
}
