import type { RequestAuthContext } from '../../common/types/authz-context.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { AssignmentRecord } from './assignments.types.ts';

export type AssignmentRoleTier =
  | 'school_admin'
  | 'campus_admin'
  | 'teacher'
  | 'student'
  | 'parent'
  | 'unauthorized';

export interface AssignmentScopeContext {
  organizationId: string;
  schoolId: string;
  roleTier: Exclude<AssignmentRoleTier, 'unauthorized'>;
  userId: string;
  /** `null` means school-wide access across all campuses in `schoolId`. */
  allowedCampusIds: string[] | null;
}

const SCHOOL_WIDE_ADMIN_ROLES = new Set([
  'platform_admin',
  'organization_admin',
  'school_admin',
  'academic_head',
]);

export function resolveAssignmentRoleTier(ctx: RequestAuthContext): AssignmentRoleTier {
  if (ctx.isPlatformAdmin) return 'school_admin';
  const roles = new Set((ctx.roleKeys ?? []).map((r) => r.toLowerCase()));

  if ([...SCHOOL_WIDE_ADMIN_ROLES].some((r) => roles.has(r))) return 'school_admin';
  if (roles.has('campus_admin')) return 'campus_admin';
  if (roles.has('teacher')) return 'teacher';
  if (roles.has('student')) return 'student';
  if (roles.has('parent')) return 'parent';

  // Fallback for custom roles that explicitly carry coursework management permission
  if (ctx.permissions.includes('academic.manage')) {
    return ctx.scope === 'CAMPUS' ? 'campus_admin' : 'school_admin';
  }
  if (ctx.permissions.includes('academic.coursework.manage')) {
    return 'teacher';
  }
  if (ctx.permissions.includes('student.self.read')) {
    return 'student';
  }
  if (ctx.permissions.includes('student.guardian.self.read')) {
    return 'parent';
  }

  return 'unauthorized';
}

export function requireSchoolTenantContext(ctx: RequestAuthContext): {
  organizationId: string;
  schoolId: string;
  roleTier: Exclude<AssignmentRoleTier, 'unauthorized'>;
  userId: string;
  allowedCampusIds: string[] | null;
} {
  if (!ctx.organizationId || !ctx.schoolId) {
    throw new ApiError(
      400,
      'SCHOOL_CONTEXT_REQUIRED',
      'Select an active school context (x-darasa-context header) before accessing assignments.'
    );
  }
  const roleTier = resolveAssignmentRoleTier(ctx);
  if (roleTier === 'unauthorized') {
    throw new ApiError(
      403,
      'FORBIDDEN_PERMISSION',
      'You do not have permission to access assignments in this school.'
    );
  }

  let allowedCampusIds: string[] | null = null;
  if (roleTier === 'campus_admin') {
    if (ctx.campusId) {
      allowedCampusIds = [ctx.campusId];
    } else {
      allowedCampusIds = Array.isArray(ctx.authorizedCampusIds)
        ? ctx.authorizedCampusIds.slice()
        : [];
    }
  } else if (roleTier === 'teacher' && ctx.campusId) {
    allowedCampusIds = [ctx.campusId];
  }

  return {
    organizationId: ctx.organizationId,
    schoolId: ctx.schoolId,
    roleTier,
    userId: ctx.userId,
    allowedCampusIds,
  };
}

export function assertCanManageAssignments(scope: AssignmentScopeContext): void {
  if (
    scope.roleTier !== 'school_admin' &&
    scope.roleTier !== 'campus_admin' &&
    scope.roleTier !== 'teacher'
  ) {
    throw new ApiError(
      403,
      'FORBIDDEN_PERMISSION',
      'Only school administrators, campus administrators, or teachers can manage assignments.'
    );
  }
}

export function assertCanAccessCampus(
  scope: AssignmentScopeContext,
  campusId: string | null
): void {
  if (scope.roleTier === 'school_admin') return;
  if (scope.roleTier === 'campus_admin') {
    if (!campusId || !scope.allowedCampusIds || !scope.allowedCampusIds.includes(campusId)) {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'You do not have access to assignments for this campus.'
      );
    }
  }
}

export function assertCanWriteAssignmentPair(input: {
  scope: AssignmentScopeContext;
  classCampusId: string;
  isTeacherAssigned: boolean;
  isCoveringTeacher?: boolean;
}): void {
  assertCanManageAssignments(input.scope);

  if (input.scope.roleTier === 'school_admin') {
    return;
  }

  if (input.scope.roleTier === 'campus_admin') {
    assertCanAccessCampus(input.scope, input.classCampusId);
    return;
  }

  // teacher: must hold an active allocation for (classSectionId, subjectId) OR be the covering teacher
  if (!input.isTeacherAssigned && !input.isCoveringTeacher) {
    throw new ApiError(
      403,
      'FORBIDDEN_TEACHER_ASSIGNMENT',
      'Teachers can only create or modify assignments for classes and subjects assigned to them in the active term.'
    );
  }
}

