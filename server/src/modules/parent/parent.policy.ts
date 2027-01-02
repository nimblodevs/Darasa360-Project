import type { AuthzContext } from '../../common/types/authz-context.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type {
  GuardianLinkCheckOptions,
  ParentStudentLinkRecord,
} from './parent.types.ts';

export type ParentPortalActorTier =
  | 'school_admin'
  | 'campus_admin'
  | 'teacher'
  | 'nurse'
  | 'gate_security'
  | 'parent'
  | 'unauthorized';

export interface ParentModuleScope {
  organizationId: string;
  schoolId: string;
  userId: string;
  roleTier: Exclude<ParentPortalActorTier, 'unauthorized'>;
  roleKey: string;
  allowedCampusIds: string[] | null; // null = school-wide
}

export function requireSchoolContext(ctx: AuthzContext): {
  organizationId: string;
  schoolId: string;
} {
  if (!ctx.organizationId || !ctx.schoolId) {
    throw new ApiError(
      400,
      'SCHOOL_CONTEXT_REQUIRED',
      'Select an active school context before accessing the Parent Portal.'
    );
  }
  return { organizationId: ctx.organizationId, schoolId: ctx.schoolId };
}

export function resolveParentModuleTier(ctx: AuthzContext): ParentPortalActorTier {
  if (ctx.isPlatformAdmin) return 'school_admin';
  const roles = new Set((ctx.roleKeys ?? []).map((r) => r.toLowerCase()));
  if (roles.has('organization_admin') || roles.has('school_admin')) return 'school_admin';
  if (roles.has('campus_admin')) return 'campus_admin';
  if (roles.has('gate_security')) return 'gate_security';
  if (roles.has('nurse')) return 'nurse';
  if (roles.has('teacher')) return 'teacher';
  if (roles.has('parent')) return 'parent';
  if (ctx.permissions.includes('parent.link.manage') || ctx.permissions.includes('parent.announcement.manage')) {
    return ctx.scope === 'CAMPUS' ? 'campus_admin' : 'school_admin';
  }
  if (ctx.permissions.includes('parent.pickup.verify')) return 'gate_security';
  if (ctx.permissions.includes('parent.leave.review')) return 'teacher';
  if (
    ctx.permissions.includes('parent.self.portal') ||
    ctx.permissions.includes('student.guardian.self.read')
  ) {
    return 'parent';
  }
  return 'unauthorized';
}

export function resolveStaffScope(
  ctx: AuthzContext,
  allowed: Array<Exclude<ParentPortalActorTier, 'parent' | 'unauthorized'>>
): ParentModuleScope {
  const { organizationId, schoolId } = requireSchoolContext(ctx);
  const tier = resolveParentModuleTier(ctx);
  if (tier === 'unauthorized' || tier === 'parent' || !allowed.includes(tier)) {
    throw new ApiError(
      403,
      'FORBIDDEN_PARENT_ADMIN_ROLE',
      'You do not have permission to perform this parent management or campus operation.'
    );
  }
  const isSchoolWide =
    tier === 'school_admin' ||
    Boolean(ctx.isPlatformAdmin) ||
    ctx.roleKeys.includes('organization_admin');
  const allowedCampusIds = isSchoolWide
    ? null
    : ctx.authorizedCampusIds && ctx.authorizedCampusIds.length > 0
      ? ctx.authorizedCampusIds.slice()
      : ctx.campusId
        ? [ctx.campusId]
        : [];
  return {
    organizationId,
    schoolId,
    userId: ctx.userId,
    roleTier: tier,
    roleKey: ctx.roleKeys[0] ?? tier,
    allowedCampusIds,
  };
}

export function assertCampusAccess(
  scope: ParentModuleScope,
  campusId: string | null | undefined
): void {
  if (scope.allowedCampusIds === null) return;
  if (!campusId || !scope.allowedCampusIds.includes(campusId)) {
    throw new ApiError(
      403,
      'FORBIDDEN_CAMPUS_SCOPE',
      'You are not assigned to this student’s campus.'
    );
  }
}

export function resolveParentActor(ctx: AuthzContext, db: DarasaDatabase): ParentModuleScope {
  const { organizationId, schoolId } = requireSchoolContext(ctx);
  const isParentRole = ctx.roleKeys.some((r) => r.toLowerCase() === 'parent');
  const hasPortalPerm =
    ctx.permissions.includes('parent.self.portal') ||
    ctx.permissions.includes('student.guardian.self.read');
  const hasLink =
    db.tables.parentStudentLinks.some(
      (l) => l.schoolId === schoolId && l.parentUserId === ctx.userId && l.status === 'active'
    ) ||
    db.tables.guardians.some(
      (g) => g.schoolId === schoolId && g.deletedAt === null && g.userId === ctx.userId
    );

  if (!isParentRole && !hasPortalPerm && !hasLink) {
    throw new ApiError(
      403,
      'FORBIDDEN_PARENT_PORTAL',
      'You do not have a parent/guardian account in this school.'
    );
  }

  return {
    organizationId,
    schoolId,
    userId: ctx.userId,
    roleTier: 'parent',
    roleKey: isParentRole ? 'parent' : ctx.roleKeys[0] ?? 'parent',
    allowedCampusIds: null,
  };
}

