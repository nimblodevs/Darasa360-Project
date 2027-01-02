import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import {
  createEmptyLedgerState,
  defaultNormalBalance,
  KENYAN_SCHOOL_COA_TEMPLATE,
  type FiscalPeriodRecord,
  type JournalEntryRecord,
  type JournalEntryWithLines,
  type JournalLineRecord,
  type LedgerAccountRecord,
  type LedgerStoreState,
} from './ledger.types.ts';

function monthEndIso(year: number, month: number): string {
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(days).padStart(2, '0')}`;
}

export function formatPeriodLabel(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Multi-tenant General Ledger repository backed by DarasaDatabase
 * with atomic transaction support and strict school_id isolation.
 */
export class LedgerRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public get store(): LedgerStoreState {
    const tables = this.db.tables as { ledger?: LedgerStoreState };
    if (!tables.ledger) {
      tables.ledger = createEmptyLedgerState();
    }
    return tables.ledger;
  }

  public persist(): void {
    this.db.flushLedgerState();
  }

  public transaction<T>(fn: () => T): T {
    return this.db.transaction(fn);
  }

  public getDb(): DarasaDatabase {
    return this.db;
  }

  // ---- Chart of Accounts ----
  public listAccounts(schoolId: string, includeInactive = false): LedgerAccountRecord[] {
    return this.store.accounts
      .filter((a) => a.schoolId === schoolId && (includeInactive || a.isActive))
      .sort((a, b) => a.code.localeCompare(b.code));
  }

  public findAccountByCode(schoolId: string, code: string): LedgerAccountRecord | null {
    const norm = code.trim().toUpperCase();
    return (
      this.store.accounts.find((a) => a.schoolId === schoolId && a.code.toUpperCase() === norm) ?? null
    );
  }

  public findAccountById(schoolId: string, id: string): LedgerAccountRecord | null {
    return this.store.accounts.find((a) => a.schoolId === schoolId && a.id === id) ?? null;
  }

  public seedStandardCoaIfMissing(organizationId: string, schoolId: string): LedgerAccountRecord[] {
    const now = new Date().toISOString();
    const added: LedgerAccountRecord[] = [];
    for (const tpl of KENYAN_SCHOOL_COA_TEMPLATE) {
      if (this.findAccountByCode(schoolId, tpl.code)) continue;
      const row: LedgerAccountRecord = {
        id: generateUuid(),
        organizationId,
        schoolId,
        code: tpl.code,
        name: tpl.name,
        accountType: tpl.accountType,
        normalBalance: defaultNormalBalance(tpl.accountType),
        parentAccountId: null,
        description: tpl.description,
        isSystem: true,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      this.store.accounts.push(row);
      added.push(row);
    }
    if (added.length > 0) this.persist();
    return added;
  }

  public insertAccount(row: LedgerAccountRecord): LedgerAccountRecord {
    if (this.findAccountByCode(row.schoolId, row.code)) {
      throw new ApiError(409, 'ACCOUNT_CODE_EXISTS', `Ledger account code "${row.code}" already exists.`);
    }
    this.store.accounts.push(row);
    this.persist();
    return row;
  }

  public updateAccount(
    schoolId: string,
    id: string,
    patch: Partial<Pick<LedgerAccountRecord, 'name' | 'description' | 'isActive'>>
  ): LedgerAccountRecord | null {
    const idx = this.store.accounts.findIndex((a) => a.schoolId === schoolId && a.id === id);
    if (idx === -1) return null;
    this.store.accounts[idx] = {
      ...this.store.accounts[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.store.accounts[idx];
  }

  // ---- Fiscal Periods ----
  public listFiscalPeriods(schoolId: string): FiscalPeriodRecord[] {
    return this.store.fiscalPeriods
      .filter((p) => p.schoolId === schoolId)
      .sort((a, b) => b.periodYear - a.periodYear || b.periodMonth - a.periodMonth);
  }

  public findFiscalPeriod(schoolId: string, year: number, month: number): FiscalPeriodRecord | null {
    return (
      this.store.fiscalPeriods.find(
        (p) => p.schoolId === schoolId && p.periodYear === year && p.periodMonth === month
      ) ?? null
    );
  }

  public findFiscalPeriodById(schoolId: string, id: string): FiscalPeriodRecord | null {
    return this.store.fiscalPeriods.find((p) => p.schoolId === schoolId && p.id === id) ?? null;
  }

  public ensureOpenPeriod(
    organizationId: string,
    schoolId: string,
    year: number,
    month: number
  ): FiscalPeriodRecord {
    const existing = this.findFiscalPeriod(schoolId, year, month);
    if (existing) {
      if (existing.status === 'CLOSED') {
        throw new ApiError(
          409,
          'FISCAL_PERIOD_CLOSED',
          `Fiscal period ${existing.label} is closed. Reopen it before posting entries.`
        );
      }
      return existing;
    }
    const now = new Date().toISOString();
    const record: FiscalPeriodRecord = {
      id: generateUuid(),
      organizationId,
      schoolId,
      periodYear: year,
      periodMonth: month,
      label: formatPeriodLabel(year, month),
      startDate: `${year}-${String(month).padStart(2, '0')}-01`,
      endDate: monthEndIso(year, month),
      status: 'OPEN',
      closedBy: null,
      closedAt: null,
      reopenedBy: null,
      reopenedAt: null,
      notes: null,
      createdAt: now,
      updatedAt: now,
    };
    this.store.fiscalPeriods.push(record);
    this.persist();
    return record;
  }

  public updateFiscalPeriod(
    schoolId: string,
    id: string,
    patch: Partial<FiscalPeriodRecord>
  ): FiscalPeriodRecord | null {
    const idx = this.store.fiscalPeriods.findIndex((p) => p.schoolId === schoolId && p.id === id);
    if (idx === -1) return null;
    this.store.fiscalPeriods[idx] = {
      ...this.store.fiscalPeriods[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.store.fiscalPeriods[idx];
  }

  // ---- Journals ----
  public nextJournalNumber(schoolId: string, year: number): string {
    const key = `${schoolId}:${year}`;
    const seq = (this.store.journalSequences[key] ?? 0) + 1;
    this.store.journalSequences[key] = seq;
    return `JRN-${year}-${String(seq).padStart(5, '0')}`;
  }

  public findJournalByIdempotencyKey(
    schoolId: string,
    idempotencyKey: string
  ): JournalEntryRecord | null {
    return (
      this.store.journalEntries.find(
        (j) => j.schoolId === schoolId && j.idempotencyKey === idempotencyKey
      ) ?? null
    );
  }

  public findJournalById(schoolId: string, id: string): JournalEntryRecord | null {
    return this.store.journalEntries.find((j) => j.schoolId === schoolId && j.id === id) ?? null;
  }

  public listJournalLines(schoolId: string, journalEntryId: string): JournalLineRecord[] {
    return this.store.journalLines
      .filter((l) => l.schoolId === schoolId && l.journalEntryId === journalEntryId)
      .sort((a, b) => a.lineOrder - b.lineOrder);
  }

  public hydrateJournal(schoolId: string, entry: JournalEntryRecord): JournalEntryWithLines {
    return {
      ...entry,
      lines: this.listJournalLines(schoolId, entry.id),
    };
  }

  public insertJournal(entry: JournalEntryRecord, lines: JournalLineRecord[]): JournalEntryWithLines {
    if (entry.idempotencyKey && this.findJournalByIdempotencyKey(entry.schoolId, entry.idempotencyKey)) {
      throw new ApiError(
        409,
        'JOURNAL_IDEMPOTENCY_CONFLICT',
        `A journal entry with idempotency key "${entry.idempotencyKey}" already exists.`
      );
    }
    this.store.journalEntries.push(entry);
    this.store.journalLines.push(...lines);
    this.persist();
    return { ...entry, lines };
  }

  public updateJournal(
    schoolId: string,
    id: string,
    patch: Partial<JournalEntryRecord>
  ): JournalEntryRecord | null {
    const idx = this.store.journalEntries.findIndex((j) => j.schoolId === schoolId && j.id === id);
    if (idx === -1) return null;
    this.store.journalEntries[idx] = {
      ...this.store.journalEntries[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.store.journalEntries[idx];
  }
}
