import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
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
import { createCbaAssessmentSchema, recordCbaScoresSchema } from './cba.schema.ts';
import { CbaService } from './cba.service.ts';

@Controller('v1/academics/cba')
@UseGuards(JwtAuthGuard)
export class CbaController {
  constructor(
    @Inject(CbaService) private readonly service: CbaService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId')
  public list(
    @Param('schoolId') schoolId: string,
    @Query('gradeLevel') gradeLevel: string | undefined,
    @Query('academicYear') academicYear: string | undefined,
    @Query('term') term: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'academic.read', this.authz, this.memberships);
    return {
      assessments: this.service.listAssessments(schoolId, { gradeLevel, academicYear, term }),
    };
  }

  @Post('schools/:schoolId')
  @HttpCode(201)
  public createForSchool(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['academic.manage', 'academic.coursework.manage'],
      this.authz,
      this.memberships
    );
    const parsed = createCbaAssessmentSchema.parse(rawBody);
    return { assessment: this.service.createAssessment(schoolId, ctx.userId, parsed) };
  }

  @Post()
  @HttpCode(201)
  public create(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const parsed = createCbaAssessmentSchema.parse(rawBody);
    if (!parsed.schoolId) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'schoolId is required.');
    }
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(
      ctx,
      parsed.schoolId,
      ['academic.manage', 'academic.coursework.manage'],
      this.authz,
      this.memberships
    );
    return { assessment: this.service.createAssessment(parsed.schoolId, ctx.userId, parsed) };
  }

  @Get('schools/:schoolId/:assessmentId/scores')
  public listScores(
    @Param('schoolId') schoolId: string,
    @Param('assessmentId') assessmentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'academic.read', this.authz, this.memberships);
    return this.service.listScores(schoolId, assessmentId);
  }

  @Post('schools/:schoolId/:assessmentId/scores')
  public recordScores(
    @Param('schoolId') schoolId: string,
    @Param('assessmentId') assessmentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['academic.manage', 'academic.coursework.manage'],
      this.authz,
      this.memberships
    );
    const parsed = recordCbaScoresSchema.parse(rawBody);
    return this.service.recordScores(schoolId, assessmentId, ctx.userId, parsed);
  }

  @Get('schools/:schoolId/:assessmentId/export/knec-csv')
  public exportCsv(
    @Param('schoolId') schoolId: string,
    @Param('assessmentId') assessmentId: string,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'academic.read', this.authz, this.memberships);
    const { filename, csv } = this.service.exportKnecCsv(schoolId, assessmentId);
    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .send(csv);
  }
}