/**
 * Reusable Guardian-Link Authorization Helper (Phase 1+):
 * Verifies an active `parent_student_links` record in `schoolId` for `(parentUserId, studentId)`
 * and enforces granular flags (`canViewAcademics`, `canViewFinance`, `isAuthorizedPickup`, `isPrimaryContact`).
 * Also falls back cleanly to legacy `guardians` + `student_guardians` rows only when no explicit
 * `parent_student_links` row exists for the pair.
 */
export function verifyGuardianLink(
  db: DarasaDatabase,
  input: {
    schoolId: string;
    organizationId?: string | null;
    parentUserId: string;
    studentId: string;
  },
  options: GuardianLinkCheckOptions = {}
): ParentStudentLinkRecord {
  const student = db.tables.students.find(
    (s) => s.id === input.studentId && s.deletedAt === null
  );
  if (!student) {
    throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }
  if (student.schoolId !== input.schoolId) {
    throw new ApiError(
      403,
      'CROSS_TENANT_FORBIDDEN',
      'Cross-school access to student records is forbidden.'
    );
  }

  const explicitLink = db.tables.parentStudentLinks.find(
    (l) =>
      l.schoolId === input.schoolId &&
      l.parentUserId === input.parentUserId &&
      l.studentId === input.studentId
  );

  let effectiveLink: ParentStudentLinkRecord | null = explicitLink ?? null;

  if (!effectiveLink) {
    const guardianIds = new Set(
      db.tables.guardians
        .filter(
          (g) =>
            g.schoolId === input.schoolId &&
            g.deletedAt === null &&
            g.userId === input.parentUserId
        )
        .map((g) => g.id)
    );
    const legacySg =
      guardianIds.size > 0
        ? db.tables.studentGuardians.find(
            (sg) =>
              sg.schoolId === input.schoolId &&
              sg.deletedAt === null &&
              sg.studentId === input.studentId &&
              guardianIds.has(sg.guardianId)
          )
        : undefined;

    if (legacySg) {
      effectiveLink = {
        id: legacySg.id,
        organizationId: legacySg.organizationId,
        schoolId: legacySg.schoolId,
        parentUserId: input.parentUserId,
        studentId: legacySg.studentId,
        relationship:
          legacySg.relationship === 'MOTHER'
            ? 'mother'
            : legacySg.relationship === 'FATHER'
              ? 'father'
              : 'guardian',
        isPrimaryContact: legacySg.isPrimary,
        canViewAcademics: true,
        canViewFinance: true,
        isAuthorizedPickup: true,
        status: 'active',
        linkedBy: null,
        verifiedAt: legacySg.createdAt,
        createdAt: legacySg.createdAt,
        updatedAt: legacySg.createdAt,
      };
    }
  }

  if (!effectiveLink) {
    throw new ApiError(
      403,
      'GUARDIAN_LINK_REQUIRED',
      'You are not linked as a guardian for this student in this school.'
    );
  }

  if (effectiveLink.status !== 'active') {
    throw new ApiError(
      403,
      'GUARDIAN_LINK_NOT_ACTIVE',
      effectiveLink.status === 'pending_verification'
        ? 'Your claim for this student is still pending Campus Admin verification.'
        : 'Your guardian link to this student has been revoked.'
    );
  }

  if (options.requireAcademics && !effectiveLink.canViewAcademics) {
    throw new ApiError(
      403,
      'FORBIDDEN_ACADEMICS_ACCESS',
      'Academic viewing permission has been restricted on this guardian link.'
    );
  }

  if (options.requireFinance && !effectiveLink.canViewFinance) {
    throw new ApiError(
      403,
      'FORBIDDEN_FINANCE_ACCESS',
      'Financial viewing and payment permission has been restricted on this guardian link.'
    );
  }

  if (options.requireAuthorizedPickup && !effectiveLink.isAuthorizedPickup) {
    throw new ApiError(
      403,
      'FORBIDDEN_PICKUP_ACCESS',
      'Authorized pickup management is disabled on this guardian link.'
    );
  }

  if (options.requirePrimary && !effectiveLink.isPrimaryContact) {
    throw new ApiError(
      403,
      'FORBIDDEN_PRIMARY_CONTACT_REQUIRED',
      'Only a primary guardian contact can perform this action.'
    );
  }

  return effectiveLink;
}
