import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  assignRoleSchema,
  auditQuerySchema,
  createMembershipSchema,
  createPlatformUserSchema,
  createRoleSchema,
  platformSchoolMembershipSchema,
  platformOrganizationMembershipSchema,
  updateMembershipSchema,
  updateMembershipStatusSchema,
  updatePlatformUserSchema,
  updateRolePermissionsSchema,
  updateRoleSchema,
} from './rbac.schema.ts';
import type {
  PlatformMembershipSummary,
  PlatformRoleItem,
  PlatformOrganizationMembershipItem,
  PlatformUserSummary,
} from '../platform/index.ts';
import type { RequestAuthContext } from '../../common/types/authz-context.ts';
import type { ConfigService } from '../../config/config.service.ts';
import { generateUuid, hashPassword } from '../../core/crypto.ts';
import type { DarasaDatabase, DbSchoolMembershipRow } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import type { AuthzService } from '../authz/index.ts';
import type { IdentityService } from '../identity/index.ts';
import { runIsolationSuite } from '../isolation/index.ts';
import type { MailService } from '../mail/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';
import {
  LOCKED_PLATFORM_ADMIN_PERMISSIONS,
  LOCKED_ORGANIZATION_ADMIN_PERMISSIONS,
  type RbacService,
} from './index.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  getContactVerificationPolicy,
  verifyEmailVerificationProof,
} from '../../common/utils/contact-verification.ts';
import {
  getAuthContext,
  getRequestBaseUrl,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import { TOKENS } from '../../common/constants/tokens.ts';

@Controller()
@UseGuards(JwtAuthGuard)
export class RbacController {
  constructor(
    @Inject(TOKENS.DB) private readonly db: DarasaDatabase,
    @Inject(TOKENS.CONFIG) private readonly config: ConfigService,
    @Inject(TOKENS.EVENTS) private readonly events: DomainEventBus,
    @Inject(TOKENS.AUDIT) private readonly audit: AuditService,
    @Inject(TOKENS.RBAC) private readonly rbac: RbacService,
    @Inject(TOKENS.IDENTITY) private readonly identity: IdentityService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService,
    @Inject(TOKENS.ORGANIZATIONS) private readonly organizations: OrganizationsService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MAIL) private readonly mail: MailService
  ) {}

  private withDirectoryRead<T>(userId: string, fn: () => T): T {
    return this.db.withRls(
      { currentOrganizationId: null, currentUserId: userId, systemBypass: true },
      fn
    );
  }

  private getCallerRoleScope(ctx: RequestAuthContext): 'PLATFORM' | 'ORGANIZATION' | 'SCHOOL' | 'CAMPUS' {
    if (ctx.isPlatformAdmin) return 'PLATFORM';
    if (ctx.scope === 'ORGANIZATION') return 'ORGANIZATION';
    if (ctx.scope === 'SCHOOL') return 'SCHOOL';
    return 'CAMPUS';
  }

  private getAllowedSchoolIdsForCtx(ctx: RequestAuthContext): Set<string> {
    if (ctx.isPlatformAdmin) {
      return new Set(
        this.db.tables.schools.filter((s) => s.deletedAt === null).map((s) => s.id)
      );
    }
    if (ctx.scope === 'ORGANIZATION' && ctx.organizationId) {
      return new Set(
        this.db.tables.schools
          .filter((s) => s.organizationId === ctx.organizationId && s.deletedAt === null)
          .map((s) => s.id)
      );
    }
    if (ctx.schoolId) {
      return new Set([ctx.schoolId]);
    }
    return new Set(ctx.authorizedSchoolIds);
  }

  private getAllowedCampusIdsForCtx(ctx: RequestAuthContext, schoolId: string): Set<string> | null {
    if (ctx.isPlatformAdmin || ctx.scope === 'ORGANIZATION') return null;
    if (ctx.scope === 'SCHOOL' && (ctx.schoolId === schoolId || ctx.authorizedSchoolIds.includes(schoolId))) {
      return null;
    }
    if (ctx.campusId) return new Set([ctx.campusId]);
    return new Set(ctx.authorizedCampusIds);
  }

  private buildRoleItemsForCtx(ctx: RequestAuthContext): PlatformRoleItem[] {
    const scope = this.getCallerRoleScope(ctx);
    const activeMembershipIds = new Set(
      this.db.tables.schoolMemberships
        .filter((m) => m.deletedAt === null && (scope === 'PLATFORM' || m.organizationId === ctx.organizationId))
        .map((m) => m.id)
    );
    const organizationsById = new Map(
      this.db.tables.organizations.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
    );

    return this.db.tables.roles
      .filter((role) => {
        if (scope === 'PLATFORM') return true;
        if (role.key === 'platform_admin') return false;
        if (role.organizationId && role.organizationId !== ctx.organizationId) return false;
        if (scope === 'SCHOOL') return role.key !== 'organization_admin';
        if (scope === 'CAMPUS') {
          return (
            role.scopeDefault === 'CAMPUS' ||
            role.key === 'student' ||
            role.key === 'parent' ||
            role.key === 'user'
          );
        }
        return true;
      })
      .map((role) => {
        const { permissions, isCustomized } = this.rbac.getEffectivePermissionKeys(
          role,
          ctx.organizationId
        );
        const assignedCount = this.db.tables.membershipRoles.filter(
          (mr) => mr.roleId === role.id && activeMembershipIds.has(mr.schoolMembershipId)
        ).length;
        const organization = role.organizationId ? organizationsById.get(role.organizationId) : null;
        return {
          ...role,
          organizationName: organization?.name ?? null,
          permissions,
          isCustomized,
          assignedCount,
        };
      })
      .sort((a, b) => {
        if (a.isSystem !== b.isSystem) return a.isSystem ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }

  private buildScopedMembershipSummary(m: DbSchoolMembershipRow): PlatformMembershipSummary {
    const user = this.db.tables.users.find((u) => u.id === m.userId && u.deletedAt === null);
    const organization = this.db.tables.organizations.find((t) => t.id === m.organizationId && t.deletedAt === null);
    const school = this.db.tables.schools.find((s) => s.id === m.schoolId && s.deletedAt === null);
    const campusIds = this.db.tables.campusMemberships
      .filter((cm) => cm.schoolMembershipId === m.id && cm.deletedAt === null)
      .map((cm) => cm.campusId);
    const campuses = this.db.tables.campuses
      .filter((c) => campusIds.includes(c.id) && c.deletedAt === null)
      .map((c) => ({ id: c.id, name: c.name, code: c.code, isDefault: c.isDefault }));
    const roles = this.rbac
      .getRolesForMembership(m.id)
      .map((r) => ({ id: r.id, key: r.key, name: r.name, scopeDefault: r.scopeDefault }));

    return {
      id: m.id,
      organizationId: m.organizationId,
      organizationName: organization?.name ?? 'Unknown Organization',
      organizationSlug: organization?.slug ?? '',
      schoolId: m.schoolId,
      schoolName: school?.name ?? 'Unknown School',
      schoolCode: school?.code ?? '',
      userId: m.userId,
      userEmail: user?.email ?? 'unknown',
      userFullName: user?.fullName ?? 'Unknown User',
      scope: m.scope,
      status: m.status,
      campuses,
      roles,
      createdAt: m.createdAt,
    };
  }

  private buildScopedUserSummary(
    ctx: RequestAuthContext,
    userId: string,
    organizationsById: Map<string, { id: string; name: string; slug: string }>
  ): PlatformUserSummary | null {
    const u = this.db.tables.users.find((row) => row.id === userId && row.deletedAt === null);
    if (!u) return null;

    const callerScope = this.getCallerRoleScope(ctx);
    const allowedSchoolIds = this.getAllowedSchoolIdsForCtx(ctx);

    const organizationMemberships: PlatformOrganizationMembershipItem[] = this.db.tables.organizationMemberships
      .filter((tm) => tm.userId === u.id && tm.deletedAt === null)
      .filter((tm) => callerScope === 'PLATFORM' || (callerScope === 'ORGANIZATION' && tm.organizationId === ctx.organizationId))
      .map((tm) => {
        const t = organizationsById.get(tm.organizationId);
        return {
          id: tm.id,
          organizationId: tm.organizationId,
          organizationName: t?.name ?? 'Unknown Organization',
          organizationSlug: t?.slug ?? '',
          status: tm.status,
          createdAt: tm.createdAt,
        };
      })
      .sort((a, b) => a.organizationName.localeCompare(b.organizationName));

    const schoolMemberships: PlatformMembershipSummary[] = this.db.tables.schoolMemberships
      .filter((sm) => sm.userId === u.id && sm.deletedAt === null)
      .filter((sm) => {
        if (callerScope === 'PLATFORM') return true;
        if (!allowedSchoolIds.has(sm.schoolId)) return false;
        if (callerScope === 'CAMPUS') {
          if (sm.scope !== 'CAMPUS') return false;
          const allowedCampusIds = this.getAllowedCampusIdsForCtx(ctx, sm.schoolId);
          if (!allowedCampusIds) return true;
          return this.db.tables.campusMemberships.some(
            (cm) =>
              cm.schoolMembershipId === sm.id &&
              cm.deletedAt === null &&
              allowedCampusIds.has(cm.campusId)
          );
        }
        return true;
      })
      .map((sm) => this.buildScopedMembershipSummary(sm))
      .sort((a, b) => a.schoolName.localeCompare(b.schoolName));

    return {
      id: u.id,
      userCode: u.userCode ?? null,
      email: u.email,
      fullName: u.fullName,
      avatarUrl: u.avatarUrl ?? null,
      status: u.status,
      isPlatformAdmin: Boolean(u.isPlatformAdmin),
      mustChangePassword: Boolean(u.mustChangePassword),
      emailVerified: Boolean(u.emailVerified),
      emailVerifiedAt: u.emailVerifiedAt ?? null,
      twoFactorEnabled: Boolean(u.twoFactorEnabled),
      twoFactorMethod: u.twoFactorEnabled ? (u.twoFactorMethod ?? 'TOTP') : null,
      organizationMemberships,
      schoolMemberships,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    };
  }

  private buildDirectoryRefsForCtx(ctx: RequestAuthContext) {
    const scope = this.getCallerRoleScope(ctx);
    const allowedSchoolIds = this.getAllowedSchoolIdsForCtx(ctx);

    const allOrganizations = this.db.tables.organizations.filter((t) => t.deletedAt === null);
    const organizationsById = new Map(allOrganizations.map((t) => [t.id, t]));
    const organizations = allOrganizations
      .filter((t) => scope === 'PLATFORM' || (ctx.organizationId && t.id === ctx.organizationId))
      .map((t) => ({ id: t.id, name: t.name, slug: t.slug }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const schools = this.db.tables.schools
      .filter((s) => s.deletedAt === null && (scope === 'PLATFORM' || allowedSchoolIds.has(s.id)))
      .map((s) => ({ id: s.id, organizationId: s.organizationId, name: s.name, code: s.code }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const schoolIdSet = new Set(schools.map((s) => s.id));
    const campuses = this.db.tables.campuses
      .filter((c) => {
        if (c.deletedAt !== null || !schoolIdSet.has(c.schoolId)) return false;
        const allowedCampusIds = this.getAllowedCampusIdsForCtx(ctx, c.schoolId);
        return !allowedCampusIds || allowedCampusIds.has(c.id);
      })
      .map((c) => ({
        id: c.id,
        organizationId: c.organizationId,
        schoolId: c.schoolId,
        name: c.name,
        code: c.code,
        isDefault: c.isDefault,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const roles = this.buildRoleItemsForCtx(ctx);
    return { organizationsById, organizations, schools, campuses, roles };
  }

  private assertCanManageUserInScope(ctx: RequestAuthContext, targetUserId: string): void {
    const scope = this.getCallerRoleScope(ctx);
    if (scope === 'PLATFORM') return;

    const target = this.identity.findRawById(targetUserId);
    if (!target) {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    }
    if (target.isPlatformAdmin) {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only platform administrators can manage platform administrator accounts.'
      );
    }

    const allowedSchoolIds = this.getAllowedSchoolIdsForCtx(ctx);
    const hasOrganizationMembership =
      ctx.organizationId &&
      this.db.tables.organizationMemberships.some(
        (tm) => tm.userId === targetUserId && tm.organizationId === ctx.organizationId && tm.deletedAt === null
      );

    if (scope === 'SCHOOL' || scope === 'CAMPUS') {
      if (hasOrganizationMembership) {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Only organization administrators can modify organization administrator accounts.'
        );
      }
    }

    const schoolMemberships = this.db.tables.schoolMemberships.filter(
      (sm) => sm.userId === targetUserId && sm.deletedAt === null && allowedSchoolIds.has(sm.schoolId)
    );

    if (scope === 'ORGANIZATION') {
      if (!hasOrganizationMembership && schoolMemberships.length === 0) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'This user is outside your organization.');
      }
      return;
    }

    if (schoolMemberships.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'This user is outside your authorized scope.');
    }

    if (scope === 'CAMPUS') {
      const inCampus = schoolMemberships.some((sm) => {
        if (sm.scope !== 'CAMPUS') return false;
        const allowedCampusIds = this.getAllowedCampusIdsForCtx(ctx, sm.schoolId);
        if (!allowedCampusIds) return true;
        return this.db.tables.campusMemberships.some(
          (cm) =>
            cm.schoolMembershipId === sm.id &&
            cm.deletedAt === null &&
            allowedCampusIds.has(cm.campusId)
        );
      });
      if (!inCampus) {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Branch administrators can only manage users scoped to their assigned branch.'
        );
      }
    }
  }

  @Get('rbac/roles')
  listRoles(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      if (!ctx.organizationId) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Select an organization context first.');
      }
      this.authz.assertOrganizationAccess(ctx, ctx.organizationId);
      this.authz.assertAnyPermission(ctx, [
        'rbac.read',
        'rbac.manage',
        'membership.role.assign',
        'membership.read',
        'membership.create',
      ]);
    }
    return {
      roles: this.rbac.listRoles(ctx.organizationId),
      permissions: this.rbac.listPermissions(),
      lockedOrganizationAdminPermissions: LOCKED_ORGANIZATION_ADMIN_PERMISSIONS,
      lockedPlatformAdminPermissions: LOCKED_PLATFORM_ADMIN_PERMISSIONS,
    };
  }

  private assertOrgRbacManageAccess(ctx: RequestAuthContext): void {
    if (!ctx.organizationId) {
      throw new ApiError(400, 'CONTEXT_REQUIRED', 'Select an organization context first.');
    }
    this.authz.assertOrganizationAccess(ctx, ctx.organizationId);
    if (!ctx.isPlatformAdmin && ctx.scope !== 'ORGANIZATION') {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only organization or platform administrators can manage custom roles and organization permission templates.'
      );
    }
    this.authz.assertPermission(ctx, 'rbac.manage');
  }

  @Post('rbac/roles')
  @HttpCode(201)
  createRole(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.assertOrgRbacManageAccess(ctx);
    const body = createRoleSchema.parse(rawBody);
    const role = this.db.transaction(() =>
      this.rbac.createCustomRole({
        organizationId: ctx.organizationId!,
        name: body.name,
        key: body.key,
        description: body.description,
        scopeDefault: body.scopeDefault,
        permissionKeys: body.permissionKeys,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    this.events.emit({
      name: 'RoleCreated',
      occurredAt: new Date().toISOString(),
      requestId: req.requestId,
      actorUserId: ctx.userId,
      organizationId: ctx.organizationId,
      schoolId: null,
      campusId: null,
      payload: { roleId: role.id, roleKey: role.key },
    });
    return { role };
  }

  @Patch('rbac/roles/:roleId')
  updateRole(
    @Param('roleId') roleId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.assertOrgRbacManageAccess(ctx);
    const body = updateRoleSchema.parse(rawBody);
    const role = this.db.transaction(() =>
      this.rbac.updateCustomRole({
        organizationId: ctx.organizationId!,
        roleId,
        patch: body,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    this.events.emit({
      name: 'RoleUpdated',
      occurredAt: new Date().toISOString(),
      requestId: req.requestId,
      actorUserId: ctx.userId,
      organizationId: ctx.organizationId,
      schoolId: null,
      campusId: null,
      payload: { roleId: role.id, roleKey: role.key },
    });
    return { role };
  }

  @Delete('rbac/roles/:roleId')
  deleteRole(@Param('roleId') roleId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.assertOrgRbacManageAccess(ctx);
    const result = this.db.transaction(() =>
      this.rbac.deleteCustomRole({
        organizationId: ctx.organizationId!,
        roleId,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    this.events.emit({
      name: 'RoleDeleted',
      occurredAt: new Date().toISOString(),
      requestId: req.requestId,
      actorUserId: ctx.userId,
      organizationId: ctx.organizationId,
      schoolId: null,
      campusId: null,
      payload: { roleId, removedAssignments: result.removedAssignments },
    });
    return { ok: true, ...result };
  }

  @Patch('rbac/roles/:roleId/permissions')
  updateRolePermissions(
    @Param('roleId') roleId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.assertOrgRbacManageAccess(ctx);
    const body = updateRolePermissionsSchema.parse(rawBody);
    const role = this.db.transaction(() =>
      this.rbac.updateRolePermissions({
        organizationId: ctx.organizationId!,
        roleId,
        permissionKeys: body.permissionKeys,
        actorIsOrganizationScope: Boolean(ctx.isPlatformAdmin || ctx.scope === 'ORGANIZATION'),
        actorIsPlatformAdmin: Boolean(ctx.isPlatformAdmin),
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    this.events.emit({
      name: 'RolePermissionsUpdated',
      occurredAt: new Date().toISOString(),
      requestId: req.requestId,
      actorUserId: ctx.userId,
      organizationId: ctx.organizationId,
      schoolId: null,
      campusId: null,
      payload: { roleId: role.id, roleKey: role.key, count: role.permissions.length },
    });
    return { role };
  }

  @Post('rbac/roles/:roleId/permissions/reset')
  @HttpCode(200)
  resetRolePermissions(@Param('roleId') roleId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.assertOrgRbacManageAccess(ctx);
    const role = this.db.transaction(() =>
      this.rbac.resetRolePermissions({
        organizationId: ctx.organizationId!,
        roleId,
        actorIsOrganizationScope: Boolean(ctx.isPlatformAdmin || ctx.scope === 'ORGANIZATION'),
        actorIsPlatformAdmin: Boolean(ctx.isPlatformAdmin),
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    this.events.emit({
      name: 'RolePermissionsUpdated',
      occurredAt: new Date().toISOString(),
      requestId: req.requestId,
      actorUserId: ctx.userId,
      organizationId: ctx.organizationId,
      schoolId: null,
      campusId: null,
      payload: { roleId: role.id, roleKey: role.key, reset: true },
    });
    return { role };
  }

  @Get('schools/:schoolId/memberships')
  listSchoolMemberships(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId } = this.authz.assertSchoolAccess(ctx, schoolId);
    this.authz.assertPermission(ctx, 'membership.read');
    return { memberships: this.memberships.listSchoolMemberships(organizationId, schoolId) };
  }

  @Post('schools/:schoolId/memberships')
  @HttpCode(201)
  createSchoolMembership(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId } = this.authz.assertSchoolAccess(ctx, schoolId);
    this.authz.assertPermission(ctx, 'membership.create');
    const body = createMembershipSchema.parse(rawBody);
    const callerScope = this.getCallerRoleScope(ctx);

    if (body.roleKey === 'platform_admin' && !ctx.isPlatformAdmin) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only platform administrators can assign the Platform Administrator role.'
      );
    }
    if (body.roleKey === 'organization_admin' && !ctx.isPlatformAdmin && callerScope !== 'ORGANIZATION') {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only organization administrators can assign the Organization Administrator role.'
      );
    }
    if (callerScope === 'CAMPUS') {
      if (body.scope !== 'CAMPUS') {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Branch administrators can only assign branch-scoped memberships.'
        );
      }
      const allowedCampusIds = this.getAllowedCampusIdsForCtx(ctx, schoolId);
      const targetCampusIds = body.campusIds ?? [];
      if (
        allowedCampusIds &&
        (targetCampusIds.length === 0 || targetCampusIds.some((cid) => !allowedCampusIds.has(cid)))
      ) {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Branch administrators can only add members to their assigned branch.'
        );
      }
      const roleObj = this.rbac.getRoleByKey(body.roleKey, organizationId);
      if (!roleObj || roleObj.scopeDefault !== 'CAMPUS') {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Branch administrators can only assign branch-scoped roles.'
        );
      }
    }
    const policy = getContactVerificationPolicy(this.db);
    if (policy.requireEmail) {
      const secret = this.config.get().jwtAccessSecret;
      if (!verifyEmailVerificationProof(body.emailVerificationToken, ctx.userId, body.email, secret)) {
        throw new ApiError(
          400,
          'MEMBERSHIP_EMAIL_NOT_VERIFIED',
          `Verify the email "${body.email}" with an OTP code before adding this membership.`
        );
      }
    }

    const summary = this.db.transaction(() => {
      let user = this.identity.findRawByEmail(body.email);
      if (!user) {
        const tempPass = `Inv#${generateUuid()}A1`;
        const created = this.identity.createUser({
          email: body.email,
          password: tempPass,
          fullName: body.fullName?.trim() || body.email.split('@')[0],
        });
        user = this.identity.findRawById(created.id)!;
      }
      return this.memberships.addSchoolMembership({
        organizationId,
        schoolId,
        userId: user.id,
        scope: body.scope,
        campusIds: body.campusIds,
        roleKey: body.roleKey,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
    });

    return { membership: summary };
  }

  @Get('users/directory')
  listUsersDirectory(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      if (!ctx.organizationId) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Select an organization context first.');
      }
      this.authz.assertOrganizationAccess(ctx, ctx.organizationId);
      this.authz.assertPermission(ctx, 'membership.read');
    }

    return this.withDirectoryRead(ctx.userId, () => {
      const callerScope = this.getCallerRoleScope(ctx);
      const { organizationsById, organizations, schools, campuses, roles } = this.buildDirectoryRefsForCtx(ctx);
      const allowedSchoolIds = this.getAllowedSchoolIdsForCtx(ctx);

      const userIdSet = new Set<string>();
      if (callerScope === 'PLATFORM') {
        for (const u of this.db.tables.users) {
          if (u.deletedAt === null) userIdSet.add(u.id);
        }
      } else {
        if (callerScope === 'ORGANIZATION' && ctx.organizationId) {
          for (const tm of this.db.tables.organizationMemberships) {
            if (tm.deletedAt === null && tm.organizationId === ctx.organizationId) userIdSet.add(tm.userId);
          }
        }
        for (const sm of this.db.tables.schoolMemberships) {
          if (sm.deletedAt !== null || !allowedSchoolIds.has(sm.schoolId)) continue;
          if (callerScope === 'CAMPUS') {
            if (sm.scope !== 'CAMPUS') continue;
            const allowedCampusIds = this.getAllowedCampusIdsForCtx(ctx, sm.schoolId);
            if (allowedCampusIds) {
              const matchesCampus = this.db.tables.campusMemberships.some(
                (cm) =>
                  cm.schoolMembershipId === sm.id &&
                  cm.deletedAt === null &&
                  allowedCampusIds.has(cm.campusId)
              );
              if (!matchesCampus) continue;
            }
          }
          userIdSet.add(sm.userId);
        }
      }

      const users: PlatformUserSummary[] = Array.from(userIdSet)
        .map((id) => this.buildScopedUserSummary(ctx, id, organizationsById))
        .filter((u): u is PlatformUserSummary => u !== null)
        .sort((a, b) => a.fullName.localeCompare(b.fullName));

      return { users, organizations, schools, campuses, roles, callerScope };
    });
  }

  @Get('directory/candidates')
  searchUserCandidates(@Query() rawQuery: Record<string, unknown>, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      if (!ctx.organizationId) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Select an organization context first.');
      }
      this.authz.assertOrganizationAccess(ctx, ctx.organizationId);
      this.authz.assertPermission(ctx, 'membership.create');
    }

    const search = typeof rawQuery.search === 'string' ? rawQuery.search.trim().toLowerCase() : '';
    const rawType = typeof rawQuery.type === 'string' ? rawQuery.type.trim().toUpperCase() : 'ALL';
    const typeFilter: 'ALL' | 'STAFF' | 'STUDENT' | 'GUARDIAN' =
      rawType === 'STAFF' || rawType === 'STUDENT' || rawType === 'GUARDIAN' ? rawType : 'ALL';
    const rawLimit = Number(rawQuery.limit);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), 40) : 20;

    return this.withDirectoryRead(ctx.userId, () => {
      const callerScope = this.getCallerRoleScope(ctx);
      const allowedSchoolIds =
        callerScope === 'PLATFORM'
          ? new Set(this.db.tables.schools.filter((s) => s.deletedAt === null).map((s) => s.id))
          : this.getAllowedSchoolIdsForCtx(ctx);

      const orgById = new Map(
        this.db.tables.organizations.filter((o) => o.deletedAt === null).map((o) => [o.id, o])
      );
      const schoolById = new Map(
        this.db.tables.schools.filter((s) => s.deletedAt === null).map((s) => [s.id, s])
      );
      const campusById = new Map(
        this.db.tables.campuses.filter((c) => c.deletedAt === null).map((c) => [c.id, c])
      );
      const activeUsers = this.db.tables.users.filter((u) => u.deletedAt === null);
      const userById = new Map(activeUsers.map((u) => [u.id, u]));
      const userByEmail = new Map(
        activeUsers.map((u) => [u.email.trim().toLowerCase(), u])
      );

      const isCampusAllowed = (schoolId: string, campusId: string | null): boolean => {
        if (!allowedSchoolIds.has(schoolId)) return false;
        if (callerScope !== 'CAMPUS') return true;
        const allowedCampuses = this.getAllowedCampusIdsForCtx(ctx, schoolId);
        if (!allowedCampuses) return true;
        return Boolean(campusId && allowedCampuses.has(campusId));
      };

      const matches = (fields: Array<string | null | undefined>): boolean => {
        if (!search) return true;
        return fields.some((f) => f && f.toLowerCase().includes(search));
      };

      const candidates: Array<{
        id: string;
        entityType: 'STAFF' | 'STUDENT' | 'GUARDIAN';
        fullName: string;
        email: string | null;
        phone: string | null;
        code: string | null;
        schoolId: string;
        schoolName: string;
        campusId: string | null;
        campusName: string | null;
        organizationId: string;
        organizationName: string;
        subtitle: string;
        suggestedRoleKey: string;
        suggestedScope: 'SCHOOL' | 'CAMPUS';
        userId: string | null;
        alreadyHasAccount: boolean;
        existingUserCode: string | null;
        existingUserEmail: string | null;
      }> = [];

      if (typeFilter === 'ALL' || typeFilter === 'STAFF') {
        for (const st of this.db.tables.staffProfiles) {
          if (st.deletedAt !== null || !isCampusAllowed(st.schoolId, st.campusId)) continue;
          if (
            !matches([
              st.fullName,
              st.email,
              st.phone,
              st.staffNumber,
              st.nationalIdNumber,
              st.designation,
              st.department,
            ])
          ) {
            continue;
          }
          const linkedUser =
            (st.userId ? userById.get(st.userId) : undefined) ??
            (st.email ? userByEmail.get(st.email.trim().toLowerCase()) : undefined) ??
            null;
          const school = schoolById.get(st.schoolId);
          const campus = campusById.get(st.campusId);
          const org = orgById.get(st.organizationId);
          const isTeacherLike = /teach|tutor|lectur|instruct/i.test(st.designation ?? '');
          candidates.push({
            id: st.id,
            entityType: 'STAFF',
            fullName: st.fullName,
            email: st.email || null,
            phone: st.phone ?? null,
            code: st.staffNumber,
            schoolId: st.schoolId,
            schoolName: school?.name ?? 'School',
            campusId: st.campusId,
            campusName: campus?.name ?? null,
            organizationId: st.organizationId,
            organizationName: org?.name ?? 'Organization',
            subtitle: [st.designation, st.department, school?.name].filter(Boolean).join(' · '),
            suggestedRoleKey: isTeacherLike ? 'teacher' : 'teacher',
            suggestedScope: callerScope === 'CAMPUS' ? 'CAMPUS' : 'CAMPUS',
            userId: linkedUser?.id ?? st.userId ?? null,
            alreadyHasAccount: Boolean(linkedUser),
            existingUserCode: linkedUser?.userCode ?? null,
            existingUserEmail: linkedUser?.email ?? null,
          });
        }
      }

      if (typeFilter === 'ALL' || typeFilter === 'STUDENT') {
        for (const stu of this.db.tables.students) {
          if (stu.deletedAt !== null || !isCampusAllowed(stu.schoolId, stu.campusId)) continue;
          const fullName = [stu.firstName, stu.middleName, stu.lastName].filter(Boolean).join(' ');
          if (!matches([fullName, stu.admissionNumber, stu.gradeLevel, stu.stream, stu.nationalNemisUpi])) {
            continue;
          }
          const linkedUser = stu.userId ? (userById.get(stu.userId) ?? null) : null;
          const school = schoolById.get(stu.schoolId);
          const campus = campusById.get(stu.campusId);
          const org = orgById.get(stu.organizationId);
          candidates.push({
            id: stu.id,
            entityType: 'STUDENT',
            fullName,
            email: linkedUser?.email ?? null,
            phone: null,
            code: stu.admissionNumber,
            schoolId: stu.schoolId,
            schoolName: school?.name ?? 'School',
            campusId: stu.campusId,
            campusName: campus?.name ?? null,
            organizationId: stu.organizationId,
            organizationName: org?.name ?? 'Organization',
            subtitle: [
              [stu.gradeLevel, stu.stream].filter(Boolean).join(' '),
              school?.name,
            ]
              .filter(Boolean)
              .join(' · '),
            suggestedRoleKey: 'student',
            suggestedScope: callerScope === 'CAMPUS' ? 'CAMPUS' : 'SCHOOL',
            userId: linkedUser?.id ?? stu.userId ?? null,
            alreadyHasAccount: Boolean(linkedUser),
            existingUserCode: linkedUser?.userCode ?? null,
            existingUserEmail: linkedUser?.email ?? null,
          });
        }
      }

      if (typeFilter === 'ALL' || typeFilter === 'GUARDIAN') {
        const seenGuardianKeys = new Set<string>();
        const studentById = new Map(
          this.db.tables.students.filter((s) => s.deletedAt === null).map((s) => [s.id, s])
        );
        const childNamesByGuardianId = new Map<string, string[]>();
        for (const sg of this.db.tables.studentGuardians) {
          if (sg.deletedAt !== null) continue;
          const stu = studentById.get(sg.studentId);
          if (!stu) continue;
          const name = [stu.firstName, stu.lastName].filter(Boolean).join(' ');
          const list = childNamesByGuardianId.get(sg.guardianId) ?? [];
          list.push(name);
          childNamesByGuardianId.set(sg.guardianId, list);
        }

        for (const g of this.db.tables.guardians) {
          if (g.deletedAt !== null || !allowedSchoolIds.has(g.schoolId)) continue;
          const dedupeKey = `${g.userId ?? ''}|${(g.email ?? '').trim().toLowerCase()}|${g.phone.replace(/\D/g, '').slice(-9)}`;
          if (dedupeKey !== '||' && seenGuardianKeys.has(dedupeKey)) continue;
          const childNames = childNamesByGuardianId.get(g.id) ?? [];
          if (!matches([g.fullName, g.email, g.phone, g.nationalIdNumber, g.occupation, ...childNames])) {
            continue;
          }
          if (dedupeKey !== '||') seenGuardianKeys.add(dedupeKey);
          const linkedUser =
            (g.userId ? userById.get(g.userId) : undefined) ??
            (g.email ? userByEmail.get(g.email.trim().toLowerCase()) : undefined) ??
            null;
          const school = schoolById.get(g.schoolId);
          const org = orgById.get(g.organizationId);
          const childLabel =
            childNames.length > 0
              ? `Parent of ${childNames.slice(0, 2).join(', ')}${childNames.length > 2 ? ` +${childNames.length - 2}` : ''}`
              : 'No linked students yet';
          candidates.push({
            id: g.id,
            entityType: 'GUARDIAN',
            fullName: g.fullName,
            email: g.email || null,
            phone: g.phone || null,
            code: null,
            schoolId: g.schoolId,
            schoolName: school?.name ?? 'School',
            campusId: null,
            campusName: null,
            organizationId: g.organizationId,
            organizationName: org?.name ?? 'Organization',
            subtitle: [childLabel, school?.name].filter(Boolean).join(' · '),
            suggestedRoleKey: 'parent',
            suggestedScope: callerScope === 'CAMPUS' ? 'CAMPUS' : 'SCHOOL',
            userId: linkedUser?.id ?? g.userId ?? null,
            alreadyHasAccount: Boolean(linkedUser),
            existingUserCode: linkedUser?.userCode ?? null,
            existingUserEmail: linkedUser?.email ?? null,
          });
        }
      }

      // Rank candidates without accounts first, then exact prefix matches
      candidates.sort((a, b) => {
        if (a.alreadyHasAccount !== b.alreadyHasAccount) {
          return a.alreadyHasAccount ? 1 : -1;
        }
        if (search) {
          const aPrefix = a.fullName.toLowerCase().startsWith(search) ? 0 : 1;
          const bPrefix = b.fullName.toLowerCase().startsWith(search) ? 0 : 1;
          if (aPrefix !== bPrefix) return aPrefix - bPrefix;
        }
        return a.fullName.localeCompare(b.fullName);
      });

      return { items: candidates.slice(0, limit), total: candidates.length };
    });
  }

  @Post('users')
  @HttpCode(201)
  async createScopedUser(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      if (!ctx.organizationId) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Select an organization context first.');
      }
      this.authz.assertOrganizationAccess(ctx, ctx.organizationId);
      this.authz.assertPermission(ctx, 'membership.create');
    }

    const body = createPlatformUserSchema.parse(rawBody);
    const callerScope = this.getCallerRoleScope(ctx);

    if (callerScope !== 'PLATFORM') {
      if (body.roleKey === 'platform_admin') {
        throw new ApiError(
          403,
          'PLATFORM_ADMIN_REQUIRED',
          'Only platform administrators can assign the Platform Administrator role.'
        );
      }

      if (body.organizationId) {
        if (callerScope !== 'ORGANIZATION' || body.organizationId !== ctx.organizationId) {
          throw new ApiError(
            403,
            'FORBIDDEN_SCOPE',
            'Only organization administrators can add organization admins to their own organization.'
          );
        }
      } else if (!body.schoolId || !body.roleKey) {
        throw new ApiError(
          400,
          'ACCESS_SCOPE_REQUIRED',
          'Assign this new user to a school or branch within your authorized scope.'
        );
      }

      if (body.schoolId && body.roleKey) {
        const { organizationId } = this.authz.assertSchoolAccess(ctx, body.schoolId);
        const roleObj = this.rbac.getRoleByKey(body.roleKey, organizationId);
        if (!roleObj || (roleObj.organizationId && roleObj.organizationId !== organizationId)) {
          throw new ApiError(400, 'INVALID_ROLE', 'Selected role is not valid for this organization.');
        }
        if (callerScope === 'SCHOOL' && roleObj.key === 'organization_admin') {
          throw new ApiError(
            403,
            'FORBIDDEN_SCOPE',
            'Only organization administrators can assign the Organization Administrator role.'
          );
        }
        if (callerScope === 'CAMPUS') {
          if (body.scope !== 'CAMPUS') {
            throw new ApiError(
              403,
              'FORBIDDEN_SCOPE',
              'Branch administrators can only create branch-scoped users.'
            );
          }
          if (roleObj.scopeDefault !== 'CAMPUS') {
            throw new ApiError(
              403,
              'FORBIDDEN_SCOPE',
              'Branch administrators can only assign branch-scoped roles.'
            );
          }
          const allowedCampusIds = this.getAllowedCampusIdsForCtx(ctx, body.schoolId);
          const requestedCampusIds = body.campusIds ?? [];
          if (
            allowedCampusIds &&
            (requestedCampusIds.length === 0 ||
              requestedCampusIds.some((cid) => !allowedCampusIds.has(cid)))
          ) {
            throw new ApiError(
              403,
              'FORBIDDEN_SCOPE',
              'Branch administrators can only assign users to their own branch.'
            );
          }
        }
      }
    }

    const normalizedEmail = body.email.trim().toLowerCase();
    const jwtSecret = this.config.get().jwtAccessSecret;
    const requireEmail = Boolean(getContactVerificationPolicy(this.db).requireEmail);

    if (
      requireEmail &&
      !verifyEmailVerificationProof(body.emailVerificationToken, ctx.userId, normalizedEmail, jwtSecret)
    ) {
      throw new ApiError(
        400,
        'EMAIL_VERIFICATION_REQUIRED',
        'Please verify this email address with an OTP code before creating the user.'
      );
    }

    const emailVerified = Boolean(
      body.emailVerificationToken &&
        verifyEmailVerificationProof(body.emailVerificationToken, ctx.userId, normalizedEmail, jwtSecret)
    );

    const existing = this.identity.findRawByEmail(normalizedEmail);
    if (existing) {
      throw new ApiError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }

    const created = this.db.transaction(() => {
      const now = new Date().toISOString();
      const userId = generateUuid();
      const userCode = this.db.generateNextUserCode();
      this.db.insertUser({
        id: userId,
        userCode,
        email: normalizedEmail,
        passwordHash: hashPassword(body.password),
        fullName: body.fullName.trim(),
        status: body.status,
        isPlatformAdmin: false,
        mustChangePassword: true,
        emailVerified,
        emailVerifiedAt: emailVerified ? now : null,
        emailVerificationTokenHash: null,
        emailVerificationExpiresAt: null,
        twoFactorEnabled: false,
        twoFactorMethod: null,
        twoFactorSecretEncrypted: null,
        twoFactorEmailOtpHash: null,
        twoFactorEmailOtpExpiresAt: null,
        twoFactorRecoveryCodesHash: [],
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      let auditOrganizationId: string | null = ctx.organizationId ?? null;
      let auditSchoolId: string | null = null;
      let auditCampusId: string | null = null;
      let workspaceLabel: string | null = null;
      let roleLabel: string | null = null;

      if (body.organizationId) {
        const organization = this.organizations.getOrganizationById(body.organizationId);
        if (!organization) throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');
        auditOrganizationId = organization.id;
        workspaceLabel = organization.name;
        roleLabel = 'Organization Administrator';
        this.memberships.addOrganizationMembership({
          organizationId: organization.id,
          userId,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
      }

      if (body.schoolId && body.roleKey) {
        const school = this.organizations.getSchoolById(body.schoolId);
        if (!school) throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
        auditOrganizationId = school.organizationId;
        auditSchoolId = school.id;
        auditCampusId = body.scope === 'CAMPUS' ? (body.campusIds?.[0] ?? null) : null;
        const roleObj = this.rbac.getRoleByKey(body.roleKey, school.organizationId);
        workspaceLabel = school.name;
        roleLabel = roleObj?.name ?? body.roleKey;
        this.memberships.addSchoolMembership({
          organizationId: school.organizationId,
          schoolId: school.id,
          userId,
          scope: body.scope ?? 'SCHOOL',
          campusIds: body.scope === 'CAMPUS' ? (body.campusIds ?? []) : undefined,
          roleKey: body.roleKey,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
      }

      if (body.sourceEntityType && body.sourceEntityId) {
        const allowedForLink =
          callerScope === 'PLATFORM'
            ? null
            : this.getAllowedSchoolIdsForCtx(ctx);
        const canLinkSchool = (targetSchoolId: string) =>
          allowedForLink === null || allowedForLink.has(targetSchoolId);

        if (body.sourceEntityType === 'STAFF') {
          const st = this.db.tables.staffProfiles.find(
            (row) => row.id === body.sourceEntityId && row.deletedAt === null
          );
          if (st && canLinkSchool(st.schoolId)) {
            this.db.updateStaffProfile(st.id, st.schoolId, st.organizationId, { userId });
          }
        } else if (body.sourceEntityType === 'STUDENT') {
          const stu = this.db.tables.students.find(
            (row) => row.id === body.sourceEntityId && row.deletedAt === null
          );
          if (stu && canLinkSchool(stu.schoolId)) {
            this.db.updateStudent(stu.id, stu.schoolId, stu.organizationId, { userId });
          }
        } else if (body.sourceEntityType === 'GUARDIAN') {
          const primaryG = this.db.tables.guardians.find(
            (row) => row.id === body.sourceEntityId && row.deletedAt === null
          );
          if (primaryG && canLinkSchool(primaryG.schoolId)) {
            const pEmail = primaryG.email?.trim().toLowerCase() ?? '';
            const pDigits = primaryG.phone.replace(/\D/g, '').slice(-9);
            const matchesToLink = this.db.tables.guardians.filter((g) => {
              if (g.deletedAt !== null || !canLinkSchool(g.schoolId)) return false;
              if (g.id === primaryG.id) return true;
              if (pEmail && g.email && g.email.trim().toLowerCase() === pEmail) return true;
              if (pDigits.length >= 7 && g.phone.replace(/\D/g, '').slice(-9) === pDigits) return true;
              return false;
            });
            for (const g of matchesToLink) {
              this.db.updateGuardian(g.id, { userId });
            }
          }
        }
      }

      this.audit.record({
        organizationId: auditOrganizationId,
        schoolId: auditSchoolId,
        campusId: auditCampusId,
        actorUserId: ctx.userId,
        action: 'user.created',
        entityType: 'user',
        entityId: userId,
        metadata: {
          userCode,
          email: normalizedEmail,
          status: body.status,
          createdByScope: callerScope,
          mustChangePassword: true,
          emailVerified,
          initialOrganizationId: body.organizationId ?? null,
          initialSchoolId: body.schoolId ?? null,
          sourceEntityType: body.sourceEntityType ?? null,
          sourceEntityId: body.sourceEntityId ?? null,
        },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const organizationsById = new Map(
        this.db.tables.organizations.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
      );
      const user = this.buildScopedUserSummary(ctx, userId, organizationsById);
      return { user, userCode, workspaceLabel, roleLabel };
    });

    const emailDelivery = await this.mail.sendAccountCreatedEmail({
      to: normalizedEmail,
      fullName: body.fullName.trim(),
      userCode: created.userCode,
      temporaryPassword: body.password,
      workspaceLabel: created.workspaceLabel,
      roleLabel: created.roleLabel,
      baseUrl: getRequestBaseUrl(req),
    });

    return { user: created.user, emailDelivery };
  }

  @Get('users/:userId')
  getScopedUserById(@Param('userId') userId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      if (!ctx.organizationId) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Select an organization context first.');
      }
      this.authz.assertOrganizationAccess(ctx, ctx.organizationId);
      this.authz.assertPermission(ctx, 'membership.read');
    }

    return this.withDirectoryRead(ctx.userId, () => {
      const callerScope = this.getCallerRoleScope(ctx);
      if (callerScope !== 'PLATFORM') {
        const target = this.identity.findRawById(userId);
        if (!target) throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
        const allowedSchoolIds = this.getAllowedSchoolIdsForCtx(ctx);
        const visibleInOrganization =
          callerScope === 'ORGANIZATION' &&
          ctx.organizationId &&
          this.db.tables.organizationMemberships.some(
            (tm) => tm.userId === userId && tm.organizationId === ctx.organizationId && tm.deletedAt === null
          );
        const visibleInSchool = this.db.tables.schoolMemberships.some((sm) => {
          if (sm.userId !== userId || sm.deletedAt !== null || !allowedSchoolIds.has(sm.schoolId)) {
            return false;
          }
          if (callerScope === 'CAMPUS') {
            if (sm.scope !== 'CAMPUS') return false;
            const allowedCampusIds = this.getAllowedCampusIdsForCtx(ctx, sm.schoolId);
            if (!allowedCampusIds) return true;
            return this.db.tables.campusMemberships.some(
              (cm) =>
                cm.schoolMembershipId === sm.id &&
                cm.deletedAt === null &&
                allowedCampusIds.has(cm.campusId)
            );
          }
          return true;
        });
        if (!visibleInOrganization && !visibleInSchool) {
          throw new ApiError(403, 'FORBIDDEN_SCOPE', 'This user is outside your authorized scope.');
        }
      }

      const { organizationsById, organizations, schools, campuses, roles } = this.buildDirectoryRefsForCtx(ctx);
      const user = this.buildScopedUserSummary(ctx, userId, organizationsById);
      if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
      return { user, organizations, schools, campuses, roles, callerScope };
    });
  }

  @Patch('users/:userId')
  updateScopedUser(
    @Param('userId') userId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      if (!ctx.organizationId) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Select an organization context first.');
      }
      this.authz.assertOrganizationAccess(ctx, ctx.organizationId);
      this.authz.assertPermission(ctx, 'membership.create');
    }

    const body = updatePlatformUserSchema.parse(rawBody);
    if (userId === ctx.userId && body.status !== undefined && body.status !== 'ACTIVE') {
      throw new ApiError(
        400,
        'CANNOT_DISABLE_SELF',
        'You cannot suspend or deactivate your own account.'
      );
    }

    this.assertCanManageUserInScope(ctx, userId);

    return this.db.transaction(() => {
      const target = this.identity.findRawById(userId);
      if (!target) throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');

      const patch: { fullName?: string; status?: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED' } = {};
      if (body.fullName !== undefined) patch.fullName = body.fullName;
      if (body.status !== undefined) patch.status = body.status;

      const updated = this.db.updateUser(userId, patch);
      if (!updated) throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');

      this.audit.record({
        organizationId: ctx.isPlatformAdmin ? null : ctx.organizationId,
        schoolId: ctx.isPlatformAdmin || ctx.scope === 'ORGANIZATION' ? null : ctx.schoolId,
        campusId: ctx.scope === 'CAMPUS' ? ctx.campusId : null,
        actorUserId: ctx.userId,
        action: 'user.updated',
        entityType: 'user',
        entityId: userId,
        metadata: {
          previousFullName: target.fullName,
          fullName: updated.fullName,
          previousStatus: target.status,
          status: updated.status,
          ...(body.reason ? { reason: body.reason } : {}),
        },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      const organizationsById = new Map(
        this.db.tables.organizations.filter((t) => t.deletedAt === null).map((t) => [t.id, t])
      );
      const user = this.buildScopedUserSummary(ctx, userId, organizationsById);
      return { user };
    });
  }

  @Post('users/:userId/organization-memberships')
  @HttpCode(201)
  addScopedOrganizationMembership(
    @Param('userId') userId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = platformOrganizationMembershipSchema.parse(rawBody);
    const callerScope = this.getCallerRoleScope(ctx);
    if (callerScope !== 'PLATFORM' && (callerScope !== 'ORGANIZATION' || body.organizationId !== ctx.organizationId)) {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only platform or organization administrators can grant organization access.'
      );
    }
    if (callerScope !== 'PLATFORM') {
      this.authz.assertPermission(ctx, 'membership.role.assign');
    }

    const target = this.identity.findRawById(userId);
    if (!target) throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    const organization = this.organizations.getOrganizationById(body.organizationId);
    if (!organization) throw new ApiError(404, 'ORGANIZATION_NOT_FOUND', 'Organization not found.');

    const membership = this.db.transaction(() =>
      this.memberships.addOrganizationMembership({
        organizationId: organization.id,
        userId: target.id,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return {
      membership: {
        id: membership.id,
        organizationId: organization.id,
        organizationName: organization.name,
        organizationSlug: organization.slug,
        status: membership.status,
        createdAt: membership.createdAt,
      },
    };
  }

  @Patch('users/:userId/organization-memberships/:membershipId')
  updateScopedOrganizationMembership(
    @Param('userId') userId: string,
    @Param('membershipId') membershipId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = updateMembershipStatusSchema.parse(rawBody);
    const callerScope = this.getCallerRoleScope(ctx);
    if (callerScope !== 'PLATFORM' && callerScope !== 'ORGANIZATION') {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Forbidden.');
    }
    if (callerScope !== 'PLATFORM') {
      this.authz.assertPermission(ctx, 'membership.role.assign');
    }

    return this.db.transaction(() => {
      const existing = this.db.tables.organizationMemberships.find(
        (m) => m.id === membershipId && m.userId === userId && m.deletedAt === null
      );
      if (!existing) {
        throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Organization membership not found.');
      }
      if (callerScope !== 'PLATFORM' && existing.organizationId !== ctx.organizationId) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-organization access denied.');
      }
      const updated = this.db.updateOrganizationMembership(existing.id, { status: body.status });
      this.audit.record({
        organizationId: existing.organizationId,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'organization_membership.updated',
        entityType: 'organization_membership',
        entityId: existing.id,
        metadata: { userId, previousStatus: existing.status, status: body.status },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return { membership: updated };
    });
  }

  @Delete('users/:userId/organization-memberships/:membershipId')
  removeScopedOrganizationMembership(
    @Param('userId') userId: string,
    @Param('membershipId') membershipId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const callerScope = this.getCallerRoleScope(ctx);
    if (callerScope !== 'PLATFORM' && callerScope !== 'ORGANIZATION') {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Forbidden.');
    }
    if (callerScope !== 'PLATFORM') {
      this.authz.assertPermission(ctx, 'membership.role.assign');
    }

    return this.db.transaction(() => {
      const existing = this.db.tables.organizationMemberships.find(
        (m) => m.id === membershipId && m.userId === userId && m.deletedAt === null
      );
      if (!existing) {
        throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Organization membership not found.');
      }
      if (callerScope !== 'PLATFORM' && existing.organizationId !== ctx.organizationId) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Cross-organization access denied.');
      }
      this.db.softDeleteOrganizationMembership(existing.id);
      this.audit.record({
        organizationId: existing.organizationId,
        schoolId: null,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'organization_membership.removed',
        entityType: 'organization_membership',
        entityId: existing.id,
        metadata: { userId },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return { ok: true };
    });
  }

  @Post('users/:userId/school-memberships')
  @HttpCode(201)
  addScopedSchoolMembership(
    @Param('userId') userId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = platformSchoolMembershipSchema.parse(rawBody);
    const callerScope = this.getCallerRoleScope(ctx);
    if (callerScope !== 'PLATFORM') {
      this.authz.assertPermission(ctx, 'membership.create');
      this.authz.assertSchoolAccess(ctx, body.schoolId);
    }

    const target = this.identity.findRawById(userId);
    if (!target) throw new ApiError(404, 'USER_NOT_FOUND', 'User account not found.');
    const school = this.organizations.getSchoolById(body.schoolId);
    if (!school) throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');

    if (callerScope !== 'PLATFORM') {
      const roleObj = this.rbac.getRoleByKey(body.roleKey, school.organizationId);
      if (!roleObj || roleObj.key === 'platform_admin') {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Role cannot be assigned in your scope.');
      }
      if (callerScope === 'SCHOOL' && roleObj.key === 'organization_admin') {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only org admins can assign Organization Admin.');
      }
      if (callerScope === 'CAMPUS') {
        if (body.scope !== 'CAMPUS' || roleObj.scopeDefault !== 'CAMPUS') {
          throw new ApiError(
            403,
            'FORBIDDEN_SCOPE',
            'Branch administrators can only assign branch-scoped roles.'
          );
        }
        const allowedCampusIds = this.getAllowedCampusIdsForCtx(ctx, school.id);
        const requested = body.campusIds ?? [];
        if (
          allowedCampusIds &&
          (requested.length === 0 || requested.some((cid) => !allowedCampusIds.has(cid)))
        ) {
          throw new ApiError(
            403,
            'FORBIDDEN_SCOPE',
            'Branch administrators can only assign their own branch.'
          );
        }
      }
    }

    const summary = this.db.transaction(() =>
      this.memberships.addSchoolMembership({
        organizationId: school.organizationId,
        schoolId: school.id,
        userId: target.id,
        scope: body.scope,
        campusIds: body.campusIds,
        roleKey: body.roleKey,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    const row = this.memberships.getSchoolMembershipById(summary.id);
    return { membership: row ? this.buildScopedMembershipSummary(row) : summary };
  }

  @Patch('memberships/:membershipId')
  updateScopedSchoolMembership(
    @Param('membershipId') membershipId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const callerScope = this.getCallerRoleScope(ctx);
    const body = updateMembershipSchema.parse(rawBody);

    return this.db.transaction(() => {
      const existing = this.memberships.getSchoolMembershipById(membershipId);
      if (!existing) {
        throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
      }
      if (callerScope !== 'PLATFORM') {
        this.authz.assertSchoolAccess(ctx, existing.schoolId);
        this.authz.assertPermission(ctx, 'membership.role.assign');
      }

      const targetSchool = body.schoolId
        ? this.organizations.getSchoolById(body.schoolId)
        : this.organizations.getSchoolById(existing.schoolId);
      if (!targetSchool) {
        throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'Target school not found.');
      }
      if (callerScope !== 'PLATFORM') {
        this.authz.assertSchoolAccess(ctx, targetSchool.id);
      }

      const nextScope = body.scope ?? existing.scope;
      const nextStatus = body.status ?? existing.status;

      if (callerScope === 'CAMPUS') {
        if (existing.scope !== 'CAMPUS' || nextScope !== 'CAMPUS') {
          throw new ApiError(
            403,
            'FORBIDDEN_SCOPE',
            'Branch administrators can only manage branch-scoped memberships.'
          );
        }
        const allowedCampusIds = this.getAllowedCampusIdsForCtx(ctx, existing.schoolId);
        if (allowedCampusIds) {
          const existingCampuses = this.db.tables.campusMemberships
            .filter((cm) => cm.schoolMembershipId === existing.id && cm.deletedAt === null)
            .map((cm) => cm.campusId);
          if (!existingCampuses.some((cid) => allowedCampusIds.has(cid))) {
            throw new ApiError(
              403,
              'FORBIDDEN_SCOPE',
              'Branch administrators can only manage memberships assigned to their branch.'
            );
          }
          if (
            body.campusIds !== undefined &&
            (body.campusIds.length === 0 || body.campusIds.some((cid) => !allowedCampusIds.has(cid)))
          ) {
            throw new ApiError(
              403,
              'FORBIDDEN_SCOPE',
              'Branch administrators can only assign memberships to their own branch.'
            );
          }
        }
      }

      const updated = this.db.updateSchoolMembership(existing.id, {
        organizationId: targetSchool.organizationId,
        schoolId: targetSchool.id,
        scope: nextScope,
        status: nextStatus,
      });
      if (!updated) throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');

      const schoolChanged = targetSchool.id !== existing.schoolId;
      if (nextScope === 'SCHOOL') {
        this.db.replaceCampusMemberships(updated.id, targetSchool.organizationId, targetSchool.id, []);
      } else if (body.campusIds !== undefined || schoolChanged) {
        let targetCampusIds = body.campusIds ?? [];
        if (targetCampusIds.length === 0) {
          const def = this.organizations.getDefaultCampus(targetSchool.organizationId, targetSchool.id);
          if (def) targetCampusIds = [def.id];
        }
        this.db.replaceCampusMemberships(
          updated.id,
          targetSchool.organizationId,
          targetSchool.id,
          targetCampusIds
        );
      }

      if (body.roleIds !== undefined) {
        const uniqueRoleIds = Array.from(new Set(body.roleIds));
        const validRoles = uniqueRoleIds.map((rid) => {
          const r = this.rbac.getRoleById(rid);
          if (!r || (r.organizationId != null && r.organizationId !== targetSchool.organizationId)) {
            throw new ApiError(
              400,
              'INVALID_ROLE',
              'One or more selected roles are not valid for the target organization.'
            );
          }
          if (callerScope !== 'PLATFORM' && r.key === 'platform_admin') {
            throw new ApiError(
              403,
              'PLATFORM_ADMIN_REQUIRED',
              'Only platform administrators can assign the Platform Administrator role.'
            );
          }
          if (callerScope !== 'PLATFORM' && callerScope !== 'ORGANIZATION' && r.key === 'organization_admin') {
            throw new ApiError(
              403,
              'FORBIDDEN_SCOPE',
              'Only organization administrators can assign the Organization Administrator role.'
            );
          }
          if (
            callerScope === 'CAMPUS' &&
            r.scopeDefault !== 'CAMPUS' &&
            !['student', 'parent', 'user'].includes(r.key)
          ) {
            throw new ApiError(
              403,
              'FORBIDDEN_SCOPE',
              'Branch administrators can only assign branch-scoped roles.'
            );
          }
          return r;
        });

        const existingRoleLinks = this.db.tables.membershipRoles.filter(
          (mr) => mr.schoolMembershipId === updated.id
        );
        const existingRoleIds = new Set(existingRoleLinks.map((mr) => mr.roleId));
        const nextRoleIds = new Set(validRoles.map((r) => r.id));

        for (const oldLink of existingRoleLinks) {
          if (!nextRoleIds.has(oldLink.roleId)) {
            this.db.deleteMembershipRole(updated.id, oldLink.roleId);
          }
        }
        const now = new Date().toISOString();
        for (const role of validRoles) {
          if (!existingRoleIds.has(role.id)) {
            this.db.insertMembershipRole({
              id: generateUuid(),
              schoolMembershipId: updated.id,
              roleId: role.id,
              grantedBy: ctx.userId,
              grantedAt: now,
            });
          }
        }
      }

      this.audit.record({
        organizationId: updated.organizationId,
        schoolId: updated.schoolId,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'membership.updated',
        entityType: 'school_membership',
        entityId: updated.id,
        metadata: {
          userId: updated.userId,
          schoolId: updated.schoolId,
          scope: updated.scope,
          status: updated.status,
          campusCount: body.campusIds?.length,
          roleCount: body.roleIds?.length,
        },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });

      return { membership: this.buildScopedMembershipSummary(updated) };
    });
  }

  @Delete('memberships/:membershipId')
  removeScopedSchoolMembership(
    @Param('membershipId') membershipId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const callerScope = this.getCallerRoleScope(ctx);

    return this.db.transaction(() => {
      const existing = this.memberships.getSchoolMembershipById(membershipId);
      if (!existing) {
        throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
      }
      if (callerScope !== 'PLATFORM') {
        this.authz.assertSchoolAccess(ctx, existing.schoolId);
        this.authz.assertPermission(ctx, 'membership.role.assign');
      }
      this.db.softDeleteSchoolMembership(existing.id);
      this.audit.record({
        organizationId: existing.organizationId,
        schoolId: existing.schoolId,
        campusId: null,
        actorUserId: ctx.userId,
        action: 'membership.removed',
        entityType: 'school_membership',
        entityId: existing.id,
        metadata: { userId: existing.userId },
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return { ok: true };
    });
  }

  @Post('memberships/:id/roles')
  @HttpCode(200)
  assignRole(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const membership = this.memberships.getSchoolMembershipById(id);
    if (!membership) throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
    this.authz.assertSchoolAccess(ctx, membership.schoolId);
    this.authz.assertPermission(ctx, 'membership.role.assign');
    const body = assignRoleSchema.parse(rawBody);
    const targetRole = body.roleId
      ? this.rbac.getRoleById(body.roleId)
      : body.roleKey
      ? this.rbac.getRoleByKey(body.roleKey, membership.organizationId)
      : null;
    if (targetRole?.key === 'platform_admin' && !ctx.isPlatformAdmin) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only platform administrators can assign the Platform Administrator role.'
      );
    }
    if (targetRole?.key === 'organization_admin' && !ctx.isPlatformAdmin && ctx.scope !== 'ORGANIZATION') {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only organization administrators can assign the Organization Administrator role.'
      );
    }
    if (!ctx.isPlatformAdmin && ctx.scope === 'CAMPUS') {
      if (membership.scope !== 'CAMPUS') {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Branch administrators can only manage roles on branch-scoped memberships.'
        );
      }
      const allowedCampusIds = this.getAllowedCampusIdsForCtx(ctx, membership.schoolId);
      if (allowedCampusIds) {
        const inCampus = this.db.tables.campusMemberships.some(
          (cm) => cm.schoolMembershipId === membership.id && cm.deletedAt === null && allowedCampusIds.has(cm.campusId)
        );
        if (!inCampus) {
          throw new ApiError(
            403,
            'FORBIDDEN_SCOPE',
            'Branch administrators can only manage memberships assigned to their branch.'
          );
        }
      }
      if (
        targetRole &&
        targetRole.scopeDefault !== 'CAMPUS' &&
        !['student', 'parent', 'user'].includes(targetRole.key)
      ) {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Branch administrators can only assign branch-scoped roles.'
        );
      }
    }

    const role = this.db.transaction(() =>
      this.rbac.assignRole({
        schoolMembershipId: membership.id,
        roleId: body.roleId,
        roleKey: body.roleKey,
        organizationId: membership.organizationId,
        schoolId: membership.schoolId,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { role };
  }

  @Delete('memberships/:id/roles/:roleId')
  removeRole(
    @Param('id') id: string,
    @Param('roleId') roleId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const membership = this.memberships.getSchoolMembershipById(id);
    if (!membership) throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
    this.authz.assertSchoolAccess(ctx, membership.schoolId);
    this.authz.assertPermission(ctx, 'membership.role.assign');
    const targetRole = this.rbac.getRoleById(roleId);
    if (targetRole?.key === 'platform_admin' && !ctx.isPlatformAdmin) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only platform administrators can remove the Platform Administrator role.'
      );
    }
    if (targetRole?.key === 'organization_admin' && !ctx.isPlatformAdmin && ctx.scope !== 'ORGANIZATION') {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only organization administrators can remove the Organization Administrator role.'
      );
    }
    if (!ctx.isPlatformAdmin && ctx.scope === 'CAMPUS') {
      if (membership.scope !== 'CAMPUS') {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Branch administrators can only manage roles on branch-scoped memberships.'
        );
      }
      const allowedCampusIds = this.getAllowedCampusIdsForCtx(ctx, membership.schoolId);
      if (allowedCampusIds) {
        const inCampus = this.db.tables.campusMemberships.some(
          (cm) => cm.schoolMembershipId === membership.id && cm.deletedAt === null && allowedCampusIds.has(cm.campusId)
        );
        if (!inCampus) {
          throw new ApiError(
            403,
            'FORBIDDEN_SCOPE',
            'Branch administrators can only manage memberships assigned to their branch.'
          );
        }
      }
      if (
        targetRole &&
        targetRole.scopeDefault !== 'CAMPUS' &&
        !['student', 'parent', 'user'].includes(targetRole.key)
      ) {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Branch administrators can only remove branch-scoped roles.'
        );
      }
    }

    this.db.transaction(() =>
      this.rbac.removeRole({
        schoolMembershipId: membership.id,
        roleId,
        organizationId: membership.organizationId,
        schoolId: membership.schoolId,
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { ok: true };
  }

  @Get('audit-logs')
  queryAuditLogs(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.organizationId && !ctx.isPlatformAdmin) {
      return { items: [], total: 0 };
    }
    this.authz.assertPermission(ctx, 'audit.read');
    const query = auditQuerySchema.parse(rawQuery);
    return this.audit.query({
      organizationId: ctx.isPlatformAdmin && !ctx.organizationId ? null : ctx.organizationId,
      schoolId: ctx.isPlatformAdmin || ctx.scope === 'ORGANIZATION' ? null : ctx.schoolId,
      campusIds: !ctx.isPlatformAdmin && ctx.scope === 'CAMPUS' && ctx.campusId ? [ctx.campusId] : null,
      action: query.action,
      entityType: query.entityType,
      search: query.search,
      limit: query.limit,
      offset: query.offset,
    });
  }

  @Post('verification/isolation-suite')
  @HttpCode(200)
  runVerification(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertPlatformAdmin(ctx);
    return runIsolationSuite();
  }
}
