import { decryptSecret, encryptSecret, generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import { KENYA_2026_STATUTORY_CONFIG } from './engines/statutory-kenya.engine.ts';
import {
  createEmptyPayrollState,
  type KenyaStatutoryRateConfig,
  type PayrollEntryRecord,
  type PayrollReconciliationRecord,
  type PayrollRunRecord,
  type PayrollRunReviewRecord,
  type PayrollRunStatus,
  type PayrollStatutoryRemittanceRecord,
  type PayrollStoreState,
  type SchoolPayrollSettingsRecord,
  type StaffBankChangeRequestRecord,
  type StaffLoanRecord,
  type StaffLoanRepaymentRecord,
  type StaffPayrollProfileRecord,
} from './payroll.types.ts';

export class PayrollRepository {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly encryptionKey: Buffer
  ) {}

  public get store(): PayrollStoreState {
    const tables = this.db.tables as { payroll?: PayrollStoreState };
    if (!tables.payroll) {
      tables.payroll = createEmptyPayrollState();
    }
    return tables.payroll;
  }

  public persist(): void {
    this.db.flushPayrollState();
  }

  public transaction<T>(fn: () => T): T {
    return this.db.transaction(fn);
  }

  public getDb(): DarasaDatabase {
    return this.db;
  }

  public encrypt(plain: string | null | undefined): string | null {
    if (!plain || !plain.trim()) return null;
    return encryptSecret(plain.trim(), this.encryptionKey);
  }

  public decrypt(cipher: string | null | undefined): string | null {
    if (!cipher) return null;
    try {
      return decryptSecret(cipher, this.encryptionKey);
    } catch {
      return null;
    }
  }

  // ---- School Payroll Settings ----
  public getSettings(schoolId: string, organizationId: string): SchoolPayrollSettingsRecord {
    const existing = this.store.settings.find((s) => s.schoolId === schoolId);
    if (existing) {
      return existing.payslipTemplate
        ? existing
        : { ...existing, payslipTemplate: 'EXECUTIVE_GRID' };
    }
    return {
      schoolId,
      organizationId,
      employerKraPin: '',
      employerNssfCode: '',
      employerShaCode: '',
      nssfTier2ContractedOut: false,
      rbaSchemeName: '',
      rbaSchemeRegNumber: '',
      prorationBasis: 'ACTUAL_CALENDAR_DAYS',
      enforcePayrollMakerChecker: true,
      defaultBankCode: '01',
      defaultBankAccountMasked: '',
      payslipTemplate: 'EXECUTIVE_GRID',
      updatedAt: new Date().toISOString(),
    };
  }

  public upsertSettings(record: SchoolPayrollSettingsRecord): SchoolPayrollSettingsRecord {
    const idx = this.store.settings.findIndex((s) => s.schoolId === record.schoolId);
    if (idx === -1) this.store.settings.push(record);
    else this.store.settings[idx] = record;
    this.persist();
    return record;
  }

  // ---- Statutory Rate Configs ----
  public listStatutoryConfigs(schoolId: string): KenyaStatutoryRateConfig[] {
    const custom = this.store.statutoryConfigs.filter(
      (c) => c.schoolId === schoolId || c.schoolId === null
    );
    const hasDefault = custom.some((c) => c.id === KENYA_2026_STATUTORY_CONFIG.id);
    const all = hasDefault ? custom : [KENYA_2026_STATUTORY_CONFIG, ...custom];
    return all.sort(
      (a, b) =>
        b.effectiveFrom.localeCompare(a.effectiveFrom) ||
        b.createdAt.localeCompare(a.createdAt)
    );
  }

  public findStatutoryConfigById(schoolId: string, id: string): KenyaStatutoryRateConfig | null {
    if (id === KENYA_2026_STATUTORY_CONFIG.id) return KENYA_2026_STATUTORY_CONFIG;
    return (
      this.store.statutoryConfigs.find(
        (c) => c.id === id && (c.schoolId === schoolId || c.schoolId === null)
      ) ?? null
    );
  }

  public getStatutoryConfigForPeriod(
    schoolId: string,
    year: number,
    month: number
  ): KenyaStatutoryRateConfig {
    const periodDate = `${year}-${String(month).padStart(2, '0')}-28`;
    const candidates = this.listStatutoryConfigs(schoolId);
    const pickLatest = (getDate: (c: KenyaStatutoryRateConfig) => string): KenyaStatutoryRateConfig => {
      const eligible = candidates
        .filter((c) => getDate(c) <= periodDate)
        .sort(
          (a, b) =>
            getDate(b).localeCompare(getDate(a)) ||
            b.createdAt.localeCompare(a.createdAt)
        );
      return eligible[0] ?? KENYA_2026_STATUTORY_CONFIG;
    };

    const base = pickLatest((c) => c.effectiveFrom);
    const nssfSrc = pickLatest((c) => c.nssf.effectiveFrom ?? c.effectiveFrom);
    const shifSrc = pickLatest((c) => c.shif.effectiveFrom ?? c.effectiveFrom);
    const ahlSrc = pickLatest((c) => c.housingLevy.effectiveFrom ?? c.effectiveFrom);
    const payeBandsSrc = pickLatest((c) => c.paye.effectiveFrom ?? c.effectiveFrom);
    const reliefsSrc = pickLatest(
      (c) => c.paye.reliefsEffectiveFrom ?? c.paye.effectiveFrom ?? c.effectiveFrom
    );
    const nitaSrc = pickLatest((c) => c.nitaEffectiveFrom ?? c.effectiveFrom);
    const rtgsSrc = pickLatest((c) => c.rtgsEffectiveFrom ?? c.effectiveFrom);

    return {
      ...base,
      nssf: nssfSrc.nssf,
      shif: shifSrc.shif,
      housingLevy: ahlSrc.housingLevy,
      paye: {
        bands: payeBandsSrc.paye.bands,
        effectiveFrom: payeBandsSrc.paye.effectiveFrom ?? payeBandsSrc.effectiveFrom,
        reliefsEffectiveFrom:
          reliefsSrc.paye.reliefsEffectiveFrom ??
          reliefsSrc.paye.effectiveFrom ??
          reliefsSrc.effectiveFrom,
        monthlyPersonalReliefCents: reliefsSrc.paye.monthlyPersonalReliefCents,
        insuranceReliefRateBps: reliefsSrc.paye.insuranceReliefRateBps,
        maxMonthlyInsuranceReliefCents: reliefsSrc.paye.maxMonthlyInsuranceReliefCents,
        maxAllowablePensionCents: reliefsSrc.paye.maxAllowablePensionCents,
        maxPensionPercentBps: reliefsSrc.paye.maxPensionPercentBps,
        maxPostRetirementMedicalFundCents: reliefsSrc.paye.maxPostRetirementMedicalFundCents,
        maxAllowableMortgageInterestCents: reliefsSrc.paye.maxAllowableMortgageInterestCents,
        disabilityExemptionCents: reliefsSrc.paye.disabilityExemptionCents,
      },
      nitaEmployerLevyCents: nitaSrc.nitaEmployerLevyCents,
      nitaEffectiveFrom: nitaSrc.nitaEffectiveFrom ?? nitaSrc.effectiveFrom,
      rtgsThresholdCents: rtgsSrc.rtgsThresholdCents,
      rtgsEffectiveFrom: rtgsSrc.rtgsEffectiveFrom ?? rtgsSrc.effectiveFrom,
    };
  }

  public insertStatutoryConfig(config: KenyaStatutoryRateConfig): KenyaStatutoryRateConfig {
    this.store.statutoryConfigs.push(config);
    this.persist();
    return config;
  }

  public updateStatutoryConfig(config: KenyaStatutoryRateConfig): KenyaStatutoryRateConfig {
    const idx = this.store.statutoryConfigs.findIndex(
      (c) => c.id === config.id && c.schoolId === config.schoolId
    );
    if (idx === -1) {
      throw new Error('Statutory configuration not found.');
    }
    this.store.statutoryConfigs[idx] = config;
    this.persist();
    return config;
  }

  public deleteStatutoryConfig(schoolId: string, id: string): boolean {
    const idx = this.store.statutoryConfigs.findIndex(
      (c) => c.id === id && c.schoolId === schoolId
    );
    if (idx === -1) return false;
    this.store.statutoryConfigs.splice(idx, 1);
    this.persist();
    return true;
  }

  // ---- Profiles ----
  public listProfiles(schoolId: string): StaffPayrollProfileRecord[] {
    return this.store.profiles.filter((p) => p.schoolId === schoolId);
  }

  public findProfileByStaffId(schoolId: string, staffId: string): StaffPayrollProfileRecord | null {
    return (
      this.store.profiles.find((p) => p.schoolId === schoolId && p.staffId === staffId) ?? null
    );
  }

  public upsertProfile(row: StaffPayrollProfileRecord): StaffPayrollProfileRecord {
    const idx = this.store.profiles.findIndex(
      (p) => p.schoolId === row.schoolId && p.staffId === row.staffId
    );
    if (idx === -1) this.store.profiles.push(row);
    else this.store.profiles[idx] = row;
    this.persist();
    return row;
  }

  // ---- Staff Loans & Advances ----
  public listLoans(schoolId: string, staffId?: string): StaffLoanRecord[] {
    return this.store.loans
      .filter((l) => l.schoolId === schoolId && (!staffId || l.staffId === staffId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public findLoanById(schoolId: string, loanId: string): StaffLoanRecord | null {
    return this.store.loans.find((l) => l.schoolId === schoolId && l.id === loanId) ?? null;
  }

  public insertLoan(loan: StaffLoanRecord): StaffLoanRecord {
    this.store.loans.push(loan);
    this.persist();
    return loan;
  }

  public updateLoan(schoolId: string, loanId: string, patch: Partial<StaffLoanRecord>): StaffLoanRecord | null {
    const idx = this.store.loans.findIndex((l) => l.schoolId === schoolId && l.id === loanId);
    if (idx === -1) return null;
    this.store.loans[idx] = {
      ...this.store.loans[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.store.loans[idx];
  }

  public insertLoanRepayment(rep: StaffLoanRepaymentRecord): StaffLoanRepaymentRecord {
    this.store.loanRepayments.push(rep);
    this.persist();
    return rep;
  }

  // ---- Payroll Runs & Reviews ----
  public nextRunNumber(schoolId: string, year: number, month: number): string {
    const key = `${schoolId}:${year}-${String(month).padStart(2, '0')}`;
    const seq = (this.store.runSequences[key] ?? 0) + 1;
    this.store.runSequences[key] = seq;
    return `PAY-${year}${String(month).padStart(2, '0')}-${String(seq).padStart(3, '0')}`;
  }

  public listRuns(schoolId: string): PayrollRunRecord[] {
    return this.store.runs
      .filter((r) => r.schoolId === schoolId)
      .sort((a, b) => b.periodYear - a.periodYear || b.periodMonth - a.periodMonth || b.createdAt.localeCompare(a.createdAt));
  }

  public findRunById(schoolId: string, runId: string): PayrollRunRecord | null {
    return this.store.runs.find((r) => r.schoolId === schoolId && r.id === runId) ?? null;
  }

  public insertRun(run: PayrollRunRecord, entries: PayrollEntryRecord[], initialReview: PayrollRunReviewRecord): PayrollRunRecord {
    this.store.runs.push(run);
    this.store.entries.push(...entries);
    this.store.runReviews.push(initialReview);
    this.persist();
    return run;
  }

  public updateRun(schoolId: string, runId: string, patch: Partial<PayrollRunRecord>): PayrollRunRecord | null {
    const idx = this.store.runs.findIndex((r) => r.schoolId === schoolId && r.id === runId);
    if (idx === -1) return null;
    this.store.runs[idx] = {
      ...this.store.runs[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.store.runs[idx];
  }

  /**
   * Optimistic concurrency status transition guard.
   * Mirrors `WHERE id = $runId AND school_id = $schoolId AND status = $fromStatus`.
   */
  public transitionRunStatus(input: {
    schoolId: string;
    organizationId: string;
    runId: string;
    fromStatus: PayrollRunStatus;
    toStatus: PayrollRunStatus;
    actorUserId: string;
    action: PayrollRunReviewRecord['action'];
    comment?: string | null;
    metadata?: Record<string, unknown>;
    patch?: Partial<PayrollRunRecord>;
  }): PayrollRunRecord {
    const idx = this.store.runs.findIndex(
      (r) => r.schoolId === input.schoolId && r.id === input.runId && r.status === input.fromStatus
    );
    if (idx === -1) {
      throw new ApiError(
        409,
        'INVALID_PAYROLL_STATE_TRANSITION',
        `Payroll run is no longer in "${input.fromStatus}" status. Please refresh and try again.`
      );
    }
    const now = new Date().toISOString();
    const updated: PayrollRunRecord = {
      ...this.store.runs[idx],
      ...input.patch,
      status: input.toStatus,
      updatedAt: now,
    };
    this.store.runs[idx] = updated;
    this.store.runReviews.push({
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      runId: input.runId,
      action: input.action,
      actorUserId: input.actorUserId,
      comment: input.comment ?? null,
      metadata: input.metadata ?? {},
      createdAt: now,
    });
    this.persist();
    return updated;
  }

  public listRunReviews(schoolId: string, runId: string): PayrollRunReviewRecord[] {
    return this.store.runReviews
      .filter((r) => r.schoolId === schoolId && r.runId === runId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  public appendReview(review: PayrollRunReviewRecord): void {
    this.store.runReviews.push(review);
    this.persist();
  }

  // ---- Payroll Entries ----
  public listEntriesByRun(schoolId: string, runId: string): PayrollEntryRecord[] {
    return this.store.entries
      .filter((e) => e.schoolId === schoolId && e.runId === runId)
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  public findEntryById(schoolId: string, entryId: string): PayrollEntryRecord | null {
    return this.store.entries.find((e) => e.schoolId === schoolId && e.id === entryId) ?? null;
  }

  public findEntryByVerificationHash(hash: string): PayrollEntryRecord | null {
    return this.store.entries.find((e) => e.verificationHash === hash) ?? null;
  }

  public updateEntry(
    schoolId: string,
    entryId: string,
    patch: Partial<PayrollEntryRecord>
  ): PayrollEntryRecord | null {
    const idx = this.store.entries.findIndex((e) => e.schoolId === schoolId && e.id === entryId);
    if (idx === -1) return null;
    this.store.entries[idx] = {
      ...this.store.entries[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.store.entries[idx];
  }

  public rollupRunTotals(schoolId: string, runId: string): PayrollRunRecord {
    const entries = this.listEntriesByRun(schoolId, runId);
    const sum = (fn: (e: PayrollEntryRecord) => number) =>
      entries.reduce((acc, e) => acc + fn(e), 0);

    return this.updateRun(schoolId, runId, {
      entryCount: entries.length,
      totalGrossCents: sum((e) => e.grossPayCents),
      totalTaxableCents: sum((e) => e.taxableIncomeCents),
      totalPayeCents: sum((e) => e.netPayeCents),
      totalNssfEmployeeCents: sum((e) => e.nssfTotalEmployeeCents),
      totalNssfEmployerCents: sum((e) => e.nssfTotalEmployerCents),
      totalShifCents: sum((e) => e.shifEmployeeCents),
      totalAhlEmployeeCents: sum((e) => e.housingLevyEmployeeCents),
      totalAhlEmployerCents: sum((e) => e.housingLevyEmployerCents),
      totalNitaCents: sum((e) => e.nitaEmployerLevyCents),
      totalDeductionsCents: sum((e) => e.totalDeductionsCents),
      totalNetCents: sum((e) => e.netPayCents),
      totalEmployerCostCents: sum((e) => e.totalCostToCompanyCents),
    })!;
  }

  // ---- Reconciliations & Remittances ----
  public insertReconciliation(row: PayrollReconciliationRecord): PayrollReconciliationRecord {
    this.store.reconciliations.push(row);
    this.persist();
    return row;
  }

  public listReconciliations(schoolId: string, runId: string): PayrollReconciliationRecord[] {
    return this.store.reconciliations
      .filter((r) => r.schoolId === schoolId && r.runId === runId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public insertRemittance(row: PayrollStatutoryRemittanceRecord): PayrollStatutoryRemittanceRecord {
    this.store.remittances.push(row);
    this.persist();
    return row;
  }

  public listRemittances(schoolId: string, runId: string): PayrollStatutoryRemittanceRecord[] {
    return this.store.remittances
      .filter((r) => r.schoolId === schoolId && r.runId === runId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // ---- Bank Account Update Requests ----
  private get bankChangeRequests(): StaffBankChangeRequestRecord[] {
    if (!Array.isArray(this.store.bankChangeRequests)) {
      this.store.bankChangeRequests = [];
    }
    return this.store.bankChangeRequests;
  }

  public listBankChangeRequests(schoolId: string): StaffBankChangeRequestRecord[] {
    return this.bankChangeRequests
      .filter((r) => r.schoolId === schoolId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public findBankChangeRequestById(
    schoolId: string,
    requestId: string
  ): StaffBankChangeRequestRecord | null {
    return (
      this.bankChangeRequests.find((r) => r.schoolId === schoolId && r.id === requestId) ?? null
    );
  }

  public insertBankChangeRequest(
    row: StaffBankChangeRequestRecord
  ): StaffBankChangeRequestRecord {
    this.bankChangeRequests.push(row);
    this.persist();
    return row;
  }

  public updateBankChangeRequest(
    schoolId: string,
    requestId: string,
    patch: Partial<StaffBankChangeRequestRecord>
  ): StaffBankChangeRequestRecord | null {
    const idx = this.bankChangeRequests.findIndex(
      (r) => r.schoolId === schoolId && r.id === requestId
    );
    if (idx === -1) return null;
    this.bankChangeRequests[idx] = {
      ...this.bankChangeRequests[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.bankChangeRequests[idx];
  }
}
