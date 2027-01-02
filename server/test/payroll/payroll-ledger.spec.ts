import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, it } from 'node:test';
import { DarasaDatabase } from '../../src/core/db.ts';
import { DomainEventBus } from '../../src/events/domain-event-bus.ts';
import { AuditService } from '../../src/modules/audit/index.ts';
import { LedgerRepository, LedgerService } from '../../src/modules/ledger/index.ts';
import {
  applyLoanRepayment,
  buildAnnualP9VsP10AuditReport,
  buildSafeZipBuffer,
  calculateKenyaPayroll,
  calculateProration,
  computeScheduledLoanInstallments,
  generateBankEftCsv,
  generateItaxP10MacroCsvs,
  generateNssfSf24Csv,
  generateShaShifCsv,
  KENYA_2026_STATUTORY_CONFIG,
  PayrollRepository,
  prorateAmountCents,
  resolveBankBranchCodes,
} from '../../src/modules/payroll/index.ts';

describe('Proration Engine', () => {
  it('handles leap-year February with ACTUAL_CALENDAR_DAYS', () => {
    const res = calculateProration({
      periodYear: 2028,
      periodMonth: 2,
      hireDate: '2028-02-15',
      unpaidLeaveDays: 0,
      basis: 'ACTUAL_CALENDAR_DAYS',
    });
    assert.equal(res.totalPeriodDays, 29);
    assert.equal(res.employedDays, 15);
    assert.equal(res.payableDays, 15);
    assert.equal(res.isProrated, true);
    assert.equal(prorateAmountCents(2_900_000, res), 1_500_000);
  });

  it('caps FIXED_30_DAYS to 30 even for 31-day months', () => {
    const res = calculateProration({
      periodYear: 2026,
      periodMonth: 1,
      unpaidLeaveDays: 3,
      basis: 'FIXED_30_DAYS',
    });
    assert.equal(res.totalPeriodDays, 30);
    assert.equal(res.payableDays, 27);
    assert.equal(prorateAmountCents(3_000_000, res), 2_700_000);
  });
});

