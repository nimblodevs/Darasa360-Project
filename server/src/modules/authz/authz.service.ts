import type { AuthorizedContext, RequestAuthContext } from '../../common/types/authz-context.ts';
import { ApiError } from '../../core/errors.ts';
import type { ConfigService } from '../../config/config.service.ts';
import type { IdentityService } from '../identity/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import type { RbacService } from '../rbac/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';

export class AuthzService {
  constructor(
    private readonly identity: IdentityService,
    private readonly memberships: MembershipService,
    private readonly rbac: RbacService,
    private readonly organizations: OrganizationsService,
    private readonly config?: ConfigService
  ) {}

  public assertPlatformAdmin(ctx: RequestAuthContext): void {
    if (!ctx.isPlatformAdmin) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only a platform administrator can perform this action.'
      );
    }
  }

  public resolveContext(input: {
    userId: string;
    sessionId: string;
    requestedOrganizationId?: string | null;
    requestedSchoolId?: string | null;
    requestedCampusId?: string | null;
    requestedRoleKey?: string | null;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): RequestAuthContext {
    const user = this.identity.getSafeUser(input.userId);
    const rawRequestedRole = input.requestedRoleKey?.trim().toLowerCase() || null;
    const isPlatformAdminAccount = Boolean(user.isPlatformAdmin && user.emailVerified);
    // Only verified Platform Admin accounts may switch/impersonate roles.
    const normalizedRequestedRole = isPlatformAdminAccount ? rawRequestedRole : null;
    const contexts = this.memberships.getAuthorizedContextsForUser(input.userId);

    const authorizedSchoolIds = Array.from(
      new Set(
        contexts
          .map((c) => c.schoolId)
          .filter((id): id is string => Boolean(id))
      )
    );
    const authorizedCampusIds = Array.from(
      new Set(
        contexts
          .map((c) => c.campusId)
          .filter((id): id is string => Boolean(id))
      )
    );

    const applyDevRoleOverride = (base: RequestAuthContext): RequestAuthContext => {
      if (!normalizedRequestedRole) {
        return { ...base, isPlatformAdminAccount };
      }

      if (normalizedRequestedRole === 'platform_admin' && isPlatformAdminAccount) {
        const organizationId = base.organizationId ?? input.requestedOrganizationId ?? contexts[0]?.organizationId ?? null;
        const perms = this.rbac.getPermissionsForRoleKeys(['platform_admin'], organizationId);
        return {
          ...base,
          organizationId,
          scope: organizationId ? 'ORGANIZATION' : null,
          isPlatformAdmin: true,
          isPlatformAdminAccount,
          isDevRoleOverride: false,
          roleKeys: ['platform_admin'],
          permissions: Array.from(new Set([...base.permissions, ...perms])).sort(),
        };
      }

      if (!isPlatformAdminAccount) {
        return { ...base, isPlatformAdminAccount };
      }

      const organizationId =
        base.organizationId ??
        input.requestedOrganizationId ??
        contexts[0]?.organizationId ??
        (isPlatformAdminAccount ? this.organizations.listActiveOrganizations()[0]?.id ?? null : null);

      const role = this.rbac.getRoleByKey(normalizedRequestedRole, organizationId);
      if (!role) return { ...base, isPlatformAdminAccount };

      const scope = role.scopeDefault;
      let schoolId: string | null = null;
      let campusId: string | null = null;

      if (organizationId) {
        if (scope === 'ORGANIZATION') {
          const explicitSchoolClear = input.requestedSchoolId === null;
          const targetSchoolId = explicitSchoolClear
            ? null
            : (input.requestedSchoolId && this.organizations.getSchoolScoped(organizationId, input.requestedSchoolId)?.id) ??
              (base.schoolId && this.organizations.getSchoolScoped(organizationId, base.schoolId)?.id) ??
              null;
          schoolId = targetSchoolId;
          if (schoolId) {
            const explicitCampusClear = input.requestedCampusId === null;
            if (explicitCampusClear) {
              campusId = null;
            } else {
              const reqCampus = input.requestedCampusId
                ? this.organizations.getCampusById(input.requestedCampusId)
                : null;
              const baseCampus = base.campusId ? this.organizations.getCampusById(base.campusId) : null;
              campusId =
                (reqCampus && reqCampus.organizationId === organizationId && reqCampus.schoolId === schoolId
                  ? reqCampus.id
                  : null) ??
                (baseCampus && baseCampus.organizationId === organizationId && baseCampus.schoolId === schoolId
                  ? baseCampus.id
                  : null) ??
                null;
            }
          } else {
            campusId = null;
          }
        } else if (scope === 'SCHOOL') {
          schoolId =
            (input.requestedSchoolId && this.organizations.getSchoolScoped(organizationId, input.requestedSchoolId)?.id) ??
            (base.schoolId && this.organizations.getSchoolScoped(organizationId, base.schoolId)?.id) ??
            this.organizations.listSchoolsByOrganization(organizationId)[0]?.id ??
            null;
          if (schoolId && input.requestedCampusId !== null) {
            const reqCampus = input.requestedCampusId
              ? this.organizations.getCampusById(input.requestedCampusId)
              : null;
            const baseCampus = base.campusId ? this.organizations.getCampusById(base.campusId) : null;
            campusId =
              (reqCampus && reqCampus.organizationId === organizationId && reqCampus.schoolId === schoolId
                ? reqCampus.id
                : null) ??
              (baseCampus && baseCampus.organizationId === organizationId && baseCampus.schoolId === schoolId
                ? baseCampus.id
                : null) ??
              null;
          } else {
            campusId = null;
          }
        } else if (scope === 'CAMPUS') {
          schoolId =
            (input.requestedSchoolId && this.organizations.getSchoolScoped(organizationId, input.requestedSchoolId)?.id) ??
            (base.schoolId && this.organizations.getSchoolScoped(organizationId, base.schoolId)?.id) ??
            this.organizations.listSchoolsByOrganization(organizationId)[0]?.id ??
            null;
          if (schoolId) {
            const reqCampus = input.requestedCampusId ? this.organizations.getCampusById(input.requestedCampusId) : null;
            const baseCampus = base.campusId ? this.organizations.getCampusById(base.campusId) : null;
            campusId =
              (reqCampus && reqCampus.organizationId === organizationId && reqCampus.schoolId === schoolId
                ? reqCampus.id
                : null) ??
              (baseCampus && baseCampus.organizationId === organizationId && baseCampus.schoolId === schoolId
                ? baseCampus.id
                : null) ??
              this.organizations.listCampusesBySchool(organizationId, schoolId)[0]?.id ??
              null;
          }
        }
      }

      const permissions = this.rbac.getPermissionsForRoleKeys([role.key], organizationId);
      return {
        ...base,
        organizationId,
        schoolId,
        campusId,
        scope,
        isPlatformAdmin: false,
        isPlatformAdminAccount,
        isDevRoleOverride: true,
        roleKeys: [role.key],
        permissions,
        authorizedSchoolIds:
          scope === 'ORGANIZATION'
            ? organizationId
              ? this.organizations.listSchoolsByOrganization(organizationId).map((s) => s.id)
              : []
            : schoolId
              ? [schoolId]
              : [],
        authorizedCampusIds: scope === 'CAMPUS' && campusId ? [campusId] : [],
      };
    };

    if (!input.requestedOrganizationId) {
      const first = contexts[0];
      const fallbackRoleKey = user.roleKey ?? 'user';
      const roleKeys = isPlatformAdminAccount
        ? ['platform_admin']
        : first?.roleKeys ?? [fallbackRoleKey];
      const permissions = isPlatformAdminAccount
        ? this.rbac.getPermissionsForRoleKeys(['platform_admin'], first?.organizationId ?? null)
        : first
          ? first.permissions
          : this.rbac.getPermissionsForRoleKeys([fallbackRoleKey], null);
      return applyDevRoleOverride({
        userId: user.id,
        sessionId: input.sessionId,
        email: user.email,
        fullName: user.fullName,
        twoFactorEnabled: user.twoFactorEnabled,
        isPlatformAdmin: isPlatformAdminAccount,
        isPlatformAdminAccount,
        mustChangePassword: Boolean(user.mustChangePassword),
        organizationId: first?.organizationId ?? null,
        schoolId: first?.schoolId ?? null,
        campusId: first?.campusId ?? null,
        scope: isPlatformAdminAccount ? (first?.organizationId ? 'ORGANIZATION' : null) : first?.scope ?? null,
        roleKeys,
        permissions,
        authorizedCampusIds,
        authorizedSchoolIds,
        requestId: input.requestId,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
      });
    }

    const matched = this.matchRequestedContext(
      contexts,
      input.requestedOrganizationId,
      input.requestedSchoolId ?? null,
      input.requestedCampusId ?? null
    );

    if (!matched) {
      // Only verified Platform Admins can inspect and administer any valid organization/school/campus.
      if (isPlatformAdminAccount) {
        const organization = this.organizations.getOrganizationById(input.requestedOrganizationId);
        if (organization) {
          const requestedSchool = input.requestedSchoolId
            ? this.organizations.getSchoolScoped(organization.id, input.requestedSchoolId)
            : null;
          const requestedCampus =
            requestedSchool && input.requestedCampusId
              ? this.organizations.getCampusById(input.requestedCampusId)
              : null;
          const validCampus =
            requestedCampus &&
            requestedCampus.organizationId === organization.id &&
            requestedCampus.schoolId === requestedSchool?.id
              ? requestedCampus
              : null;
          return applyDevRoleOverride({
            userId: user.id,
            sessionId: input.sessionId,
            email: user.email,
            fullName: user.fullName,
            twoFactorEnabled: user.twoFactorEnabled,
            isPlatformAdmin: true,
            isPlatformAdminAccount,
            isDevRoleOverride: false,
            mustChangePassword: Boolean(user.mustChangePassword),
            organizationId: organization.id,
            schoolId: requestedSchool?.id ?? null,
            campusId: validCampus?.id ?? null,
            scope: 'ORGANIZATION',
            roleKeys: ['platform_admin'],
            permissions: this.rbac.getPermissionsForRoleKeys(['platform_admin'], organization.id),
            authorizedCampusIds,
            authorizedSchoolIds,
            requestId: input.requestId,
            ip: input.ip ?? null,
            userAgent: input.userAgent ?? null,
          });
        }
      }
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Access denied for the requested organization, school, or campus context.'
      );
    }

    const roleKeys = isPlatformAdminAccount
      ? ['platform_admin']
      : matched.roleKeys;
    const permissions = isPlatformAdminAccount
      ? this.rbac.getPermissionsForRoleKeys(['platform_admin'], matched.organizationId)
      : matched.permissions;

    return applyDevRoleOverride({
      userId: user.id,
      sessionId: input.sessionId,
      email: user.email,
      fullName: user.fullName,
      twoFactorEnabled: user.twoFactorEnabled,
      isPlatformAdmin: isPlatformAdminAccount,
      isPlatformAdminAccount,
      mustChangePassword: Boolean(user.mustChangePassword),
      organizationId: matched.organizationId,
      schoolId: matched.schoolId,
      campusId: matched.campusId,
      scope: isPlatformAdminAccount ? 'ORGANIZATION' : matched.scope,
      roleKeys,
      permissions,
      authorizedCampusIds,
      authorizedSchoolIds,
      requestId: input.requestId,
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    });
  }

  private matchRequestedContext(
    contexts: AuthorizedContext[],
    organizationId: string,
    schoolId: string | null,
    campusId: string | null
  ): AuthorizedContext | null {
    // Exact campus match
    if (campusId && schoolId) {
      const exact = contexts.find(
        (c) => c.organizationId === organizationId && c.schoolId === schoolId && c.campusId === campusId
      );
      if (exact) return exact;

      // School-wide scope authorizes any campus in that school
      const schoolScope = contexts.find(
        (c) => c.organizationId === organizationId && c.schoolId === schoolId && c.scope === 'SCHOOL'
      );
      if (schoolScope) {
        const campus = this.organizations.getCampusById(campusId);
        if (campus && campus.organizationId === organizationId && campus.schoolId === schoolId) {
          return {
            ...schoolScope,
            campusId: campus.id,
            campusName: campus.name,
            campusCode: campus.code,
            isDefaultCampus: campus.isDefault,
          };
        }
      }
      // Organization-wide scope authorizes any school & campus in that organization
      const organizationScope = contexts.find(
        (c) => c.organizationId === organizationId && c.scope === 'ORGANIZATION'
      );
      if (organizationScope) {
        const school = this.organizations.getSchoolScoped(organizationId, schoolId);
        const campus = this.organizations.getCampusById(campusId);
        if (school && campus && campus.organizationId === organizationId && campus.schoolId === schoolId) {
          return {
            ...organizationScope,
            schoolId: school.id,
            schoolName: school.name,
            schoolCode: school.code,
            operatingModel: school.operatingModel,
            campusId: campus.id,
            campusName: campus.name,
            campusCode: campus.code,
            isDefaultCampus: campus.isDefault,
          };
        }
      }
      return null;
    }

    // School match
    if (schoolId) {
      const exactSchool = contexts.find(
        (c) => c.organizationId === organizationId && c.schoolId === schoolId && c.scope === 'SCHOOL'
      );
      if (exactSchool) return exactSchool;

      // Organization membership explicitly grants school management access within organization
      const organizationCtx = contexts.find(
        (c) => c.organizationId === organizationId && c.scope === 'ORGANIZATION'
      );
      if (organizationCtx) {
        const school = this.organizations.getSchoolScoped(organizationId, schoolId);
        if (school) {
          return {
            ...organizationCtx,
            schoolId: school.id,
            schoolName: school.name,
            schoolCode: school.code,
            operatingModel: school.operatingModel,
          };
        }
      }

      // Campus-scoped user selecting their school can act only within their assigned campus
      const campusCtx = contexts.find(
        (c) => c.organizationId === organizationId && c.schoolId === schoolId && c.scope === 'CAMPUS'
      );
      return campusCtx ?? null;
    }

    // Organization match
    return contexts.find((c) => c.organizationId === organizationId && c.scope === 'ORGANIZATION') ??
      contexts.find((c) => c.organizationId === organizationId) ??
      null;
  }

  public assertPermission(ctx: RequestAuthContext, permission: string): void {
    if (!this.rbac.hasPermission(ctx.permissions, permission)) {
      throw new ApiError(
        403,
        'FORBIDDEN_PERMISSION',
        `Missing required permission: ${permission}`
      );
    }
  }

  public assertAnyPermission(ctx: RequestAuthContext, permissions: string[]): void {
    if (ctx.isPlatformAdmin) return;
    if (!permissions.some((perm) => this.rbac.hasPermission(ctx.permissions, perm))) {
      throw new ApiError(
        403,
        'FORBIDDEN_PERMISSION',
        `Missing required permission: ${permissions[0]}`
      );
    }
  }

  public assertOrganizationAccess(ctx: RequestAuthContext, organizationId: string): void {
    if (ctx.isPlatformAdmin) return;
    if (ctx.isDevRoleOverride) {
      if (ctx.organizationId && ctx.organizationId === organizationId) return;
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-organization access denied.');
    }
    const contexts = this.memberships.getAuthorizedContextsForUser(ctx.userId);
    const allowed = contexts.some((c) => c.organizationId === organizationId);
    if (!allowed) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-organization access denied.');
    }
  }

  public assertSchoolAccess(ctx: RequestAuthContext, schoolId: string): { organizationId: string } {
    const school = this.organizations.getSchoolById(schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
    }
    if (ctx.isPlatformAdmin) {
      return { organizationId: school.organizationId };
    }
    if (ctx.isDevRoleOverride) {
      const allowed =
        ctx.organizationId === school.organizationId &&
        (ctx.scope === 'ORGANIZATION' ||
          ctx.schoolId === school.id ||
          ctx.authorizedSchoolIds.includes(school.id));
      if (!allowed) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-school access denied.');
      }
      return { organizationId: school.organizationId };
    }
    const contexts = this.memberships.getAuthorizedContextsForUser(ctx.userId);
    const allowed = contexts.some(
      (c) =>
        c.organizationId === school.organizationId &&
        (c.scope === 'ORGANIZATION' || c.schoolId === school.id)
    );
    if (!allowed) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-school access denied.');
    }
    return { organizationId: school.organizationId };
  }

  public assertCampusAccess(
    ctx: RequestAuthContext,
    campusId: string
  ): { organizationId: string; schoolId: string } {
    const campus = this.organizations.getCampusById(campusId);
    if (!campus) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found.');
    }
    if (ctx.isPlatformAdmin) {
      return { organizationId: campus.organizationId, schoolId: campus.schoolId };
    }
    if (ctx.isDevRoleOverride) {
      const allowed =
        ctx.organizationId === campus.organizationId &&
        (ctx.scope === 'ORGANIZATION' ||
          (ctx.scope === 'SCHOOL' && ctx.schoolId === campus.schoolId) ||
          (ctx.scope === 'CAMPUS' && ctx.campusId === campus.id));
      if (!allowed) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-campus access denied.');
      }
      return { organizationId: campus.organizationId, schoolId: campus.schoolId };
    }
    const contexts = this.memberships.getAuthorizedContextsForUser(ctx.userId);
    const allowed = contexts.some(
      (c) =>
        c.organizationId === campus.organizationId &&
        ((c.scope === 'SCHOOL' && c.schoolId === campus.schoolId) ||
          (c.scope === 'ORGANIZATION' && c.schoolId === null) ||
          (c.scope === 'CAMPUS' && c.campusId === campus.id))
    );
    if (!allowed) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-campus access denied.');
    }
    return { organizationId: campus.organizationId, schoolId: campus.schoolId };
  }
}
