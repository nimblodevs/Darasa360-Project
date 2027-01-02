import {
  Body,
  Controller,
  Get,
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
import { z } from 'zod';
import { TOKENS } from '../../common/constants/tokens.ts';
import { JwtAuthGuard } from '../../common/guards/auth.guard.ts';
import { getAuthContext, type AuthFastifyRequest } from '../../common/utils/http.helpers.ts';
import { ApiError } from '../../core/errors.ts';
import {
  BalanceSheetQuerySchema,
  CloseFiscalPeriodSchema,
  CreateLedgerAccountSchema,
  CreateManualJournalSchema,
  ListJournalsQuerySchema,
  OpenFiscalPeriodSchema,
  ProfitAndLossQuerySchema,
  ReturnJournalSchema,
  ReverseJournalSchema,
  TrialBalanceQuerySchema,
  UpdateLedgerAccountSchema,
} from './ledger.schema.ts';
import type { LedgerService } from './ledger.service.ts';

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

@Controller('v1/ledger')
@UseGuards(JwtAuthGuard)
export class LedgerController {
  constructor(@Inject(TOKENS.LEDGER) private readonly ledger: LedgerService) {}

  @Get('accounts')
  listAccounts(
    @Query('includeInactive') includeInactive: string | undefined,
    @Req() req: AuthFastifyRequest
  ) {
    return this.ledger.listAccounts(getAuthContext(req), includeInactive === 'true');
  }

  @Post('accounts/seed-standard')
  seedStandard(@Req() req: AuthFastifyRequest) {
    return this.ledger.seedStandardCoaForContext(getAuthContext(req));
  }

  @Post('accounts')
  createAccount(@Body() body: unknown, @Req() req: AuthFastifyRequest) {
    const input = parseOrThrow(CreateLedgerAccountSchema, body);
    return this.ledger.createAccount(getAuthContext(req), input);
  }

  @Patch('accounts/:accountId')
  updateAccount(
    @Param('accountId') accountId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(UpdateLedgerAccountSchema, body);
    return this.ledger.updateAccount(getAuthContext(req), parseUuid(accountId, 'account'), input);
  }

  @Get('periods')
  listPeriods(@Req() req: AuthFastifyRequest) {
    return this.ledger.listFiscalPeriods(getAuthContext(req));
  }

  @Post('periods')
  openPeriod(@Body() body: unknown, @Req() req: AuthFastifyRequest) {
    const input = parseOrThrow(OpenFiscalPeriodSchema, body);
    return this.ledger.openFiscalPeriod(getAuthContext(req), input);
  }

  @Post('periods/:periodId/close')
  closePeriod(
    @Param('periodId') periodId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(CloseFiscalPeriodSchema, body ?? {});
    return this.ledger.closeFiscalPeriod(getAuthContext(req), parseUuid(periodId, 'period'), input.notes);
  }

  @Get('journals')
  listJournals(@Query() query: unknown, @Req() req: AuthFastifyRequest) {
    const parsed = parseOrThrow(ListJournalsQuerySchema, query ?? {});
    return this.ledger.listJournals(getAuthContext(req), parsed);
  }

  @Get('journals/:journalId')
  getJournal(@Param('journalId') journalId: string, @Req() req: AuthFastifyRequest) {
    return this.ledger.getJournal(getAuthContext(req), parseUuid(journalId, 'journal'));
  }

  @Post('journals')
  createManualJournal(@Body() body: unknown, @Req() req: AuthFastifyRequest) {
    const input = parseOrThrow(CreateManualJournalSchema, body);
    return this.ledger.createManualJournal(getAuthContext(req), input);
  }

  @Post('journals/:journalId/submit')
  submitJournal(@Param('journalId') journalId: string, @Req() req: AuthFastifyRequest) {
    return this.ledger.submitJournal(getAuthContext(req), parseUuid(journalId, 'journal'));
  }

  @Post('journals/:journalId/return')
  returnJournal(
    @Param('journalId') journalId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(ReturnJournalSchema, body);
    return this.ledger.returnJournal(getAuthContext(req), parseUuid(journalId, 'journal'), input.returnReason);
  }

  @Post('journals/:journalId/approve')
  approveJournal(@Param('journalId') journalId: string, @Req() req: AuthFastifyRequest) {
    return this.ledger.approveJournal(getAuthContext(req), parseUuid(journalId, 'journal'));
  }

  @Post('journals/:journalId/reverse')
  reverseJournal(
    @Param('journalId') journalId: string,
    @Body() body: unknown,
    @Req() req: AuthFastifyRequest
  ) {
    const input = parseOrThrow(ReverseJournalSchema, body);
    return this.ledger.reverseJournal(getAuthContext(req), parseUuid(journalId, 'journal'), input);
  }

  @Get('reports/trial-balance')
  getTrialBalance(@Query() query: unknown, @Req() req: AuthFastifyRequest) {
    const parsed = parseOrThrow(TrialBalanceQuerySchema, query ?? {});
    return this.ledger.getTrialBalance(getAuthContext(req), parsed);
  }

  @Get('reports/trial-balance.csv')
  exportTrialBalanceCsv(
    @Query() query: unknown,
    @Req() req: AuthFastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const parsed = parseOrThrow(TrialBalanceQuerySchema, query ?? {});
    const buf = this.ledger.exportTrialBalanceCsv(getAuthContext(req), parsed);
    const stamp = parsed.asOfDate ?? new Date().toISOString().slice(0, 10);
    const safeStamp = stamp.replace(/[^0-9-]/g, '') || 'export';
    reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="trial-balance-${safeStamp}.csv"`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(buf);
  }

  @Get('reports/profit-and-loss')
  getProfitAndLoss(@Query() query: unknown, @Req() req: AuthFastifyRequest) {
    const parsed = parseOrThrow(ProfitAndLossQuerySchema, query ?? {});
    return this.ledger.getProfitAndLoss(getAuthContext(req), parsed);
  }

  @Get('reports/balance-sheet')
  getBalanceSheet(@Query() query: unknown, @Req() req: AuthFastifyRequest) {
    const parsed = parseOrThrow(BalanceSheetQuerySchema, query ?? {});
    return this.ledger.getBalanceSheet(getAuthContext(req), parsed);
  }
}
