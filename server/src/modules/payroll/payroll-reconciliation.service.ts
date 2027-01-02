import type { AuthzContext } from '../../common/types/authz-context.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../events/domain-event-bus.ts';
import type { AuditService } from '../audit/index.ts';
import type { PostSystemJournalInput } from '../ledger/index.ts';
import {
  buildSafeZipBuffer,
  formatPeriodLabel,
  generateItaxP10MacroCsvs,
  generateNssfSf24Csv,
  generateRbaTier2Csv,
  generateShaShifCsv,
  toCsvLine,
} from './engines/export.engine.ts';
import type { PayrollRepository } from './payroll.repository.ts';
import {
  assertPayrollApprove,
  assertPayrollCampusAccess,
  assertPayrollRead,
  sumPreTaxCustomDeductions,
} from './payroll.service.ts';
import type {
  PayrollReconciliationRecord,
  PayrollStatementMatchItem,
  PayrollStatutoryRemittanceRecord,
  ReconciliationStatus,
  RemittanceAuthority,
} from './payroll.types.ts';

function requireSchoolContext(ctx: AuthzContext): { organizationId: string; schoolId: string } {
  if (!ctx.organizationId || !ctx.schoolId) {
    throw new ApiError(400, 'SCHOOL_CONTEXT_REQUIRED', 'An active school context is required.');
  }
  return { organizationId: ctx.organizationId, schoolId: ctx.schoolId };
}

const AUTHORITY_GL_ACCOUNT: Record<RemittanceAuthority, string> = {
  KRA_PAYE: '2120',
  KRA_AHL: '2125',
  NSSF: '2130',
  SHA_SHIF: '2135',
  RBA_PENSION: '2140',
  NITA: '2145',
  HELB_SACCO: '2150',
};

