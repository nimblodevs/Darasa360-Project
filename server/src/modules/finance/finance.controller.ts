import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import {
  Body,
  Controller,
  Get,
  HttpCode,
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
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { TOKENS } from '../../common/constants/tokens.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../common/utils/http.helpers.ts';
import { ApiError } from '../../core/errors.ts';
import type { FinanceAdjustmentsService } from './adjustments.service.ts';
import type { FinanceChannelsService } from './channels.service.ts';
import type { FinanceExportService } from './export.service.ts';
import { resolveFinanceActor, resolveParentFinanceActor } from './finance.policy.ts';
import type { FinanceRepository } from './finance.repository.ts';
import {
  allocateSuspensePaymentSchema,
  bulkBursarySchema,
  bulkGenerateInvoicesSchema,
  cloneGradeTermSchema,
  copyFromGradeSchema,
  createAdjustmentSchema,
  createChannelSchema,
  createFeeStructureSchema,
  createStandingOrderSchema,
  createVoteheadSchema,
  financeReportsQuerySchema,
  gradeWorkspaceQuerySchema,
  listAdjustmentsQuerySchema,
  listFeeStructuresQuerySchema,
  listFinanceAuditLogsQuerySchema,
  listInvoicesQuerySchema,
  listPaymentsQuerySchema,
  optionalVoteheadSubscriptionSchema,
  parentChildFeeStructureQuerySchema,
  publishByGradeSchema,
  recordManualPaymentSchema,
  rejectAdjustmentSchema,
  reversePaymentSchema,
  saveByGradeFeeStructuresSchema,
  sendRemindersSchema,
  stkPushRequestSchema,
  updateFinanceSettingsSchema,
  updateVoteheadSchema,
} from './finance.validation.ts';
import type { FinanceInvoicingService } from './invoicing.service.ts';
import type { FinancePdfService } from './pdf/finance-pdf.service.ts';
import type { FinanceReconciliationService } from './reconciliation.service.ts';
import type { FinanceReportingService } from './reporting.service.ts';
import type { FinanceReminderWorker } from './workers/finance-reminder.worker.ts';

const uuidParamSchema = z.string().uuid('Valid UUID identifier required.');

function parseUuidParam(value: string, label: string): string {
  const parsed = uuidParamSchema.safeParse(value);
  if (!parsed.success) {
    throw new ApiError(400, 'INVALID_ID', `Invalid ${label} identifier.`);
  }
  return parsed.data;
}

const webhookCallbackSchema = z.object({
  schoolId: z.string().uuid(),
  channelId: z.string().uuid(),
  providerTxRef: z.string().trim().min(2).max(100),
  amount: z.number().finite().positive(),
  accountRefEntered: z.string().trim().min(1).max(100),
  payerName: z.string().max(150).nullable().optional(),
  payerPhone: z.string().max(30).nullable().optional(),
  checkoutRequestId: z.string().max(120).nullable().optional(),
  paidAt: z.string().datetime().optional(),
  rawPayload: z.record(z.string(), z.unknown()).optional(),
});

function assertWebhookSecret(req: { headers?: Record<string, string | string[] | undefined> }): void {
  const configured = process.env.MPESA_WEBHOOK_SECRET?.trim();
  if (!configured) {
    throw new ApiError(
      503,
      'MPESA_NOT_ENABLED',
      'M-Pesa webhook ingestion is deferred until live Safaricom Daraja credentials and MPESA_WEBHOOK_SECRET are configured.'
    );
  }
  const rawHeader = req.headers?.['x-mpesa-webhook-secret'];
  const provided = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (!provided) {
    throw new ApiError(401, 'WEBHOOK_SECRET_REQUIRED', 'Missing webhook authentication header.');
  }
  const expectedBuf = Buffer.from(configured, 'utf8');
  const providedBuf = Buffer.from(provided.trim(), 'utf8');
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    throw new ApiError(401, 'WEBHOOK_SECRET_INVALID', 'Invalid webhook authentication header.');
  }
}

