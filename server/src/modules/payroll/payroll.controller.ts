import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { TOKENS } from '../../common/constants/tokens.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../common/utils/http.helpers.ts';
import { ApiError } from '../../core/errors.ts';
import { assertNotStaffPreviewMutation } from '../../common/utils/role-preview.ts';
import type { SlidingWindowRateLimiter } from '../../core/rateLimiter.ts';
import type { KraP9Service } from './kra-p9.service.ts';
import type { PayrollDisbursementService } from './payroll-disbursement.service.ts';
import type { PayrollReconciliationService } from './payroll-reconciliation.service.ts';
import {
  AddCustomLineItemSchema,
  ApprovePayrollRunSchema,
  CreateBankChangeRequestSchema,
  CreatePayrollRunSchema,
  CreateStaffLoanSchema,
  CrossCheckP10Schema,
  EftTemplateParamSchema,
  FinalizeReconciliationSchema,
  ImportStatementSchema,
  MarkEntryBouncedSchema,
  MarkPayrollRunPaidSchema,
  RecordRemittanceSchema,
  ReissueEntryPaymentSchema,
  ReturnPayrollRunSchema,
  ReviewBankChangeRequestSchema,
  SubmitPayrollRunSchema,
  UpdatePayrollEntrySchema,
  UpdatePayrollSettingsSchema,
  UpdateStaffLoanStatusSchema,
  UpsertStaffPayrollProfileSchema,
  UpsertStatutoryConfigSchema,
  VoidPayrollRunSchema,
} from './payroll.schema.ts';
import type { PayrollService } from './payroll.service.ts';
import type { PayrollStorageService } from './payroll-storage.ts';
import type { PayslipWorker } from './payslip.worker.ts';
import {
  PAYSLIP_TEMPLATE_CATALOG,
  PAYSLIP_TEMPLATE_VERSION,
} from './engines/payslip-pdf.engine.ts';
import { PAYSLIP_TEMPLATES, type PayslipTemplateKey } from './payroll.types.ts';

function safeDownloadFilename(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.+/g, '.').slice(0, 120);
  return cleaned || fallback;
}

const uuidSchema = z.string().uuid('Valid UUID required.');

function parseUuid(value: string, label: string): string {
  const res = uuidSchema.safeParse(value);
  if (!res.success) throw new ApiError(400, 'INVALID_ID', `Invalid ${label} ID.`);
  return res.data;
}

function parseOrThrow<T>(schema: z.ZodType<T>, raw: unknown): T {
  const res = schema.safeParse(raw);
  if (!res.success) {
    throw new ApiError(400, 'VALIDATION_ERROR', res.error.issues[0]?.message ?? 'Invalid request payload.');
  }
  return res.data;
}

function parseYear(raw: string): number {
  const yr = Number(raw);
  if (!Number.isInteger(yr) || yr < 2024 || yr > 2100) {
    throw new ApiError(400, 'INVALID_TAX_YEAR', 'Tax year must be between 2024 and 2100.');
  }
  return yr;
}

@Controller('v1/payroll')
@UseGuards(JwtAuthGuard)
export class PayrollController {
  constructor(
    @Inject(TOKENS.PAYROLL) private readonly payroll: PayrollService,
    @Inject(TOKENS.PAYROLL_DISBURSEMENT) private readonly disbursement: PayrollDisbursementService,
    @Inject(TOKENS.PAYROLL_RECONCILIATION) private readonly reconciliation: PayrollReconciliationService,
    @Inject(TOKENS.PAYROLL_P9) private readonly p9: KraP9Service,
    @Inject(TOKENS.PAYROLL_STORAGE) private readonly storage: PayrollStorageService,
    @Inject(TOKENS.PAYROLL_WORKER) private readonly worker: PayslipWorker
  ) {}

  // ---- Reference & Settings ----
  @Get('banks')
  listBanks() {
    return this.payroll.listKenyaBanks();
  }

  @Get('settings')
  getSettings(@Req() req: AuthFastifyRequest) {
    return this.payroll.getSettings(getAuthContext(req));
  }