function parseCsvRow(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseAmountToCents(raw: string): number {
  const cleaned = raw.replace(/[^0-9.\-]/g, '');
  const val = Number(cleaned);
  return Number.isFinite(val) ? Math.round(Math.abs(val) * 100) : 0;
}

const CLEARING_GL_ACCOUNTS = ['2110', '2115', '2120', '2125', '2130', '2135', '2140', '2145', '2150'] as const;

export class PayrollReconciliationService {
  constructor(
    private readonly repo: PayrollRepository,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus,
    private readonly postLedgerJournal?: (input: PostSystemJournalInput) => unknown,
    private readonly getLedgerAccountBalanceCents?: (schoolId: string, accountCode: string) => number
  ) {}

  public buildKraP10BundleZip(ctx: AuthzContext, runId: string): { filename: string; buffer: Buffer } {
    assertPayrollRead(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);

    const settings = this.repo.getSettings(schoolId, organizationId);
    const entries = this.repo.listEntriesByRun(schoolId, runId);
    const bundle = generateItaxP10MacroCsvs(
      settings.employerKraPin,
      run.periodYear,
      run.periodMonth,
      entries
    );

    const summary = [
      `KRA iTax P10 Control Totals — ${run.runNumber} (${formatPeriodLabel(run.periodYear, run.periodMonth)})`,
      `Employees: ${bundle.recordCount}`,
      `Total Gross Cash Pay (KES): ${(bundle.controlTotals.totalGrossCashPayCents / 100).toFixed(2)}`,
      `Total PAYE Deducted (KES): ${(bundle.controlTotals.totalPayeDeductedCents / 100).toFixed(2)}`,
      `Total AHL Employee 1.5% (KES): ${(bundle.controlTotals.totalAhlEmployeeCents / 100).toFixed(2)}`,
      `Total AHL Employer 1.5% (KES): ${(bundle.controlTotals.totalAhlEmployerCents / 100).toFixed(2)}`,
      `Total AHL Combined 3.0% (KES): ${(bundle.controlTotals.totalAhlCombinedCents / 100).toFixed(2)}`,
      '',
      'Note: Sheet B (19 cols) and Sheet M (6 cols) are headerless for direct KRA iTax Excel macro import.',
    ].join('\r\n');

    return {
      filename: `KRA_P10_BUNDLE_${formatPeriodLabel(run.periodYear, run.periodMonth)}.zip`,
      buffer: buildSafeZipBuffer([
        { filename: bundle.sheetBFilename, data: Buffer.from(bundle.sheetBCsvContent, 'utf8') },
        { filename: bundle.sheetMFilename, data: Buffer.from(bundle.sheetMCsvContent, 'utf8') },
        { filename: 'CONTROL_TOTALS.txt', data: Buffer.from(summary, 'utf8') },
      ]),
    };
  }

  public buildStatutoryPackZip(ctx: AuthzContext, runId: string): { filename: string; buffer: Buffer } {
    assertPayrollRead(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);

    const settings = this.repo.getSettings(schoolId, organizationId);
    const rateConfig = this.repo.getStatutoryConfigForPeriod(schoolId, run.periodYear, run.periodMonth);
    const entries = this.repo.listEntriesByRun(schoolId, runId);
    const period = formatPeriodLabel(run.periodYear, run.periodMonth);
    const isEntryRba = (e: typeof entries[number]) =>
      (e.nssfTier2Destination ?? (settings.nssfTier2ContractedOut ? 'RBA_SCHEME' : 'NSSF')) ===
      'RBA_SCHEME';

    const p10 = generateItaxP10MacroCsvs(settings.employerKraPin, run.periodYear, run.periodMonth, entries);
    const nssf = generateNssfSf24Csv(
      settings.employerNssfCode,
      run.periodYear,
      run.periodMonth,
      entries,
      settings.nssfTier2ContractedOut,
      rateConfig.nssf.tier1LimitCents
    );
    const sha = generateShaShifCsv(settings.employerShaCode, run.periodYear, run.periodMonth, entries);

    const files: Array<{ filename: string; data: Buffer }> = [
      { filename: p10.sheetBFilename, data: Buffer.from(p10.sheetBCsvContent, 'utf8') },
      { filename: p10.sheetMFilename, data: Buffer.from(p10.sheetMCsvContent, 'utf8') },
      { filename: nssf.filename, data: Buffer.from(nssf.content, 'utf8') },
      { filename: sha.filename, data: Buffer.from(sha.content, 'utf8') },
    ];

    const hasRbaEntries = entries.some(
      (e) =>
        isEntryRba(e) ||
        e.voluntaryPensionCents > 0 ||
        e.employerRbaMatchCents > 0
    );
    if (hasRbaEntries) {
      const rba = generateRbaTier2Csv(
        settings.rbaSchemeName,
        run.periodYear,
        run.periodMonth,
        entries,
        settings.nssfTier2ContractedOut,
        settings.rbaSchemeRegNumber
      );
      files.push({ filename: rba.filename, data: Buffer.from(rba.content, 'utf8') });
    }

    // HELB / Sacco schedule
    const thirdPartyLines = [
      toCsvLine(['STAFF_NO', 'FULL_NAME', 'ID_NUMBER', 'HELB_KES', 'SACCO_KES', 'LOAN_RECOVERY_KES', 'TOTAL_KES']),
      ...entries
        .filter((e) => e.helbDeductionCents + e.saccoDeductionCents + e.advanceRecoveryCents > 0)
        .map((e) =>
          toCsvLine([
            e.staffNumber,
            e.fullName,
            e.nationalIdNumber,
            (e.helbDeductionCents / 100).toFixed(2),
            (e.saccoDeductionCents / 100).toFixed(2),
            (e.advanceRecoveryCents / 100).toFixed(2),
            ((e.helbDeductionCents + e.saccoDeductionCents + e.advanceRecoveryCents) / 100).toFixed(2),
          ])
        ),
    ].join('\r\n') + '\r\n';
    files.push({ filename: `HELB_SACCO_LOANS_${period}.csv`, data: Buffer.from(thirdPartyLines, 'utf8') });

    const manifest = [
      `STATUTORY FILING PACK — ${run.runNumber} (${period})`,
      `Staff Count: ${entries.length}`,
      `PAYE Total (KES): ${(run.totalPayeCents / 100).toFixed(2)}`,
      `AHL Combined (KES): ${((run.totalAhlEmployeeCents + run.totalAhlEmployerCents) / 100).toFixed(2)}`,
      `NSSF Remitted (KES): ${((nssf.totalEmployeeCents + nssf.totalEmployerCents) / 100).toFixed(2)}`,
      `SHA/SHIF Total (KES): ${(sha.totalCents / 100).toFixed(2)}`,
      `NITA Levy (KES): ${(run.totalNitaCents / 100).toFixed(2)}`,
      `Tier II Contracted Out (School Default): ${settings.nssfTier2ContractedOut ? 'YES (RBA Scheme)' : 'NO (NSSF)'}`,
      ...(settings.rbaSchemeName ? [`RBA Pension Scheme: ${settings.rbaSchemeName}${settings.rbaSchemeRegNumber ? ` (Reg: ${settings.rbaSchemeRegNumber})` : ''}`] : []),
      `Entries Routed to RBA Tier II: ${entries.filter(isEntryRba).length} of ${entries.length}`,
    ].join('\r\n');
    files.push({ filename: 'MANIFEST.txt', data: Buffer.from(manifest, 'utf8') });

    return {
      filename: `STATUTORY_PACK_${period}_${run.runNumber}.zip`,
      buffer: buildSafeZipBuffer(files),
    };
  }

  /**
   * Parses a bank/M-Pesa CSV statement and auto-matches rows against disbursed payroll entries.
   * Any non-zero bank/transfer fees are posted directly to GL 5210 (DR 5210 / CR 1110).
   */
  public importBankStatement(
    ctx: AuthzContext,
    runId: string,
    statementReference: string,
    csvContent: string
  ): PayrollReconciliationRecord {
    assertPayrollApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    if (run.status !== 'PAID') {
      throw new ApiError(409, 'RUN_NOT_PAID', 'Statement reconciliation is only available for PAID runs.');
    }

    const lines = csvContent
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      throw new ApiError(400, 'EMPTY_STATEMENT', 'CSV statement must contain a header row and at least one transaction.');
    }

    const header = parseCsvRow(lines[0]).map((h) => h.toLowerCase());
    const acctIdx = header.findIndex((h) => /account|phone|mobile|msisdn/.test(h));
    const amtIdx = header.findIndex((h) => /amount|net|debit|value/.test(h));
    const feeIdx = header.findIndex((h) => /fee|charge|commission/.test(h));
    const refIdx = header.findIndex((h) => /ref|narration|receipt|desc/.test(h));
    const statusIdx = header.findIndex((h) => /status|state|note/.test(h));

    const entries = this.repo.listEntriesByRun(schoolId, runId);
    const lookupByAcct = new Map<string, typeof entries[number]>();
    const tailCounts = new Map<string, number>();
    const tailCandidate = new Map<string, typeof entries[number]>();
    for (const e of entries) {
      const dec =
        e.paymentChannel === 'MPESA'
          ? this.repo.decrypt(e.mpesaPhoneEncrypted)
          : this.repo.decrypt(e.bankAccountEncrypted);
      if (dec) {
        const clean = dec.replace(/\D+/g, '');
        if (clean) lookupByAcct.set(clean, e);
        if (clean.length >= 4) {
          const tail = clean.slice(-4);
          tailCounts.set(tail, (tailCounts.get(tail) ?? 0) + 1);
          tailCandidate.set(tail, e);
        }
      }
      lookupByAcct.set(e.staffNumber.toLowerCase(), e);
    }

    const items: PayrollStatementMatchItem[] = [];
    let matchedCount = 0;
    let unmatchedCount = 0;
    let reversedCount = 0;
    let totalBankFeesCents = 0;

    for (let i = 1; i < lines.length; i += 1) {
      const cols = parseCsvRow(lines[i]);
      const acctRaw = acctIdx >= 0 ? cols[acctIdx] ?? '' : cols[0] ?? '';
      const amtCents = parseAmountToCents(amtIdx >= 0 ? cols[amtIdx] ?? '0' : cols[1] ?? '0');
      const feeCents = feeIdx >= 0 ? parseAmountToCents(cols[feeIdx] ?? '0') : 0;
      const ref = refIdx >= 0 ? cols[refIdx] ?? '' : '';
      const rowStatus = statusIdx >= 0 ? (cols[statusIdx] ?? '').toLowerCase() : '';

      totalBankFeesCents += feeCents;
      const acctDigits = acctRaw.replace(/\D+/g, '');
      const tail = acctDigits.length >= 4 ? acctDigits.slice(-4) : '';
      const uniqueTailMatch = tail && tailCounts.get(tail) === 1 ? tailCandidate.get(tail) : undefined;
      const matched =
        (acctDigits ? lookupByAcct.get(acctDigits) : undefined) ??
        uniqueTailMatch ??
        entries.find((e) => ref.toLowerCase().includes(e.staffNumber.toLowerCase())) ??
        null;

      if (rowStatus.includes('rev') || rowStatus.includes('bounc') || rowStatus.includes('fail')) {
        reversedCount += 1;
        items.push({
          rowIndex: i,
          accountOrPhone: acctRaw,
          amountCents: amtCents,
          bankFeeCents: feeCents,
          reference: ref,
          status: 'REVERSED',
          matchedEntryId: matched?.id ?? null,
          matchedStaffName: matched?.fullName ?? null,
        });
      } else if (!matched) {
        unmatchedCount += 1;
        items.push({
          rowIndex: i,
          accountOrPhone: acctRaw,
          amountCents: amtCents,
          bankFeeCents: feeCents,
          reference: ref,
          status: 'UNMATCHED',
          matchedEntryId: null,
          matchedStaffName: null,
        });
      } else if (amtCents === matched.netPayCents) {
        matchedCount += 1;
        items.push({
          rowIndex: i,
          accountOrPhone: acctRaw,
          amountCents: amtCents,
          bankFeeCents: feeCents,
          reference: ref,
          status: 'MATCHED',
          matchedEntryId: matched.id,
          matchedStaffName: matched.fullName,
        });
      } else {
        unmatchedCount += 1;
        items.push({
          rowIndex: i,
          accountOrPhone: acctRaw,
          amountCents: amtCents,
          bankFeeCents: feeCents,
          reference: ref,
          status: 'AMOUNT_MISMATCH',
          matchedEntryId: matched.id,
          matchedStaffName: matched.fullName,
        });
      }
    }

    const now = new Date().toISOString();
    const record = this.repo.transaction(() => {
      const saved = this.repo.insertReconciliation({
        id: generateUuid(),
        organizationId,
        schoolId,
        runId,
        statementReference,
        matchedCount,
        unmatchedCount,
        reversedCount,
        totalBankFeesCents,
        items,
        createdBy: ctx.userId,
        createdAt: now,
      });

      if (this.postLedgerJournal && totalBankFeesCents > 0) {
        this.postLedgerJournal({
          organizationId,
          schoolId,
          campusId: run.campusId,
          entryDate: now.slice(0, 10),
          sourceType: 'PAYROLL_REMITTANCE',
          sourceId: saved.id,
          idempotencyKey: `payroll:bankfees:${run.id}:${statementReference}`,
          reference: statementReference,
          description: `Bank/M-Pesa disbursement fees for ${run.runNumber}`,
          actorUserId: ctx.userId,
          lines: [
            { accountCode: '5210', debitCents: totalBankFeesCents, creditCents: 0, description: 'Payroll bank & M-Pesa transfer fees' },
            { accountCode: '1110', debitCents: 0, creditCents: totalBankFeesCents, description: `Fees per ${statementReference}` },
          ],
        });
      }

      return saved;
    });

    this.audit.record({
      organizationId,
      schoolId,
      campusId: run.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.reconciliation.imported',
      entityType: 'payroll_reconciliation',
      entityId: record.id,
      metadata: { runId, matchedCount, unmatchedCount, reversedCount, totalBankFeesCents },
      requestId: ctx.requestId,
    });
    return record;
  }

  /**
   * Records proof of payment for a statutory authority (PRN / SF24 / SHA receipt)
   * and posts DR liability (2120–2150) / CR 1110 Bank atomically.
   */
  public recordRemittance(
    ctx: AuthzContext,
    runId: string,
    input: {
      authority: RemittanceAuthority;
      amountCents: number;
      referenceNumber: string;
      paidDate: string;
      notes?: string;
    }
  ): PayrollStatutoryRemittanceRecord {
    assertPayrollApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);
    if (run.status !== 'PAID') {
      throw new ApiError(409, 'RUN_NOT_PAID', 'Remittances can only be recorded after a payroll run is PAID.');
    }

    const liabilityAccount = AUTHORITY_GL_ACCOUNT[input.authority];
    const now = new Date().toISOString();

    const record = this.repo.transaction(() => {
      const saved = this.repo.insertRemittance({
        id: generateUuid(),
        organizationId,
        schoolId,
        runId,
        authority: input.authority,
        amountCents: input.amountCents,
        referenceNumber: input.referenceNumber,
        paidDate: input.paidDate,
        notes: input.notes ?? null,
        recordedBy: ctx.userId,
        createdAt: now,
      });

      if (this.postLedgerJournal) {
        this.postLedgerJournal({
          organizationId,
          schoolId,
          campusId: run.campusId,
          entryDate: input.paidDate,
          sourceType: 'PAYROLL_REMITTANCE',
          sourceId: saved.id,
          idempotencyKey: `payroll:remit:${run.id}:${input.authority}:${input.referenceNumber}`,
          reference: input.referenceNumber,
          description: `${input.authority} remittance for ${run.runNumber} (ref: ${input.referenceNumber})`,
          actorUserId: ctx.userId,
          lines: [
            { accountCode: liabilityAccount, debitCents: input.amountCents, creditCents: 0, description: `Settle ${input.authority} liability` },
            { accountCode: '1110', debitCents: 0, creditCents: input.amountCents, description: `Remittance ${input.referenceNumber}` },
          ],
        });
      }

      return saved;
    });

    this.audit.record({
      organizationId,
      schoolId,
      campusId: run.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.remittance.recorded',
      entityType: 'payroll_remittance',
      entityId: record.id,
      metadata: { runId, authority: input.authority, amountCents: input.amountCents, referenceNumber: input.referenceNumber },
      requestId: ctx.requestId,
    });
    this.events.emit({
      name: 'payroll.statutory_remitted',
      occurredAt: now,
      requestId: ctx.requestId,
      actorUserId: ctx.userId,
      organizationId,
      schoolId,
      campusId: run.campusId,
      payload: { schoolId, runId, authority: input.authority },
    });
    return record;
  }

  /**
   * Computes expected vs. remitted statutory totals for a run.
   */
  public getReconciliationSummary(ctx: AuthzContext, runId: string) {
    assertPayrollRead(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const run = this.repo.findRunById(schoolId, runId);
    if (!run) throw new ApiError(404, 'PAYROLL_RUN_NOT_FOUND', 'Payroll run not found.');
    assertPayrollCampusAccess(ctx, run.campusId);

    const settings = this.repo.getSettings(schoolId, organizationId);
    const entries = this.repo.listEntriesByRun(schoolId, runId);
    const remittances = this.repo.listRemittances(schoolId, runId);
    const reconciliations = this.repo.listReconciliations(schoolId, runId);

    const sumE = (fn: (e: typeof entries[number]) => number) => entries.reduce((a, e) => a + fn(e), 0);
    const remittedByAuth = (auth: RemittanceAuthority) =>
      remittances.filter((r) => r.authority === auth).reduce((a, r) => a + r.amountCents, 0);

    const isEntryRba = (e: typeof entries[number]) =>
      (e.nssfTier2Destination ?? (settings.nssfTier2ContractedOut ? 'RBA_SCHEME' : 'NSSF')) ===
      'RBA_SCHEME';

    const empNssf = sumE((e) => (isEntryRba(e) ? e.nssfTier1EmployeeCents : e.nssfTotalEmployeeCents));
    const emprNssf = sumE((e) => (isEntryRba(e) ? e.nssfTier1EmployerCents : e.nssfTotalEmployerCents));
    const rbaTier2 = sumE((e) =>
      isEntryRba(e) ? e.nssfTier2EmployeeCents + e.nssfTier2EmployerCents : 0
    );
    const rbaTotal =
      sumE((e) => e.voluntaryPensionCents + sumPreTaxCustomDeductions(e) + e.employerRbaMatchCents) +
      rbaTier2;

    const authorities: Array<{ authority: RemittanceAuthority; label: string; expectedCents: number }> = [
      { authority: 'KRA_PAYE', label: 'KRA PAYE (2120)', expectedCents: sumE((e) => e.netPayeCents) },
      { authority: 'KRA_AHL', label: 'KRA Housing Levy 3% (2125)', expectedCents: sumE((e) => e.housingLevyEmployeeCents + e.housingLevyEmployerCents) },
      { authority: 'NSSF', label: 'NSSF (2130)', expectedCents: empNssf + emprNssf },
      { authority: 'SHA_SHIF', label: 'SHA / SHIF 2.75% (2135)', expectedCents: sumE((e) => e.shifEmployeeCents) },
      { authority: 'RBA_PENSION', label: 'RBA Pension (2140)', expectedCents: rbaTotal },
      { authority: 'NITA', label: 'NITA Levy (2145)', expectedCents: sumE((e) => e.nitaEmployerLevyCents) },
      {
        authority: 'HELB_SACCO',
        label: 'HELB / Sacco / 3rd Party (2150)',
        expectedCents: sumE((e) => e.helbDeductionCents + e.saccoDeductionCents + e.postRetirementMedicalFundCents + e.otherPostTaxDeductionsCents),
      },
    ];

    const statutoryRows = authorities
      .filter((a) => a.expectedCents > 0 || remittedByAuth(a.authority) > 0)
      .map((a) => {
        const remittedCents = remittedByAuth(a.authority);
        return {
          ...a,
          remittedCents,
          varianceCents: a.expectedCents - remittedCents,
        };
      });

    const bouncedEntries = entries.filter((e) => e.disbursementStatus === 'BOUNCED');
    const bouncedOpenCount = bouncedEntries.length;
    const bouncedNetPayTotalCents = bouncedEntries.reduce((a, e) => a + e.netPayCents, 0);
    const totalVarianceCents = statutoryRows.reduce((a, r) => a + Math.abs(r.varianceCents), 0);
    const hasStatementIssues = reconciliations.some((r) => r.unmatchedCount > 0 || r.reversedCount > 0);

    const reconciliationStatus: ReconciliationStatus = run.isReconciled
      ? 'RECONCILED'
      : bouncedOpenCount > 0 || totalVarianceCents > 0 || hasStatementIssues
        ? 'VARIANCE_FLAGGED'
        : remittances.length > 0 || reconciliations.length > 0
          ? 'IN_PROGRESS'
          : 'UNRECONCILED';

    const ledgerClearingBalances = this.getLedgerAccountBalanceCents
      ? Object.fromEntries(
          CLEARING_GL_ACCOUNTS.map((code) => [code, this.getLedgerAccountBalanceCents!(schoolId, code)])
        )
      : undefined;

    return {
      runId: run.id,
      isReconciled: run.isReconciled,
      reconciliationStatus,
      bouncedOpenCount,
      bouncedNetPayTotalCents,
      totalVarianceCents,
      canFinalize: run.status === 'PAID' && !run.isReconciled && bouncedOpenCount === 0 && totalVarianceCents === 0,
      ledgerClearingBalances,
      statutoryRows,
      reconciliations,
      remittances,
    };
  }

  public finalizeReconciliation(
    ctx: AuthzContext,
    runId: string,
    options?: { signOffNotes?: string; acknowledgeBouncedLiability?: boolean }
  ) {
    assertPayrollApprove(ctx);
    const { organizationId, schoolId } = requireSchoolContext(ctx);
    const summary = this.getReconciliationSummary(ctx, runId);
    if (summary.isReconciled) {
      throw new ApiError(409, 'ALREADY_RECONCILED', 'This payroll run is already reconciled and locked.');
    }
    const run = this.repo.findRunById(schoolId, runId);
    if (!run || run.status !== 'PAID') {
      throw new ApiError(409, 'RUN_NOT_PAID', 'Only PAID payroll runs can be reconciled and locked.');
    }
    if (summary.bouncedOpenCount > 0 && !options?.acknowledgeBouncedLiability) {
      throw new ApiError(
        409,
        'OPEN_BOUNCED_ENTRIES',
        `Resolve ${summary.bouncedOpenCount} bounced salary entry(s) or explicitly acknowledge the unclaimed liability on 2115 before finalizing.`
      );
    }
    if (summary.totalVarianceCents > 0) {
      throw new ApiError(
        409,
        'STATUTORY_VARIANCE_OPEN',
        'All statutory remittances (PAYE, AHL, NSSF, SHIF, RBA, NITA, HELB/Sacco) must match expected liabilities with zero variance before finalizing.'
      );
    }

    if (this.getLedgerAccountBalanceCents && summary.ledgerClearingBalances) {
      const unpaidApprovedNetPayCents = this.repo
        .listRuns(schoolId)
        .filter((r) => r.status === 'APPROVED')
        .reduce((a, r) => a + r.totalNetCents, 0);
      const balance2110 = summary.ledgerClearingBalances['2110'] ?? 0;
      if (balance2110 > unpaidApprovedNetPayCents) {
        throw new ApiError(
          409,
          'OPEN_NET_SALARIES_CLEARING',
          'GL account 2110 (Net Salaries Payable) still carries an uncleared balance for disbursed salaries.'
        );
      }
      if (summary.bouncedOpenCount > 0) {
        const balance2115 = summary.ledgerClearingBalances['2115'] ?? 0;
        if (balance2115 < summary.bouncedNetPayTotalCents) {
          throw new ApiError(
            409,
            'BOUNCED_GL_MISMATCH',
            'GL account 2115 (Returned Salaries Payable) does not match the open bounced salary liability.'
          );
        }
      }
    }

    const now = new Date().toISOString();
    const noteSuffix = options?.signOffNotes?.trim() ? ` Notes: ${options.signOffNotes.trim()}` : '';
    const comment =
      summary.bouncedOpenCount > 0
        ? `3-way reconciliation verified with ${summary.bouncedOpenCount} acknowledged bounced salary liability on GL 2115.${noteSuffix}`
        : `3-way reconciliation verified with zero clearing variance.${noteSuffix}`;

    const updated = this.repo.updateRun(schoolId, runId, {
      isReconciled: true,
      reconciledAt: now,
      reconciledBy: ctx.userId,
    })!;
    this.repo.appendReview({
      id: generateUuid(),
      organizationId,
      schoolId,
      runId,
      action: 'RECONCILED',
      actorUserId: ctx.userId,
      comment,
      metadata: {
        reconciledAt: now,
        acknowledgeBouncedLiability: Boolean(options?.acknowledgeBouncedLiability),
        bouncedOpenCount: summary.bouncedOpenCount,
        bouncedNetPayTotalCents: summary.bouncedNetPayTotalCents,
        signOffNotes: options?.signOffNotes?.trim() || null,
      },
      createdAt: now,
    });
    this.audit.record({
      organizationId,
      schoolId,
      campusId: updated.campusId,
      actorUserId: ctx.userId,
      action: 'payroll.run.reconciled',
      entityType: 'payroll_run',
      entityId: runId,
      metadata: {
        reconciledAt: now,
        acknowledgeBouncedLiability: Boolean(options?.acknowledgeBouncedLiability),
        bouncedOpenCount: summary.bouncedOpenCount,
      },
      requestId: ctx.requestId,
    });
    return updated;
  }
}
