import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { switchContextSchema, updateProfileSchema } from '../../../../../shared/schemas.ts';
import type { DarasaDatabase } from '../../../core/db.ts';
import { ApiError } from '../../../core/errors.ts';
import type { DomainEventBus } from '../../../core/eventBus.ts';
import type { AuditService } from '../../audit/public.ts';
import type { AuthzService } from '../../authz/public.ts';
import type { IdentityService } from '../public.ts';
import type { MembershipService } from '../../memberships/public.ts';
import { JwtAuthGuard } from '../../../common/guards/auth.guard.ts';
import {
  getAuthContext,
  parseActiveRoleHeader,
  type AuthFastifyRequest,
} from '../../../common/utils/http.helpers.ts';
import { TOKENS } from '../../../common/constants/tokens.ts';

@Controller()
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(
    @Inject(TOKENS.DB) private readonly db: DarasaDatabase,
    @Inject(TOKENS.EVENTS) private readonly events: DomainEventBus,
    @Inject(TOKENS.AUDIT) private readonly audit: AuditService,
    @Inject(TOKENS.IDENTITY) private readonly identity: IdentityService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService
  ) {}

  @Get('users/me')
  getMe(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const user = {
      ...this.identity.getSafeUser(ctx.userId),
      isPlatformAdmin: Boolean(ctx.isPlatformAdmin),
      isPlatformAdminAccount: Boolean(ctx.isPlatformAdminAccount || ctx.isPlatformAdmin),
    };
    return { user, activeContext: ctx };
  }

  @Patch('users/me')
  updateMe(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = updateProfileSchema.parse(rawBody);
    const user = this.db.transaction(() => {
      const updated = this.identity.updateProfile(ctx.userId, {
        fullName: body.fullName,
        avatarUrl: body.avatarUrl,
      });
      this.audit.record({
        tenantId: ctx.tenantId,
        schoolId: ctx.schoolId,
        campusId: ctx.campusId,
        actorUserId: ctx.userId,
        action: 'user.profile.updated',
        entityType: 'user',
        entityId: ctx.userId,
        metadata: {
          fullName: updated.fullName,
          ...(body.avatarUrl !== undefined ? { hasAvatar: Boolean(updated.avatarUrl) } : {}),
        },
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      return updated;
    });
    return { user };
  }

  @Get('users/me/sessions')
  listSessions(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return { sessions: this.identity.listSessionsForUser(ctx.userId, ctx.sessionId) };
  }

  @Post('users/me/sessions/:sessionId/revoke')
  @HttpCode(200)
  revokeSession(@Param('sessionId') sessionId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const target = this.identity.getSessionById(sessionId);
    if (!target || target.userId !== ctx.userId) {
      throw new ApiError(404, 'SESSION_NOT_FOUND', 'Session not found.');
    }
    this.db.transaction(() => {
      this.identity.revokeSession(target.id);
      this.audit.record({
        tenantId: ctx.tenantId,
        schoolId: ctx.schoolId,
        campusId: ctx.campusId,
        actorUserId: ctx.userId,
        action: 'session.revoked',
        entityType: 'session',
        entityId: target.id,
        metadata: {},
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
    });
    return { ok: true };
  }

  @Get('me/contexts')
  getContexts(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return { contexts: this.memberships.getAuthorizedContextsForUser(ctx.userId) };
  }

  @Post('me/contexts/switch')
  @HttpCode(200)
  switchContext(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const current = getAuthContext(req);
    const body = switchContextSchema.parse(rawBody);
    const nextCtx = this.authz.resolveContext({
      userId: current.userId,
      sessionId: current.sessionId,
      requestedTenantId: body.tenantId,
      requestedSchoolId: body.schoolId ?? null,
      requestedCampusId: body.campusId ?? null,
      requestedRoleKey: parseActiveRoleHeader(req),
      correlationId: req.correlationId,
      ip: current.ip,
      userAgent: current.userAgent,
    });

    this.db.transaction(() => {
      this.audit.record({
        tenantId: nextCtx.tenantId,
        schoolId: nextCtx.schoolId,
        campusId: nextCtx.campusId,
        actorUserId: nextCtx.userId,
        action: 'context.switched',
        entityType: 'context',
        entityId: `${nextCtx.tenantId}:${nextCtx.schoolId ?? '*'}:${nextCtx.campusId ?? '*'}`,
        metadata: { scope: nextCtx.scope, roleKeys: nextCtx.roleKeys },
        correlationId: req.correlationId,
        ip: nextCtx.ip,
        userAgent: nextCtx.userAgent,
      });
    });

    this.events.emit({
      name: 'ContextSwitched',
      occurredAt: new Date().toISOString(),
      correlationId: req.correlationId,
      actorUserId: nextCtx.userId,
      tenantId: nextCtx.tenantId,
      schoolId: nextCtx.schoolId,
      campusId: nextCtx.campusId,
      payload: { scope: nextCtx.scope },
    });

    return { activeContext: nextCtx };
  }
}
