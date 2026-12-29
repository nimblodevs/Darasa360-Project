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
  applicantDocumentSchema,
  applicantGuardianInputSchema,
  applicantQuerySchema,
  bulkScheduleInterviewSchema,
  createApplicantSchema,
  enrollApplicantSchema,
  reassignBranchSchema,
  selfCreateApplicantSchema,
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

  @Get('admissions/schools')
  listAdmissionSchools(@Req() req: AuthFastifyRequest) {
    getAuthContext(req);
    return { schools: this.admissions.listAdmissionSchools() };
  }

  @Get('admissions/my-applications')
  listMyApplications(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertAnyPermission(ctx, ['application.self.read', 'application.read']);
    return { items: this.admissions.listMyApplications(ctx.userId) };
  }

  @Get('admissions/my-applications/:applicantId')
  getMyApplication(@Param('applicantId') applicantId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertAnyPermission(ctx, ['application.self.read', 'application.read']);
    return this.admissions.getMyApplication(ctx.userId, applicantId);
  }

  @Post('admissions/applications')
  @HttpCode(201)
  submitSelfApplication(@Body() body: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    this.authz.assertAnyPermission(ctx, ['application.self.submit', 'application.create']);
    const data = selfCreateApplicantSchema.parse(body);
    const applicant = this.admissions.createSelfApplication({
      schoolId: data.schoolId,
      data,
      actorUserId: ctx.userId,
      requestId: req.requestId ?? 'unknown',
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    return { applicant };
  }

  @Post('admissions/my-applications/:applicantId/documents')
  @HttpCode(201)
  addMyDocument(
    @Param('applicantId') applicantId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertAnyPermission(ctx, ['application.self.read', 'application.self.submit', 'application.update', 'application.review']);
    const document = applicantDocumentSchema.parse(body);
    const applicant = this.admissions.addMyDocument({
      applicantId,
      document,
      actorUserId: ctx.userId,
      requestId: req.requestId ?? 'unknown',
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    return { applicant };
  }

  @Delete('admissions/my-applications/:applicantId/documents/:documentId')
  removeMyDocument(
    @Param('applicantId') applicantId: string,
    @Param('documentId') documentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    this.authz.assertAnyPermission(ctx, ['application.self.read', 'application.self.submit', 'application.update', 'application.review']);
    const applicant = this.admissions.removeMyDocument({
      applicantId,
      documentId,
      actorUserId: ctx.userId,
      requestId: req.requestId ?? 'unknown',
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    return { applicant };
  }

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
      gradeLevel: query.gradeLevel,
      source: query.source,
      limit: query.limit,
      offset: query.offset,
    });
  }

  @Get('schools/:schoolId/interview-facilitators')
  listInterviewFacilitators(
    @Param('schoolId') schoolId: string,
    @Query('campusId') campusId: string | undefined,
    @Query('search') search: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'application.review',
      this.authz,
      this.memberships
    );
    const facilitators = this.admissions.listInterviewFacilitators({
      organizationId,
      schoolId,
      allowedCampusIds,
      campusId: campusId?.trim() || undefined,
      search: search?.trim() || undefined,
    });
    return { facilitators };
  }

  @Post('schools/:schoolId/applicants/bulk-schedule-interview')
  @HttpCode(200)
  bulkScheduleInterviews(
    @Param('schoolId') schoolId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'application.review',
      this.authz,
      this.memberships
    );
    const data = bulkScheduleInterviewSchema.parse(body);
    return this.admissions.bulkScheduleInterviews({
      organizationId,
      schoolId,
      allowedCampusIds,
      applicantIds: data.applicantIds,
      interviewFacilitatorIds: data.interviewFacilitatorIds,
      interviewDate: data.interviewDate?.trim() || null,
      startTime: data.startTime?.trim() || null,
      slotDurationMinutes: data.slotDurationMinutes ?? null,
      interviewLocation: data.interviewLocation,
      mode: data.mode,
      distribution: data.distribution,
      comment: data.comment ?? null,
      actorUserId: ctx.userId,
      requestId: req.requestId ?? 'unknown',
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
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
      interviewFacilitatorId: data.interviewFacilitatorId,
      interviewFacilitatorIds: data.interviewFacilitatorIds,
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

  @Post('applicants/:applicantId/documents')
  @HttpCode(201)
  addApplicantDocument(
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
    const document = applicantDocumentSchema.parse(body);
    const applicant = this.admissions.addDocument({
      organizationId,
      schoolId: found.schoolId,
      applicantId,
      allowedCampusIds,
      document,
      actorUserId: ctx.userId,
      requestId: req.requestId ?? 'unknown',
      ip: req.ip,
      userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
    });
    return { applicant };
  }

  @Delete('applicants/:applicantId/documents/:documentId')
  removeApplicantDocument(
    @Param('applicantId') applicantId: string,
    @Param('documentId') documentId: string,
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
    const applicant = this.admissions.removeDocument({
      organizationId,
      schoolId: found.schoolId,
      applicantId,
      documentId,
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
