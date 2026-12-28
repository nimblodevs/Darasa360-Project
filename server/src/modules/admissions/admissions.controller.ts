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
import { TOKENS } from '../../common/constants/tokens.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  getAuthContext,
  resolveSchoolScopeAndPermission,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import { ApiError } from '../../core/errors.ts';
import type { AuthzService } from '../authz/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import {
  applicantGuardianInputSchema,
  applicantQuerySchema,
  createApplicantSchema,
  enrollApplicantSchema,
  reassignBranchSchema,
  transitionApplicantSchema,
  updateApplicantSchema,
} from './admissions.schema.ts';
import type { AdmissionsService } from './admissions.service.ts';

@Controller()
@UseGuards(JwtAuthGuard)
export class AdmissionsController {
  constructor(
    @Inject(TOKENS.ADMISSIONS) private readonly admissions: AdmissionsService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId/applicants')
  listApplicants(
    @Param('schoolId') schoolId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'application.read',
      this.authz,
      this.memberships
    );
    const query = applicantQuerySchema.parse(rawQuery);
    return this.admissions.listApplicants({
      organizationId,
      schoolId,
      allowedCampusIds,
      search: query.search,
      status: query.status,
      campusId: query.campusId,
      source: query.source,
      limit: query.limit,
      offset: query.offset,
    });
  }

  @Post('schools/:schoolId/applicants')
  @HttpCode(201)
  createApplicant(
    @Param('schoolId') schoolId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'application.create',
      this.authz,
      this.memberships
    );
    const data = createApplicantSchema.parse(body);
    const applicant = this.admissions.createApplicant({
      organizationId,
      schoolId,
      allowedCampusIds,
      data,
      actorUserId: ctx.userId,
      requestId: req.requestId ?? 'unknown',
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    return { applicant };
  }

  @Get('applicants/:applicantId')
  getApplicant(@Param('applicantId') applicantId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const found = this.admissions.getApplicantById(applicantId);
    if (!found) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant not found.');
    }
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      found.schoolId,
      'application.read',
      this.authz,
      this.memberships
    );
    const applicant = this.admissions.getApplicantScoped(
      organizationId,
      found.schoolId,
      allowedCampusIds,
      applicantId
    );
    if (!applicant) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant not found in your scope.');
    }
    const workflow = this.admissions.listWorkflowEvents(
      organizationId,
      found.schoolId,
      allowedCampusIds,
      applicantId
    );
    return { applicant, workflow };
  }

  @Patch('applicants/:applicantId')
  updateApplicant(
    @Param('applicantId') applicantId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const found = this.admissions.getApplicantById(applicantId);
    if (!found) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant not found.');
    }
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      found.schoolId,
      'application.review',
      this.authz,
      this.memberships
    );
    const patch = updateApplicantSchema.parse(body);
    const applicant = this.admissions.updateApplicant({
      organizationId,
      schoolId: found.schoolId,
      applicantId,
      allowedCampusIds,
      patch,
      actorUserId: ctx.userId,
      requestId: req.requestId ?? 'unknown',
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    return { applicant };
  }

  @Post('applicants/:applicantId/transition')
  transitionApplicant(
    @Param('applicantId') applicantId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const found = this.admissions.getApplicantById(applicantId);
    if (!found) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant not found.');
    }
    const data = transitionApplicantSchema.parse(body);
    const requiredPerm =
      data.action === 'APPROVE' ||
      data.action === 'REJECT' ||
      data.action === 'WITHDRAW' ||
      data.action === 'REOPEN'
        ? 'application.approve'
        : 'application.review';
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      found.schoolId,
      requiredPerm,
      this.authz,
      this.memberships
    );
    const applicant = this.admissions.transitionApplicant({
      organizationId,
      schoolId: found.schoolId,
      applicantId,
      allowedCampusIds,
      action: data.action,
      comment: data.comment,
      interviewDate: data.interviewDate,
      interviewLocation: data.interviewLocation,
      actorUserId: ctx.userId,
      requestId: req.requestId ?? 'unknown',
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    const workflow = this.admissions.listWorkflowEvents(
      organizationId,
      found.schoolId,
      allowedCampusIds,
      applicantId
    );
    return { applicant, workflow };
  }

  @Post('applicants/:applicantId/reassign-branch')
  reassignBranch(
    @Param('applicantId') applicantId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const found = this.admissions.getApplicantById(applicantId);
    if (!found) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant not found.');
    }
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      found.schoolId,
      'application.approve',
      this.authz,
      this.memberships
    );
    const data = reassignBranchSchema.parse(body);
    const applicant = this.admissions.reassignBranch({
      organizationId,
      schoolId: found.schoolId,
      applicantId,
      campusId: data.campusId,
      reason: data.reason,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId ?? 'unknown',
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    const workflow = this.admissions.listWorkflowEvents(
      organizationId,
      found.schoolId,
      allowedCampusIds,
      applicantId
    );
    return { applicant, workflow };
  }

  @Post('applicants/:applicantId/enroll')
  @HttpCode(201)
  enrollApplicant(
    @Param('applicantId') applicantId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const found = this.admissions.getApplicantById(applicantId);
    if (!found) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant not found.');
    }
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      found.schoolId,
      'application.enroll',
      this.authz,
      this.memberships
    );
    const data = enrollApplicantSchema.parse(body);
    return this.admissions.enrollApplicant({
      organizationId,
      schoolId: found.schoolId,
      applicantId,
      allowedCampusIds,
      admissionNumber: data.admissionNumber,
      campusId: data.campusId,
      gradeLevel: data.gradeLevel,
      stream: data.stream,
      admissionDate: data.admissionDate,
      actorUserId: ctx.userId,
      requestId: req.requestId ?? 'unknown',
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
  }

  @Post('applicants/:applicantId/guardians')
  @HttpCode(201)
  addGuardian(
    @Param('applicantId') applicantId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const found = this.admissions.getApplicantById(applicantId);
    if (!found) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant not found.');
    }
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      found.schoolId,
      'application.review',
      this.authz,
      this.memberships
    );
    const guardian = applicantGuardianInputSchema.parse(body);
    const applicant = this.admissions.addGuardian({
      organizationId,
      schoolId: found.schoolId,
      applicantId,
      allowedCampusIds,
      guardian,
      actorUserId: ctx.userId,
      requestId: req.requestId ?? 'unknown',
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    return { applicant };
  }

  @Delete('applicants/:applicantId/guardians/:guardianId')
  removeGuardian(
    @Param('applicantId') applicantId: string,
    @Param('guardianId') guardianId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const found = this.admissions.getApplicantById(applicantId);
    if (!found) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant not found.');
    }
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      found.schoolId,
      'application.review',
      this.authz,
      this.memberships
    );
    const applicant = this.admissions.removeGuardian({
      organizationId,
      schoolId: found.schoolId,
      applicantId,
      guardianId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId ?? 'unknown',
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    return { applicant };
  }

  @Get('applicants/:applicantId/activity')
  getActivity(@Param('applicantId') applicantId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const found = this.admissions.getApplicantById(applicantId);
    if (!found) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant not found.');
    }
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      found.schoolId,
      'application.read',
      this.authz,
      this.memberships
    );
    const items = this.admissions.getApplicantActivity(
      organizationId,
      found.schoolId,
      allowedCampusIds,
      applicantId
    );
    return { items };
  }
}