export function assertCanReadAssignment(input: {
  scope: AssignmentScopeContext;
  assignment: AssignmentRecord;
  isTeacherAssigned: boolean;
}): void {
  // Always enforce tenant boundary first
  if (
    input.assignment.schoolId !== input.scope.schoolId ||
    input.assignment.organizationId !== input.scope.organizationId
  ) {
    throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Assignment not found.');
  }

  if (input.scope.roleTier === 'school_admin') {
    return;
  }

  if (input.scope.roleTier === 'campus_admin') {
    assertCanAccessCampus(input.scope, input.assignment.campusId);
    return;
  }

  if (input.scope.roleTier === 'teacher') {
    if (
      input.assignment.createdByTeacherId === input.scope.userId ||
      input.assignment.coveredByTeacherId === input.scope.userId ||
      input.isTeacherAssigned
    ) {
      return;
    }
    throw new ApiError(
      403,
      'FORBIDDEN_SCOPE',
      'You can only view assignments you created, cover, or for classes and subjects assigned to you.'
    );
  }

  throw new ApiError(
    403,
    'FORBIDDEN_PERMISSION',
    'Use the student or parent assignment endpoints to view published coursework.'
  );
}

export function assertCanUpdateSettings(scope: AssignmentScopeContext): void {
  if (scope.roleTier !== 'school_admin') {
    throw new ApiError(
      403,
      'FORBIDDEN_PERMISSION',
      'Only school administrators can update assignment module settings.'
    );
  }
}

export function assertCanReassignAssignment(
  scope: AssignmentScopeContext,
  campusId: string | null
): void {
  if (scope.roleTier === 'school_admin') return;
  if (scope.roleTier === 'campus_admin') {
    assertCanAccessCampus(scope, campusId);
    return;
  }
  throw new ApiError(
    403,
    'FORBIDDEN_PERMISSION',
    'Only school administrators or campus administrators can reassign assignments.'
  );
}

export function assertCanViewClassWorkload(scope: AssignmentScopeContext): void {
  if (scope.roleTier !== 'school_admin' && scope.roleTier !== 'campus_admin') {
    throw new ApiError(
      403,
      'FORBIDDEN_PERMISSION',
      'Only school administrators or campus administrators can view class workload analytics.'
    );
  }
}

export function assertCanStudentRead(scope: AssignmentScopeContext): void {
  if (scope.roleTier !== 'student' && scope.roleTier !== 'school_admin') {
    throw new ApiError(
      403,
      'FORBIDDEN_PERMISSION',
      'This endpoint is restricted to student accounts.'
    );
  }
}

export function assertCanParentRead(scope: AssignmentScopeContext): void {
  if (scope.roleTier !== 'parent' && scope.roleTier !== 'school_admin') {
    throw new ApiError(
      403,
      'FORBIDDEN_PERMISSION',
      'This endpoint is restricted to linked parent/guardian accounts.'
    );
  }
}

export function hasActiveAssignmentGuardianLink(
  db: DarasaDatabase,
  userId: string,
  organizationId: string,
  schoolId: string
): boolean {
  if (
    db.tables.parentStudentLinks.some(
      (l) => l.schoolId === schoolId && l.parentUserId === userId && l.status === 'active'
    )
  ) {
    return true;
  }
  const guardianIds = db.tables.guardians
    .filter(
      (g) =>
        g.schoolId === schoolId &&
        g.organizationId === organizationId &&
        g.deletedAt === null &&
        g.userId === userId
    )
    .map((g) => g.id);
  if (guardianIds.length === 0) return false;
  return db.tables.studentGuardians.some(
    (sg) =>
      sg.schoolId === schoolId &&
      sg.organizationId === organizationId &&
      sg.deletedAt === null &&
      guardianIds.includes(sg.guardianId)
  );
}

/**
 * Resolves scope for parent/guardian assignment & CBC portfolio endpoints.
 * Permits parent role, student.guardian.self.read permission, school_admin, OR
 * staff/campus_admin users who hold an active guardian link inside the active school.
 * Child-level ownership is always enforced downstream for non-school_admin callers.
 */
export function resolveParentAssignmentScope(
  ctx: RequestAuthContext,
  db: DarasaDatabase
): { scope: AssignmentScopeContext; enforceChildLink: boolean } {
  if (!ctx.organizationId || !ctx.schoolId) {
    throw new ApiError(
      400,
      'SCHOOL_CONTEXT_REQUIRED',
      'Select an active school context (x-darasa-context header) before accessing assignments.'
    );
  }
  const roleTier = resolveAssignmentRoleTier(ctx);
  const isLinkedGuardian = hasActiveAssignmentGuardianLink(
    db,
    ctx.userId,
    ctx.organizationId,
    ctx.schoolId
  );

  if (roleTier === 'school_admin') {
    return {
      scope: {
        organizationId: ctx.organizationId,
        schoolId: ctx.schoolId,
        roleTier: 'school_admin',
        userId: ctx.userId,
        allowedCampusIds: null,
      },
      enforceChildLink: isLinkedGuardian,
    };
  }

  const isParentRole = roleTier === 'parent' || ctx.roleKeys.includes('parent');
  const hasGuardianSelfRead = ctx.permissions.includes('student.guardian.self.read');
  if (!isParentRole && !hasGuardianSelfRead && !isLinkedGuardian) {
    throw new ApiError(
      403,
      'FORBIDDEN_PERMISSION',
      'This endpoint is restricted to linked parent/guardian accounts.'
    );
  }

  return {
    scope: {
      organizationId: ctx.organizationId,
      schoolId: ctx.schoolId,
      roleTier: 'parent',
      userId: ctx.userId,
      allowedCampusIds: [],
    },
    enforceChildLink: true,
  };
}

