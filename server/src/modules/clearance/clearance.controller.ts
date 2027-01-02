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
import { ApiError } from '../../common/errors/app-error.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  getAuthContext,
  resolveSchoolScopeAndPermission,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import type { AuthzService } from '../authz/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import { createClearanceSchema, updateClearanceChecklistSchema } from './clearance.schema.ts';
import { ClearanceService } from './clearance.service.ts';
import type { ClearanceType } from './clearance.types.ts';

@Controller('v1/students/clearance')
@UseGuards(JwtAuthGuard)
export class ClearanceController {
  constructor(
    @Inject(ClearanceService) private readonly service: ClearanceService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId')
  public list(
    @Param('schoolId') schoolId: string,
    @Query('clearanceType') clearanceType: string | undefined,
    @Query('clearedOnly') clearedOnly: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'student.read', this.authz, this.memberships);
    const validTypes: ClearanceType[] = ['MODULE_COMPLETION', 'GRADUATION', 'WITHDRAWAL'];
    const parsedType =
      clearanceType && validTypes.includes(clearanceType as ClearanceType)
        ? (clearanceType as ClearanceType)
        : undefined;
    return {
      clearances: this.service.listClearances(schoolId, {
        clearanceType: parsedType,
        clearedOnly: clearedOnly === 'true',
      }),
    };
  }

  @Get('schools/:schoolId/:clearanceId')
  public getOne(
    @Param('schoolId') schoolId: string,
    @Param('clearanceId') clearanceId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'student.read', this.authz, this.memberships);
    return { clearance: this.service.getClearance(schoolId, clearanceId) };
  }

  @Post('schools/:schoolId')
  @HttpCode(201)
  public createForSchool(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'student.update', this.authz, this.memberships);
    const parsed = createClearanceSchema.parse(rawBody);
    return { clearance: this.service.createClearance(schoolId, ctx.userId, parsed) };
  }

  @Post()
  @HttpCode(201)
  public create(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const parsed = createClearanceSchema.parse(rawBody);
    if (!parsed.schoolId) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'schoolId is required.');
    }
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, parsed.schoolId, 'student.update', this.authz, this.memberships);
    return { clearance: this.service.createClearance(parsed.schoolId, ctx.userId, parsed) };
  }

  @Patch('schools/:schoolId/:clearanceId')
  public updateChecklist(
    @Param('schoolId') schoolId: string,
    @Param('clearanceId') clearanceId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'student.update', this.authz, this.memberships);
    const parsed = updateClearanceChecklistSchema.parse(rawBody);
    return { clearance: this.service.updateChecklist(schoolId, clearanceId, ctx.userId, parsed) };
  }

  @Get('schools/:schoolId/:clearanceId/leaving-certificate')
  public getLeavingCertificate(
    @Param('schoolId') schoolId: string,
    @Param('clearanceId') clearanceId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'student.read', this.authz, this.memberships);
    return { certificate: this.service.getLeavingCertificate(schoolId, clearanceId) };
  }
}