  @Put('settings')
  updateSettings(@Body() body: unknown, @Req() req: AuthFastifyRequest) {
    const input = parseOrThrow(UpdatePayrollSettingsSchema, body);
    return this.payroll.updateSettings(getAuthContext(req), input);
  }

  @Get('payslip-templates')
  listPayslipTemplates(@Req() req: AuthFastifyRequest) {
    getAuthContext(req);
    return PAYSLIP_TEMPLATE_CATALOG;
  }

  @Get('statutory-configs')
  listStatutoryConfigs(@Req() req: AuthFastifyRequest) {
    return this.payroll.listStatutoryConfigs(getAuthContext(req));
  }

  @Post('statutory-configs')
  createStatutoryConfig(@Body() body: unknown, @Req() req: AuthFastifyRequest) {
    const input = parseOrThrow(UpsertStatutoryConfigSchema, body);
    return this.payroll.createStatutoryConfig(getAuthContext(req), input);
  }

  @Put('statutory-configs/:configId')
  updateStatutoryConfig(
    @Param('configId') configId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(UpsertStatutoryConfigSchema, body);
    return this.payroll.updateStatutoryConfig(getAuthContext(req), parseUuid(configId, 'statutory config'), input);
  }

  @Delete('statutory-configs/:configId')
  deleteStatutoryConfig(@Param('configId') configId: string, @Req() req: AuthFastifyRequest) {
    return this.payroll.deleteStatutoryConfig(getAuthContext(req), parseUuid(configId, 'statutory config'));
  }

  @Post('runs/:runId/recalculate-rates')
  recalculateRunRates(@Param('runId') runId: string, @Req() req: AuthFastifyRequest) {
    return this.payroll.recalculateRunRates(getAuthContext(req), parseUuid(runId, 'payroll run'));
  }

  // ---- Staff Payroll Profiles ----
  @Get('profiles')
  listProfiles(@Req() req: AuthFastifyRequest) {
    return this.payroll.listProfiles(getAuthContext(req));
  }

  @Get('profiles/:staffId')
  getProfile(@Param('staffId') staffId: string, @Req() req: AuthFastifyRequest) {
    return this.payroll.getProfile(getAuthContext(req), parseUuid(staffId, 'staff'));
  }

  @Put('profiles/:staffId')
  upsertProfile(
    @Param('staffId') staffId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(UpsertStaffPayrollProfileSchema, body);
    return this.payroll.upsertProfile(getAuthContext(req), parseUuid(staffId, 'staff'), input);
  }

  // ---- Loans & Advances ----
  @Get('loans')
  listLoans(@Query('staffId') staffId: string | undefined, @Req() req: AuthFastifyRequest) {
    const validStaff = staffId ? parseUuid(staffId, 'staff') : undefined;
    return this.payroll.listLoans(getAuthContext(req), validStaff);
  }

  @Post('loans')
  createLoan(@Body() body: unknown, @Req() req: AuthFastifyRequest) {
    const input = parseOrThrow(CreateStaffLoanSchema, body);
    return this.payroll.createLoan(getAuthContext(req), input);
  }

  @Patch('loans/:loanId')
  updateLoan(
    @Param('loanId') loanId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(UpdateStaffLoanStatusSchema, body);
    return this.payroll.updateLoanStatus(getAuthContext(req), parseUuid(loanId, 'loan'), input);
  }

  // ---- Payroll Runs & Entries ----
  @Get('runs')
  listRuns(@Req() req: AuthFastifyRequest) {
    return this.payroll.listRuns(getAuthContext(req));
  }

  @Post('runs')
  createRun(@Body() body: unknown, @Req() req: AuthFastifyRequest) {
    const input = parseOrThrow(CreatePayrollRunSchema, body);
    return this.payroll.createRun(getAuthContext(req), input);
  }

  @Get('runs/:runId')
  getRunDetail(@Param('runId') runId: string, @Req() req: AuthFastifyRequest) {
    return this.payroll.getRunDetail(getAuthContext(req), parseUuid(runId, 'run'));
  }

  @Patch('runs/:runId/entries/:entryId')
  updateEntry(
    @Param('runId') runId: string,
    @Param('entryId') entryId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(UpdatePayrollEntrySchema, body);
    return this.payroll.updateEntry(
      getAuthContext(req),
      parseUuid(runId, 'run'),
      parseUuid(entryId, 'entry'),
      input
    );
  }

