import type { AuthzContext } from '../../common/types/authz-context.ts';
import { ApiError } from '../../core/errors.ts';
import type { DarasaDatabase } from '../../core/db.ts';

export type FinanceRoleCategory =
  | 'school_admin'
  | 'campus_admin'
  | 'bursar'
  | 'parent'
  | 'student'
  | 'denied';

export interface FinanceActor {
  userId: string;
  organizationId: string;
  schoolId: string;
  roleCategory: Exclude<FinanceRoleCategory, 'denied'>;
  roleKey: string;
  isSchoolWide: boolean;
  allowedCampusIds: string[] | null; // null means all campuses in schoolId
}

export function resolveFinanceRoleCategory(ctx: AuthzContext): FinanceRoleCategory {
  const keys = new Set<string>(ctx.roleKeys);

  if (ctx.isPlatformAdmin) return 'school_admin';
  if (keys.has('organization_admin') || keys.has('school_admin')) return 'school_admin';
  if (keys.has('bursar')) return 'bursar';
  if (keys.has('campus_admin')) return 'campus_admin';
  if (keys.has('parent')) return 'parent';
  if (keys.has('student')) return 'student';
  // Strictly deny teacher and any other non-finance role
  return 'denied';
}

function assertNotTeacherOnly(ctx: AuthzContext): void {
  const category = resolveFinanceRoleCategory(ctx);
  if (category === 'denied') {
    throw new ApiError(403, 'FINANCE_FORBIDDEN', 'You do not have permission to access Finance records.');
  }
}

function assertSchoolContext(ctx: AuthzContext): { organizationId: string; schoolId: string } {
  if (!ctx.organizationId || !ctx.schoolId) {
    throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required for Finance operations.');
  }
  return { organizationId: ctx.organizationId, schoolId: ctx.schoolId };
}

export function resolveFinanceActor(
  ctx: AuthzContext,
  allowedCategories: Array<Exclude<FinanceRoleCategory, 'denied'>>
): FinanceActor {
  assertNotTeacherOnly(ctx);
  const category = resolveFinanceRoleCategory(ctx) as Exclude<FinanceRoleCategory, 'denied'>;
  if (!allowedCategories.includes(category)) {
    throw new ApiError(403, 'FINANCE_ROLE_FORBIDDEN', `Role "${category}" is not authorized for this Finance action.`);
  }
  const { organizationId, schoolId } = assertSchoolContext(ctx);
  const isSchoolWide =
    category === 'school_admin' ||
    category === 'bursar' ||
    Boolean(ctx.isPlatformAdmin) ||
    ctx.roleKeys.includes('organization_admin');

  const allowedCampusIds = isSchoolWide
    ? null
    : ctx.authorizedCampusIds && ctx.authorizedCampusIds.length > 0
      ? ctx.authorizedCampusIds
      : ctx.campusId
        ? [ctx.campusId]
        : [];

  return {
    userId: ctx.userId,
    organizationId,
    schoolId,
    roleCategory: category,
    roleKey: ctx.roleKeys.includes('organization_admin')
      ? 'organization_admin'
      : ctx.roleKeys[0] ?? category,
    isSchoolWide,
    allowedCampusIds,
  };
}

export function assertCampusScope(actor: FinanceActor, campusId: string | null | undefined): void {
  if (actor.isSchoolWide || actor.allowedCampusIds === null) return;
  if (!campusId || !actor.allowedCampusIds.includes(campusId)) {
    throw new ApiError(403, 'FINANCE_CAMPUS_FORBIDDEN', 'You do not have access to this campus.');
  }
}

export function canSeeCampus(actor: FinanceActor, campusId: string | null | undefined): boolean {
  if (actor.isSchoolWide || actor.allowedCampusIds === null) return true;
  if (!campusId) return true; // School-wide suspense/channel visible only when allowed below
  return actor.allowedCampusIds.includes(campusId);
}

/**
 * Maker-checker dual control guard:
 * - Only school_admin (or organization_admin / platform_admin) can approve/reject/reverse.
 * - Actor must NEVER be the same user who created/requested the adjustment.
 */
export function assertMakerCheckerApproval(actor: FinanceActor, requestedBy: string): void {
  if (actor.roleCategory !== 'school_admin') {
    throw new ApiError(
      403,
      'APPROVAL_ROLE_FORBIDDEN',
      'Only a School Admin can approve, reject, or reverse financial adjustments.'
    );
  }
  if (actor.userId === requestedBy) {
    throw new ApiError(
      403,
      'SELF_APPROVAL_FORBIDDEN',
      'Maker-checker violation: you cannot approve your own financial request.'
    );
  }
}

/**
 * Verifies active guardian link between the authenticated parent user and studentId inside schoolId.
 */
export function assertParentGuardianLink(
  db: DarasaDatabase,
  actor: FinanceActor,
  studentId: string
): void {
  const guardianIds = db.tables.guardians
    .filter(
      (g) =>
        g.schoolId === actor.schoolId &&
        g.organizationId === actor.organizationId &&
        g.deletedAt === null &&
        g.userId === actor.userId
    )
    .map((g) => g.id);

  if (guardianIds.length === 0) {
    throw new ApiError(403, 'GUARDIAN_LINK_REQUIRED', 'No active guardian profile is linked to your account in this school.');
  }

  const linked = db.tables.studentGuardians.some(
    (sg) =>
      sg.schoolId === actor.schoolId &&
      sg.organizationId === actor.organizationId &&
      sg.deletedAt === null &&
      sg.studentId === studentId &&
      guardianIds.includes(sg.guardianId)
  );
  if (!linked) {
    throw new ApiError(403, 'CHILD_ACCESS_FORBIDDEN', 'You can only view or pay fees for your linked children.');
  }
}

export function resolveStudentIdForUser(
  db: DarasaDatabase,
  actor: FinanceActor
): string {
  const student = db.tables.students.find(
    (s) =>
      s.schoolId === actor.schoolId &&
      s.organizationId === actor.organizationId &&
      s.deletedAt === null &&
      s.userId === actor.userId
  );
  if (!student) {
    throw new ApiError(403, 'STUDENT_PROFILE_NOT_LINKED', 'No student profile is linked to this account.');
  }
  return student.id;
}