@Controller('v1')
@UseGuards(JwtAuthGuard)
export class FinanceController {
  constructor(
    @Inject(TOKENS.FINANCE_REPOSITORY) private readonly repo: FinanceRepository,
    @Inject(TOKENS.FINANCE_CHANNELS) private readonly channels: FinanceChannelsService,
    @Inject(TOKENS.FINANCE_INVOICING) private readonly invoicing: FinanceInvoicingService,
    @Inject(TOKENS.FINANCE_RECONCILIATION)
    private readonly reconciliation: FinanceReconciliationService,
    @Inject(TOKENS.FINANCE_ADJUSTMENTS) private readonly adjustments: FinanceAdjustmentsService,
    @Inject(TOKENS.FINANCE_PDF) private readonly pdf: FinancePdfService,
    @Inject(TOKENS.FINANCE_REPORTING) private readonly reporting: FinanceReportingService,
    @Inject(TOKENS.FINANCE_EXPORTS) private readonly exportsService: FinanceExportService,
    @Inject(TOKENS.FINANCE_REMINDERS) private readonly reminders: FinanceReminderWorker
  ) {}

  // ---- Phase 1: Voteheads, Fee Structures, Settings & Bulk Invoicing ----
  @Post('finance/voteheads')
  @HttpCode(201)
  createVotehead(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = createVoteheadSchema.parse(rawBody);
    return { votehead: this.invoicing.createVotehead(ctx, body) };
  }

  @Get('finance/voteheads')
  listVoteheads(@Query('includeInactive') includeInactive: string | undefined, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return { voteheads: this.invoicing.listVoteheads(ctx, includeInactive === 'true') };
  }

  @Patch('finance/voteheads/:id')
  updateVotehead(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = updateVoteheadSchema.parse(rawBody);
    return { votehead: this.invoicing.updateVotehead(ctx, parseUuidParam(id, 'votehead'), body) };
  }

  @Post('finance/fee-structures')
  @HttpCode(201)
  createFeeStructure(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = createFeeStructureSchema.parse(rawBody);
    return { feeStructure: this.invoicing.createFeeStructure(ctx, body) };
  }

  @Get('finance/fee-structures')
  listFeeStructures(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = listFeeStructuresQuerySchema.parse(rawQuery ?? {});
    return { feeStructures: this.invoicing.listFeeStructures(ctx, query) };
  }

  // Static per-grade builder routes MUST stay declared before dynamic finance/fee-structures/:id routes
  @Get('finance/fee-structures/grade-workspace')
  getGradeWorkspace(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = gradeWorkspaceQuerySchema.parse(rawQuery ?? {});
    return this.invoicing.getGradeWorkspace(ctx, query);
  }

  @Put('finance/fee-structures/by-grade')
  @HttpCode(200)
  saveByGradeFeeStructures(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = saveByGradeFeeStructuresSchema.parse(rawBody);
    return this.invoicing.saveByGradeFeeStructures(ctx, body);
  }

  @Post('finance/fee-structures/copy-from-grade')
  @HttpCode(200)
  copyFromGrade(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = copyFromGradeSchema.parse(rawBody);
    return this.invoicing.copyFeeStructuresFromGrade(ctx, body);
  }

  @Post('finance/fee-structures/clone-grade-term')
  @HttpCode(200)
  cloneGradeTerm(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = cloneGradeTermSchema.parse(rawBody);
    return this.invoicing.cloneGradeFromPreviousTerm(ctx, body);
  }

  @Post('finance/fee-structures/by-grade/publish')
  @HttpCode(200)
  publishByGradeFeeStructures(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = publishByGradeSchema.parse(rawBody);
    return this.invoicing.publishByGradeFeeStructures(ctx, body);
  }

  @Post('finance/fee-structures/:id/publish')
  @HttpCode(200)
  publishFeeStructure(@Param('id') id: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return { feeStructure: this.invoicing.publishFeeStructure(ctx, parseUuidParam(id, 'fee structure')) };
  }

  @Post('finance/optional-voteheads')
  @HttpCode(200)
  setOptionalVotehead(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = optionalVoteheadSubscriptionSchema.parse(rawBody);
    return { subscription: this.invoicing.setOptionalVoteheadSubscription(ctx, body) };
  }

  @Get('finance/settings')
  getSettings(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    return { settings: this.repo.getSettings(actor.schoolId, actor.organizationId) };
  }