  @Post('runs/:runId/entries/:entryId/line-items')
  addLineItem(
    @Param('runId') runId: string,
    @Param('entryId') entryId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(AddCustomLineItemSchema, body);
    return this.payroll.addLineItem(
      getAuthContext(req),
      parseUuid(runId, 'run'),
      parseUuid(entryId, 'entry'),
      input
    );
  }

  @Delete('runs/:runId/entries/:entryId/line-items/:itemId')
  removeLineItem(
    @Param('runId') runId: string,
    @Param('entryId') entryId: string,
    @Param('itemId') itemId: string,
    @Req() req: AuthFastifyRequest
  ) {
    return this.payroll.removeLineItem(
      getAuthContext(req),
      parseUuid(runId, 'run'),
      parseUuid(entryId, 'entry'),
      parseUuid(itemId, 'line item')
    );
  }

  // ---- Maker-Checker Transitions ----
  @Post('runs/:runId/submit')
  submitRun(
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(SubmitPayrollRunSchema, body ?? {});
    return this.payroll.submitRun(getAuthContext(req), parseUuid(runId, 'run'), input.submissionNote);
  }

  @Post('runs/:runId/return')
  returnRun(
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(ReturnPayrollRunSchema, body);
    return this.payroll.returnRun(
      getAuthContext(req),
      parseUuid(runId, 'run'),
      input.returnReason,
      input.flaggedEntryIds ?? []
    );
  }

  @Post('runs/:runId/approve')
  approveRun(
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(ApprovePayrollRunSchema, body ?? {});
    return this.payroll.approveRun(getAuthContext(req), parseUuid(runId, 'run'), input.approvalNote);
  }

  @Post('runs/:runId/mark-paid')
  markPaid(
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(MarkPayrollRunPaidSchema, body);
    return this.payroll.markRunPaid(
      getAuthContext(req),
      parseUuid(runId, 'run'),
      input.disbursementReference,
      input.paidAt
    );
  }

  @Post('runs/:runId/void')
  voidRun(
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(VoidPayrollRunSchema, body);
    return this.payroll.voidRun(getAuthContext(req), parseUuid(runId, 'run'), input.voidReason);
  }

  // ---- Disbursement, EFT, Bounce & Reissue ----
  @Get('runs/:runId/exports/eft')
  exportEft(
    @Param('runId') runId: string,
    @Query('template') templateRaw: string | undefined,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const template = parseOrThrow(EftTemplateParamSchema, templateRaw ?? 'CBK_GENERIC');
    const result = this.disbursement.exportBankEftCsv(
      getAuthContext(req),
      parseUuid(runId, 'run'),
      template
    );
    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${safeDownloadFilename(result.filename, 'payroll-eft.csv')}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(Buffer.from(result.content, 'utf8'));
  }

  @Post('runs/:runId/entries/:entryId/bounce')
  bounceEntry(
    @Param('runId') runId: string,
    @Param('entryId') entryId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(MarkEntryBouncedSchema, body);
    return this.disbursement.markEntryBounced(
      getAuthContext(req),
      parseUuid(runId, 'run'),
      parseUuid(entryId, 'entry'),
      input
    );
  }

  @Post('runs/:runId/entries/:entryId/mark-bounced')
  markEntryBouncedAlias(
    @Param('runId') runId: string,
    @Param('entryId') entryId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(MarkEntryBouncedSchema, body);
    return this.disbursement.markEntryBounced(
      getAuthContext(req),
      parseUuid(runId, 'run'),
      parseUuid(entryId, 'entry'),
      input
    );
  }

  @Post('runs/:runId/entries/:entryId/reissue')
  reissueEntry(
    @Param('runId') runId: string,
    @Param('entryId') entryId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(ReissueEntryPaymentSchema, body);
    return this.disbursement.reissueEntryPayment(
      getAuthContext(req),
      parseUuid(runId, 'run'),
      parseUuid(entryId, 'entry'),
      input
    );
  }

