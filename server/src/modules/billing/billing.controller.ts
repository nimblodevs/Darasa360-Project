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
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { AcademicsService } from '../academics/index.ts';
import type { AuthzService } from '../authz/index.ts';
import type { MembershipService } from '../memberships/index.ts';
import {
  billingLedgerQuerySchema,
  createFeeScheduleSchema,
  issueManualCreditNoteSchema,
  recordPaymentSchema,
  updateCreditBalanceSchema,
  updateFeeScheduleSchema,
} from './billing.schema.ts';
import type { BillingService } from './index.ts';

@Controller()
@UseGuards(JwtAuthGuard)
export class BillingController {
  constructor(
    @Inject(TOKENS.DB) private readonly db: DarasaDatabase,
    @Inject(TOKENS.BILLING) private readonly billing: BillingService,
    @Inject(TOKENS.ACADEMICS) private readonly academics: AcademicsService,
    @Inject(TOKENS.AUTHZ) private readonly authz: AuthzService,
    @Inject(TOKENS.MEMBERSHIPS) private readonly memberships: MembershipService
  ) {}

  @Get('schools/:schoolId/billing/fee-schedules')
  listFeeSchedules(@Param('schoolId') schoolId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const { organizationId } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['finance.read', 'finance.manage', 'settings.finance.read', 'academic.read'],
      this.authz,
      this.memberships
    );
    return {
      currency: this.billing.getSchoolCurrency(organizationId, schoolId),
      feeSchedules: this.billing.listFeeSchedules(organizationId, schoolId),
    };
  }

  @Post('schools/:schoolId/billing/fee-schedules')
  @HttpCode(201)
  createFeeSchedule(
    @Param('schoolId') schoolId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['finance.manage', 'settings.finance.manage'],
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide finance managers can create fee schedules.');
    }
    const body = createFeeScheduleSchema.parse(rawBody);
    const feeSchedule = this.billing.createFeeSchedule({
      organizationId,
      schoolId,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { feeSchedule };
  }

  @Patch('billing/fee-schedules/:scheduleId')
  updateFeeSchedule(
    @Param('scheduleId') scheduleId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.billing.getFeeScheduleById(scheduleId);
    if (!raw) throw new ApiError(404, 'FEE_SCHEDULE_NOT_FOUND', 'Fee schedule not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['finance.manage', 'settings.finance.manage'],
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide finance managers can edit fee schedules.');
    }
    const body = updateFeeScheduleSchema.parse(rawBody);
    const feeSchedule = this.billing.updateFeeSchedule({
      organizationId,
      schoolId: raw.schoolId,
      scheduleId: raw.id,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { feeSchedule };
  }

  @Delete('billing/fee-schedules/:scheduleId')
  deleteFeeSchedule(@Param('scheduleId') scheduleId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const raw = this.billing.getFeeScheduleById(scheduleId);
    if (!raw) throw new ApiError(404, 'FEE_SCHEDULE_NOT_FOUND', 'Fee schedule not found.');
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['finance.manage', 'settings.finance.manage'],
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide finance managers can remove fee schedules.');
    }
    this.billing.deleteFeeSchedule({
      organizationId,
      schoolId: raw.schoolId,
      scheduleId: raw.id,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { ok: true };
  }

  @Get('schools/:schoolId/billing/ledger')
  getSchoolBillingLedger(
    @Param('schoolId') schoolId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      schoolId,
      ['finance.read', 'finance.manage', 'settings.finance.read'],
      this.authz,
      this.memberships
    );
    const query = billingLedgerQuerySchema.parse(rawQuery ?? {});
    return this.billing.getSchoolBillingLedger({
      organizationId,
      schoolId,
      allowedCampusIds,
      ...query,
    });
  }

  @Get('students/:studentId/billing')
  getStudentBilling(@Param('studentId') studentId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const student = this.db.withRls(
      { currentOrganizationId: null, currentUserId: ctx.userId, systemBypass: true },
      () => this.db.tables.students.find((s) => s.id === studentId && s.deletedAt === null)
    );
    if (!student) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    }

    const isSelfStudent = Boolean(student.userId && student.userId === ctx.userId);
    const isLinkedGuardian = this.db.withRls(
      { currentOrganizationId: student.organizationId, currentUserId: ctx.userId },
      () => {
        const myGuardianIds = new Set(
          this.db.tables.guardians
            .filter(
              (g) => g.schoolId === student.schoolId && g.deletedAt === null && g.userId === ctx.userId
            )
            .map((g) => g.id)
        );
        return this.db.tables.studentGuardians.some(
          (link) =>
            link.studentId === student.id &&
            link.deletedAt === null &&
            myGuardianIds.has(link.guardianId)
        );
      }
    );

    if (isSelfStudent) {
      this.authz.assertAnyPermission(ctx, ['student.self.read', 'student.read', 'finance.read']);
    } else if (isLinkedGuardian) {
      this.authz.assertAnyPermission(ctx, [
        'student.guardian.self.read',
        'student.read',
        'finance.read',
      ]);
    } else {
      const { allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        student.schoolId,
        ['finance.read', 'finance.manage', 'settings.finance.read', 'student.read'],
        this.authz,
        this.memberships
      );
      if (allowedCampusIds !== null && !allowedCampusIds.includes(student.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
      }
    }

    return this.billing.getStudentBillingSummary({
      organizationId: student.organizationId,
      schoolId: student.schoolId,
      studentId: student.id,
    });
  }

  @Post('term-enrollments/:termEnrollmentId/invoice')
  @HttpCode(200)
  ensureTermEnrollmentInvoice(
    @Param('termEnrollmentId') termEnrollmentId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.academics.getTermEnrollmentById(termEnrollmentId);
    if (!raw) {
      throw new ApiError(404, 'TERM_ENROLLMENT_NOT_FOUND', 'Term enrollment not found.');
    }
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['finance.manage', 'settings.finance.manage', 'enrollment.manage', 'academic.manage'],
      this.authz,
      this.memberships
    );
    if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this term enrollment campus scope.');
    }
    const invoice = this.billing.ensureTermEnrollmentInvoice({
      organizationId,
      schoolId: raw.schoolId,
      termEnrollmentId: raw.id,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { invoice };
  }

  @Post('invoices/:invoiceId/payments')
  @HttpCode(201)
  recordInvoicePayment(
    @Param('invoiceId') invoiceId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.billing.getInvoiceById(invoiceId);
    if (!raw) {
      throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
    }
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['finance.manage', 'settings.finance.manage'],
      this.authz,
      this.memberships
    );
    const body = recordPaymentSchema.parse(rawBody);
    return this.billing.recordInvoicePayment({
      organizationId,
      schoolId: raw.schoolId,
      allowedCampusIds,
      invoiceId: raw.id,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Post('invoices/:invoiceId/credit-notes')
  @HttpCode(201)
  issueManualCreditNote(
    @Param('invoiceId') invoiceId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.billing.getInvoiceById(invoiceId);
    if (!raw) {
      throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
    }
    const { organizationId, allowedCampusIds } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['finance.manage', 'settings.finance.manage'],
      this.authz,
      this.memberships
    );
    const body = issueManualCreditNoteSchema.parse(rawBody);
    return this.billing.issueManualCreditNote({
      organizationId,
      schoolId: raw.schoolId,
      allowedCampusIds,
      invoiceId: raw.id,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  }

  @Patch('credit-balances/:balanceId')
  updateCreditBalance(
    @Param('balanceId') balanceId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const raw = this.billing.getCreditBalanceById(balanceId);
    if (!raw) {
      throw new ApiError(404, 'CREDIT_BALANCE_NOT_FOUND', 'Credit balance record not found.');
    }
    const { organizationId } = resolveSchoolScopeAndPermission(
      ctx,
      raw.schoolId,
      ['finance.manage', 'settings.finance.manage'],
      this.authz,
      this.memberships
    );
    const body = updateCreditBalanceSchema.parse(rawBody);
    const creditBalance = this.billing.updateCreditBalanceDisposition({
      organizationId,
      schoolId: raw.schoolId,
      balanceId: raw.id,
      ...body,
      actorUserId: ctx.userId,
      requestId: req.requestId,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { creditBalance };
  }
}
