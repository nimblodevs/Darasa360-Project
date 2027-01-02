import {
  Body,
  Controller,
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
import { TOKENS } from '../../common/constants/tokens.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  getAuthContext,
  resolveSchoolScopeAndPermission,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import type { AuthzService } from '../authz/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import {
  checkInPreInvitedSchema,
  executeStudentReleaseSchema,
  issueStudentGatePassSchema,
  preInviteVisitorSchema,
  updateRetentionPolicySchema,
  walkInCheckInSchema,
} from './visitors.schema.ts';
import type { VisitorsService } from './visitors.service.ts';

@Controller('v1/visitors')
@UseGuards(JwtAuthGuard)
export class VisitorsController {
  constructor(
    @Inject(TOKENS.VISITORS) private readonly visitors: VisitorsService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId/passes')
  listPasses(
    @Param('schoolId') schoolId: string,
    @Query('activeOnly') activeOnly: string | undefined,
    @Query('kind') kind: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'visitors.read',
      this.authz,
      this.memberships
    );
    return {
      passes: this.visitors.listPasses(schoolId, allowedCampusIds, {
        activeOnly: activeOnly === 'true',
        kind: kind === 'PRE_INVITED' || kind === 'WALK_IN' ? kind : undefined,
      }),
    };
  }

  @Post('schools/:schoolId/pre-invite')
  @HttpCode(201)
  preInvite(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'visitors.manage',
      this.authz,
      this.memberships
    );
    const body = preInviteVisitorSchema.parse(rawBody);
    return {
      pass: this.visitors.preInvite(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        body
      ),
    };
  }

  @Post('schools/:schoolId/check-in/walk-in')
  @HttpCode(201)
  walkInCheckIn(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'visitors.gate.operate',
      this.authz,
      this.memberships
    );
    const body = walkInCheckInSchema.parse(rawBody);
    return {
      pass: this.visitors.walkInCheckIn(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        body
      ),
    };
  }

  @Post('schools/:schoolId/check-in/pre-invited')
  checkInPreInvited(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'visitors.gate.operate',
      this.authz,
      this.memberships
    );
    const body = checkInPreInvitedSchema.parse(rawBody);
    return {
      pass: this.visitors.checkInPreInvited(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        body
      ),
    };
  }

  @Post('schools/:schoolId/passes/:passId/check-out')
  checkOut(
    @Param('schoolId') schoolId: string,
    @Param('passId') passId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'visitors.gate.operate',
      this.authz,
      this.memberships
    );
    return {
      pass: this.visitors.checkOut(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        passId
      ),
    };
  }

  @Get('schools/:schoolId/policy')
  getPolicy(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'visitors.read', this.authz, this.memberships);
    return { policy: this.visitors.getPolicy(schoolId) };
  }

  @Patch('schools/:schoolId/policy')
  updatePolicy(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'settings.compliance.manage',
      this.authz,
      this.memberships
    );
    const body = updateRetentionPolicySchema.parse(rawBody);
    return {
      policy: this.visitors.updatePolicy(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        body
      ),
    };
  }

  @Post('schools/:schoolId/privacy/anonymize')
  anonymizeExpiredIds(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'settings.compliance.manage',
      this.authz,
      this.memberships
    );
    return this.visitors.anonymizeExpiredIds({
      organizationId,
      schoolId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('schools/:schoolId/student-releases')
  listReleases(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'visitors.read',
      this.authz,
      this.memberships
    );
    return { releases: this.visitors.listStudentReleases(schoolId, allowedCampusIds) };
  }

  @Post('schools/:schoolId/student-releases/issue')
  @HttpCode(201)
  issueRelease(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'visitors.manage',
      this.authz,
      this.memberships
    );
    const body = issueStudentGatePassSchema.parse(rawBody);
    return {
      release: this.visitors.issueStudentGatePass(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        body
      ),
    };
  }

  @Post('schools/:schoolId/student-releases/execute')
  executeRelease(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'visitors.gate.operate',
      this.authz,
      this.memberships
    );
    const body = executeStudentReleaseSchema.parse(rawBody);
    return {
      release: this.visitors.executeStudentRelease(
        {
          organizationId,
          schoolId,
          allowedCampusIds,
          actorUserId: ctx.userId,
          requestId: req.requestId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        body
      ),
    };
  }
}