  @Post('runs/:runId/entries/:entryId/retry-payslip')
  async retryPayslip(
    @Param('runId') runId: string,
    @Param('entryId') entryId: string,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const validRunId = parseUuid(runId, 'run');
    const validEntryId = parseUuid(entryId, 'entry');
    const schoolId = this.payroll.assertCanRetryPayslip(ctx, validRunId, validEntryId);
    const ok = await this.worker.processEntry(schoolId, validEntryId);
    return { ok };
  }

  @Get('entries/:entryId/payslip-pdf')
  async downloadPayslipPdf(
    @Param('entryId') entryId: string,
    @Query('template') templateParam: string | undefined,
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    const validId = parseUuid(entryId, 'entry');
    const resolved = this.payroll.resolvePayslipForDownload(ctx, validId, viewAsStaffId);
    const requestedTemplate =
      templateParam && (PAYSLIP_TEMPLATES as readonly string[]).includes(templateParam)
        ? (templateParam as PayslipTemplateKey)
        : undefined;

    let buf: Buffer | null = null;
    if (requestedTemplate) {
      buf = await this.worker.renderEntryBuffer(resolved.schoolId, validId, requestedTemplate);
    } else {
      const cacheFresh =
        resolved.templateVersion >= PAYSLIP_TEMPLATE_VERSION &&
        resolved.templateKey === resolved.activeTemplate;
      buf = cacheFresh ? this.storage.readPdf(resolved.storageKey) : null;
      if (!buf) {
        const ok = await this.worker.processEntry(resolved.schoolId, validId);
        if (ok) {
          buf = this.storage.readPdf(resolved.storageKey);
        }
      }
    }
    if (!buf) {
      throw new ApiError(404, 'PAYSLIP_FILE_MISSING', 'Payslip file could not be loaded.');
    }
    const safeName = safeDownloadFilename(`Payslip_${resolved.staffNumber}.pdf`, 'payslip.pdf');
    reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${safeName}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(buf);
  }

