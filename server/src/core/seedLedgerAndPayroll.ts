import { encryptSecret, generateUuid } from './crypto.ts';
import type { DarasaDatabase } from './db.ts';
import type { LedgerRepository, LedgerService } from '../modules/ledger/index.ts';
import type {
  PayrollRepository,
  PayrollStorageService,
  PayslipPdfEngine,
} from '../modules/payroll/index.ts';
import {
  calculateKenyaPayroll,
  calculateProration,
  KENYA_2026_STATUTORY_CONFIG,
  maskTail,
  PAYSLIP_TEMPLATE_VERSION,
  prorateAmountCents,
} from '../modules/payroll/index.ts';

export async function seedLedgerAndPayrollIfEmpty(input: {
  db: DarasaDatabase;
  encryptionKey: Buffer;
  ledgerRepo: LedgerRepository;
  ledger: LedgerService;
  payrollRepo: PayrollRepository;
  payrollStorage: PayrollStorageService;
  payrollPdf: PayslipPdfEngine;
}): Promise<void> {
  const { db, encryptionKey, ledgerRepo, ledger, payrollRepo, payrollStorage, payrollPdf } = input;
  const schools = db.tables.schools.filter((s) => s.deletedAt === null);
  if (schools.length === 0) return;

  const now = new Date();
  const currentYear = now.getUTCFullYear();
  const currentMonth = now.getUTCMonth() + 1;
  const nowIso = now.toISOString();

  // Pick a prior month for a sample PAID payroll run so P9A & GL immediately show history
  const prevMonth = currentMonth === 1 ? 12 : currentMonth - 1;
  const prevYear = currentMonth === 1 ? currentYear - 1 : currentYear;

  for (const school of schools) {
    const orgId = school.organizationId;
    const schoolId = school.id;

    // 1. Seed Kenyan school Chart of Accounts & open fiscal periods (all of 2026 + current)
    ledger.ensureStandardCoa(orgId, schoolId);
    const seedTaxYear = 2026;
    for (let mo = 1; mo <= 12; mo += 1) {
      ledgerRepo.ensureOpenPeriod(orgId, schoolId, seedTaxYear, mo);
    }
    for (const [yr, mo] of [
      [prevYear, prevMonth],
      [currentYear, currentMonth],
    ] as const) {
      ledgerRepo.ensureOpenPeriod(orgId, schoolId, yr, mo);
    }

    // Seed opening balance journal once if no journals exist yet for this school
    const existingJournals = ledgerRepo.store.journalEntries.filter((j) => j.schoolId === schoolId);
    const adminUser = db.tables.users.find((u) => u.isPlatformAdmin) ?? db.tables.users[0];
    const actorId = adminUser?.id ?? schoolId;

    if (existingJournals.length === 0) {
      ledger.postSystemJournal({
        organizationId: orgId,
        schoolId,
        campusId: null,
        entryDate: `${seedTaxYear}-01-01`,
        sourceType: 'OPENING_BALANCE',
        sourceId: schoolId,
        idempotencyKey: `seed:opening-balance:${schoolId}`,
        reference: 'OB-2026',
        description: 'Opening cash, bank & accumulated fund balances',
        actorUserId: actorId,
        lines: [
          { accountCode: '1110', debitCents: 2_500_000_000, creditCents: 0, description: 'Opening Bank Balance (KES 25,000,000)' },
          { accountCode: '1120', debitCents: 150_000_000, creditCents: 0, description: 'Opening M-Pesa Paybill Float' },
          { accountCode: '1210', debitCents: 220_000_000, creditCents: 0, description: 'Opening Student Fees Receivable' },
          { accountCode: '3100', debitCents: 0, creditCents: 2_870_000_000, description: 'Opening School Accumulated Fund' },
        ],
      });
    }

    // 2. Seed School Payroll Settings if missing
    if (!payrollRepo.store.settings.some((s) => s.schoolId === schoolId)) {
      payrollRepo.upsertSettings({
        schoolId,
        organizationId: orgId,
        employerKraPin: 'P051234567K',
        employerNssfCode: 'NSSF-20491',
        employerShaCode: 'SHA-88120',
        nssfTier2ContractedOut: false,
        rbaSchemeName: 'Darasa Staff Pension Scheme',
        rbaSchemeRegNumber: 'RBA/04192',
        prorationBasis: 'ACTUAL_CALENDAR_DAYS',
        enforcePayrollMakerChecker: true,
        defaultBankCode: '01',
        defaultBankAccountMasked: '********4810',
        updatedAt: nowIso,
      });
    }

    // 3. Seed Staff Payroll Profiles for existing active staff in this school
    const staffList = db.tables.staffProfiles.filter(
      (s) => s.schoolId === schoolId && s.deletedAt === null && s.status !== 'INACTIVE'
    );
    if (staffList.length === 0) continue;

    if (payrollRepo.listProfiles(schoolId).length === 0) {
      const bankPool = [
        { code: '01', branch: '01100', acct: '1102345678901' }, // KCB 13 digits
        { code: '68', branch: '68001', acct: '0170192837465' }, // Equity 13 digits
        { code: '11', branch: '11002', acct: '01128493028194' }, // Co-op 14 digits
        { code: '03', branch: '03001', acct: '2039481029' }, // Absa 10 digits
      ];
      const salaryTiers = [
        { basic: 14_500_000, house: 3_000_000, trans: 1_500_000 },
        { basic: 9_800_000, house: 2_000_000, trans: 1_000_000 },
        { basic: 7_500_000, house: 1_500_000, trans: 800_000 },
        { basic: 6_200_000, house: 1_200_000, trans: 600_000 },
        { basic: 4_800_000, house: 800_000, trans: 500_000 },
        { basic: 3_200_000, house: 500_000, trans: 300_000 },
      ];

      staffList.slice(0, 12).forEach((staff, idx) => {
        const tier = salaryTiers[idx % salaryTiers.length];
        const bank = bankPool[idx % bankPool.length];
        const isMpesa = idx === 5;
        const nssfPlain = `20${String(10000000 + idx * 123456).slice(0, 8)}`;
        const shaPlain = `SH${String(90000000 + idx * 54321).slice(0, 8)}`;
        const mpesaPlain = `0712${String(100000 + idx * 7777).slice(0, 6)}`;
        const synthKra = staff.kraPin || `A00${String(123456 + idx * 1111).slice(0, 6)}${String.fromCharCode(65 + (idx % 26))}`;

        payrollRepo.upsertProfile({
          id: generateUuid(),
          organizationId: orgId,
          schoolId,
          campusId: staff.campusId,
          staffId: staff.id,
          userId: staff.userId ?? null,
          basicSalaryCents: tier.basic,
          housingAllowanceCents: tier.house,
          transportAllowanceCents: tier.trans,
          otherAllowancesCents: idx % 3 === 0 ? 500_000 : 0,
          isResident: true,
          isPrimaryEmployee: true,
          hasDisabilityExemption: false,
          disabilityCertificateRef: null,
          nssfNumberEncrypted: encryptSecret(nssfPlain, encryptionKey),
          nssfNumberMasked: maskTail(nssfPlain, 4),
          shaNumberEncrypted: encryptSecret(shaPlain, encryptionKey),
          shaNumberMasked: maskTail(shaPlain, 4),
          helbAccountEncrypted: idx % 4 === 0 ? encryptSecret(`H${idx + 100452}`, encryptionKey) : null,
          helbAccountMasked: idx % 4 === 0 ? maskTail(`H${idx + 100452}`, 4) : null,
          kraPinOverride: synthKra,
          paymentChannel: isMpesa ? 'MPESA' : 'BANK',
          bankCode: isMpesa ? null : bank.code,
          bankBranchCode: isMpesa ? null : bank.branch,
          bankAccountEncrypted: isMpesa ? null : encryptSecret(bank.acct, encryptionKey),
          bankAccountMasked: isMpesa ? null : maskTail(bank.acct, 4),
          mpesaPhoneEncrypted: isMpesa ? encryptSecret(mpesaPlain, encryptionKey) : null,
          mpesaPhoneMasked: isMpesa ? maskTail(mpesaPlain, 4) : null,
          voluntaryPensionCents: idx === 0 ? 500_000 : 0,
          employerRbaMatchCents: idx === 0 ? 500_000 : 0,
          postRetirementMedicalFundCents: idx === 0 ? 300_000 : 0,
          mortgageInterestCents: idx === 1 ? 1_200_000 : 0, // KES 12,000/mo sample owner-occupied mortgage interest
          qualifyingInsurancePremiumCents: idx % 3 === 0 ? 400_000 : 0,
          monthlyHelbCents: idx % 4 === 0 ? 250_000 : 0,
          monthlySaccoCents: idx % 2 === 0 ? 300_000 : 0,
          isActive: true,
          updatedBy: actorId,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      });
    }

    // 4. Seed one sample active staff loan
    if (payrollRepo.listLoans(schoolId).length === 0 && staffList.length > 0) {
      const target = staffList[0];
      payrollRepo.insertLoan({
        id: generateUuid(),
        organizationId: orgId,
        schoolId,
        campusId: target.campusId,
        staffId: target.id,
        staffName: target.fullName,
        loanType: 'SALARY_ADVANCE',
        description: 'Medical Emergency Salary Advance',
        principalCents: 3_000_000,
        remainingBalanceCents: 2_000_000,
        monthlyInstallmentCents: 500_000,
        disbursedDate: `${seedTaxYear}-01-05`,
        status: 'ACTIVE',
        createdBy: actorId,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    // 5. Seed PAID payroll runs covering the ENTIRE 2026 tax year (Jan–Dec 2026) idempotently
    const profiles = payrollRepo.listProfiles(schoolId).filter((p) => p.isActive);
    if (profiles.length === 0) continue;

    const existingRuns = payrollRepo.listRuns(schoolId);
    const existingPeriodKeys = new Set(
      existingRuns
        .filter((r) => r.status !== 'VOIDED')
        .map((r) => `${r.periodYear}-${String(r.periodMonth).padStart(2, '0')}`)
    );

    const settings = payrollRepo.getSettings(schoolId, orgId);
    const staffById = new Map(staffList.map((s) => [s.id, s]));

    // Ensure at least one staff profile demonstrates owner-occupied interest (Col I) when missing
    const secondProfile = profiles[1];
    if (secondProfile && secondProfile.mortgageInterestCents === 0 && !existingPeriodKeys.has('2026-01')) {
      secondProfile.mortgageInterestCents = 1_200_000;
      payrollRepo.upsertProfile({ ...secondProfile, updatedAt: nowIso });
    }

    for (let month = 1; month <= 12; month += 1) {
      const periodKey = `${seedTaxYear}-${String(month).padStart(2, '0')}`;
      if (existingPeriodKeys.has(periodKey)) continue;

      const runId = generateUuid();
      const runNumber = payrollRepo.nextRunNumber(schoolId, seedTaxYear, month);
      const paidDate = `${seedTaxYear}-${String(month).padStart(2, '0')}-28`;
      const paidIso = `${paidDate}T14:00:00.000Z`;

      const entries = profiles.map((p, idx) => {
        const staff = staffById.get(p.staffId);
        if (!staff) return null;
        const proration = calculateProration({
          periodYear: seedTaxYear,
          periodMonth: month,
          unpaidLeaveDays: 0,
          basis: settings.prorationBasis,
        });
        const pBasic = prorateAmountCents(p.basicSalaryCents, proration);
        const pHouse = prorateAmountCents(p.housingAllowanceCents, proration);
        const pTrans = prorateAmountCents(p.transportAllowanceCents, proration);
        const pOther = prorateAmountCents(p.otherAllowancesCents, proration);

        // Realistic seasonal variations across 2026 (matches real school payroll cycles & P9A samples)
        const leavePayCents = month === 1 ? (idx === 0 ? 1_800_000 : idx % 3 === 0 ? 900_000 : 0) : 0;
        const overtimeCents = month === 8 ? (idx % 2 === 0 ? 1_000_000 : 500_000) : 0;
        const bonusCents = month === 12 ? Math.round(pBasic * 0.1) : 0;
        const nonCashBenefitsCents = idx === 0 ? 250_000 : 0; // KES 2,500/mo sample non-cash benefit (Col B)

        const cashGross = pBasic + pHouse + pTrans + pOther + overtimeCents + bonusCents + leavePayCents;
        const calc = calculateKenyaPayroll(
          {
            grossPayCents: cashGross,
            pensionablePayCents: pBasic + pHouse,
            nonCashBenefitsCents,
            nssfTier1Only: settings.nssfTier2ContractedOut,
            isResident: p.isResident,
            hasDisabilityExemption: p.hasDisabilityExemption,
            voluntaryPensionCents: p.voluntaryPensionCents,
            employerRbaMatchCents: p.employerRbaMatchCents,
            postRetirementMedicalFundCents: p.postRetirementMedicalFundCents,
            mortgageInterestCents: p.mortgageInterestCents,
            qualifyingInsurancePremiumCents: p.qualifyingInsurancePremiumCents,
            helbDeductionCents: p.monthlyHelbCents,
            saccoDeductionCents: p.monthlySaccoCents,
          },
          KENYA_2026_STATUTORY_CONFIG
        );
        const parts = staff.fullName.trim().split(/\s+/);
        const entryId = generateUuid();
        const verificationHash = payrollStorage.signVerificationHash(
          runId,
          entryId,
          calc.netPayCents,
          generateUuid()
        );
        return {
          id: entryId,
          organizationId: orgId,
          schoolId,
          campusId: staff.campusId,
          runId,
          staffId: staff.id,
          userId: staff.userId ?? null,
          staffNumber: staff.staffNumber,
          fullName: staff.fullName,
          firstName: parts.slice(0, -1).join(' ') || parts[0],
          lastName: parts[parts.length - 1] || parts[0],
          department: staff.department ?? null,
          designation: staff.designation ?? null,
          nationalIdNumber: staff.nationalIdNumber ?? '30123456',
          kraPin: (p.kraPinOverride || staff.kraPin || 'A001234567Z').toUpperCase(),
          nssfNumber: payrollRepo.decrypt(p.nssfNumberEncrypted) ?? '',
          shaNumber: payrollRepo.decrypt(p.shaNumberEncrypted) ?? '',
          isResident: p.isResident,
          isPrimaryEmployee: p.isPrimaryEmployee,
          hasDisabilityExemption: p.hasDisabilityExemption,
          paymentChannel: p.paymentChannel,
          bankCode: p.bankCode,
          bankBranchCode: p.bankBranchCode,
          bankAccountEncrypted: p.bankAccountEncrypted,
          bankAccountMasked: p.bankAccountMasked,
          mpesaPhoneEncrypted: p.mpesaPhoneEncrypted,
          mpesaPhoneMasked: p.mpesaPhoneMasked,
          totalPeriodDays: proration.totalPeriodDays,
          employedDays: proration.employedDays,
          unpaidLeaveDays: 0,
          payableDays: proration.payableDays,
          isProrated: false,
          baseBasicSalaryCents: p.basicSalaryCents,
          baseHousingAllowanceCents: p.housingAllowanceCents,
          baseTransportAllowanceCents: p.transportAllowanceCents,
          baseOtherAllowancesCents: p.otherAllowancesCents,
          proratedBasicSalaryCents: pBasic,
          proratedHousingAllowanceCents: pHouse,
          proratedTransportAllowanceCents: pTrans,
          proratedOtherAllowancesCents: pOther,
          overtimeCents,
          bonusCents,
          leavePayCents,
          nonCashBenefitsCents,
          unpaidLeaveDeductionCents: 0,
          scheduledLoanIds: [] as string[],
          lineItems: [],
          ...calc,
          adjustmentNote:
            month === 1 && leavePayCents > 0
              ? 'Term 1 leave allowance'
              : month === 8 && overtimeCents > 0
                ? 'Mid-year extra duties'
                : month === 12 && bonusCents > 0
                  ? 'Annual festive bonus'
                  : null,
          disbursementStatus: 'DISBURSED' as const,
          bouncedAt: null,
          bouncedBy: null,
          bounceReason: null,
          reissuedAt: null,
          reissuedBy: null,
          reissueReference: null,
          payslipStatus: 'GENERATED' as const,
          payslipStorageKey: payrollStorage.buildPayslipKey(schoolId, seedTaxYear, month, staff.id),
          payslipGeneratedAt: paidIso,
          payslipTemplateVersion: PAYSLIP_TEMPLATE_VERSION,
          payslipError: null,
          verificationHash,
          createdAt: paidIso,
          updatedAt: paidIso,
        };
      }).filter((e): e is NonNullable<typeof e> => e !== null);

      if (entries.length === 0) continue;

      const sum = (fn: (e: typeof entries[number]) => number) =>
        entries.reduce((a, e) => a + fn(e), 0);

      const run = {
        id: runId,
        organizationId: orgId,
        schoolId,
        campusId: null,
        runNumber,
        periodYear: seedTaxYear,
        periodMonth: month,
        status: 'PAID' as const,
        isReconciled: month < 12,
        reconciledAt: month < 12 ? paidIso : null,
        reconciledBy: month < 12 ? actorId : null,
        rateConfigId: KENYA_2026_STATUTORY_CONFIG.id,
        prorationBasis: settings.prorationBasis,
        notes: `Seeded 2026 payroll run (${seedTaxYear}-${String(month).padStart(2, '0')}) for full-year KRA Form P9A.`,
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
        createdBy: actorId,
        submittedBy: actorId,
        submittedAt: paidIso,
        returnedBy: null,
        returnedAt: null,
        returnReason: null,
        flaggedEntryIds: [],
        approvedBy: actorId,
        approvedAt: paidIso,
        paidBy: actorId,
        paidAt: paidIso,
        disbursementReference: `EFT-KCB-${seedTaxYear}${String(month).padStart(2, '0')}`,
        voidedBy: null,
        voidedAt: null,
        voidReason: null,
        createdAt: paidIso,
        updatedAt: paidIso,
      };

      payrollRepo.insertRun(run, entries, {
        id: generateUuid(),
        organizationId: orgId,
        schoolId,
        runId,
        action: 'PAID',
        actorUserId: actorId,
        comment: `Disbursed via ${run.disbursementReference}`,
        metadata: { seeded: true, taxYear: seedTaxYear },
        createdAt: paidIso,
      });

      // Render sample PDF payslips for December (or when missing on disk for latest run)
      if (month === 12) {
        for (const entry of entries) {
          try {
            const pdfBuf = await payrollPdf.renderPayslipPdf({
              schoolName: school.name,
              settings,
              run,
              entry,
            });
            if (entry.payslipStorageKey) {
              payrollStorage.writePdfAtomic(entry.payslipStorageKey, pdfBuf);
            }
          } catch {
            // Non-fatal in seed
          }
        }
      }

      // Post balanced accrual & payment journals to General Ledger
      const emprNssf = sum((e) => e.nssfTotalEmployerCents);
      const emprAhl = sum((e) => e.housingLevyEmployerCents);
      const emprRba = sum((e) => e.employerRbaMatchCents);
      const nita = sum((e) => e.nitaEmployerLevyCents);
      const emprTotal = emprNssf + emprAhl + emprRba + nita;
      const empNssf = sum((e) => e.nssfTotalEmployeeCents);
      const empAhl = sum((e) => e.housingLevyEmployeeCents);
      const rbaPayable = sum((e) => e.voluntaryPensionCents + e.employerRbaMatchCents);
      const thirdParty = sum(
        (e) =>
          e.helbDeductionCents +
          e.saccoDeductionCents +
          e.postRetirementMedicalFundCents +
          e.otherPostTaxDeductionsCents
      );

      ledger.postSystemJournal({
        organizationId: orgId,
        schoolId,
        campusId: null,
        entryDate: paidDate,
        sourceType: 'PAYROLL_ACCRUAL',
        sourceId: run.id,
        idempotencyKey: `payroll:accrual:${run.id}`,
        reference: run.runNumber,
        description: `Payroll accrual for ${run.runNumber}`,
        actorUserId: actorId,
        lines: [
          { accountCode: '5100', debitCents: run.totalGrossCents, creditCents: 0, description: 'Gross salaries & allowances' },
          ...(emprTotal > 0 ? [{ accountCode: '5110', debitCents: emprTotal, creditCents: 0, description: 'Employer statutory & RBA contributions' }] : []),
          ...(run.totalNetCents > 0 ? [{ accountCode: '2110', debitCents: 0, creditCents: run.totalNetCents, description: 'Net salaries payable' }] : []),
          ...(run.totalPayeCents > 0 ? [{ accountCode: '2120', debitCents: 0, creditCents: run.totalPayeCents, description: 'PAYE payable' }] : []),
          ...(empAhl + emprAhl > 0 ? [{ accountCode: '2125', debitCents: 0, creditCents: empAhl + emprAhl, description: 'AHL payable' }] : []),
          ...(empNssf + emprNssf > 0 ? [{ accountCode: '2130', debitCents: 0, creditCents: empNssf + emprNssf, description: 'NSSF payable' }] : []),
          ...(run.totalShifCents > 0 ? [{ accountCode: '2135', debitCents: 0, creditCents: run.totalShifCents, description: 'SHA/SHIF payable' }] : []),
          ...(rbaPayable > 0 ? [{ accountCode: '2140', debitCents: 0, creditCents: rbaPayable, description: 'RBA pension payable' }] : []),
          ...(nita > 0 ? [{ accountCode: '2145', debitCents: 0, creditCents: nita, description: 'NITA levy payable' }] : []),
          ...(thirdParty > 0 ? [{ accountCode: '2150', debitCents: 0, creditCents: thirdParty, description: 'HELB, Sacco & medical fund' }] : []),
        ],
      });

      ledger.postSystemJournal({
        organizationId: orgId,
        schoolId,
        campusId: null,
        entryDate: paidDate,
        sourceType: 'PAYROLL_PAYMENT',
        sourceId: run.id,
        idempotencyKey: `payroll:payment:${run.id}`,
        reference: run.disbursementReference,
        description: `Payroll disbursement ${run.runNumber}`,
        actorUserId: actorId,
        lines: [
          { accountCode: '2110', debitCents: run.totalNetCents, creditCents: 0, description: 'Settle net salaries payable' },
          { accountCode: '1110', debitCents: 0, creditCents: run.totalNetCents, description: `Disbursement ${run.disbursementReference}` },
        ],
      });
    }
  }
}
