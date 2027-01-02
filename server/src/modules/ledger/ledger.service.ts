import type { AuthzContext } from '../../common/types/authz-context.ts';
import { buildCsvBuffer, type ExportColumnDef } from '../../common/utils/export.helpers.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../events/domain-event-bus.ts';
import type { AuditService } from '../audit/index.ts';
import type { LedgerRepository } from './ledger.repository.ts';
import {
  defaultNormalBalance,
  type BalanceSheetReport,
  type FinancialStatementLine,
  type FiscalPeriodRecord,
  type JournalEntryWithLines,
  type JournalLineRecord,
  type JournalSourceType,
  type JournalStatus,
  type LedgerAccountRecord,
  type LedgerAccountType,
  type PostSystemJournalInput,
  type ProfitAndLossReport,
  type TrialBalanceReport,
  type TrialBalanceRow,
} from './ledger.types.ts';

function parseDateParts(isoDate: string): { year: number; month: number } {
  const [y, m] = isoDate.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) {
    throw new ApiError(400, 'INVALID_ENTRY_DATE', `Invalid ISO date "${isoDate}".`);
  }
  return { year: y, month: m };
}

function requireSchoolContext(ctx: AuthzContext): { organizationId: string; schoolId: string } {
  if (!ctx.organizationId || !ctx.schoolId) {
    throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
  }
  return { organizationId: ctx.organizationId, schoolId: ctx.schoolId };
}

function hasAnyPermission(ctx: AuthzContext, keys: string[]): boolean {
  if (ctx.isPlatformAdmin) return true;
  return keys.some((k) => ctx.permissions.includes(k));
}

function assertRead(ctx: AuthzContext): void {
  if (!hasAnyPermission(ctx, ['ledger.read', 'ledger.manage', 'ledger.approve'])) {
    throw new ApiError(403, 'LEDGER_FORBIDDEN', 'You do not have permission to view General Ledger records.');
  }
}

function assertManage(ctx: AuthzContext): void {
  if (!hasAnyPermission(ctx, ['ledger.manage', 'ledger.approve'])) {
    throw new ApiError(403, 'LEDGER_FORBIDDEN', 'You do not have permission to modify General Ledger records.');
  }
}

function assertApprove(ctx: AuthzContext): void {
  if (!hasAnyPermission(ctx, ['ledger.approve'])) {
    throw new ApiError(403, 'LEDGER_APPROVE_FORBIDDEN', 'Only a School or Organization Admin can approve, reverse, or close ledger periods.');
  }
}

function centsToKesString(cents: number): string {
  return (cents / 100).toFixed(2);
}