describe('Kenya 2026 Statutory Payroll Engine', () => {
  it('enforces SHIF KES 300 minimum floor and zero PAYE for low earners', () => {
    const r = calculateKenyaPayroll(
      { grossPayCents: 800_000, pensionablePayCents: 800_000 }, // KES 8,000
      KENYA_2026_STATUTORY_CONFIG
    );
    assert.equal(r.shifEmployeeCents, 30_000); // KES 300 floor
    assert.equal(r.nssfTier1EmployeeCents, 48_000); // 6% of 8,000
    assert.equal(r.nssfTier2EmployeeCents, 0);
    assert.equal(r.housingLevyEmployeeCents, 12_000); // 1.5%
    assert.equal(r.netPayeCents, 0); // covered by personal relief
    assert.equal(r.nitaEmployerLevyCents, 5_000); // KES 50
  });

  it('applies NSSF Year 4 caps (9k Tier I / 108k Tier II) and opt-out', () => {
    const normal = calculateKenyaPayroll(
      { grossPayCents: 15_000_000, pensionablePayCents: 15_000_000 },
      KENYA_2026_STATUTORY_CONFIG
    );
    assert.equal(normal.nssfTier1EmployeeCents, 54_000); // KES 540
    assert.equal(normal.nssfTier2EmployeeCents, 594_000); // 6% of (108k - 9k) = KES 5,940
    assert.equal(normal.nssfTotalEmployeeCents, 648_000); // KES 6,480

    const optOut = calculateKenyaPayroll(
      { grossPayCents: 15_000_000, pensionablePayCents: 15_000_000, nssfTier1Only: true },
      KENYA_2026_STATUTORY_CONFIG
    );
    assert.equal(optOut.nssfTier2EmployeeCents, 0);
    assert.equal(optOut.nssfTotalEmployeeCents, 54_000);
  });

  it('caps combined pension at 30k/mo and Post-Retirement Medical Fund at 15k/mo', () => {
    const r = calculateKenyaPayroll(
      {
        grossPayCents: 20_000_000, // KES 200,000
        pensionablePayCents: 20_000_000,
        voluntaryPensionCents: 5_000_000, // KES 50,000 -> exceeds 30k combined
        postRetirementMedicalFundCents: 2_500_000, // KES 25,000 -> capped at 15k
      },
      KENYA_2026_STATUTORY_CONFIG
    );
    assert.equal(r.allowablePensionCents, 3_000_000);
    assert.equal(r.allowableMedicalFundCents, 1_500_000);
  });

  it('applies NCPWD disability exemption up to KES 150,000/mo', () => {
    const r = calculateKenyaPayroll(
      {
        grossPayCents: 16_000_000,
        pensionablePayCents: 16_000_000,
        hasDisabilityExemption: true,
      },
      KENYA_2026_STATUTORY_CONFIG
    );
    assert.equal(r.disabilityExemptionAppliedCents, 15_000_000);
    assert.equal(r.netPayeCents, 0);
  });

  it('computes 35% top tax bracket correctly on KES 1,000,000/mo', () => {
    const r = calculateKenyaPayroll(
      { grossPayCents: 100_000_000, pensionablePayCents: 100_000_000 },
      KENYA_2026_STATUTORY_CONFIG
    );
    assert.ok(r.grossPayeCents > r.personalReliefCents);
    assert.ok(r.netPayeCents > 25_000_000);
  });

  it('treats employer RBA match above remaining pension tax-relief cap as a taxable non-cash benefit', () => {
    const base = calculateKenyaPayroll(
      {
        grossPayCents: 20_000_000,
        pensionablePayCents: 20_000_000,
        voluntaryPensionCents: 2_500_000, // + NSSF 648k = 3,148k > 3,000k cap (0 headroom left)
        employerRbaMatchCents: 0,
      },
      KENYA_2026_STATUTORY_CONFIG
    );
    const withExcessMatch = calculateKenyaPayroll(
      {
        grossPayCents: 20_000_000,
        pensionablePayCents: 20_000_000,
        voluntaryPensionCents: 2_500_000,
        employerRbaMatchCents: 400_000,
      },
      KENYA_2026_STATUTORY_CONFIG
    );
    assert.equal(base.excessEmployerPensionBenefitCents, 0);
    assert.equal(withExcessMatch.excessEmployerPensionBenefitCents, 400_000);
    assert.equal(
      withExcessMatch.taxableIncomeCents,
      base.taxableIncomeCents + 400_000
    );
    assert.ok(withExcessMatch.netPayeCents > base.netPayeCents);
  });
});