  @Patch('finance/settings')
  updateSettings(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const actor = resolveFinanceActor(ctx, ['school_admin']);
    const patch = updateFinanceSettingsSchema.parse(rawBody);
    const current = this.repo.getSettings(actor.schoolId, actor.organizationId);
    const updated = this.repo.upsertSettings({
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    });
    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'finance_settings_updated',
      entityType: 'school_finance_settings',
      entityId: actor.schoolId,
      metadataJson: patch,
    });
    return { settings: updated };
  }

  @Post('finance/invoices/bulk-generate')
  @HttpCode(201)
  bulkGenerateInvoices(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = bulkGenerateInvoicesSchema.parse(rawBody);
    return this.invoicing.bulkGenerateInvoices(ctx, body);
  }

  @Get('finance/invoices')
  listInvoices(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = listInvoicesQuerySchema.parse(rawQuery ?? {});
    return this.invoicing.listInvoices(ctx, query);
  }

  @Get('finance/invoices/:id')
  getInvoice(@Param('id') id: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return { invoice: this.invoicing.getInvoiceById(ctx, parseUuidParam(id, 'invoice')) };
  }

  // ---- Parent & Student Read-Only Summaries ----
  @Get('parent/children')
  listParentChildren(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const db = this.repo.getDb();
    const actor = resolveParentFinanceActor(ctx, db);
    const guardianIds = db.tables.guardians
      .filter(
        (g) =>
          g.schoolId === actor.schoolId &&
          g.organizationId === actor.organizationId &&
          g.deletedAt === null &&
          g.userId === actor.userId
      )
      .map((g) => g.id);

    const linkedStudentIds = Array.from(
      new Set(
        db.tables.studentGuardians
          .filter(
            (sg) =>
              sg.schoolId === actor.schoolId &&
              sg.organizationId === actor.organizationId &&
              sg.deletedAt === null &&
              guardianIds.includes(sg.guardianId)
          )
          .map((sg) => sg.studentId)
      )
    );

    const children = linkedStudentIds
      .map((id) =>
        db.tables.students.find(
          (s) => s.id === id && s.schoolId === actor.schoolId && s.deletedAt === null
        )
      )
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map((s) => ({
        id: s.id,
        fullName: [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' '),
        admissionNumber: s.admissionNumber,
        gradeLevel: s.gradeLevel,
        stream: s.stream,
        campusId: s.campusId,
        boardingPreference: s.boardingPreference,
      }));

    return { children };
  }

  @Get('parent/children/:studentId/finance/summary')
  getParentChildSummary(@Param('studentId') studentId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.invoicing.getParentChildFinanceSummary(ctx, parseUuidParam(studentId, 'student'));
  }

  @Get('parent/children/:studentId/fee-structure')
  getParentChildFeeStructure(
    @Param('studentId') studentId: string,
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const query = parentChildFeeStructureQuerySchema.parse(rawQuery ?? {});
    return this.invoicing.getParentChildPublishedFeeStructure(
      ctx,
      parseUuidParam(studentId, 'student'),
      query.academicTermId
    );
  }

  @Get('student/finance/summary')
  getStudentSummary(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.invoicing.getStudentFinanceSummary(ctx);
  }

  @Get('student/fee-structure')
  getStudentFeeStructure(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = parentChildFeeStructureQuerySchema.parse(rawQuery ?? {});
    return this.invoicing.getStudentPublishedFeeStructure(ctx, query.academicTermId);
  }

  // ---- Phase 2: Payment Channels, Manual Payments, Suspense & Deferred M-Pesa ----
  @Post('finance/channels')
  @HttpCode(201)
  createChannel(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = createChannelSchema.parse(rawBody);
    return { channel: this.channels.createChannel(ctx, body) };
  }

  @Get('finance/channels')
  listChannels(@Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return { channels: this.channels.listChannels(ctx) };
  }

  // Static payment routes MUST stay declared before dynamic finance/payments/:id routes
  @Post('finance/payments/manual')
  @HttpCode(201)
  recordManualPayment(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = recordManualPaymentSchema.parse(rawBody);
    return this.reconciliation.recordManualPayment(ctx, body);
  }

  @Get('finance/payments/unallocated')
  listUnallocatedPayments(@Query('campusId') campusId: string | undefined, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const parsedCampus = campusId ? parseUuidParam(campusId, 'campus') : undefined;
    return { payments: this.reconciliation.listUnallocatedPayments(ctx, parsedCampus) };
  }

  @Get('finance/payments')
  listPayments(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = listPaymentsQuerySchema.parse(rawQuery ?? {});
    return this.reconciliation.listPayments(ctx, query);
  }

  @Post('finance/payments/:id/allocate')
  @HttpCode(200)
  allocateSuspensePayment(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = allocateSuspensePaymentSchema.parse(rawBody);
    return this.reconciliation.allocateSuspensePayment(ctx, parseUuidParam(id, 'payment'), body);
  }

  @Post('finance/payments/:id/reverse')
  @HttpCode(200)
  reversePayment(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = reversePaymentSchema.parse(rawBody);
    return this.adjustments.reversePayment(ctx, parseUuidParam(id, 'payment'), body.reason);
  }

  @Get('finance/payments/:id/receipt.pdf')
  downloadReceiptPdf(
    @Param('id') id: string,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    const { buffer, filename, verificationHash } = this.pdf.generateReceiptPdf(
      ctx,
      parseUuidParam(id, 'payment')
    );
    reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Receipt-Signature', verificationHash)
      .header('X-Content-Type-Options', 'nosniff')
      .send(buffer);
  }

  @Get('finance/students/:studentId/statement.pdf')
  downloadStatementPdf(
    @Param('studentId') studentId: string,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    const { buffer, filename } = this.pdf.generateStatementPdf(
      ctx,
      parseUuidParam(studentId, 'student')
    );
    reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(buffer);
  }

  @Post('parent/children/:studentId/payments/stk-push')
  async initiateStkPush(
    @Param('studentId') studentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = stkPushRequestSchema.parse(rawBody);
    return this.reconciliation.initiateParentStkPush(ctx, parseUuidParam(studentId, 'student'), body);
  }

  @Post('parent/children/:studentId/standing-orders')
  @HttpCode(201)
  async createStandingOrder(
    @Param('studentId') studentId: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = createStandingOrderSchema.parse(rawBody);
    return {
      standingOrder: await this.reconciliation.createParentStandingOrder(
        ctx,
        parseUuidParam(studentId, 'student'),
        body
      ),
    };
  }

  @Get('parent/children/:studentId/standing-orders')
  listStandingOrders(@Param('studentId') studentId: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return {
      standingOrders: this.reconciliation.listParentStandingOrders(
        ctx,
        parseUuidParam(studentId, 'student')
      ),
    };
  }

  // ---- Phase 3: Bulk Bursaries & Maker-Checker Adjustments ----
  @Post('finance/bursaries/bulk')
  @HttpCode(201)
  postBulkBursary(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = bulkBursarySchema.parse(rawBody);
    return this.adjustments.postBulkBursary(ctx, body);
  }

  @Post('finance/adjustments')
  @HttpCode(201)
  requestAdjustment(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = createAdjustmentSchema.parse(rawBody);
    return { adjustment: this.adjustments.requestAdjustment(ctx, body) };
  }

  @Get('finance/adjustments')
  listAdjustments(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = listAdjustmentsQuerySchema.parse(rawQuery ?? {});
    return this.adjustments.listAdjustments(ctx, query);
  }

  @Post('finance/adjustments/:id/approve')
  @HttpCode(200)
  approveAdjustment(@Param('id') id: string, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    return this.adjustments.approveAdjustment(ctx, parseUuidParam(id, 'adjustment'));
  }

  @Post('finance/adjustments/:id/reject')
  @HttpCode(200)
  rejectAdjustment(
    @Param('id') id: string,
    @Body() rawBody: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const ctx = getAuthContext(req);
    const body = rejectAdjustmentSchema.parse(rawBody);
    return {
      adjustment: this.adjustments.rejectAdjustment(
        ctx,
        parseUuidParam(id, 'adjustment'),
        body.rejectionReason
      ),
    };
  }

  // ---- Phase 4: Reporting, Reminders, Streaming CSV Exports & Audit Logs ----
  @Get('finance/reports/overview')
  getOverview(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = financeReportsQuerySchema.parse(rawQuery ?? {});
    return this.reporting.getOverview(ctx, query);
  }

  @Get('finance/reports/votehead-collections')
  getVoteheadCollections(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = financeReportsQuerySchema.parse(rawQuery ?? {});
    return this.reporting.getVoteheadCollections(ctx, query);
  }

  @Get('finance/reports/arrears')
  getArrearsReport(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = financeReportsQuerySchema.parse(rawQuery ?? {});
    return this.reporting.getArrearsReport(ctx, query);
  }

  @Get('finance/reports/eod')
  getEndOfDaySummary(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = financeReportsQuerySchema.parse(rawQuery ?? {});
    return this.reporting.getEndOfDaySummary(ctx, query.date, query.campusId);
  }

  @Post('finance/reminders/send')
  @HttpCode(200)
  sendReminders(@Body() rawBody: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const body = sendRemindersSchema.parse(rawBody ?? {});
    return this.reminders.sendFeeReminders(ctx, body);
  }

  @Get('finance/exports/ledger.csv')
  exportLedgerCsv(
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    const query = financeReportsQuerySchema.parse(rawQuery ?? {});
    const generator = this.exportsService.generateLedgerCsvChunks(ctx, {
      campusId: query.campusId,
      academicTermId: query.academicTermId,
    });
    // Prime generator before setting headers so RBAC/validation errors return clean JSON status codes
    const first = generator.next();
    async function* streamChunks() {
      if (!first.done) yield first.value;
      for (const chunk of generator) yield chunk;
    }
    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="finance-ledger.csv"')
      .header('X-Content-Type-Options', 'nosniff')
      .send(Readable.from(streamChunks()));
  }

  @Get('finance/exports/arrears.csv')
  exportArrearsCsv(
    @Query() rawQuery: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const ctx = getAuthContext(req);
    const query = financeReportsQuerySchema.parse(rawQuery ?? {});
    const generator = this.exportsService.generateArrearsCsvChunks(ctx, {
      campusId: query.campusId,
      minBalance: query.minBalance,
    });
    const first = generator.next();
    async function* streamChunks() {
      if (!first.done) yield first.value;
      for (const chunk of generator) yield chunk;
    }
    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="finance-arrears.csv"')
      .header('X-Content-Type-Options', 'nosniff')
      .send(Readable.from(streamChunks()));
  }

  @Get('finance/audit-logs')
  listAuditLogs(@Query() rawQuery: unknown, @Req() req: AuthFastifyRequest) {
    const ctx = getAuthContext(req);
    const query = listFinanceAuditLogsQuerySchema.parse(rawQuery ?? {});
    return this.reporting.listAuditLogs(ctx, query);
  }
}