export class LedgerService {
  constructor(
    private readonly repo: LedgerRepository,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  // ---- Chart of Accounts ----
  public ensureStandardCoa(organizationId: string, schoolId: string): LedgerAccountRecord[] {
    this.repo.seedStandardCoaIfMissing(organizationId, schoolId);
    return this.repo.listAccounts(schoolId, true);
  }

  public seedStandardCoaForContext(ctx: AuthzContext): { addedCount: number; accounts: LedgerAccountRecord[] } {
    assertManage(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const added = this.repo.seedStandardCoaIfMissing(organizationId, schoolId);
    if (added.length > 0) {
      this.audit.record({
        organizationId,
        schoolId,
        campusId: ctx.campusId,
        actorUserId: ctx.userId,
        action: 'ledger.coa.seeded',
        entityType: 'ledger_account',
        entityId: null,
        metadata: { addedCount: added.length },
        requestId: ctx.requestId,
      });
    }
    return { addedCount: added.length, accounts: this.repo.listAccounts(schoolId, true) };
  }

  public listAccounts(ctx: AuthzContext, includeInactive = false): LedgerAccountRecord[] {
    assertRead(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    if (this.repo.listAccounts(schoolId, true).length === 0) {
      this.repo.seedStandardCoaIfMissing(organizationId, schoolId);
    }
    return this.repo.listAccounts(schoolId, includeInactive);
  }

  public createAccount(
    ctx: AuthzContext,
    input: {
      code: string;
      name: string;
      accountType: LedgerAccountType;
      normalBalance?: 'DEBIT' | 'CREDIT';
      parentAccountId?: string | null;
      description?: string | null;
    }
  ): LedgerAccountRecord {
    assertManage(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const now = new Date().toISOString();
    const record = this.repo.insertAccount({
      id: generateUuid(),
      organizationId,
      schoolId,
      code: input.code.trim().toUpperCase(),
      name: input.name.trim(),
      accountType: input.accountType,
      normalBalance: input.normalBalance ?? defaultNormalBalance(input.accountType),
      parentAccountId: input.parentAccountId ?? null,
      description: input.description ?? null,
      isSystem: false,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    this.audit.record({
      organizationId,
      schoolId,
      campusId: ctx.campusId,
      actorUserId: ctx.userId,
      action: 'ledger.account.created',
      entityType: 'ledger_account',
      entityId: record.id,
      metadata: { code: record.code, name: record.name, accountType: record.accountType },
      requestId: ctx.requestId,
    });
    return record;
  }

  public updateAccount(
    ctx: AuthzContext,
    accountId: string,
    patch: { name?: string; description?: string | null; isActive?: boolean }
  ): LedgerAccountRecord {
    assertManage(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const existing = this.repo.findAccountById(schoolId, accountId);
    if (!existing) throw new ApiError(404, 'ACCOUNT_NOT_FOUND', 'Ledger account not found.');
    if (existing.isSystem && patch.isActive === false) {
      throw new ApiError(409, 'SYSTEM_ACCOUNT_LOCKED', 'System control accounts cannot be deactivated.');
    }
    const updated = this.repo.updateAccount(schoolId, accountId, patch)!;
    this.audit.record({
      organizationId,
      schoolId,
      campusId: ctx.campusId,
      actorUserId: ctx.userId,
      action: 'ledger.account.updated',
      entityType: 'ledger_account',
      entityId: updated.id,
      metadata: { code: updated.code, ...patch },
      requestId: ctx.requestId,
    });
    return updated;
  }

  // ---- Fiscal Periods ----
  public listFiscalPeriods(ctx: AuthzContext): FiscalPeriodRecord[] {
    assertRead(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    return this.repo.listFiscalPeriods(schoolId);
  }

  public openFiscalPeriod(
    ctx: AuthzContext,
    input: { periodYear: number; periodMonth: number; notes?: string }
  ): FiscalPeriodRecord {
    assertManage(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const existing = this.repo.findFiscalPeriod(schoolId, input.periodYear, input.periodMonth);
    if (existing && existing.status === 'CLOSED') {
      assertApprove(ctx);
      const reopened = this.repo.updateFiscalPeriod(schoolId, existing.id, {
        status: 'OPEN',
        reopenedBy: ctx.userId,
        reopenedAt: new Date().toISOString(),
        notes: input.notes ?? existing.notes,
      })!;
      this.audit.record({
        organizationId,
        schoolId,
        campusId: ctx.campusId,
        actorUserId: ctx.userId,
        action: 'ledger.period.reopened',
        entityType: 'fiscal_period',
        entityId: reopened.id,
        metadata: { label: reopened.label },
        requestId: ctx.requestId,
      });
      return reopened;
    }
    return this.repo.ensureOpenPeriod(organizationId, schoolId, input.periodYear, input.periodMonth);
  }

  public closeFiscalPeriod(ctx: AuthzContext, periodId: string, notes?: string): FiscalPeriodRecord {
    assertApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const period = this.repo.findFiscalPeriodById(schoolId, periodId);
    if (!period) throw new ApiError(404, 'FISCAL_PERIOD_NOT_FOUND', 'Fiscal period not found.');
    if (period.status === 'CLOSED') {
      throw new ApiError(409, 'FISCAL_PERIOD_ALREADY_CLOSED', `Period ${period.label} is already closed.`);
    }
    const pendingDrafts = this.repo.store.journalEntries.filter(
      (j) =>
        j.schoolId === schoolId &&
        j.periodYear === period.periodYear &&
        j.periodMonth === period.periodMonth &&
        (j.status === 'DRAFT' || j.status === 'SUBMITTED' || j.status === 'RETURNED')
    );
    if (pendingDrafts.length > 0) {
      throw new ApiError(
        409,
        'UNPOSTED_JOURNALS_EXIST',
        `Cannot close ${period.label} while ${pendingDrafts.length} unposted journal(s) remain.`
      );
    }
    const updated = this.repo.updateFiscalPeriod(schoolId, periodId, {
      status: 'CLOSED',
      closedBy: ctx.userId,
      closedAt: new Date().toISOString(),
      notes: notes ?? period.notes,
    })!;
    this.audit.record({
      organizationId,
      schoolId,
      campusId: ctx.campusId,
      actorUserId: ctx.userId,
      action: 'ledger.period.closed',
      entityType: 'fiscal_period',
      entityId: updated.id,
      metadata: { label: updated.label },
      requestId: ctx.requestId,
    });
    this.events.emit({
      name: 'ledger.period_closed',
      occurredAt: new Date().toISOString(),
      requestId: ctx.requestId,
      actorUserId: ctx.userId,
      organizationId,
      schoolId,
      campusId: null,
      payload: { periodId: updated.id, label: updated.label },
    });
    return updated;
  }

  // ---- Synchronous Atomic Balanced Journal Engine ----
  private resolveAndValidateLines(
    organizationId: string,
    schoolId: string,
    journalEntryId: string,
    defaultCampusId: string | null,
    rawLines: Array<{
      accountCode: string;
      debitCents: number;
      creditCents: number;
      description?: string | null;
      campusId?: string | null;
    }>
  ): { lines: JournalLineRecord[]; totalDebitCents: number; totalCreditCents: number } {
    this.repo.seedStandardCoaIfMissing(organizationId, schoolId);
    if (rawLines.length < 2) {
      throw new ApiError(400, 'JOURNAL_LINES_REQUIRED', 'At least two journal lines are required.');
    }
    let totalDebitCents = 0;
    let totalCreditCents = 0;
    const lines: JournalLineRecord[] = [];

    for (let i = 0; i < rawLines.length; i += 1) {
      const raw = rawLines[i];
      const debit = Math.round(raw.debitCents);
      const credit = Math.round(raw.creditCents);
      if (debit < 0 || credit < 0 || (debit > 0 && credit > 0) || (debit === 0 && credit === 0)) {
        throw new ApiError(
          400,
          'INVALID_JOURNAL_LINE',
          `Line ${i + 1} must contain either a positive debit or a positive credit amount.`
        );
      }
      const account = this.repo.findAccountByCode(schoolId, raw.accountCode);
      if (!account || !account.isActive) {
        throw new ApiError(
          400,
          'LEDGER_ACCOUNT_NOT_FOUND',
          `Active ledger account "${raw.accountCode}" was not found.`
        );
      }
      totalDebitCents += debit;
      totalCreditCents += credit;
      lines.push({
        id: generateUuid(),
        organizationId,
        schoolId,
        journalEntryId,
        accountId: account.id,
        accountCode: account.code,
        accountName: account.name,
        campusId: raw.campusId ?? defaultCampusId,
        debitCents: debit,
        creditCents: credit,
        description: raw.description ?? null,
        lineOrder: i + 1,
      });
    }

    if (totalDebitCents <= 0 || totalDebitCents !== totalCreditCents) {
      throw new ApiError(
        400,
        'JOURNAL_UNBALANCED',
        `Journal entry does not balance: DR ${centsToKesString(totalDebitCents)} vs CR ${centsToKesString(totalCreditCents)}.`
      );
    }

    return { lines, totalDebitCents, totalCreditCents };
  }

  /**
   * Posts a balanced, idempotent system journal synchronously inside the caller's transaction.
   * Never silently drops errors via microtask events.
   */
  public postSystemJournal(input: PostSystemJournalInput): JournalEntryWithLines {
    const existing = this.repo.findJournalByIdempotencyKey(input.schoolId, input.idempotencyKey);
    if (existing) {
      return this.repo.hydrateJournal(input.schoolId, existing);
    }
    const { year, month } = parseDateParts(input.entryDate);
    this.repo.ensureOpenPeriod(input.organizationId, input.schoolId, year, month);

    const entryId = generateUuid();
    const { lines, totalDebitCents, totalCreditCents } = this.resolveAndValidateLines(
      input.organizationId,
      input.schoolId,
      entryId,
      input.campusId ?? null,
      input.lines
    );

    const now = new Date().toISOString();
    const created = this.repo.insertJournal(
      {
        id: entryId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: input.campusId ?? null,
        journalNumber: this.repo.nextJournalNumber(input.schoolId, year),
        entryDate: input.entryDate,
        periodYear: year,
        periodMonth: month,
        sourceType: input.sourceType,
        sourceId: input.sourceId,
        idempotencyKey: input.idempotencyKey,
        reference: input.reference ?? null,
        description: input.description,
        status: 'POSTED',
        totalDebitCents,
        totalCreditCents,
        createdBy: input.actorUserId,
        submittedBy: input.actorUserId,
        submittedAt: now,
        returnedBy: null,
        returnedAt: null,
        returnReason: null,
        postedBy: input.actorUserId,
        postedAt: now,
        reversedBy: null,
        reversedAt: null,
        reversalOfJournalId: null,
        createdAt: now,
        updatedAt: now,
      },
      lines
    );
    return created;
  }

  // ---- Manual Journals with Maker-Checker ----
  public createManualJournal(
    ctx: AuthzContext,
    input: {
      entryDate: string;
      campusId?: string | null;
      sourceType?: 'MANUAL' | 'OPENING_BALANCE';
      reference?: string | null;
      description: string;
      lines: Array<{
        accountCode: string;
        debitCents: number;
        creditCents: number;
        campusId?: string | null;
        description?: string | null;
      }>;
    }
  ): JournalEntryWithLines {
    assertManage(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const { year, month } = parseDateParts(input.entryDate);
    this.repo.ensureOpenPeriod(organizationId, schoolId, year, month);

    const entryId = generateUuid();
    const { lines, totalDebitCents, totalCreditCents } = this.resolveAndValidateLines(
      organizationId,
      schoolId,
      entryId,
      input.campusId ?? null,
      input.lines
    );
    const now = new Date().toISOString();
    const created = this.repo.insertJournal(
      {
        id: entryId,
        organizationId,
        schoolId,
        campusId: input.campusId ?? null,
        journalNumber: this.repo.nextJournalNumber(schoolId, year),
        entryDate: input.entryDate,
        periodYear: year,
        periodMonth: month,
        sourceType: input.sourceType ?? 'MANUAL',
        sourceId: null,
        idempotencyKey: null,
        reference: input.reference ?? null,
        description: input.description,
        status: 'DRAFT',
        totalDebitCents,
        totalCreditCents,
        createdBy: ctx.userId,
        submittedBy: null,
        submittedAt: null,
        returnedBy: null,
        returnedAt: null,
        returnReason: null,
        postedBy: null,
        postedAt: null,
        reversedBy: null,
        reversedAt: null,
        reversalOfJournalId: null,
        createdAt: now,
        updatedAt: now,
      },
      lines
    );
    this.audit.record({
      organizationId,
      schoolId,
      campusId: created.campusId,
      actorUserId: ctx.userId,
      action: 'ledger.journal.created',
      entityType: 'journal_entry',
      entityId: created.id,
      metadata: { journalNumber: created.journalNumber, totalDebitCents, sourceType: created.sourceType },
      requestId: ctx.requestId,
    });
    return created;
  }

  public submitJournal(ctx: AuthzContext, journalId: string): JournalEntryWithLines {
    assertManage(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const journal = this.repo.findJournalById(schoolId, journalId);
    if (!journal) throw new ApiError(404, 'JOURNAL_NOT_FOUND', 'Journal entry not found.');
    if (journal.status !== 'DRAFT' && journal.status !== 'RETURNED') {
      throw new ApiError(409, 'INVALID_JOURNAL_TRANSITION', `Cannot submit journal from "${journal.status}" status.`);
    }
    const updated = this.repo.updateJournal(schoolId, journalId, {
      status: 'SUBMITTED',
      submittedBy: ctx.userId,
      submittedAt: new Date().toISOString(),
      returnReason: null,
    })!;
    this.audit.record({
      organizationId,
      schoolId,
      campusId: updated.campusId,
      actorUserId: ctx.userId,
      action: 'ledger.journal.submitted',
      entityType: 'journal_entry',
      entityId: updated.id,
      metadata: { journalNumber: updated.journalNumber },
      requestId: ctx.requestId,
    });
    return this.repo.hydrateJournal(schoolId, updated);
  }

  public returnJournal(ctx: AuthzContext, journalId: string, returnReason: string): JournalEntryWithLines {
    assertApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const journal = this.repo.findJournalById(schoolId, journalId);
    if (!journal) throw new ApiError(404, 'JOURNAL_NOT_FOUND', 'Journal entry not found.');
    if (journal.status !== 'SUBMITTED') {
      throw new ApiError(409, 'INVALID_JOURNAL_TRANSITION', `Only SUBMITTED journals can be returned (current: "${journal.status}").`);
    }
    const updated = this.repo.updateJournal(schoolId, journalId, {
      status: 'RETURNED',
      returnedBy: ctx.userId,
      returnedAt: new Date().toISOString(),
      returnReason,
    })!;
    this.audit.record({
      organizationId,
      schoolId,
      campusId: updated.campusId,
      actorUserId: ctx.userId,
      action: 'ledger.journal.returned',
      entityType: 'journal_entry',
      entityId: updated.id,
      metadata: { journalNumber: updated.journalNumber, returnReason },
      requestId: ctx.requestId,
    });
    return this.repo.hydrateJournal(schoolId, updated);
  }

  public approveJournal(ctx: AuthzContext, journalId: string): JournalEntryWithLines {
    assertApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const journal = this.repo.findJournalById(schoolId, journalId);
    if (!journal) throw new ApiError(404, 'JOURNAL_NOT_FOUND', 'Journal entry not found.');
    if (journal.status !== 'SUBMITTED') {
      throw new ApiError(409, 'INVALID_JOURNAL_TRANSITION', `Only SUBMITTED journals can be posted (current: "${journal.status}").`);
    }
    if (
      journal.createdBy === ctx.userId &&
      (journal.sourceType === 'MANUAL' || journal.sourceType === 'OPENING_BALANCE')
    ) {
      throw new ApiError(
        403,
        'MAKER_CHECKER_VIOLATION',
        'Maker-checker policy prohibits approving your own journal entry.'
      );
    }
    this.repo.ensureOpenPeriod(organizationId, schoolId, journal.periodYear, journal.periodMonth);
    const updated = this.repo.updateJournal(schoolId, journalId, {
      status: 'POSTED',
      postedBy: ctx.userId,
      postedAt: new Date().toISOString(),
    })!;
    this.audit.record({
      organizationId,
      schoolId,
      campusId: updated.campusId,
      actorUserId: ctx.userId,
      action: 'ledger.journal.posted',
      entityType: 'journal_entry',
      entityId: updated.id,
      metadata: { journalNumber: updated.journalNumber, totalDebitCents: updated.totalDebitCents },
      requestId: ctx.requestId,
    });
    this.events.emit({
      name: 'ledger.journal_posted',
      occurredAt: new Date().toISOString(),
      requestId: ctx.requestId,
      actorUserId: ctx.userId,
      organizationId,
      schoolId,
      campusId: updated.campusId,
      payload: { journalId: updated.id, journalNumber: updated.journalNumber },
    });
    return this.repo.hydrateJournal(schoolId, updated);
  }

  public reverseJournal(
    ctx: AuthzContext,
    journalId: string,
    input: { reversalDate?: string; reason: string }
  ): JournalEntryWithLines {
    assertApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const original = this.repo.findJournalById(schoolId, journalId);
    if (!original) throw new ApiError(404, 'JOURNAL_NOT_FOUND', 'Journal entry not found.');
    if (original.status !== 'POSTED') {
      throw new ApiError(409, 'JOURNAL_NOT_REVERSIBLE', `Only POSTED journals can be reversed (current: "${original.status}").`);
    }
    const reversalDate = input.reversalDate ?? new Date().toISOString().slice(0, 10);
    const { year, month } = parseDateParts(reversalDate);

    return this.repo.transaction(() => {
      this.repo.ensureOpenPeriod(organizationId, schoolId, year, month);
      const originalLines = this.repo.listJournalLines(schoolId, original.id);
      const reversalId = generateUuid();
      const now = new Date().toISOString();

      const flippedLines: JournalLineRecord[] = originalLines.map((line, i) => ({
        id: generateUuid(),
        organizationId,
        schoolId,
        journalEntryId: reversalId,
        accountId: line.accountId,
        accountCode: line.accountCode,
        accountName: line.accountName,
        campusId: line.campusId,
        debitCents: line.creditCents,
        creditCents: line.debitCents,
        description: `Reversal of ${original.journalNumber}: ${input.reason}`,
        lineOrder: i + 1,
      }));

      this.repo.updateJournal(schoolId, original.id, {
        status: 'REVERSED',
        reversedBy: ctx.userId,
        reversedAt: now,
      });

      const reversal = this.repo.insertJournal(
        {
          id: reversalId,
          organizationId,
          schoolId,
          campusId: original.campusId,
          journalNumber: this.repo.nextJournalNumber(schoolId, year),
          entryDate: reversalDate,
          periodYear: year,
          periodMonth: month,
          sourceType: 'REVERSAL',
          sourceId: original.id,
          idempotencyKey: `reversal:${original.id}`,
          reference: original.journalNumber,
          description: `Reversal of ${original.journalNumber}: ${input.reason}`,
          status: 'POSTED',
          totalDebitCents: original.totalCreditCents,
          totalCreditCents: original.totalDebitCents,
          createdBy: ctx.userId,
          submittedBy: ctx.userId,
          submittedAt: now,
          returnedBy: null,
          returnedAt: null,
          returnReason: null,
          postedBy: ctx.userId,
          postedAt: now,
          reversedBy: null,
          reversedAt: null,
          reversalOfJournalId: original.id,
          createdAt: now,
          updatedAt: now,
        },
        flippedLines
      );

      this.audit.record({
        organizationId,
        schoolId,
        campusId: original.campusId,
        actorUserId: ctx.userId,
        action: 'ledger.journal.reversed',
        entityType: 'journal_entry',
        entityId: original.id,
        metadata: {
          originalJournalNumber: original.journalNumber,
          reversalJournalNumber: reversal.journalNumber,
          reason: input.reason,
        },
        requestId: ctx.requestId,
      });
      this.events.emit({
        name: 'ledger.journal_reversed',
        occurredAt: now,
        requestId: ctx.requestId,
        actorUserId: ctx.userId,
        organizationId,
        schoolId,
        campusId: original.campusId,
        payload: { originalJournalId: original.id, reversalJournalId: reversal.id },
      });
      return reversal;
    });
  }

  public listJournals(
    ctx: AuthzContext,
    query: {
      status?: JournalStatus;
      sourceType?: JournalSourceType;
      campusId?: string;
      fromDate?: string;
      toDate?: string;
      search?: string;
      limit: number;
      offset: number;
    }
  ): { items: JournalEntryWithLines[]; total: number; limit: number; offset: number } {
    assertRead(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    const searchLower = query.search?.trim().toLowerCase() ?? '';
    const isSchoolWide =
      ctx.isPlatformAdmin ||
      ctx.roleKeys.some((r) => ['organization_admin', 'school_admin', 'bursar', 'auditor'].includes(r));

    const filtered = this.repo.store.journalEntries
      .filter((j) => {
        if (j.schoolId !== schoolId) return false;
        if (!isSchoolWide && ctx.authorizedCampusIds && j.campusId && !ctx.authorizedCampusIds.includes(j.campusId)) {
          return false;
        }
        if (query.status && j.status !== query.status) return false;
        if (query.sourceType && j.sourceType !== query.sourceType) return false;
        if (query.campusId && j.campusId !== query.campusId) return false;
        if (query.fromDate && j.entryDate < query.fromDate) return false;
        if (query.toDate && j.entryDate > query.toDate) return false;
        if (searchLower) {
          const hay = `${j.journalNumber} ${j.description} ${j.reference ?? ''} ${j.sourceType}`.toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      })
      .sort((a, b) => b.entryDate.localeCompare(a.entryDate) || b.createdAt.localeCompare(a.createdAt));

    const total = filtered.length;
    const items = filtered
      .slice(query.offset, query.offset + query.limit)
      .map((entry) => this.repo.hydrateJournal(schoolId, entry));
    return { items, total, limit: query.limit, offset: query.offset };
  }

  public getJournal(ctx: AuthzContext, journalId: string): JournalEntryWithLines {
    assertRead(ctx);
    const { schoolId } = requireSchoolContext(ctx);
    const found = this.repo.findJournalById(schoolId, journalId);
    if (!found) throw new ApiError(404, 'JOURNAL_NOT_FOUND', 'Journal entry not found.');
    const isSchoolWide =
      ctx.isPlatformAdmin ||
      ctx.roleKeys.some((r) => ['organization_admin', 'school_admin', 'bursar', 'auditor'].includes(r));
    if (!isSchoolWide && found.campusId && !ctx.authorizedCampusIds?.includes(found.campusId)) {
      throw new ApiError(403, 'CAMPUS_SCOPE_DENIED', 'You do not have access to this campus journal entry.');
    }
    return this.repo.hydrateJournal(schoolId, found);
  }

  // ---- Financial Statements & Account Balances ----
  public getAccountNetBalanceCents(
    schoolId: string,
    accountCode: string,
    asOfDate?: string
  ): number {
    const account = this.repo.findAccountByCode(schoolId, accountCode);
    if (!account) return 0;
    const postedIds = new Set(
      this.repo.store.journalEntries
        .filter(
          (j) =>
            j.schoolId === schoolId &&
            (j.status === 'POSTED' || j.status === 'REVERSED') &&
            (!asOfDate || j.entryDate <= asOfDate)
        )
        .map((j) => j.id)
    );
    let debit = 0;
    let credit = 0;
    for (const line of this.repo.store.journalLines) {
      if (line.schoolId !== schoolId || line.accountId !== account.id) continue;
      if (!postedIds.has(line.journalEntryId)) continue;
      debit += line.debitCents;
      credit += line.creditCents;
    }
    return account.normalBalance === 'DEBIT' ? debit - credit : credit - debit;
  }

  public getTrialBalance(
    ctx: AuthzContext,
    query: { asOfDate?: string; campusId?: string }
  ): TrialBalanceReport {
    assertRead(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    this.repo.seedStandardCoaIfMissing(organizationId, schoolId);
    const asOfDate = query.asOfDate ?? new Date().toISOString().slice(0, 10);

    const accounts = this.repo.listAccounts(schoolId, true);
    const postedIds = new Set(
      this.repo.store.journalEntries
        .filter(
          (j) =>
            j.schoolId === schoolId &&
            (j.status === 'POSTED' || j.status === 'REVERSED') &&
            j.entryDate <= asOfDate
        )
        .map((j) => j.id)
    );

    const totals = new Map<string, { debit: number; credit: number }>();
    for (const line of this.repo.store.journalLines) {
      if (line.schoolId !== schoolId || !postedIds.has(line.journalEntryId)) continue;
      if (query.campusId && line.campusId !== query.campusId) continue;
      const cur = totals.get(line.accountId) ?? { debit: 0, credit: 0 };
      cur.debit += line.debitCents;
      cur.credit += line.creditCents;
      totals.set(line.accountId, cur);
    }

    let totalDebitCents = 0;
    let totalCreditCents = 0;
    const rows: TrialBalanceRow[] = [];

    for (const acc of accounts) {
      const t = totals.get(acc.id);
      if (!t || (t.debit === 0 && t.credit === 0)) continue;
      const net = t.debit - t.credit;
      const netDebitCents = net > 0 ? net : 0;
      const netCreditCents = net < 0 ? Math.abs(net) : 0;
      totalDebitCents += netDebitCents;
      totalCreditCents += netCreditCents;
      rows.push({
        accountId: acc.id,
        code: acc.code,
        name: acc.name,
        accountType: acc.accountType,
        normalBalance: acc.normalBalance,
        debitTotalCents: t.debit,
        creditTotalCents: t.credit,
        netDebitCents,
        netCreditCents,
      });
    }

    const differenceCents = totalDebitCents - totalCreditCents;
    return {
      asOfDate,
      campusId: query.campusId ?? null,
      rows,
      totalDebitCents,
      totalCreditCents,
      isBalanced: differenceCents === 0,
      differenceCents,
    };
  }

  public getProfitAndLoss(
    ctx: AuthzContext,
    query: { fromDate: string; toDate: string; campusId?: string }
  ): ProfitAndLossReport {
    assertRead(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    this.repo.seedStandardCoaIfMissing(organizationId, schoolId);

    const accounts = this.repo.listAccounts(schoolId, true);
    const postedIds = new Set(
      this.repo.store.journalEntries
        .filter(
          (j) =>
            j.schoolId === schoolId &&
            (j.status === 'POSTED' || j.status === 'REVERSED') &&
            j.entryDate >= query.fromDate &&
            j.entryDate <= query.toDate
        )
        .map((j) => j.id)
    );

    const totals = new Map<string, { debit: number; credit: number }>();
    for (const line of this.repo.store.journalLines) {
      if (line.schoolId !== schoolId || !postedIds.has(line.journalEntryId)) continue;
      if (query.campusId && line.campusId !== query.campusId) continue;
      const cur = totals.get(line.accountId) ?? { debit: 0, credit: 0 };
      cur.debit += line.debitCents;
      cur.credit += line.creditCents;
      totals.set(line.accountId, cur);
    }

    const incomeLines: FinancialStatementLine[] = [];
    const expenseLines: FinancialStatementLine[] = [];
    let totalIncomeCents = 0;
    let totalExpenseCents = 0;

    for (const acc of accounts) {
      const t = totals.get(acc.id);
      if (!t) continue;
      if (acc.accountType === 'INCOME') {
        const amt = t.credit - t.debit;
        if (amt !== 0) {
          incomeLines.push({ accountId: acc.id, code: acc.code, name: acc.name, amountCents: amt });
          totalIncomeCents += amt;
        }
      } else if (acc.accountType === 'EXPENSE') {
        const amt = t.debit - t.credit;
        if (amt !== 0) {
          expenseLines.push({ accountId: acc.id, code: acc.code, name: acc.name, amountCents: amt });
          totalExpenseCents += amt;
        }
      }
    }

    return {
      fromDate: query.fromDate,
      toDate: query.toDate,
      campusId: query.campusId ?? null,
      incomeLines,
      expenseLines,
      totalIncomeCents,
      totalExpenseCents,
      netSurplusCents: totalIncomeCents - totalExpenseCents,
    };
  }

  public getBalanceSheet(
    ctx: AuthzContext,
    query: { asOfDate?: string; campusId?: string }
  ): BalanceSheetReport {
    assertRead(ctx);
    const tb = this.getTrialBalance(ctx, query);
    const assetLines: FinancialStatementLine[] = [];
    const liabilityLines: FinancialStatementLine[] = [];
    const equityLines: FinancialStatementLine[] = [];

    let totalAssetsCents = 0;
    let totalLiabilitiesCents = 0;
    let totalEquityCents = 0;
    let incomeSum = 0;
    let expenseSum = 0;

    for (const row of tb.rows) {
      if (row.accountType === 'ASSET') {
        const amt = row.debitTotalCents - row.creditTotalCents;
        assetLines.push({ accountId: row.accountId, code: row.code, name: row.name, amountCents: amt });
        totalAssetsCents += amt;
      } else if (row.accountType === 'LIABILITY') {
        const amt = row.creditTotalCents - row.debitTotalCents;
        liabilityLines.push({ accountId: row.accountId, code: row.code, name: row.name, amountCents: amt });
        totalLiabilitiesCents += amt;
      } else if (row.accountType === 'EQUITY') {
        const amt = row.creditTotalCents - row.debitTotalCents;
        equityLines.push({ accountId: row.accountId, code: row.code, name: row.name, amountCents: amt });
        totalEquityCents += amt;
      } else if (row.accountType === 'INCOME') {
        incomeSum += row.creditTotalCents - row.debitTotalCents;
      } else if (row.accountType === 'EXPENSE') {
        expenseSum += row.debitTotalCents - row.creditTotalCents;
      }
    }

    const currentPeriodSurplusCents = incomeSum - expenseSum;
    const totalEquityWithSurplus = totalEquityCents + currentPeriodSurplusCents;
    const differenceCents = totalAssetsCents - (totalLiabilitiesCents + totalEquityWithSurplus);

    return {
      asOfDate: tb.asOfDate,
      campusId: tb.campusId,
      assetLines,
      liabilityLines,
      equityLines,
      currentPeriodSurplusCents,
      totalAssetsCents,
      totalLiabilitiesCents,
      totalEquityCents: totalEquityWithSurplus,
      isBalanced: differenceCents === 0,
      differenceCents,
    };
  }

  public exportTrialBalanceCsv(ctx: AuthzContext, query: { asOfDate?: string; campusId?: string }): Buffer {
    const tb = this.getTrialBalance(ctx, query);
    const cols: ExportColumnDef<TrialBalanceRow>[] = [
      { header: 'Account Code', key: 'code', asText: true, value: (r) => r.code },
      { header: 'Account Name', key: 'name', value: (r) => r.name },
      { header: 'Type', key: 'type', value: (r) => r.accountType },
      { header: 'Debit (KES)', key: 'debit', value: (r) => centsToKesString(r.netDebitCents) },
      { header: 'Credit (KES)', key: 'credit', value: (r) => centsToKesString(r.netCreditCents) },
    ];
    return buildCsvBuffer(cols, tb.rows);
  }
}
