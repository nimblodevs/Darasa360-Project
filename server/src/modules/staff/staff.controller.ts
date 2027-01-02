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
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import {
  acknowledgeAppraisalSchema,
  adjustLeaveBalanceSchema,
  archiveStaffSchema,
  createAppraisalSchema,
  createDisciplinaryCaseSchema,
  createPublicHolidaySchema,
  createStaffContractSchema,
  createStaffLeaveRequestSchema,
  createStaffSchema,
  createTeacherAssignmentSchema,
  finalizeExitCaseSchema,
  initiateExitCaseSchema,
  onboardStaffSchema,
  reviewStaffLeaveRequestSchema,
  runLeaveAccrualSchema,
  staffDocumentSchema,
  updateAppraisalSchema,
  updateDisciplinaryCaseSchema,
  updateExitClearanceSchema,
  updateStaffSchema,
  upsertLeaveEntitlementSchema,
  upsertLeavePolicySchema,
} from './staff.schema.ts';
import type { ConfigService } from '../../config/config.service.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import {
  assertNotStaffPreviewMutation,
  listRolePreviewCandidates,
  resolveEffectiveStaffSubject,
} from '../../common/utils/role-preview.ts';
import {
  createMedicalHistorySchema,
  createMedicalLeaveSchema,
  medicalNotesSchema,
  updateMedicalHistorySchema,
  updateMedicalLeaveSchema,
} from '../../common/utils/medical.ts';
import type { AuthzService } from '../authz/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import {
  buildStaffExportColumns,
  formatStaffStatusLabel,
  type ComplianceAlertsWorker,
  type StaffAppraisalStatus,
  type StaffDisciplinarySeverity,
  type StaffDisciplinaryStatus,
  type StaffLeaveCategory,
  type StaffService,
} from './index.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import {
  buildCsvBuffer,
  buildXlsxBuffer,
  formatExportDate,
  sanitizeExportFilename,
} from '../../common/utils/export.helpers.ts';
import { assertValidMpesaPhone } from '../../common/utils/phone.ts';
import {
  getContactVerificationPolicy,
  verifyEmailVerificationProof,
  verifyPhoneVerificationProof,
} from '../../common/utils/contact-verification.ts';
import {
  canRestoreArchivedRecords,
  canViewArchivedRecords,
  getAuthContext,
  parseArchiveScope,
  resolveSchoolScopeAndPermission,
  type AuthFastifyRequest,
} from '../../common/utils/http.helpers.ts';
import { TOKENS } from '../../common/constants/tokens.ts';

@Controller()
@UseGuards(JwtAuthGuard)
export class StaffController {
  constructor(
    @Inject(TOKENS.DB) private readonly db: DarasaDatabase,
    @Inject(TOKENS.CONFIG) private readonly config: ConfigService,
    @Inject(TOKENS.STAFF) private readonly staff: StaffService,
    @Inject(TOKENS.STAFF_COMPLIANCE_WORKER) private readonly complianceWorker: ComplianceAlertsWorker,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  // ---- Staff Self-Service (Own Contract, Compliance Docs & Leave) ----
  @Get('staff/me/preview-candidates')
  getPreviewCandidates(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return listRolePreviewCandidates(this.db, ctx);
  }

  @Get('staff/me/profile')
  getMyStaffProfile(
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.schoolId) {
      throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
    }
    const subject = resolveEffectiveStaffSubject(this.db, ctx, viewAsStaffId);
    return this.staff.getSelfProfile(ctx.schoolId, subject.userId);
  }

  @Get('staff/me/documents/:documentId')
  downloadMyStaffDocument(
    @Param('documentId') documentId: string,
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.schoolId) {
      throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
    }
    const subject = resolveEffectiveStaffSubject(this.db, ctx, viewAsStaffId);
    const doc = this.staff.getSelfDocument(ctx.schoolId, subject.userId, documentId);
    const base64 = doc.dataUrl.split(',')[1] ?? '';
    const buffer = Buffer.from(base64, 'base64');
    const ext =
      doc.mimeType === 'application/pdf'
        ? 'pdf'
        : doc.mimeType === 'image/jpeg'
          ? 'jpg'
          : doc.mimeType === 'image/webp'
            ? 'webp'
            : 'png';
    const baseName = doc.name
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'document';
    const safeName = `${baseName}.${ext}`;
    return reply
      .header('Content-Type', doc.mimeType)
      .header('Content-Disposition', `attachment; filename="${safeName}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(buffer);
  }

  @Get('staff/me/leave-summary')
  getMyLeaveSummary(
    @Query('year') yearParam: string | undefined,
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.organizationId || !ctx.schoolId) {
      throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
    }
    const subject = resolveEffectiveStaffSubject(this.db, ctx, viewAsStaffId);
    const parsedYear = Number(yearParam);
    const year = Number.isInteger(parsedYear) && parsedYear >= 2024 && parsedYear <= 2100
      ? parsedYear
      : new Date().getFullYear();
    return this.staff.getSelfLeaveSummary(ctx.schoolId, ctx.organizationId, subject.userId, year);
  }

  @Get('staff/me/leave-days-preview')
  previewMyLeaveDays(
    @Query('category') category: string | undefined,
    @Query('startDate') startDate: string | undefined,
    @Query('endDate') endDate: string | undefined,
    @Query('isHalfDay') isHalfDayParam: string | undefined,
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.organizationId || !ctx.schoolId) {
      throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
    }
    if (!startDate || !endDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      throw new ApiError(400, 'INVALID_LEAVE_DATES', 'Valid startDate and endDate (YYYY-MM-DD) are required.');
    }
    const subject = resolveEffectiveStaffSubject(this.db, ctx, viewAsStaffId);
    const staff = this.staff.findLinkedStaffProfile(ctx.schoolId, subject.userId);
    const validCat: StaffLeaveCategory =
      category === 'SICK' ||
      category === 'MATERNITY' ||
      category === 'PATERNITY' ||
      category === 'COMPASSIONATE' ||
      category === 'UNPAID'
        ? category
        : 'ANNUAL';
    return this.staff.leaveManager.previewLeaveDays({
      organizationId: ctx.organizationId,
      schoolId: ctx.schoolId,
      staffId: staff?.id,
      category: validCat,
      startDate,
      endDate,
      isHalfDay: isHalfDayParam === 'true' || isHalfDayParam === '1',
    });
  }

  @Post('staff/me/leave-requests')
  @HttpCode(201)
  submitMyLeaveRequest(
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.organizationId || !ctx.schoolId) {
      throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
    }
    assertNotStaffPreviewMutation(ctx, viewAsStaffId);
    const body = createStaffLeaveRequestSchema.parse(rawBody);
    const request = this.staff.submitSelfLeaveRequest({
      organizationId: ctx.organizationId,
      schoolId: ctx.schoolId,
      category: body.category,
      startDate: body.startDate,
      endDate: body.endDate,
      isHalfDay: body.isHalfDay,
      reason: body.reason,
      attachment: body.attachment ?? null,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { request };
  }

  @Post('staff/me/leave-requests/:requestId/cancel')
  @HttpCode(200)
  cancelMyLeaveRequest(
    @Param('requestId') requestId: string,
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.organizationId || !ctx.schoolId) {
      throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
    }
    assertNotStaffPreviewMutation(ctx, viewAsStaffId);
    const request = this.staff.leaveManager.cancelSelfLeaveRequest(
      {
        actorUserId: ctx.userId,
        requestId: req.requestId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      ctx.organizationId,
      ctx.schoolId,
      requestId
    );
    return { request };
  }

  @Get('staff/leave-requests/:requestId/attachment')
  downloadLeaveAttachment(
    @Param('requestId') requestId: string,
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.schoolId) {
      throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
    }
    const subject = resolveEffectiveStaffSubject(this.db, ctx, viewAsStaffId);
    const canManageStaff = ctx.isPlatformAdmin || ctx.permissions.includes('staff.manage');
    let allowedCampusIds: string[] | null = ctx.authorizedCampusIds ?? null;
    if (canManageStaff && !ctx.isPlatformAdmin) {
      try {
        allowedCampusIds = resolveSchoolScopeAndPermission(
          ctx,
          ctx.schoolId,
          'staff.read',
          this.authz,
          this.memberships
        ).allowedCampusIds;
      } catch {
        allowedCampusIds = ctx.authorizedCampusIds ?? null;
      }
    }
    const file = this.staff.getLeaveAttachment(
      ctx.schoolId,
      requestId,
      subject.userId,
      canManageStaff,
      allowedCampusIds
    );
    const base64 = file.dataUrl.split(',')[1] ?? '';
    const buffer = Buffer.from(base64, 'base64');
    const ext =
      file.mimeType === 'application/pdf'
        ? 'pdf'
        : file.mimeType === 'image/jpeg'
          ? 'jpg'
          : file.mimeType === 'image/webp'
            ? 'webp'
            : 'png';
    const baseName = file.name
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'medical-note';
    const safeName = `${baseName}.${ext}`;
    return reply
      .header('Content-Type', file.mimeType)
      .header('Content-Disposition', `attachment; filename="${safeName}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(buffer);
  }

