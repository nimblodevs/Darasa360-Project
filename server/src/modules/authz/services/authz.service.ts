import type { AuthorizedContext, RequestAuthContext } from '../../../../../shared/types.ts';
import { ApiError } from '../../../core/errors.ts';
import type { ConfigService } from '../../../config/config.service.ts';
import type { IdentityService } from '../../identity/public.ts';
import type { MembershipService } from '../../memberships/public.ts';
import type { RbacService } from '../../rbac/public.ts';
import type { TenancyService } from '../../tenancy/public.ts';

export class AuthzService {
  constructor(
    private readonly identity: IdentityService,
    private readonly memberships: MembershipService,
    private readonly rbac: RbacService,
    private readonly tenancy: TenancyService,
    private readonly config?: ConfigService
  ) {}

  public isPlatformAdminUser(email: string, emailVerified: boolean): boolean {
    if (!emailVerified || !this.config) return false;
    const allowlist = this.config.get().platformAdminEmails;
    if (!allowlist || allowlist.length === 0) return false;
    return allowlist.includes(email.trim().toLowerCase());
  }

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
    requestedTenantId?: string | null;
    requestedSchoolId?: string | null;
    requestedCampusId?: string | null;
    requestedRoleKey?: string | null;
    correlationId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): RequestAuthContext {
    const user = this.identity.getSafeUser(input.userId);
    const rawRequestedRole = input.requestedRoleKey?.trim().toLowerCase() || null;
    const isPlatformAdminAccount =
      this.isPlatformAdminUser(user.email, user.emailVerified) ||
      Boolean(user.isPlatformAdmin && user.emailVerified);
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
        const tenantId = base.tenantId ?? input.requestedTenantId ?? contexts[0]?.tenantId ?? null;
        const perms = this.rbac.getPermissionsForRoleKeys(['platform_admin'], tenantId);
        return {
          ...base,
          tenantId,
          scope: tenantId ? 'TENANT' : null,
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

      const tenantId =
        base.tenantId ??
        input.requestedTenantId ??
        contexts[0]?.tenantId ??
        (isPlatformAdminAccount ? this.tenancy.listActiveTenants()[0]?.id ?? null : null);

      const role = this.rbac.getRoleByKey(normalizedRequestedRole, tenantId);
      if (!role) return { ...base, isPlatformAdminAccount };

      const scope = role.scopeDefault;
      let schoolId: string | null = null;
      let campusId: string | null = null;

      if (tenantId) {
        if (scope === 'TENANT') {
          const explicitSchoolClear = input.requestedSchoolId === null;
          const targetSchoolId = explicitSchoolClear
            ? null
            : (input.requestedSchoolId && this.tenancy.getSchoolScoped(tenantId, input.requestedSchoolId)?.id) ??
              (base.schoolId && this.tenancy.getSchoolScoped(tenantId, base.schoolId)?.id) ??
              null;
          schoolId = targetSchoolId;
          if (schoolId) {
            const explicitCampusClear = input.requestedCampusId === null;
            if (explicitCampusClear) {
              campusId = null;
            } else {
              const reqCampus = input.requestedCampusId
                ? this.tenancy.getCampusById(input.requestedCampusId)
                : null;
              const baseCampus = base.campusId ? this.tenancy.getCampusById(base.campusId) : null;
              campusId =
                (reqCampus && reqCampus.tenantId === tenantId && reqCampus.schoolId === schoolId
                  ? reqCampus.id
                  : null) ??
                (baseCampus && baseCampus.tenantId === tenantId && baseCampus.schoolId === schoolId
                  ? baseCampus.id
                  : null) ??
                null;
            }
          } else {
            campusId = null;
          }
        } else if (scope === 'SCHOOL') {
          schoolId =
            (input.requestedSchoolId && this.tenancy.getSchoolScoped(tenantId, input.requestedSchoolId)?.id) ??
            (base.schoolId && this.tenancy.getSchoolScoped(tenantId, base.schoolId)?.id) ??
            this.tenancy.listSchoolsByTenant(tenantId)[0]?.id ??
            null;
          if (schoolId && input.requestedCampusId !== null) {
            const reqCampus = input.requestedCampusId
              ? this.tenancy.getCampusById(input.requestedCampusId)
              : null;
            const baseCampus = base.campusId ? this.tenancy.getCampusById(base.campusId) : null;
            campusId =
              (reqCampus && reqCampus.tenantId === tenantId && reqCampus.schoolId === schoolId
                ? reqCampus.id
                : null) ??
              (baseCampus && baseCampus.tenantId === tenantId && baseCampus.schoolId === schoolId
                ? baseCampus.id
                : null) ??
              null;
          } else {
            campusId = null;
          }
        } else if (scope === 'CAMPUS') {
          schoolId =
            (input.requestedSchoolId && this.tenancy.getSchoolScoped(tenantId, input.requestedSchoolId)?.id) ??
            (base.schoolId && this.tenancy.getSchoolScoped(tenantId, base.schoolId)?.id) ??
            this.tenancy.listSchoolsByTenant(tenantId)[0]?.id ??
            null;
          if (schoolId) {
            const reqCampus = input.requestedCampusId ? this.tenancy.getCampusById(input.requestedCampusId) : null;
            const baseCampus = base.campusId ? this.tenancy.getCampusById(base.campusId) : null;
            campusId =
              (reqCampus && reqCampus.tenantId === tenantId && reqCampus.schoolId === schoolId
                ? reqCampus.id
                : null) ??
              (baseCampus && baseCampus.tenantId === tenantId && baseCampus.schoolId === schoolId
                ? baseCampus.id
                : null) ??
              this.tenancy.listCampusesBySchool(tenantId, schoolId)[0]?.id ??
              null;
          }
        }
      }

      const permissions = this.rbac.getPermissionsForRoleKeys([role.key], tenantId);
      return {
        ...base,
        tenantId,
        schoolId,
        campusId,
        scope,
        isPlatformAdmin: false,
        isPlatformAdminAccount,
        isDevRoleOverride: true,
        roleKeys: [role.key],
        permissions,
        authorizedSchoolIds:
          scope === 'TENANT'
            ? tenantId
              ? this.tenancy.listSchoolsByTenant(tenantId).map((s) => s.id)
              : []
            : schoolId
              ? [schoolId]
              : [],
        authorizedCampusIds: scope === 'CAMPUS' && campusId ? [campusId] : [],
      };
    };

    if (!input.requestedTenantId) {
      const first = contexts[0];
      const roleKeys = isPlatformAdminAccount
        ? ['platform_admin']
        : first?.roleKeys ?? [];
      const permissions = isPlatformAdminAccount
        ? this.rbac.getPermissionsForRoleKeys(['platform_admin'], first?.tenantId ?? null)
        : first?.permissions ?? [];
      return applyDevRoleOverride({
        userId: user.id,
        sessionId: input.sessionId,
        email: user.email,
        fullName: user.fullName,
        twoFactorEnabled: user.twoFactorEnabled,
        isPlatformAdmin: isPlatformAdminAccount,
        isPlatformAdminAccount,
        mustChangePassword: Boolean(user.mustChangePassword),
        tenantId: first?.tenantId ?? null,
        schoolId: first?.schoolId ?? null,
        campusId: first?.campusId ?? null,
        scope: isPlatformAdminAccount ? (first?.tenantId ? 'TENANT' : null) : first?.scope ?? null,
        roleKeys,
        permissions,
        authorizedCampusIds,
        authorizedSchoolIds,
        correlationId: input.correlationId,
        ip: input.ip ?? null,
        userAgent: input.userAgent ?? null,
      });
    }

    const matched = this.matchRequestedContext(
      contexts,
      input.requestedTenantId,
      input.requestedSchoolId ?? null,
      input.requestedCampusId ?? null
    );

    if (!matched) {
      // Only verified Platform Admins can inspect and administer any valid tenant/school/campus.
      if (isPlatformAdminAccount) {
        const tenant = this.tenancy.getTenantById(input.requestedTenantId);
        if (tenant) {
          const requestedSchool = input.requestedSchoolId
            ? this.tenancy.getSchoolScoped(tenant.id, input.requestedSchoolId)
            : null;
          const requestedCampus =
            requestedSchool && input.requestedCampusId
              ? this.tenancy.getCampusById(input.requestedCampusId)
              : null;
          const validCampus =
            requestedCampus &&
            requestedCampus.tenantId === tenant.id &&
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
            tenantId: tenant.id,
            schoolId: requestedSchool?.id ?? null,
            campusId: validCampus?.id ?? null,
            scope: 'TENANT',
            roleKeys: ['platform_admin'],
            permissions: this.rbac.getPermissionsForRoleKeys(['platform_admin'], tenant.id),
            authorizedCampusIds,
            authorizedSchoolIds,
            correlationId: input.correlationId,
            ip: input.ip ?? null,
            userAgent: input.userAgent ?? null,
          });
        }
      }
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Access denied for the requested tenant, school, or campus context.'
      );
    }

    const roleKeys = isPlatformAdminAccount
      ? ['platform_admin']
      : matched.roleKeys;
    const permissions = isPlatformAdminAccount
      ? this.rbac.getPermissionsForRoleKeys(['platform_admin'], matched.tenantId)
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
      tenantId: matched.tenantId,
      schoolId: matched.schoolId,
      campusId: matched.campusId,
      scope: isPlatformAdminAccount ? 'TENANT' : matched.scope,
      roleKeys,
      permissions,
      authorizedCampusIds,
      authorizedSchoolIds,
      correlationId: input.correlationId,
      ip: input.ip ?? null,
      userAgent: input.userAgent ?? null,
    });
  }

  private matchRequestedContext(
    contexts: AuthorizedContext[],
    tenantId: string,
    schoolId: string | null,
    campusId: string | null
  ): AuthorizedContext | null {
    // Exact campus match
    if (campusId && schoolId) {
      const exact = contexts.find(
        (c) => c.tenantId === tenantId && c.schoolId === schoolId && c.campusId === campusId
      );
      if (exact) return exact;

      // School-wide scope authorizes any campus in that school
      const schoolScope = contexts.find(
        (c) => c.tenantId === tenantId && c.schoolId === schoolId && c.scope === 'SCHOOL'
      );
      if (schoolScope) {
        const campus = this.tenancy.getCampusById(campusId);
        if (campus && campus.tenantId === tenantId && campus.schoolId === schoolId) {
          return {
            ...schoolScope,
            campusId: campus.id,
            campusName: campus.name,
            campusCode: campus.code,
            isDefaultCampus: campus.isDefault,
          };
        }
      }
      // Tenant-wide scope authorizes any school & campus in that tenant
      const tenantScope = contexts.find(
        (c) => c.tenantId === tenantId && c.scope === 'TENANT'
      );
      if (tenantScope) {
        const school = this.tenancy.getSchoolScoped(tenantId, schoolId);
        const campus = this.tenancy.getCampusById(campusId);
        if (school && campus && campus.tenantId === tenantId && campus.schoolId === schoolId) {
          return {
            ...tenantScope,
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
        (c) => c.tenantId === tenantId && c.schoolId === schoolId && c.scope === 'SCHOOL'
      );
      if (exactSchool) return exactSchool;

      // Tenant membership explicitly grants school management access within tenant
      const tenantCtx = contexts.find(
        (c) => c.tenantId === tenantId && c.scope === 'TENANT'
      );
      if (tenantCtx) {
        const school = this.tenancy.getSchoolScoped(tenantId, schoolId);
        if (school) {
          return {
            ...tenantCtx,
            schoolId: school.id,
            schoolName: school.name,
            schoolCode: school.code,
            operatingModel: school.operatingModel,
          };
        }
      }

      // Campus-scoped user selecting their school can act only within their assigned campus
      const campusCtx = contexts.find(
        (c) => c.tenantId === tenantId && c.schoolId === schoolId && c.scope === 'CAMPUS'
      );
      return campusCtx ?? null;
    }

    // Tenant match
    return contexts.find((c) => c.tenantId === tenantId && c.scope === 'TENANT') ??
      contexts.find((c) => c.tenantId === tenantId) ??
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

  public assertTenantAccess(ctx: RequestAuthContext, tenantId: string): void {
    if (ctx.isPlatformAdmin) return;
    if (ctx.isDevRoleOverride) {
      if (ctx.tenantId && ctx.tenantId === tenantId) return;
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-tenant access denied.');
    }
    const contexts = this.memberships.getAuthorizedContextsForUser(ctx.userId);
    const allowed = contexts.some((c) => c.tenantId === tenantId);
    if (!allowed) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-tenant access denied.');
    }
  }

  public assertSchoolAccess(ctx: RequestAuthContext, schoolId: string): { tenantId: string } {
    const school = this.tenancy.getSchoolById(schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
    }
    if (ctx.isPlatformAdmin) {
      return { tenantId: school.tenantId };
    }
    if (ctx.isDevRoleOverride) {
      const allowed =
        ctx.tenantId === school.tenantId &&
        (ctx.scope === 'TENANT' ||
          ctx.schoolId === school.id ||
          ctx.authorizedSchoolIds.includes(school.id));
      if (!allowed) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-school access denied.');
      }
      return { tenantId: school.tenantId };
    }
    const contexts = this.memberships.getAuthorizedContextsForUser(ctx.userId);
    const allowed = contexts.some(
      (c) =>
        c.tenantId === school.tenantId &&
        (c.scope === 'TENANT' || c.schoolId === school.id)
    );
    if (!allowed) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-school access denied.');
    }
    return { tenantId: school.tenantId };
  }

  public assertCampusAccess(
    ctx: RequestAuthContext,
    campusId: string
  ): { tenantId: string; schoolId: string } {
    const campus = this.tenancy.getCampusById(campusId);
    if (!campus) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found.');
    }
    if (ctx.isPlatformAdmin) {
      return { tenantId: campus.tenantId, schoolId: campus.schoolId };
    }
    if (ctx.isDevRoleOverride) {
      const allowed =
        ctx.tenantId === campus.tenantId &&
        (ctx.scope === 'TENANT' ||
          (ctx.scope === 'SCHOOL' && ctx.schoolId === campus.schoolId) ||
          (ctx.scope === 'CAMPUS' && ctx.campusId === campus.id));
      if (!allowed) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-campus access denied.');
      }
      return { tenantId: campus.tenantId, schoolId: campus.schoolId };
    }
    const contexts = this.memberships.getAuthorizedContextsForUser(ctx.userId);
    const allowed = contexts.some(
      (c) =>
        c.tenantId === campus.tenantId &&
        ((c.scope === 'SCHOOL' && c.schoolId === campus.schoolId) ||
          (c.scope === 'TENANT' && c.schoolId === null) ||
          (c.scope === 'CAMPUS' && c.campusId === campus.id))
    );
    if (!allowed) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-campus access denied.');
    }
    return { tenantId: campus.tenantId, schoolId: campus.schoolId };
  }
}
