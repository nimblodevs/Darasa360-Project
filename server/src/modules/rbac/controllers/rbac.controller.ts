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
  createRoleSchema,
  updateRolePermissionsSchema,
  updateRoleSchema,
} from '../../../../../shared/schemas.ts';
import type { ConfigService } from '../../../config/config.service.ts';
import { generateUuid } from '../../../core/crypto.ts';
import type { DarasaDatabase } from '../../../core/db.ts';
import { ApiError } from '../../../core/errors.ts';
import type { DomainEventBus } from '../../../core/eventBus.ts';
import type { AuditService } from '../../audit/public.ts';
import type { AuthzService } from '../../authz/public.ts';
import type { IdentityService } from '../../identity/public.ts';
import { runIsolationSuite } from '../../isolation/public.ts';
import type { MembershipService } from '../../memberships/public.ts';
import {
  LOCKED_PLATFORM_ADMIN_PERMISSIONS,
  LOCKED_TENANT_ADMIN_PERMISSIONS,
  type RbacService,
} from '../public.ts';
import { JwtAuthGuard } from '../../../common/guards/auth.guard.ts';
import {
  getContactVerificationPolicy,
  verifyEmailVerificationProof,
} from '../../../common/utils/contact-verification.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../../common/utils/http.helpers.ts';
import { TOKENS } from '../../../common/constants/tokens.ts';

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
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService
  ) {}

  @Get('rbac/roles')
  listRoles(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.isPlatformAdmin) {
      if (!ctx.tenantId) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Select an organization context first.');
      }
      this.authz.assertTenantAccess(ctx, ctx.tenantId);
      this.authz.assertPermission(ctx, 'membership.read');
    }
    return {
      roles: this.rbac.listRoles(ctx.tenantId),
      permissions: this.rbac.listPermissions(),
      lockedTenantAdminPermissions: LOCKED_TENANT_ADMIN_PERMISSIONS,
      lockedPlatformAdminPermissions: LOCKED_PLATFORM_ADMIN_PERMISSIONS,
    };
  }

  @Post('rbac/roles')
  @HttpCode(201)
  createRole(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.tenantId) {
      throw new ApiError(400, 'CONTEXT_REQUIRED', 'Select an organization context first.');
    }
    this.authz.assertTenantAccess(ctx, ctx.tenantId);
    this.authz.assertPermission(ctx, 'membership.role.assign');
    const body = createRoleSchema.parse(rawBody);
    const role = this.db.transaction(() =>
      this.rbac.createCustomRole({
        tenantId: ctx.tenantId!,
        name: body.name,
        key: body.key,
        description: body.description,
        scopeDefault: body.scopeDefault,
        permissionKeys: body.permissionKeys,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    this.events.emit({
      name: 'RoleCreated',
      occurredAt: new Date().toISOString(),
      correlationId: req.correlationId,
      actorUserId: ctx.userId,
      tenantId: ctx.tenantId,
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
    if (!ctx.tenantId) {
      throw new ApiError(400, 'CONTEXT_REQUIRED', 'Select an organization context first.');
    }
    this.authz.assertTenantAccess(ctx, ctx.tenantId);
    this.authz.assertPermission(ctx, 'membership.role.assign');
    const body = updateRoleSchema.parse(rawBody);
    const role = this.db.transaction(() =>
      this.rbac.updateCustomRole({
        tenantId: ctx.tenantId!,
        roleId,
        patch: body,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    this.events.emit({
      name: 'RoleUpdated',
      occurredAt: new Date().toISOString(),
      correlationId: req.correlationId,
      actorUserId: ctx.userId,
      tenantId: ctx.tenantId,
      schoolId: null,
      campusId: null,
      payload: { roleId: role.id, roleKey: role.key },
    });
    return { role };
  }

  @Delete('rbac/roles/:roleId')
  deleteRole(@Param('roleId') roleId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.tenantId) {
      throw new ApiError(400, 'CONTEXT_REQUIRED', 'Select an organization context first.');
    }
    this.authz.assertTenantAccess(ctx, ctx.tenantId);
    this.authz.assertPermission(ctx, 'membership.role.assign');
    const result = this.db.transaction(() =>
      this.rbac.deleteCustomRole({
        tenantId: ctx.tenantId!,
        roleId,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    this.events.emit({
      name: 'RoleDeleted',
      occurredAt: new Date().toISOString(),
      correlationId: req.correlationId,
      actorUserId: ctx.userId,
      tenantId: ctx.tenantId,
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
    if (!ctx.tenantId) {
      throw new ApiError(400, 'CONTEXT_REQUIRED', 'Select an organization context first.');
    }
    this.authz.assertTenantAccess(ctx, ctx.tenantId);
    this.authz.assertPermission(ctx, 'membership.role.assign');
    const body = updateRolePermissionsSchema.parse(rawBody);
    const role = this.db.transaction(() =>
      this.rbac.updateRolePermissions({
        tenantId: ctx.tenantId!,
        roleId,
        permissionKeys: body.permissionKeys,
        actorIsTenantScope: Boolean(ctx.isPlatformAdmin || ctx.scope === 'TENANT'),
        actorIsPlatformAdmin: Boolean(ctx.isPlatformAdmin),
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    this.events.emit({
      name: 'RolePermissionsUpdated',
      occurredAt: new Date().toISOString(),
      correlationId: req.correlationId,
      actorUserId: ctx.userId,
      tenantId: ctx.tenantId,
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
    if (!ctx.tenantId) {
      throw new ApiError(400, 'CONTEXT_REQUIRED', 'Select an organization context first.');
    }
    this.authz.assertTenantAccess(ctx, ctx.tenantId);
    this.authz.assertPermission(ctx, 'membership.role.assign');
    const role = this.db.transaction(() =>
      this.rbac.resetRolePermissions({
        tenantId: ctx.tenantId!,
        roleId,
        actorIsTenantScope: Boolean(ctx.isPlatformAdmin || ctx.scope === 'TENANT'),
        actorIsPlatformAdmin: Boolean(ctx.isPlatformAdmin),
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    this.events.emit({
      name: 'RolePermissionsUpdated',
      occurredAt: new Date().toISOString(),
      correlationId: req.correlationId,
      actorUserId: ctx.userId,
      tenantId: ctx.tenantId,
      schoolId: null,
      campusId: null,
      payload: { roleId: role.id, roleKey: role.key, reset: true },
    });
    return { role };
  }

  @Get('schools/:schoolId/memberships')
  listSchoolMemberships(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { tenantId } = this.authz.assertSchoolAccess(ctx, schoolId);
    this.authz.assertPermission(ctx, 'membership.read');
    return { memberships: this.memberships.listSchoolMemberships(tenantId, schoolId) };
  }

  @Post('schools/:schoolId/memberships')
  @HttpCode(201)
  createSchoolMembership(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { tenantId } = this.authz.assertSchoolAccess(ctx, schoolId);
    this.authz.assertPermission(ctx, 'membership.create');
    const body = createMembershipSchema.parse(rawBody);
    if (body.roleKey === 'platform_admin' && !ctx.isPlatformAdmin) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only platform administrators can assign the Platform Administrator role.'
      );
    }
    if (body.roleKey === 'tenant_admin' && !ctx.isPlatformAdmin && ctx.scope !== 'TENANT') {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only organization administrators can assign the Organization Administrator role.'
      );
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
        tenantId,
        schoolId,
        userId: user.id,
        scope: body.scope,
        campusIds: body.campusIds,
        roleKey: body.roleKey,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
    });

    return { membership: summary };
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
      ? this.rbac.getRoleByKey(body.roleKey, membership.tenantId)
      : null;
    if (targetRole?.key === 'platform_admin' && !ctx.isPlatformAdmin) {
      throw new ApiError(
        403,
        'PLATFORM_ADMIN_REQUIRED',
        'Only platform administrators can assign the Platform Administrator role.'
      );
    }
    if (targetRole?.key === 'tenant_admin' && !ctx.isPlatformAdmin && ctx.scope !== 'TENANT') {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only organization administrators can assign the Organization Administrator role.'
      );
    }

    const role = this.db.transaction(() =>
      this.rbac.assignRole({
        schoolMembershipId: membership.id,
        roleId: body.roleId,
        roleKey: body.roleKey,
        tenantId: membership.tenantId,
        schoolId: membership.schoolId,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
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
    if (targetRole?.key === 'tenant_admin' && !ctx.isPlatformAdmin && ctx.scope !== 'TENANT') {
      throw new ApiError(
        403,
        'FORBIDDEN_SCOPE',
        'Only organization administrators can remove the Organization Administrator role.'
      );
    }

    this.db.transaction(() =>
      this.rbac.removeRole({
        schoolMembershipId: membership.id,
        roleId,
        tenantId: membership.tenantId,
        schoolId: membership.schoolId,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      })
    );
    return { ok: true };
  }

  @Get('audit-logs')
  queryAuditLogs(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    if (!ctx.tenantId && !ctx.isPlatformAdmin) {
      return { items: [], total: 0 };
    }
    this.authz.assertPermission(ctx, 'audit.read');
    const query = auditQuerySchema.parse(rawQuery);
    return this.audit.query({
      tenantId: ctx.isPlatformAdmin && !ctx.tenantId ? null : ctx.tenantId,
      schoolId: ctx.isPlatformAdmin || ctx.scope === 'TENANT' ? null : ctx.schoolId,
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
