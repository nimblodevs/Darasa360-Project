import type { RequestAuthContext } from '../types/authz-context.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';

export const NON_PREVIEW_ADMIN_ROLES = new Set([
  'platform_admin',
  'organization_admin',
  'org_admin',
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface RolePreviewCandidate {
  staffId: string;
  userId: string;
  staffNumber: string;
  fullName: string;
  email: string;
  designation: string;
  department: string | null;
  campusId: string;
  campusName: string;
  staffEmployerType: 'BOM' | 'TSC_SECONDED';
}

export interface EffectiveStaffSubject {
  userId: string;
  staffId: string | null;
  isPreview: boolean;
}

/**
 * Returns true ONLY when a verified Platform Administrator has switched into
 * a non-admin role via the role switcher (excludes Platform Admin & Org Admin).
 */
export function canPreviewStaffRole(ctx: RequestAuthContext): boolean {
  if (!ctx.isPlatformAdminAccount || !ctx.isDevRoleOverride) return false;
  const roleKey = (ctx.roleKeys[0] ?? '').trim().toLowerCase();
  return Boolean(roleKey) && !NON_PREVIEW_ADMIN_ROLES.has(roleKey);
}

/**
 * Resolves the target staff member for self-service read endpoints.
 * Non-privileged callers attempting to supply viewAsStaffId are rejected with 403.
 */
export function resolveEffectiveStaffSubject(
  db: DarasaDatabase,
  ctx: RequestAuthContext,
  rawViewAsStaffId: string | null | undefined
): EffectiveStaffSubject {
  const trimmed = typeof rawViewAsStaffId === 'string' ? rawViewAsStaffId.trim() : '';
  if (!trimmed) {
    return { userId: ctx.userId, staffId: null, isPreview: false };
  }

  if (!canPreviewStaffRole(ctx)) {
    throw new ApiError(
      403,
      'FORBIDDEN_PREVIEW',
      'Only privileged administrators previewing a non-admin role can select another staff member.'
    );
  }

  if (!UUID_RE.test(trimmed)) {
    throw new ApiError(400, 'INVALID_STAFF_ID', 'Invalid staff identifier.');
  }

  if (!ctx.schoolId || !ctx.organizationId) {
    throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
  }

  const staff = db.tables.staffProfiles.find(
    (s) =>
      s.id === trimmed &&
      s.schoolId === ctx.schoolId &&
      s.organizationId === ctx.organizationId &&
      s.deletedAt === null
  );

  if (!staff || !staff.userId) {
    throw new ApiError(404, 'STAFF_NOT_FOUND', 'Selected staff profile was not found in this school.');
  }

  return { userId: staff.userId, staffId: staff.id, isPreview: true };
}

/**
 * Guards self-service mutation endpoints so role-preview sessions stay read-only.
 */
export function assertNotStaffPreviewMutation(
  ctx: RequestAuthContext,
  rawViewAsStaffId: string | null | undefined
): void {
  const hasPreviewParam = typeof rawViewAsStaffId === 'string' && rawViewAsStaffId.trim().length > 0;
  if (hasPreviewParam && canPreviewStaffRole(ctx)) {
    throw new ApiError(
      403,
      'PREVIEW_READ_ONLY',
      'Preview mode is read-only. Requests cannot be submitted on behalf of another staff member.'
    );
  }
  if (hasPreviewParam) {
    throw new ApiError(
      403,
      'FORBIDDEN_PREVIEW',
      'You cannot submit requests on behalf of another staff member.'
    );
  }
}

/**
 * Lists active linked staff members in the active school holding the currently switched role.
 * Strictly returns empty/disabled for real non-admin users or Platform/Org Admin modes.
 */
export function listRolePreviewCandidates(
  db: DarasaDatabase,
  ctx: RequestAuthContext
): {
  enabled: boolean;
  roleKey: string | null;
  roleName: string | null;
  candidates: RolePreviewCandidate[];
} {
  if (!canPreviewStaffRole(ctx) || !ctx.schoolId || !ctx.organizationId) {
    return { enabled: false, roleKey: null, roleName: null, candidates: [] };
  }

  const roleKey = (ctx.roleKeys[0] ?? '').trim().toLowerCase();
  const role = db.tables.roles.find(
    (r) =>
      r.key.toLowerCase() === roleKey &&
      (r.isSystem || r.organizationId === ctx.organizationId)
  );

  if (!role) {
    return { enabled: true, roleKey, roleName: roleKey, candidates: [] };
  }

  // Collect userIds holding this role in the active school (school + campus memberships)
  const matchingUserIds = new Set<string>();
  const schoolMemberships = db.tables.schoolMemberships.filter(
    (sm) =>
      sm.schoolId === ctx.schoolId &&
      sm.organizationId === ctx.organizationId &&
      sm.status === 'ACTIVE'
  );
  const membershipIdsForRole = new Set(
    db.tables.membershipRoles
      .filter((mr) => mr.roleId === role.id)
      .map((mr) => mr.schoolMembershipId)
  );
  for (const sm of schoolMemberships) {
    if (membershipIdsForRole.has(sm.id)) {
      matchingUserIds.add(sm.userId);
    }
  }

  const campusMap = new Map(
    db.tables.campuses
      .filter((c) => c.schoolId === ctx.schoolId && c.deletedAt === null)
      .map((c) => [c.id, c.name])
  );

  const seenUserIds = new Set<string>();
  const candidates: RolePreviewCandidate[] = [];

  for (const staff of db.tables.staffProfiles) {
    if (
      staff.schoolId !== ctx.schoolId ||
      staff.organizationId !== ctx.organizationId ||
      staff.deletedAt !== null ||
      staff.status === 'INACTIVE' ||
      !staff.userId ||
      !matchingUserIds.has(staff.userId)
    ) {
      continue;
    }
    if (seenUserIds.has(staff.userId)) continue;
    seenUserIds.add(staff.userId);

    candidates.push({
      staffId: staff.id,
      userId: staff.userId,
      staffNumber: staff.staffNumber,
      fullName: staff.fullName,
      email: staff.email,
      designation: staff.designation,
      department: staff.department ?? null,
      campusId: staff.campusId,
      campusName: campusMap.get(staff.campusId) ?? 'Main Campus',
      staffEmployerType: staff.staffEmployerType ?? 'BOM',
    });
  }

  // Prioritize active campus first, then sort alphabetically by name
  candidates.sort((a, b) => {
    const aSameCampus = ctx.campusId && a.campusId === ctx.campusId ? 0 : 1;
    const bSameCampus = ctx.campusId && b.campusId === ctx.campusId ? 0 : 1;
    if (aSameCampus !== bSameCampus) return aSameCampus - bSameCampus;
    return a.fullName.localeCompare(b.fullName);
  });

  return {
    enabled: true,
    roleKey: role.key,
    roleName: role.name,
    candidates,
  };
}