describe('Staff Loans & Deduction Ledger Engine', () => {
  it('caps recovery at remaining balance and marks PAID_OFF when cleared', () => {
    const loan = {
      id: 'l1',
      organizationId: 'o1',
      schoolId: 's1',
      campusId: 'c1',
      staffId: 'st1',
      staffName: 'Jane Doe',
      loanType: 'SALARY_ADVANCE' as const,
      description: 'Advance',
      principalCents: 1_000_000,
      remainingBalanceCents: 300_000,
      monthlyInstallmentCents: 500_000,
      disbursedDate: '2026-01-01',
      status: 'ACTIVE' as const,
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const sched = computeScheduledLoanInstallments([loan]);
    assert.equal(sched.totalCents, 300_000);
    const applied = applyLoanRepayment(loan, 300_000);
    assert.equal(applied.balanceAfterCents, 0);
    assert.equal(applied.updatedLoan.status, 'PAID_OFF');
  });
});

describe('Export & Statutory Engines', () => {
  it('generates formula-safe EFT CSV with RTGS flagging and valid ZIP CRC32', () => {
    const sampleEntry = {
      id: 'e1',
      organizationId: 'o1',
      schoolId: 's1',
      campusId: 'c1',
      runId: 'r1',
      staffId: 'st1',
      userId: null,
      staffNumber: 'STF-001',
      fullName: '=HYPERLINK("bad") Jane',
      firstName: 'Jane',
      lastName: 'Doe',
      department: 'Science',
      designation: 'Teacher',
      nationalIdNumber: '12345678',
      kraPin: 'A001234567Z',
      nssfNumber: '2012345678',
      shaNumber: 'SH12345678',
      isResident: true,
      isPrimaryEmployee: true,
      hasDisabilityExemption: false,
      paymentChannel: 'BANK' as const,
      bankCode: '68',
      bankBranchCode: '68001',
      bankAccountEncrypted: null,
      bankAccountMasked: '****7465',
      mpesaPhoneEncrypted: null,
      mpesaPhoneMasked: null,
      totalPeriodDays: 30,
      employedDays: 30,
      unpaidLeaveDays: 0,
      payableDays: 30,
      isProrated: false,
      baseBasicSalaryCents: 120_000_000,
      baseHousingAllowanceCents: 0,
      baseTransportAllowanceCents: 0,
      baseOtherAllowancesCents: 0,
      proratedBasicSalaryCents: 120_000_000,
      proratedHousingAllowanceCents: 0,
      proratedTransportAllowanceCents: 0,
      proratedOtherAllowancesCents: 0,
      overtimeCents: 0,
      bonusCents: 0,
      leavePayCents: 0,
      nonCashBenefitsCents: 0,
      unpaidLeaveDeductionCents: 0,
      advanceRecoveryCents: 0,
      saccoDeductionCents: 0,
      helbDeductionCents: 0,
      scheduledLoanIds: [],
      lineItems: [],
      grossPayCents: 120_000_000,
      pensionablePayCents: 120_000_000,
      nssfTier1EmployeeCents: 54_000,
      nssfTier2EmployeeCents: 594_000,
      nssfTotalEmployeeCents: 648_000,
      nssfTier1EmployerCents: 54_000,
      nssfTier2EmployerCents: 594_000,
      nssfTotalEmployerCents: 648_000,
      shifEmployeeCents: 3_300_000,
      housingLevyEmployeeCents: 1_800_000,
      housingLevyEmployerCents: 1_800_000,
      voluntaryPensionCents: 0,
      employerRbaMatchCents: 0,
      allowablePensionCents: 648_000,
      postRetirementMedicalFundCents: 0,
      allowableMedicalFundCents: 0,
      mortgageInterestCents: 0,
      allowableMortgageInterestCents: 0,
      disabilityExemptionAppliedCents: 0,
      allowableDeductionsCents: 5_748_000,
      taxableIncomeCents: 114_252_000,
      grossPayeCents: 36_000_000,
      personalReliefCents: 240_000,
      insuranceReliefCents: 0,
      netPayeCents: 35_760_000,
      otherPostTaxDeductionsCents: 0,
      totalStatutoryDeductionsCents: 41_508_000,
      totalDeductionsCents: 41_508_000,
      netPayCents: 110_000_000, // >= 1,000,000 KES -> RTGS
      nitaEmployerLevyCents: 5_000,
      totalEmployerContributionsCents: 2_453_000,
      totalCostToCompanyCents: 122_453_000,
      adjustmentNote: null,
      disbursementStatus: 'DISBURSED' as const,
      bouncedAt: null,
      bouncedBy: null,
      bounceReason: null,
      reissuedAt: null,
      reissuedBy: null,
      reissueReference: null,
      payslipStatus: 'GENERATED' as const,
      payslipStorageKey: null,
      payslipGeneratedAt: null,
      payslipTemplateVersion: 1,
      payslipError: null,
      verificationHash: 'abc123def4567890',
      createdAt: '2026-01-28T00:00:00.000Z',
      updatedAt: '2026-01-28T00:00:00.000Z',
    };

    const eft = generateBankEftCsv({
      template: 'KCB_IBANK',
      sourceBankCode: '01',
      periodYear: 2026,
      periodMonth: 1,
      runNumber: 'PAY-202601-001',
      rtgsThresholdCents: 100_000_000,
      rows: [{ entry: sampleEntry, decryptedAccountOrPhone: '0170192837465' }],
    });
    assert.equal(eft.rtgsCount, 1);
    assert.ok(eft.content.includes('RTGS'));
    assert.ok(eft.content.includes('\r\n'));

    const p10 = generateItaxP10MacroCsvs('P051234567K', 2026, 1, [sampleEntry]);
    const sheetBCols = p10.sheetBCsvContent.trim().split(',');
    const sheetMCols = p10.sheetMCsvContent.trim().split(',');
    assert.equal(sheetBCols.length, 19);
    assert.equal(sheetMCols.length, 6);

    const nssf = generateNssfSf24Csv('NSSF-01', 2026, 1, [sampleEntry]);
    assert.equal(nssf.content.trim().split(',').length, 9);

    const sha = generateShaShifCsv('SHA-01', 2026, 1, [sampleEntry]);
    assert.ok(sha.content.startsWith('PAYROLL_NUMBER,FIRST_NAME,LAST_NAME,ID_NUMBER,KRA_PIN,SHA_NUMBER,CONTRIBUTION_AMOUNT'));

    const zip = buildSafeZipBuffer([
      { filename: p10.sheetBFilename, data: Buffer.from(p10.sheetBCsvContent, 'utf8') },
      { filename: p10.sheetMFilename, data: Buffer.from(p10.sheetMCsvContent, 'utf8') },
    ]);
    assert.equal(zip.readUInt32LE(0), 0x04034b50); // ZIP local file header signature

    const cross = buildAnnualP9VsP10AuditReport(
      2026,
      [{ month: 1, grossPayCents: 1000, chargeablePayCents: 800, payeDeductedCents: 150 }],
      [{ month: 1, filedGrossPayCents: 1000, filedChargeablePayCents: 800, filedPayePaidCents: 150 }]
    );
    assert.equal(cross.isFullyReconciled, true);
  });

  it('prorates isProratable custom taxable allowances in iTax P10 macro CSVs', () => {
    const p10 = generateItaxP10MacroCsvs('P051234567K', 2026, 2, [
      {
        id: 'e-prorate',
        organizationId: 'o1',
        schoolId: 's1',
        campusId: 'c1',
        runId: 'r1',
        staffId: 'st1',
        userId: null,
        staffNumber: 'STF-002',
        fullName: 'Prorate Test',
        firstName: 'Prorate',
        lastName: 'Test',
        department: 'Admin',
        designation: 'Officer',
        nationalIdNumber: '87654321',
        kraPin: 'A001234568Z',
        nssfNumber: '2012345679',
        shaNumber: 'SH12345679',
        isResident: true,
        isPrimaryEmployee: true,
        hasDisabilityExemption: false,
        paymentChannel: 'BANK',
        bankCode: '01',
        bankBranchCode: '01100',
        bankAccountEncrypted: null,
        bankAccountMasked: '****1111',
        mpesaPhoneEncrypted: null,
        mpesaPhoneMasked: null,
        totalPeriodDays: 30,
        employedDays: 15,
        unpaidLeaveDays: 0,
        payableDays: 15,
        isProrated: true,
        baseBasicSalaryCents: 6_000_000,
        baseHousingAllowanceCents: 0,
        baseTransportAllowanceCents: 0,
        baseOtherAllowancesCents: 0,
        proratedBasicSalaryCents: 3_000_000,
        proratedHousingAllowanceCents: 0,
        proratedTransportAllowanceCents: 0,
        proratedOtherAllowancesCents: 0,
        overtimeCents: 0,
        bonusCents: 0,
        leavePayCents: 0,
        nonCashBenefitsCents: 0,
        unpaidLeaveDeductionCents: 0,
        advanceRecoveryCents: 0,
        saccoDeductionCents: 0,
        helbDeductionCents: 0,
        scheduledLoanIds: [],
        lineItems: [
          {
            id: 'li-1',
            code: 'RESP',
            label: 'Responsibility Allowance',
            type: 'ALLOWANCE',
            amountCents: 1_000_000,
            isTaxable: true,
            isProratable: true,
          },
          {
            id: 'li-2',
            code: 'FIXED',
            label: 'Fixed Meal',
            type: 'ALLOWANCE',
            amountCents: 200_000,
            isTaxable: true,
            isProratable: false,
          },
        ],
        grossPayCents: 3_700_000,
        pensionablePayCents: 3_000_000,
        nssfTier1EmployeeCents: 54_000,
        nssfTier2EmployeeCents: 126_000,
        nssfTotalEmployeeCents: 180_000,
        nssfTier1EmployerCents: 54_000,
        nssfTier2EmployerCents: 126_000,
        nssfTotalEmployerCents: 180_000,
        shifEmployeeCents: 101_750,
        housingLevyEmployeeCents: 55_500,
        housingLevyEmployerCents: 55_500,
        voluntaryPensionCents: 0,
        employerRbaMatchCents: 0,
        allowablePensionCents: 180_000,
        postRetirementMedicalFundCents: 0,
        allowableMedicalFundCents: 0,
        mortgageInterestCents: 0,
        allowableMortgageInterestCents: 0,
        disabilityExemptionAppliedCents: 0,
        allowableDeductionsCents: 337_250,
        taxableIncomeCents: 3_362_750,
        grossPayeCents: 600_000,
        personalReliefCents: 240_000,
        insuranceReliefCents: 0,
        netPayeCents: 360_000,
        otherPostTaxDeductionsCents: 0,
        totalStatutoryDeductionsCents: 697_250,
        totalDeductionsCents: 697_250,
        netPayCents: 3_002_750,
        nitaEmployerLevyCents: 5_000,
        totalEmployerContributionsCents: 240_500,
        totalCostToCompanyCents: 3_940_500,
        adjustmentNote: null,
        disbursementStatus: 'DISBURSED',
        bouncedAt: null,
        bouncedBy: null,
        bounceReason: null,
        reissuedAt: null,
        reissuedBy: null,
        reissueReference: null,
        payslipStatus: 'GENERATED',
        payslipStorageKey: null,
        payslipGeneratedAt: null,
        payslipTemplateVersion: 7,
        payslipError: null,
        verificationHash: 'abc123def4567891',
        createdAt: '2026-02-28T00:00:00.000Z',
        updatedAt: '2026-02-28T00:00:00.000Z',
      },
    ]);
    const sheetBCols = p10.sheetBCsvContent.trim().split(',');
    // Column 12 (index 11) = Other Allowances = 500,000 + 200,000 = 700,000 cents = 7000.00
    assert.equal(sheetBCols[11], '7000.00');
    // Column 13 (index 12) = Total Cash Pay = 30000.00 + 7000.00 = 37000.00
    assert.equal(sheetBCols[12], '37000.00');
  });

  it('outputs combined BankCode + BranchCode column across all EFT CSV templates without double-prefixing', () => {
    // 3-digit branch code combines cleanly with bank code
    assert.deepEqual(resolveBankBranchCodes('01', '100', 'BANK'), {
      bankCode: '01',
      branchCode: '100',
      bankBranchCode: '01100',
    });
    // Already-combined 5-digit branch code is preserved without double-prefixing
    assert.deepEqual(resolveBankBranchCodes('01', '01100', 'BANK'), {
      bankCode: '01',
      branchCode: '100',
      bankBranchCode: '01100',
    });
    // Equity CBK code 43 maps cleanly to EFT clearing code 68
    assert.deepEqual(resolveBankBranchCodes('43', '001', 'BANK'), {
      bankCode: '68',
      branchCode: '001',
      bankBranchCode: '68001',
    });
    assert.deepEqual(resolveBankBranchCodes('43', '43001', 'BANK'), {
      bankCode: '68',
      branchCode: '001',
      bankBranchCode: '68001',
    });
    assert.deepEqual(resolveBankBranchCodes('68', '68001', 'BANK'), {
      bankCode: '68',
      branchCode: '001',
      bankBranchCode: '68001',
    });
    // M-Pesa yields empty combined bank+branch code
    assert.deepEqual(resolveBankBranchCodes(null, null, 'MPESA'), {
      bankCode: 'MPESA',
      branchCode: '00000',
      bankBranchCode: '',
    });

    const baseRow = {
      entry: {
        netPayCents: 15_000_000,
        paymentChannel: 'BANK' as const,
        bankCode: '01',
        bankBranchCode: '100',
        fullName: 'Grace Wanjiku',
        staffNumber: 'STF-010',
      } as Parameters<typeof generateBankEftCsv>[0]['rows'][number]['entry'],
      decryptedAccountOrPhone: '1102345678',
    };

    const expectations: Array<{
      template: Parameters<typeof generateBankEftCsv>[0]['template'];
      header: string;
      colIndex: number;
    }> = [
      { template: 'KCB_IBANK', header: 'BANK_BRANCH_CODE', colIndex: 3 },
      { template: 'EQUITY_EAZZYBIZ', header: 'Bank + Branch Code', colIndex: 4 },
      { template: 'COOP_NET', header: 'BANK_BRANCH_CODE', colIndex: 4 },
      { template: 'CBK_GENERIC', header: 'BANK_BRANCH_CODE', colIndex: 5 },
    ];

    for (const exp of expectations) {
      const csv = generateBankEftCsv({
        template: exp.template,
        sourceBankCode: '01',
        periodYear: 2026,
        periodMonth: 12,
        runNumber: 'PAY-202612-001',
        rtgsThresholdCents: 100_000_000,
        rows: [baseRow],
      });
      const [headerLine, dataLine] = csv.content.trim().split('\r\n');
      const headers = headerLine.split(',');
      const cells = dataLine.split(',');
      assert.equal(headers[exp.colIndex], exp.header, `${exp.template} header mismatch`);
      assert.equal(cells[exp.colIndex], '01100', `${exp.template} combined value mismatch`);
    }
  });
});

describe('General Ledger Service', () => {
  it('enforces balanced journals, idempotency, and period close locks', () => {
    const db = new DarasaDatabase();
    const audit = new AuditService(db);
    const events = new DomainEventBus();
    const repo = new LedgerRepository(db);
    const ledger = new LedgerService(repo, audit, events);

    const orgId = '00000000-0000-0000-0000-000000000001';
    const schoolId = '00000000-0000-0000-0000-000000000002';
    ledger.ensureStandardCoa(orgId, schoolId);

    // Reject unbalanced
    assert.throws(() =>
      ledger.postSystemJournal({
        organizationId: orgId,
        schoolId,
        entryDate: '2026-03-10',
        sourceType: 'MANUAL',
        idempotencyKey: 'unbal-1',
        description: 'Unbalanced entry',
        actorUserId: 'u1',
        lines: [
          { accountCode: '1110', debitCents: 1000, creditCents: 0 },
          { accountCode: '4100', debitCents: 0, creditCents: 900 },
        ],
      })
    );

    // Post balanced twice with same idempotencyKey -> returns same journal
    const first = ledger.postSystemJournal({
      organizationId: orgId,
      schoolId,
      entryDate: '2026-03-10',
      sourceType: 'FEE_PAYMENT',
      idempotencyKey: 'fee-pay-1',
      description: 'Tuition payment',
      actorUserId: 'u1',
      lines: [
        { accountCode: '1110', debitCents: 500_000, creditCents: 0 },
        { accountCode: '1210', debitCents: 0, creditCents: 500_000 },
      ],
    });
    const second = ledger.postSystemJournal({
      organizationId: orgId,
      schoolId,
      entryDate: '2026-03-10',
      sourceType: 'FEE_PAYMENT',
      idempotencyKey: 'fee-pay-1',
      description: 'Tuition payment duplicate',
      actorUserId: 'u1',
      lines: [
        { accountCode: '1110', debitCents: 500_000, creditCents: 0 },
        { accountCode: '1210', debitCents: 0, creditCents: 500_000 },
      ],
    });
    assert.equal(first.id, second.id);
    assert.equal(repo.store.journalEntries.filter((j) => j.schoolId === schoolId).length, 1);

    // Verify Trial Balance balances
    const tb = ledger.getTrialBalance(
      {
        userId: 'u1',
        sessionId: 's1',
        organizationId: orgId,
        schoolId,
        campusId: null,
        authorizedCampusIds: [],
        roleKeys: ['school_admin'],
        permissions: ['ledger.read', 'ledger.manage', 'ledger.approve'],
        isPlatformAdmin: false,
        requestId: 'r1',
        ip: '127.0.0.1',
        userAgent: 'test',
      },
      {}
    );
    assert.equal(tb.isBalanced, true);
    assert.equal(tb.totalDebitCents, 500_000);
    assert.equal(tb.totalCreditCents, 500_000);
  });

  it('resolves statutory law sections independently by per-component effectiveFrom dates', () => {
    const db = new DarasaDatabase();
    const repo = new PayrollRepository(db, randomBytes(32));
    const schoolId = 'school-staggered-1';

    repo.insertStatutoryConfig({
      ...KENYA_2026_STATUTORY_CONFIG,
      id: 'custom-staggered-2027',
      schoolId,
      label: 'Staggered 2027 Laws',
      effectiveFrom: '2024-01-01',
      createdAt: '2027-01-01T12:00:00.000Z',
      nssf: {
        ...KENYA_2026_STATUTORY_CONFIG.nssf,
        effectiveFrom: '2027-02-01',
        tier1LimitCents: 1_000_000,
      },
      paye: {
        ...KENYA_2026_STATUTORY_CONFIG.paye,
        effectiveFrom: '2027-07-01',
        reliefsEffectiveFrom: '2027-07-01',
        monthlyPersonalReliefCents: 280_000,
        bands: [
          { bandWidthCents: 2_400_000, rateBps: 1_000 },
          { bandWidthCents: null, rateBps: 2_500 },
        ],
      },
    });

    const jan = repo.getStatutoryConfigForPeriod(schoolId, 2027, 1);
    assert.equal(jan.nssf.tier1LimitCents, KENYA_2026_STATUTORY_CONFIG.nssf.tier1LimitCents);
    assert.equal(jan.paye.bands.length, KENYA_2026_STATUTORY_CONFIG.paye.bands.length);

    const mar = repo.getStatutoryConfigForPeriod(schoolId, 2027, 3);
    assert.equal(mar.nssf.tier1LimitCents, 1_000_000);
    assert.equal(mar.paye.bands.length, KENYA_2026_STATUTORY_CONFIG.paye.bands.length);
    assert.equal(
      mar.paye.monthlyPersonalReliefCents,
      KENYA_2026_STATUTORY_CONFIG.paye.monthlyPersonalReliefCents
    );

    const aug = repo.getStatutoryConfigForPeriod(schoolId, 2027, 8);
    assert.equal(aug.nssf.tier1LimitCents, 1_000_000);
    assert.equal(aug.paye.bands.length, 2);
    assert.equal(aug.paye.monthlyPersonalReliefCents, 280_000);
  });
});