@Controller('v1')
export class FinancePublicController {
  constructor(
    @Inject(TOKENS.FINANCE_PDF) private readonly pdf: FinancePdfService,
    @Inject(TOKENS.FINANCE_RECONCILIATION)
    private readonly reconciliation: FinanceReconciliationService
  ) {}

  @Get('verify/receipt/:receiptNumber')
  verifyReceipt(
    @Param('receiptNumber') receiptNumber: string,
    @Query('sig') sig: string | undefined
  ) {
    if (!sig || !sig.trim()) {
      throw new ApiError(400, 'SIGNATURE_REQUIRED', 'Query parameter "sig" is required.');
    }
    return this.pdf.verifyReceiptSignature(receiptNumber.trim(), sig.trim());
  }

  // Secret-gated webhook stubs: return 503 MPESA_NOT_ENABLED when MPESA_WEBHOOK_SECRET is unset
  @Post('webhooks/mpesa/stk-callback')
  @HttpCode(200)
  handleStkCallback(
    @Body() rawBody: unknown,
    @Req() req: { headers?: Record<string, string | string[] | undefined> }
  ) {
    assertWebhookSecret(req);
    const body = webhookCallbackSchema.parse(rawBody);
    return this.reconciliation.ingestIncomingCallback({
      provider: 'mpesa_stk',
      schoolId: body.schoolId,
      channelId: body.channelId,
      providerTxRef: body.providerTxRef,
      amount: body.amount,
      accountRefEntered: body.accountRefEntered,
      payerName: body.payerName,
      payerPhone: body.payerPhone,
      checkoutRequestId: body.checkoutRequestId,
      paidAt: body.paidAt,
      rawPayload: body.rawPayload ?? (rawBody as Record<string, unknown>),
    });
  }

  @Post('webhooks/mpesa/c2b-confirmation')
  @HttpCode(200)
  handleC2bConfirmation(
    @Body() rawBody: unknown,
    @Req() req: { headers?: Record<string, string | string[] | undefined> }
  ) {
    assertWebhookSecret(req);
    const body = webhookCallbackSchema.parse(rawBody);
    return this.reconciliation.ingestIncomingCallback({
      provider: 'mpesa_c2b',
      schoolId: body.schoolId,
      channelId: body.channelId,
      providerTxRef: body.providerTxRef,
      amount: body.amount,
      accountRefEntered: body.accountRefEntered,
      payerName: body.payerName,
      payerPhone: body.payerPhone,
      paidAt: body.paidAt,
      rawPayload: body.rawPayload ?? (rawBody as Record<string, unknown>),
    });
  }
}