  // ---- Statutory Exports & 3-Way Reconciliation ----
  @Get('runs/:runId/exports/kra-p10-bundle')
  exportP10Bundle(
    @Param('runId') runId: string,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const result = this.reconciliation.buildKraP10BundleZip(
      getAuthContext(req),
      parseUuid(runId, 'run')
    );
    reply
      .header('Content-Type', 'application/zip')
      .header('Content-Disposition', `attachment; filename="${safeDownloadFilename(result.filename, 'kra-p10-bundle.zip')}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(result.buffer);
  }

  @Get('runs/:runId/exports/statutory-pack')
  exportStatutoryPack(
    @Param('runId') runId: string,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const result = this.reconciliation.buildStatutoryPackZip(
      getAuthContext(req),
      parseUuid(runId, 'run')
    );
    reply
      .header('Content-Type', 'application/zip')
      .header('Content-Disposition', `attachment; filename="${safeDownloadFilename(result.filename, 'statutory-pack.zip')}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(result.buffer);
  }

  @Get('runs/:runId/reconciliation')
  getReconciliation(@Param('runId') runId: string, @Req() req: AuthFastifyRequest) {
    return this.reconciliation.getReconciliationSummary(
      getAuthContext(req),
      parseUuid(runId, 'run')
    );
  }

  @Post('runs/:runId/reconciliation/statement')
  importStatement(
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(ImportStatementSchema, body);
    return this.reconciliation.importBankStatement(
      getAuthContext(req),
      parseUuid(runId, 'run'),
      input.statementReference,
      input.csvContent
    );
  }

  @Post('runs/:runId/remittances')
  recordRemittance(
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(RecordRemittanceSchema, body);
    return this.reconciliation.recordRemittance(
      getAuthContext(req),
      parseUuid(runId, 'run'),
      input
    );
  }

  @Post('runs/:runId/reconciliation/finalize')
  finalizeReconciliation(
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(FinalizeReconciliationSchema, body ?? {});
    return this.reconciliation.finalizeReconciliation(
      getAuthContext(req),
      parseUuid(runId, 'run'),
      input
    );
  }

  // ---- Annual KRA Form P9A & P10 Cross-Check ----
  @Get('tax-years/:year/p9a-summary')
  getP9aSummary(@Param('year') year: string, @Req() req: AuthFastifyRequest) {
    return this.p9.getAnnualSummary(getAuthContext(req), parseYear(year));
  }

  @Get('tax-years/:year/p9a/bulk-zip')
  async downloadBulkP9aZip(
    @Param('year') year: string,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const result = await this.p9.buildBulkP9aZip(getAuthContext(req), parseYear(year));
    reply
      .header('Content-Type', 'application/zip')
      .header('Content-Disposition', `attachment; filename="${safeDownloadFilename(result.filename, 'kra-p9a-bulk.zip')}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(result.buffer);
  }

  @Get('tax-years/:year/p9a/:staffId/pdf')
  async downloadStaffP9a(
    @Param('year') year: string,
    @Param('staffId') staffId: string,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const result = await this.p9.renderStaffP9aPdf(
      getAuthContext(req),
      parseYear(year),
      parseUuid(staffId, 'staff')
    );
    reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${safeDownloadFilename(result.filename, 'kra-p9a.pdf')}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(result.buffer);
  }

  @Post('tax-years/:year/p10-cross-check')
  crossCheckP10(
    @Param('year') year: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(CrossCheckP10Schema, body);
    return this.p9.crossCheckP10(getAuthContext(req), parseYear(year), input.rows);
  }

  // ---- Staff Self-Service ----
  @Get('me/payslips')
  listMyPayslips(
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    return this.payroll.listMyPayslips(getAuthContext(req), viewAsStaffId);
  }

  @Get('me/p9a-years')
  listMyP9Years(
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    return this.p9.listMyP9Years(getAuthContext(req), viewAsStaffId);
  }

  @Get('me/p9a/:year/pdf')
  async downloadMyP9a(
    @Param('year') year: string,
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const result = await this.p9.renderMyP9aPdf(getAuthContext(req), parseYear(year), viewAsStaffId);
    reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${safeDownloadFilename(result.filename, 'kra-p9a.pdf')}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(result.buffer);
  }

  @Get('me/bank-change-requests')
  getMyBankChangeOverview(
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    return this.payroll.getMyBankChangeOverview(getAuthContext(req), viewAsStaffId);
  }

  @Post('me/bank-change-requests')
  submitMyBankChangeRequest(
    @Query('viewAsStaffId') viewAsStaffId: string | undefined,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    assertNotStaffPreviewMutation(ctx, viewAsStaffId);
    const input = parseOrThrow(CreateBankChangeRequestSchema, body);
    return { request: this.payroll.submitMyBankChangeRequest(ctx, input) };
  }

  @Get('bank-change-requests')
  listBankChangeRequests(
    @Query('status') status: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    return { requests: this.payroll.listBankChangeRequests(getAuthContext(req), status) };
  }

  @Post('bank-change-requests/:requestId/review')
  reviewBankChangeRequest(
    @Param('requestId') requestId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(ReviewBankChangeRequestSchema, body);
    return {
      request: this.payroll.reviewBankChangeRequest(
        getAuthContext(req),
        parseUuid(requestId, 'request'),
        input
      ),
    };
  }
}

/**
 * Public unauthenticated QR verification endpoint for payslips.
 * Protected by sliding-window IP rate limiter; never exposes salary or banking details.
 */
@Controller('v1')
export class PublicPayrollController {
  constructor(
    @Inject(TOKENS.PAYROLL) private readonly payroll: PayrollService,
    @Inject(TOKENS.PAYROLL_VERIFY_LIMITER) private readonly limiter: SlidingWindowRateLimiter
  ) {}

  @Get('public/verify-payslip/:verificationHash')
  verifyPayslip(
    @Param('verificationHash') verificationHash: string,
    @Req() req: FastifyRequest
  ) {
    const ip = req.ip || 'unknown';
    const decision = this.limiter.check(`verify-payslip:${ip}`);
    if (!decision.allowed) {
      throw new ApiError(
        429,
        'RATE_LIMIT_EXCEEDED',
        `Too many verification requests. Retry in ${decision.retryAfterSeconds}s.`
      );
    }
    return this.payroll.verifyPublicPayslip(verificationHash);
  }
}