  // ---- Compliance Expiry Alerts (30-Day Background Worker) ----
  @Get('schools/:schoolId/staff/compliance-alerts')
  listComplianceAlerts(
    @Param('schoolId') schoolId: string,
    @Query('days') daysParam: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['staff.manage', 'audit.read'],
      this.authz,
      this.memberships
    );
    const parsedDays = Number(daysParam);
    const windowDays = Number.isInteger(parsedDays) && parsedDays >= 1 && parsedDays <= 180 ? parsedDays : 30;
    const alerts = this.complianceWorker.listAlerts(schoolId, allowedCampusIds, windowDays);
    return {
      windowDays,
      expiredCount: alerts.filter((a) => a.severity === 'EXPIRED').length,
      expiringSoonCount: alerts.filter((a) => a.severity === 'EXPIRING_SOON').length,
      alerts,
    };
  }

  @Post('schools/:schoolId/staff/compliance-alerts/run')
  @HttpCode(200)
  runComplianceAlertsScan(
    @Param('schoolId') schoolId: string,
    @Query('days') daysParam: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, 'staff.manage', this.authz, this.memberships);
    const parsedDays = Number(daysParam);
    const windowDays = Number.isInteger(parsedDays) && parsedDays >= 1 && parsedDays <= 180 ? parsedDays : 30;
    return this.complianceWorker.runScan(schoolId, windowDays);
  }

  // ---- HR Leave Approval Queue & Entitlements ----
  @Get('schools/:schoolId/staff/leave-requests')
  listSchoolLeaveRequests(
    @Param('schoolId') schoolId: string,
    @Query('status') statusParam: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['staff.manage', 'audit.read'],
      this.authz,
      this.memberships
    );
    const status =
      statusParam === 'PENDING' || statusParam === 'APPROVED' || statusParam === 'REJECTED'
        ? statusParam
        : undefined;
    return { requests: this.staff.listSchoolLeaveRequests(schoolId, allowedCampusIds, status) };
  }

  @Post('schools/:schoolId/staff/leave-requests/:requestId/review')
  @HttpCode(200)
  reviewStaffLeaveRequest(
    @Param('schoolId') schoolId: string,
    @Param('requestId') requestId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const body = reviewStaffLeaveRequestSchema.parse(rawBody);
    const request = this.staff.reviewLeaveRequest({
      organizationId,
      schoolId,
      leaveRequestId: requestId,
      allowedCampusIds,
      reviewerName: ctx.fullName || ctx.email,
      decision: body.decision,
      reviewNote: body.reviewNote,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { request };
  }

  @Patch('schools/:schoolId/staff/:staffId/leave-entitlements')
  upsertStaffLeaveEntitlement(
    @Param('schoolId') schoolId: string,
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const body = upsertLeaveEntitlementSchema.parse(rawBody);
    const entitlement = this.staff.upsertLeaveEntitlement({
      organizationId,
      schoolId,
      staffId,
      allowedCampusIds,
      year: body.year,
      annualDays: body.annualDays,
      sickDays: body.sickDays,
      compassionateDays: body.compassionateDays,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { entitlement };
  }

  // ---- Kenyan HR Leave Policies, Public Holidays, Accruals, Contracts & Offboarding ----
  @Get('schools/:schoolId/hr/leave-policies')
  listHrLeavePolicies(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['staff.manage', 'audit.read'],
      this.authz,
      this.memberships
    );
    return { policies: this.staff.leaveManager.listPolicies(organizationId, schoolId) };
  }

  @Post('schools/:schoolId/hr/leave-policies/:leaveType')
  @HttpCode(200)
  upsertHrLeavePolicyPost(
    @Param('schoolId') schoolId: string,
    @Param('leaveType') leaveType: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    return this.handleUpsertLeavePolicy(schoolId, leaveType, rawBody, req);
  }

  @Patch('schools/:schoolId/hr/leave-policies/:leaveType')
  upsertHrLeavePolicyPatch(
    @Param('schoolId') schoolId: string,
    @Param('leaveType') leaveType: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    return this.handleUpsertLeavePolicy(schoolId, leaveType, rawBody, req);
  }

  private handleUpsertLeavePolicy(
    schoolId: string,
    leaveType: string,
    rawBody: unknown,
    req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const upper = leaveType.toUpperCase();
    if (
      upper !== 'ANNUAL' &&
      upper !== 'SICK' &&
      upper !== 'COMPASSIONATE' &&
      upper !== 'MATERNITY' &&
      upper !== 'PATERNITY' &&
      upper !== 'UNPAID'
    ) {
      throw new ApiError(400, 'INVALID_LEAVE_TYPE', 'Unsupported leave type.');
    }
    const body = upsertLeavePolicySchema.parse(rawBody);
    const policy = this.staff.leaveManager.upsertPolicy({
      organizationId,
      schoolId,
      leaveType: upper,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { policy };
  }

  @Get('schools/:schoolId/hr/holidays')
  listHrHolidays(
    @Param('schoolId') schoolId: string,
    @Query('year') yearParam: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.read',
      this.authz,
      this.memberships
    );
    const parsedYear = Number(yearParam);
    const year = Number.isInteger(parsedYear) && parsedYear >= 2024 && parsedYear <= 2100
      ? parsedYear
      : new Date().getFullYear();
    return { year, holidays: this.staff.leaveManager.listPublicHolidays(organizationId, schoolId, year) };
  }

  @Post('schools/:schoolId/hr/holidays/seed')
  @HttpCode(200)
  seedKenyaHolidays(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const bodyObj = (rawBody ?? {}) as { year?: unknown };
    const parsedYear = Number(bodyObj.year);
    const year = Number.isInteger(parsedYear) && parsedYear >= 2024 && parsedYear <= 2100
      ? parsedYear
      : new Date().getFullYear();
    return this.staff.leaveManager.seedKenyaHolidays(
      { actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
      organizationId,
      schoolId,
      year
    );
  }

  @Post('schools/:schoolId/hr/holidays')
  @HttpCode(201)
  createHrHoliday(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const body = createPublicHolidaySchema.parse(rawBody);
    const holiday = this.staff.leaveManager.createPublicHoliday({
      organizationId,
      schoolId,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { holiday };
  }

  @Delete('schools/:schoolId/hr/holidays/:holidayId')
  deleteHrHoliday(
    @Param('schoolId') schoolId: string,
    @Param('holidayId') holidayId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    this.staff.leaveManager.deletePublicHoliday(
      { actorUserId: ctx.userId, requestId: req.requestId, ip: ctx.ip, userAgent: ctx.userAgent },
      organizationId,
      schoolId,
      holidayId
    );
    return { ok: true };
  }

  @Post('schools/:schoolId/hr/leave-accruals/run')
  @HttpCode(200)
  runMonthlyLeaveAccruals(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const body = runLeaveAccrualSchema.parse(rawBody);
    return this.staff.leaveManager.runMonthlyAccruals({
      organizationId,
      schoolId,
      year: body.year,
      month: body.month,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('schools/:schoolId/hr/leave-transactions')
  listHrLeaveTransactions(
    @Param('schoolId') schoolId: string,
    @Query('staffId') staffId: string | undefined,
    @Query('year') yearParam: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(ctx, schoolId, ['staff.manage', 'audit.read'], this.authz, this.memberships);
    const parsedYear = Number(yearParam);
    const year = Number.isInteger(parsedYear) ? parsedYear : undefined;
    return {
      transactions: this.staff.leaveManager.listLeaveTransactions(schoolId, { staffId, year }),
    };
  }

  @Get('schools/:schoolId/staff/:staffId/leave-summary')
  getStaffLeaveSummary(
    @Param('schoolId') schoolId: string,
    @Param('staffId') staffId: string,
    @Query('year') yearParam: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['staff.manage', 'audit.read'],
      this.authz,
      this.memberships
    );
    const member = this.staff.getStaffScoped(organizationId, schoolId, allowedCampusIds, staffId);
    if (!member) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const parsedYear = Number(yearParam);
    const year = Number.isInteger(parsedYear) && parsedYear >= 2024 && parsedYear <= 2100
      ? parsedYear
      : new Date().getFullYear();
    return this.staff.leaveManager.getStaffLeaveSummary(organizationId, schoolId, member, year);
  }

  @Get('schools/:schoolId/staff/:staffId/leave-days-preview')
  previewStaffLeaveDays(
    @Param('schoolId') schoolId: string,
    @Param('staffId') staffId: string,
    @Query('category') category: string | undefined,
    @Query('startDate') startDate: string | undefined,
    @Query('endDate') endDate: string | undefined,
    @Query('isHalfDay') isHalfDayParam: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['staff.manage', 'audit.read'],
      this.authz,
      this.memberships
    );
    const member = this.staff.getStaffScoped(organizationId, schoolId, allowedCampusIds, staffId);
    if (!member) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    if (!startDate || !endDate || !/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      throw new ApiError(400, 'INVALID_LEAVE_DATES', 'Valid startDate and endDate (YYYY-MM-DD) are required.');
    }
    const validCat: StaffLeaveCategory =
      category === 'SICK' ||
      category === 'MATERNITY' ||
      category === 'PATERNITY' ||
      category === 'COMPASSIONATE' ||
      category === 'UNPAID'
        ? category
        : 'ANNUAL';
    return this.staff.leaveManager.previewLeaveDays({
      organizationId,
      schoolId,
      staffId: member.id,
      category: validCat,
      startDate,
      endDate,
      isHalfDay: isHalfDayParam === 'true' || isHalfDayParam === '1',
    });
  }

  @Post('schools/:schoolId/staff/:staffId/leave-requests')
  @HttpCode(201)
  submitLeaveOnBehalfOfStaff(
    @Param('schoolId') schoolId: string,
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const member = this.staff.getStaffScoped(organizationId, schoolId, allowedCampusIds, staffId);
    if (!member) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const body = createStaffLeaveRequestSchema.parse(rawBody);
    const request = this.staff.leaveManager.submitLeaveRequest({
      organizationId,
      schoolId,
      staff: member,
      category: body.category,
      startDate: body.startDate,
      endDate: body.endDate,
      isHalfDay: body.isHalfDay,
      reason: body.reason,
      attachment: body.attachment ?? null,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { request };
  }

  @Post('schools/:schoolId/staff/:staffId/leave-adjustments')
  @HttpCode(201)
  adjustStaffLeaveBalance(
    @Param('schoolId') schoolId: string,
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const member = this.staff.getStaffScoped(organizationId, schoolId, allowedCampusIds, staffId);
    if (!member) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const body = adjustLeaveBalanceSchema.parse(rawBody);
    return this.staff.leaveManager.adjustLeaveBalance({
      organizationId,
      schoolId,
      staff: member,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('schools/:schoolId/staff/:staffId/contracts')
  listStaffContracts(
    @Param('schoolId') schoolId: string,
    @Param('staffId') staffId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['staff.manage', 'audit.read'],
      this.authz,
      this.memberships
    );
    const member = this.staff.getStaffScoped(organizationId, schoolId, allowedCampusIds, staffId, true);
    if (!member) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    return { contracts: this.staff.lifecycle.listContracts(schoolId, member.id) };
  }

  @Post('schools/:schoolId/staff/:staffId/contracts')
  @HttpCode(201)
  createStaffContract(
    @Param('schoolId') schoolId: string,
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const member = this.staff.getStaffScoped(organizationId, schoolId, allowedCampusIds, staffId);
    if (!member) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const body = createStaffContractSchema.parse(rawBody);
    const contract = this.staff.lifecycle.createAndActivateContract({
      organizationId,
      schoolId,
      staff: member,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { contract };
  }

  @Get('schools/:schoolId/hr/exit-cases')
  listHrExitCases(
    @Param('schoolId') schoolId: string,
    @Query('staffId') staffId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['staff.manage', 'audit.read'],
      this.authz,
      this.memberships
    );
    return { exitCases: this.staff.lifecycle.listExitCases(schoolId, allowedCampusIds, staffId) };
  }

  @Post('schools/:schoolId/staff/:staffId/offboard')
  @HttpCode(201)
  initiateStaffOffboarding(
    @Param('schoolId') schoolId: string,
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const member = this.staff.getStaffScoped(organizationId, schoolId, allowedCampusIds, staffId);
    if (!member) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const body = initiateExitCaseSchema.parse(rawBody);
    const exitCase = this.staff.lifecycle.initiateExitCase({
      organizationId,
      schoolId,
      staff: member,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { exitCase };
  }

  @Patch('schools/:schoolId/hr/exit-cases/:exitCaseId/clearance')
  updateHrExitClearance(
    @Param('schoolId') schoolId: string,
    @Param('exitCaseId') exitCaseId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const body = updateExitClearanceSchema.parse(rawBody);
    const exitCase = this.staff.lifecycle.updateExitClearance({
      organizationId,
      schoolId,
      exitCaseId,
      allowedCampusIds,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { exitCase };
  }

  @Post('schools/:schoolId/hr/exit-cases/:exitCaseId/finalize')
  finalizeHrExitCase(
    @Param('schoolId') schoolId: string,
    @Param('exitCaseId') exitCaseId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const body = finalizeExitCaseSchema.parse(rawBody ?? {});
    const exitCase = this.staff.lifecycle.finalizeExitCase({
      organizationId,
      schoolId,
      exitCaseId,
      allowedCampusIds,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { exitCase };
  }

  @Get('schools/:schoolId/hr/appraisals')
  listHrAppraisals(
    @Param('schoolId') schoolId: string,
    @Query('staffId') staffId: string | undefined,
    @Query('cycleYear') cycleYear: string | undefined,
    @Query('status') status: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['staff.manage', 'audit.read'],
      this.authz,
      this.memberships
    );
    const parsedYear = cycleYear ? Number(cycleYear) : undefined;
    const allowedStatuses = new Set<StaffAppraisalStatus>(['DRAFT', 'SHARED', 'ACKNOWLEDGED']);
    const parsedStatus =
      status && allowedStatuses.has(status as StaffAppraisalStatus)
        ? (status as StaffAppraisalStatus)
        : undefined;
    return {
      appraisals: this.staff.performance.listAppraisals(schoolId, allowedCampusIds, {
        staffId: staffId || undefined,
        cycleYear: Number.isFinite(parsedYear) ? parsedYear : undefined,
        status: parsedStatus,
      }),
    };
  }

  @Post('schools/:schoolId/hr/appraisals')
  @HttpCode(201)
  createHrAppraisal(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const body = createAppraisalSchema.parse(rawBody);
    const member = this.staff.getStaffScoped(organizationId, schoolId, allowedCampusIds, body.staffId);
    if (!member) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const appraisal = this.staff.performance.createAppraisal({
      organizationId,
      schoolId,
      staff: member,
      periodLabel: body.periodLabel,
      cycleYear: body.cycleYear,
      appraisalType: body.appraisalType,
      overallRating: body.overallRating,
      competencies: body.competencies,
      strengths: body.strengths,
      developmentGoals: body.developmentGoals,
      shareImmediately: body.shareImmediately,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { appraisal };
  }

  @Patch('schools/:schoolId/hr/appraisals/:appraisalId')
  updateHrAppraisal(
    @Param('schoolId') schoolId: string,
    @Param('appraisalId') appraisalId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const patch = updateAppraisalSchema.parse(rawBody);
    const appraisal = this.staff.performance.updateAppraisal({
      organizationId,
      schoolId,
      appraisalId,
      allowedCampusIds,
      patch,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { appraisal };
  }

  @Get('schools/:schoolId/hr/disciplinary-cases')
  listHrDisciplinaryCases(
    @Param('schoolId') schoolId: string,
    @Query('staffId') staffId: string | undefined,
    @Query('status') status: string | undefined,
    @Query('severity') severity: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['staff.manage', 'audit.read'],
      this.authz,
      this.memberships
    );
    const validStatuses = new Set<StaffDisciplinaryStatus>([
      'OPEN',
      'UNDER_REVIEW',
      'AWAITING_RESPONSE',
      'RESOLVED',
      'APPEALED',
      'CLOSED',
    ]);
    const validSeverities = new Set<StaffDisciplinarySeverity>([
      'LOW',
      'MODERATE',
      'HIGH',
      'CRITICAL',
    ]);
    return {
      cases: this.staff.performance.listDisciplinaryCases(schoolId, allowedCampusIds, {
        staffId: staffId || undefined,
        status:
          status && validStatuses.has(status as StaffDisciplinaryStatus)
            ? (status as StaffDisciplinaryStatus)
            : undefined,
        severity:
          severity && validSeverities.has(severity as StaffDisciplinarySeverity)
            ? (severity as StaffDisciplinarySeverity)
            : undefined,
      }),
    };
  }

  @Post('schools/:schoolId/hr/disciplinary-cases')
  @HttpCode(201)
  createHrDisciplinaryCase(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const body = createDisciplinaryCaseSchema.parse(rawBody);
    const member = this.staff.getStaffScoped(organizationId, schoolId, allowedCampusIds, body.staffId);
    if (!member) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const disciplinaryCase = this.staff.performance.createDisciplinaryCase({
      organizationId,
      schoolId,
      staff: member,
      category: body.category,
      severity: body.severity,
      incidentDate: body.incidentDate,
      summary: body.summary,
      investigationNotes: body.investigationNotes,
      showCauseDeadline: body.showCauseDeadline,
      outcomeAction: body.outcomeAction,
      resolutionNotes: body.resolutionNotes,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { disciplinaryCase };
  }

  @Patch('schools/:schoolId/hr/disciplinary-cases/:caseId')
  updateHrDisciplinaryCase(
    @Param('schoolId') schoolId: string,
    @Param('caseId') caseId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const patch = updateDisciplinaryCaseSchema.parse(rawBody);
    const disciplinaryCase = this.staff.performance.updateDisciplinaryCase({
      organizationId,
      schoolId,
      caseId,
      allowedCampusIds,
      patch,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { disciplinaryCase };
  }

  @Post('schools/:schoolId/staff/onboard')
  @HttpCode(201)
  onboardStaff(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const body = onboardStaffSchema.parse(rawBody);
    const secret = this.config.get().jwtAccessSecret;
    const policy = getContactVerificationPolicy(this.db);
    if (policy.requireEmail) {
      if (!verifyEmailVerificationProof(body.emailVerificationToken, ctx.userId, body.email, secret)) {
        throw new ApiError(
          400,
          'STAFF_EMAIL_NOT_VERIFIED',
          `Verify the staff email "${body.email}" with an OTP code before onboarding.`
        );
      }
    }
    const parsedPhone = body.phone?.trim()
      ? assertValidMpesaPhone(body.phone, 'Staff phone number')
      : null;
    if (policy.requirePhone && parsedPhone) {
      if (!verifyPhoneVerificationProof(body.phoneVerificationToken, ctx.userId, parsedPhone.e164, secret)) {
        throw new ApiError(
          400,
          'STAFF_PHONE_NOT_VERIFIED',
          `Verify the staff phone number "${parsedPhone.display}" with an OTP code before onboarding.`
        );
      }
    }
    const emailVerifiedAt = verifyEmailVerificationProof(
      body.emailVerificationToken,
      ctx.userId,
      body.email,
      secret
    )
      ? new Date().toISOString()
      : null;
    const phoneVerifiedAt =
      parsedPhone &&
      verifyPhoneVerificationProof(body.phoneVerificationToken, ctx.userId, parsedPhone.e164, secret)
        ? new Date().toISOString()
        : null;

    const {
      contractType,
      workingDaysBasis,
      leaveScheme,
      noticePeriodDays,
      basicSalaryCents,
      contractNotes,
      ...staffFields
    } = body;

    return this.staff.onboardStaff({
      organizationId,
      schoolId,
      allowedCampusIds,
      data: {
        ...staffFields,
        emailVerifiedAt,
        phoneVerifiedAt,
      },
      contract: {
        contractType,
        workingDaysBasis,
        leaveScheme,
        noticePeriodDays,
        basicSalaryCents,
        contractNotes,
      },
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('staff/me/performance')
  getMyPerformance(
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    if (!ctx.schoolId) {
      throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
    }
    const subject = resolveEffectiveStaffSubject(this.db, ctx, viewAsStaffId);
    const staff = this.staff.findLinkedStaffProfile(ctx.schoolId, subject.userId);
    if (!staff) {
      throw new ApiError(404, 'STAFF_PROFILE_NOT_LINKED', 'Your account is not linked to a staff profile.');
    }
    return this.staff.performance.getSelfServicePerformance(ctx.schoolId, staff.id);
  }

  @Post('staff/me/appraisals/:appraisalId/acknowledge')
  acknowledgeMyAppraisal(
    @Param('appraisalId') appraisalId: string,
    @Body() rawBody: unknown,
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    assertNotStaffPreviewMutation(ctx, viewAsStaffId);
    if (!ctx.schoolId || !ctx.organizationId) {
      throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
    }
    const staff = this.staff.findLinkedStaffProfile(ctx.schoolId, ctx.userId);
    if (!staff) {
      throw new ApiError(404, 'STAFF_PROFILE_NOT_LINKED', 'Your account is not linked to a staff profile.');
    }
    const body = acknowledgeAppraisalSchema.parse(rawBody ?? {});
    const appraisal = this.staff.performance.acknowledgeMyAppraisal({
      organizationId: ctx.organizationId,
      schoolId: ctx.schoolId,
      staff,
      appraisalId,
      employeeComments: body.employeeComments,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { appraisal };
  }

  @Get('schools/:schoolId/staff')
  listStaff(
    @Param('schoolId') schoolId: string,
    @Query() rawQuery: Record<string, unknown>,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.read',
      this.authz,
      this.memberships
    );
    const search = typeof rawQuery.search === 'string' ? rawQuery.search : undefined;
    const status =
      rawQuery.status === 'ACTIVE' ||
      rawQuery.status === 'ON_LEAVE' ||
      rawQuery.status === 'SUSPENDED' ||
      rawQuery.status === 'INACTIVE'
        ? rawQuery.status
        : undefined;
    const campusId =
      typeof rawQuery.campusId === 'string' && rawQuery.campusId ? rawQuery.campusId : undefined;
    const archiveScope = parseArchiveScope(rawQuery.archiveScope);
    const allowArchived = canViewArchivedRecords(ctx, organizationId, this.memberships);
    if (archiveScope !== 'active' && !allowArchived) {
      throw new ApiError(
        403,
        'FORBIDDEN_PERMISSION',
        'You do not have permission to view archived staff.'
      );
    }
    const items = this.staff.listStaff({
      organizationId,
      schoolId,
      allowedCampusIds,
      search,
      status,
      campusId,
      archiveScope,
    });
    const archivedCount = allowArchived
      ? this.staff.countArchivedStaff(organizationId, schoolId, allowedCampusIds)
      : undefined;
    return { staff: items, ...(archivedCount !== undefined ? { archivedCount } : {}) };
  }

  @Get('schools/:schoolId/staff/next-number')
  getNextStaffNumber(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    return { nextStaffNumber: this.staff.previewNextStaffNumber(schoolId) };
  }

  @Get('schools/:schoolId/staff/export')
  async exportStaff(
    @Param('schoolId') schoolId: string,
    @Query() rawQuery: Record<string, unknown>,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.read',
      this.authz,
      this.memberships
    );
    const format = rawQuery.format === 'csv' ? 'csv' : 'xlsx';
    const search = typeof rawQuery.search === 'string' && rawQuery.search.trim() ? rawQuery.search.trim() : undefined;
    const status =
      rawQuery.status === 'ACTIVE' ||
      rawQuery.status === 'ON_LEAVE' ||
      rawQuery.status === 'SUSPENDED' ||
      rawQuery.status === 'INACTIVE'
        ? rawQuery.status
        : undefined;
    const campusId =
      typeof rawQuery.campusId === 'string' && rawQuery.campusId && rawQuery.campusId !== 'ALL'
        ? rawQuery.campusId
        : undefined;
    const archiveScope = parseArchiveScope(rawQuery.archiveScope);
    const allowArchived = canViewArchivedRecords(ctx, organizationId, this.memberships);
    if (archiveScope !== 'active' && !allowArchived) {
      throw new ApiError(
        403,
        'FORBIDDEN_PERMISSION',
        'You do not have permission to export archived staff.'
      );
    }

    const items = this.staff.listStaff({
      organizationId,
      schoolId,
      allowedCampusIds,
      search,
      status,
      campusId,
      archiveScope,
    });

    const school = this.db.tables.schools.find((s) => s.id === schoolId && s.deletedAt === null);
    const schoolName = school?.name ?? 'School';
    const schoolCode = school?.code ?? '';
    const rows = items.map((s) => ({
      ...s,
      schoolName,
      schoolCode,
    }));
    const columns = buildStaffExportColumns({ includeSchool: false });
    const filename = sanitizeExportFilename(`${schoolName}-staff`, format);

    if (format === 'xlsx') {
      const campusName = campusId
        ? this.db.tables.campuses.find((c) => c.id === campusId && c.deletedAt === null)?.name
        : null;
      const filterParts = [
        campusName ? `Campus: ${campusName}` : 'All campuses',
        status ? formatStaffStatusLabel(status) : 'All statuses',
        archiveScope === 'archived'
          ? 'Archived only'
          : archiveScope === 'all'
            ? 'Active & Archived'
            : 'Active records',
        search ? `Search: "${search}"` : null,
      ].filter((part): part is string => Boolean(part));

      const buffer = await buildXlsxBuffer('Staff', columns, rows, {
        title: schoolName,
        subtitle: 'Staff & Teacher Directory Report',
        metadata: [
          { label: 'Exported', value: formatExportDate(new Date()) },
          { label: 'Records', value: String(rows.length) },
          { label: 'Filters', value: filterParts.join(' · ') },
          ...(ctx.email ? [{ label: 'By', value: ctx.email }] : []),
        ],
      });
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        )
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .header('X-Content-Type-Options', 'nosniff')
        .send(buffer);
    }

    const csv = buildCsvBuffer(columns, rows);
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(csv);
  }

  @Post('schools/:schoolId/staff')
  @HttpCode(201)
  createStaff(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    const body = createStaffSchema.parse(rawBody);
    const secret = this.config.get().jwtAccessSecret;
    const policy = getContactVerificationPolicy(this.db);
    if (policy.requireEmail) {
      if (!verifyEmailVerificationProof(body.emailVerificationToken, ctx.userId, body.email, secret)) {
        throw new ApiError(
          400,
          'STAFF_EMAIL_NOT_VERIFIED',
          `Verify the staff email "${body.email}" with an OTP code before creating the staff record.`
        );
      }
    }
    const parsedPhone = body.phone?.trim()
      ? assertValidMpesaPhone(body.phone, 'Staff phone number')
      : null;
    if (policy.requirePhone && parsedPhone) {
      if (!verifyPhoneVerificationProof(body.phoneVerificationToken, ctx.userId, parsedPhone.e164, secret)) {
        throw new ApiError(
          400,
          'STAFF_PHONE_NOT_VERIFIED',
          `Verify the staff phone number "${parsedPhone.display}" with an OTP code before creating the staff record.`
        );
      }
    }
    const emailVerifiedAt = verifyEmailVerificationProof(
      body.emailVerificationToken,
      ctx.userId,
      body.email,
      secret
    )
      ? new Date().toISOString()
      : null;
    const phoneVerifiedAt =
      parsedPhone &&
      verifyPhoneVerificationProof(body.phoneVerificationToken, ctx.userId, parsedPhone.e164, secret)
        ? new Date().toISOString()
        : null;
    const member = this.staff.createStaff({
      organizationId,
      schoolId,
      allowedCampusIds,
      data: {
        ...body,
        emailVerifiedAt,
        phoneVerifiedAt,
      },
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { staff: member };
  }

  @Post('schools/:schoolId/staff/seed-sample')
  @HttpCode(201)
  seedSampleStaff(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    return this.staff.seedSampleStaff({
      organizationId,
      schoolId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Get('staff/:staffId')
  getStaff(@Param('staffId') staffId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId, true);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'staff.read',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const allowArchived = canViewArchivedRecords(ctx, organizationId, this.memberships);
    if (raw.deletedAt !== null && !allowArchived) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    }
    const member = this.staff.getStaffScoped(
      organizationId,
      raw.schoolId,
      allowedCampusIds,
      raw.id,
      allowArchived
    );
    if (!member) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const school = this.db.tables.schools.find((s) => s.id === member.schoolId && s.deletedAt === null);
    const organization = this.db.tables.organizations.find(
      (o) => o.id === member.organizationId && o.deletedAt === null
    );
    const staffEmailKey = member.email?.trim().toLowerCase() ?? '';
    const linkedUser =
      (member.userId
        ? this.db.tables.users.find((u) => u.id === member.userId && u.deletedAt === null)
        : null) ??
      (staffEmailKey
        ? this.db.tables.users.find(
            (u) => u.deletedAt === null && u.email.trim().toLowerCase() === staffEmailKey
          )
        : null) ??
      null;
    const account = linkedUser
      ? {
          id: linkedUser.id,
          userCode: linkedUser.userCode ?? null,
          fullName: linkedUser.fullName,
          email: linkedUser.email,
          status: linkedUser.status,
        }
      : null;
    const { linkedStudents, linkedGuardianId } = this.resolveStaffLinkedStudents(
      ctx,
      member,
      linkedUser?.id ?? member.userId ?? null
    );
    return {
      staff: {
        ...member,
        schoolName: school?.name,
        organizationName: organization?.name,
        account,
        linkedStudents,
        linkedGuardianId,
      },
    };
  }

  private normalizePhoneKey(phone: string | null | undefined): string {
    if (!phone) return '';
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7) return '';
    return digits.length >= 9 ? digits.slice(-9) : digits;
  }

  private resolveStaffLinkedStudents(
    ctx: ReturnType<typeof getAuthContext>,
    member: {
      id: string;
      schoolId: string;
      userId: string | null;
      email: string | null | undefined;
      phone: string | null | undefined;
      alternativePhone?: string | null;
      nationalIdNumber?: string | null;
    },
    resolvedUserId: string | null
  ) {
    const scopeMap = new Map<
      string,
      { organizationId: string; allowedCampusIds: string[] | null }
    >();
    const activeSchools = this.db.withRls(
      { currentOrganizationId: null, currentUserId: ctx.userId, systemBypass: true },
      () =>
        this.db.tables.schools.filter(
          (s) =>
            s.deletedAt === null &&
            (ctx.isPlatformAdmin || !ctx.organizationId || s.organizationId === ctx.organizationId)
        )
    );
    for (const s of activeSchools) {
      if (ctx.isPlatformAdmin) {
        scopeMap.set(s.id, { organizationId: s.organizationId, allowedCampusIds: null });
        continue;
      }
      try {
        const resolved = resolveSchoolScopeAndPermission(
          ctx,
          s.id,
          'student.read',
          this.authz,
          this.memberships
        );
        scopeMap.set(s.id, {
          organizationId: resolved.organizationId,
          allowedCampusIds: resolved.allowedCampusIds,
        });
      } catch {
        // School outside caller student.read scope — skip cleanly.
      }
    }

    if (scopeMap.size === 0) {
      return { linkedStudents: [], linkedGuardianId: null };
    }

    const emailKey = (member.email ?? '').trim().toLowerCase();
    const idKey = (member.nationalIdNumber ?? '').trim().replace(/[^a-z0-9]/gi, '').toLowerCase();
    const phoneKeys = new Set<string>();
    const primaryPhoneKey = this.normalizePhoneKey(member.phone);
    if (primaryPhoneKey) phoneKeys.add(primaryPhoneKey);
    const altPhoneKey = this.normalizePhoneKey(member.alternativePhone);
    if (altPhoneKey) phoneKeys.add(altPhoneKey);

    return this.db.withRls(
      { currentOrganizationId: null, currentUserId: ctx.userId, systemBypass: true },
      () => {
        const matchedGuardians = this.db.tables.guardians.filter((g) => {
          if (g.deletedAt !== null) return false;
          if (g.staffId && g.staffId === member.id) return true;
          if (resolvedUserId && g.userId && g.userId === resolvedUserId) return true;
          const gEmail = (g.email ?? '').trim().toLowerCase();
          if (emailKey && gEmail && gEmail === emailKey) return true;
          const gPhone = this.normalizePhoneKey(g.phone);
          if (gPhone && phoneKeys.has(gPhone)) return true;
          const gIdKey = (g.nationalIdNumber ?? '').trim().replace(/[^a-z0-9]/gi, '').toLowerCase();
          if (idKey.length >= 4 && gIdKey === idKey) return true;
          return false;
        });

        if (matchedGuardians.length === 0) {
          return { linkedStudents: [], linkedGuardianId: null };
        }

        const matchedGuardianIds = new Set(matchedGuardians.map((g) => g.id));
        const orgById = new Map(
          this.db.tables.organizations.filter((o) => o.deletedAt === null).map((o) => [o.id, o])
        );
        const schoolById = new Map(
          this.db.tables.schools.filter((s) => s.deletedAt === null).map((s) => [s.id, s])
        );
        const campusById = new Map(
          this.db.tables.campuses.filter((c) => c.deletedAt === null).map((c) => [c.id, c])
        );
        const studentById = new Map(
          this.db.tables.students.filter((s) => s.deletedAt === null).map((s) => [s.id, s])
        );

        const linkedStudents: Array<{
          linkId: string;
          guardianRowId: string;
          studentId: string;
          admissionNumber: string;
          fullName: string;
          gradeLevel: string;
          stream: string | null;
          status: string;
          schoolId: string;
          schoolName: string;
          campusId: string;
          campusName: string;
          organizationId: string;
          organizationName: string;
          isSameSchool: boolean;
          relationship: string;
          isPrimary: boolean;
          isEmergencyContact: boolean;
          linkedAt: string;
        }> = [];
        const seenStudentIds = new Set<string>();

        for (const sg of this.db.tables.studentGuardians) {
          if (sg.deletedAt !== null || !matchedGuardianIds.has(sg.guardianId)) continue;
          const scope = scopeMap.get(sg.schoolId);
          if (!scope) continue;
          const student = studentById.get(sg.studentId);
          if (!student || seenStudentIds.has(student.id)) continue;
          if (
            scope.allowedCampusIds !== null &&
            !scope.allowedCampusIds.includes(student.campusId)
          ) {
            continue;
          }
          seenStudentIds.add(student.id);

          const studentSchool = schoolById.get(student.schoolId);
          const studentOrg = orgById.get(student.organizationId);
          const studentCampus = campusById.get(student.campusId);

          linkedStudents.push({
            linkId: sg.id,
            guardianRowId: sg.guardianId,
            studentId: student.id,
            admissionNumber: student.admissionNumber,
            fullName: [student.firstName, student.middleName, student.lastName]
              .filter(Boolean)
              .join(' '),
            gradeLevel: student.gradeLevel,
            stream: student.stream,
            status: student.status,
            schoolId: student.schoolId,
            schoolName: studentSchool?.name ?? 'School',
            campusId: student.campusId,
            campusName: studentCampus?.name ?? 'Campus',
            organizationId: student.organizationId,
            organizationName: studentOrg?.name ?? 'Organization',
            isSameSchool: student.schoolId === member.schoolId,
            relationship: sg.relationship,
            isPrimary: sg.isPrimary,
            isEmergencyContact: sg.isEmergencyContact,
            linkedAt: sg.createdAt,
          });
        }

        linkedStudents.sort((a, b) => {
          if (a.isSameSchool !== b.isSameSchool) return a.isSameSchool ? -1 : 1;
          return a.fullName.localeCompare(b.fullName);
        });

        const visibleGuardian =
          matchedGuardians.find((g) => g.schoolId === member.schoolId && scopeMap.has(g.schoolId)) ??
          matchedGuardians.find((g) => scopeMap.has(g.schoolId)) ??
          null;

        return {
          linkedStudents,
          linkedGuardianId: linkedStudents.length > 0 ? (visibleGuardian?.id ?? null) : null,
        };
      }
    );
  }

  @Patch('staff/:staffId')
  updateStaff(
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const body = updateStaffSchema.parse(rawBody);
    const secret = this.config.get().jwtAccessSecret;
    const rawTargetPhone =
      body.phone !== undefined ? (body.phone ?? '').trim() : (raw.phone ?? '').trim();
    const parsedTargetPhone = rawTargetPhone
      ? assertValidMpesaPhone(rawTargetPhone, 'Staff phone number')
      : null;
    const phoneVerifiedAt =
      body.phoneVerificationToken &&
      parsedTargetPhone &&
      verifyPhoneVerificationProof(body.phoneVerificationToken, ctx.userId, parsedTargetPhone.e164, secret)
        ? new Date().toISOString()
        : undefined;
    const member = this.staff.updateStaff({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      allowedCampusIds,
      patch: {
        ...body,
        phoneVerifiedAt,
      },
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { staff: member };
  }

  @Delete('staff/:staffId')
  archiveStaff(
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const body = archiveStaffSchema.parse(rawBody ?? {});
    this.staff.archiveStaff({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      allowedCampusIds,
      reason: body.reason,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: true };
  }

  @Post('staff/:staffId/restore')
  @HttpCode(200)
  restoreStaff(@Param('staffId') staffId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId, true);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['staff.manage', 'student.restore'],
      this.authz,
      this.memberships
    );
    if (!canRestoreArchivedRecords(ctx, organizationId, this.memberships)) {
      throw new ApiError(
        403,
        'FORBIDDEN_PERMISSION',
        'You do not have permission to reactivate archived staff.'
      );
    }
    const member = this.staff.restoreStaff({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { staff: member };
  }

  @Post('staff/:staffId/assignments')
  @HttpCode(201)
  assignTeacher(
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['staff.assignment.manage', 'staff.manage'],
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const body = createTeacherAssignmentSchema.parse(rawBody);
    const member = this.staff.assignTeacher({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      ...body,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { staff: member };
  }

  @Delete('staff/:staffId/assignments/:assignmentId')
  removeAssignment(
    @Param('staffId') staffId: string,
    @Param('assignmentId') assignmentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['staff.assignment.manage', 'staff.manage'],
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const member = this.staff.removeAssignment({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      assignmentId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { staff: member };
  }

  @Get('staff/:staffId/activity')
  getStaffActivity(@Param('staffId') staffId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId, true);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['staff.manage', 'audit.read'],
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const allowArchived = canViewArchivedRecords(ctx, organizationId, this.memberships);
    if (raw.deletedAt !== null && !allowArchived) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    }

    const items = this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: ctx.userId, systemBypass: false },
      () => {
        const usersById = new Map(
          this.db.tables.users.map((u) => [u.id, { email: u.email, fullName: u.fullName }])
        );
        const assignmentIds = new Set(
          this.db.tables.teacherAssignments
            .filter((a) => a.staffId === raw.id && a.organizationId === organizationId)
            .map((a) => a.id)
        );
        return this.db
          .selectAuditLogs()
          .filter((log) => {
            if (log.entityType === 'staff_profile' && log.entityId === raw.id) return true;
            if (
              log.entityType === 'teacher_assignment' &&
              ((log.entityId && assignmentIds.has(log.entityId)) ||
                log.metadata?.staffId === raw.id)
            ) {
              return true;
            }
            return false;
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 100)
          .map((log) => {
            const actor = log.actorUserId ? usersById.get(log.actorUserId) : undefined;
            return {
              id: log.id,
              action: log.action,
              entityType: log.entityType,
              entityId: log.entityId,
              metadata: log.metadata ?? {},
              actorEmail: actor?.email ?? null,
              actorName: actor?.fullName ?? null,
              createdAt: log.createdAt,
            };
          });
      }
    );

    return { items };
  }

  @Get('staff/:staffId/medical')
  getStaffMedical(@Param('staffId') staffId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId, true);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.read',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const allowArchived = canViewArchivedRecords(ctx, organizationId, this.memberships);
    if (raw.deletedAt !== null && !allowArchived) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    }
    return this.staff.getMedicalSummary(
      organizationId,
      raw.schoolId,
      allowedCampusIds,
      raw.id,
      allowArchived
    );
  }

  @Patch('staff/:staffId/medical/notes')
  updateStaffMedicalNotes(
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const body = medicalNotesSchema.parse(rawBody);
    return this.staff.updateMedicalNotes({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      allowedCampusIds,
      medicalNotes: body.medicalNotes,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('staff/:staffId/medical/history')
  @HttpCode(201)
  addStaffMedicalHistory(
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const body = createMedicalHistorySchema.parse(rawBody);
    const entry = this.staff.addMedicalHistory({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      allowedCampusIds,
      actorUserId: ctx.userId,
      actorName: ctx.fullName || ctx.email,
      data: body,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { entry };
  }

  @Patch('staff/:staffId/medical/history/:entryId')
  updateStaffMedicalHistory(
    @Param('staffId') staffId: string,
    @Param('entryId') entryId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const body = updateMedicalHistorySchema.parse(rawBody);
    const entry = this.staff.updateMedicalHistory({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      entryId,
      allowedCampusIds,
      patch: body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { entry };
  }

  @Delete('staff/:staffId/medical/history/:entryId')
  removeStaffMedicalHistory(
    @Param('staffId') staffId: string,
    @Param('entryId') entryId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    this.staff.removeMedicalHistory({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      entryId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: true };
  }

  @Post('staff/:staffId/medical/leaves')
  @HttpCode(201)
  addStaffMedicalLeave(
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const body = createMedicalLeaveSchema.parse(rawBody);
    const leave = this.staff.addMedicalLeave({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      allowedCampusIds,
      actorUserId: ctx.userId,
      actorName: ctx.fullName || ctx.email,
      data: body,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { leave };
  }

  @Patch('staff/:staffId/medical/leaves/:leaveId')
  updateStaffMedicalLeave(
    @Param('staffId') staffId: string,
    @Param('leaveId') leaveId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const body = updateMedicalLeaveSchema.parse(rawBody);
    const leave = this.staff.updateMedicalLeave({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      leaveId,
      allowedCampusIds,
      patch: body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { leave };
  }

  @Delete('staff/:staffId/medical/leaves/:leaveId')
  removeStaffMedicalLeave(
    @Param('staffId') staffId: string,
    @Param('leaveId') leaveId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'student.medical.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    this.staff.removeMedicalLeave({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      leaveId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: true };
  }

  @Post('staff/:staffId/documents')
  @HttpCode(201)
  addStaffDocument(
    @Param('staffId') staffId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const body = staffDocumentSchema.parse(rawBody);
    const member = this.staff.addDocument({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      allowedCampusIds,
      document: body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { staff: member };
  }

  @Delete('staff/:staffId/documents/:documentId')
  removeStaffDocument(
    @Param('staffId') staffId: string,
    @Param('documentId') documentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.staff.getStaffById(staffId);
    if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      'staff.manage',
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
    }
    const member = this.staff.removeDocument({
      organizationId,
      schoolId: raw.schoolId,
      staffId: raw.id,
      documentId,
      allowedCampusIds,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { staff: member };
  }
}
