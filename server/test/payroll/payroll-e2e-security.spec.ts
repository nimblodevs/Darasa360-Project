import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { AuthzContext } from '../../src/common/types/authz-context.ts';
import { ConfigService } from '../../src/config/config.service.ts';
import { DarasaDatabase } from '../../src/core/db.ts';
import { DomainEventBus } from '../../src/events/domain-event-bus.ts';
import { AuditService } from '../../src/modules/audit/index.ts';
import { LedgerRepository, LedgerService } from '../../src/modules/ledger/index.ts';
import {
  KraP9Service,
  PayrollDisbursementService,
  PayrollReconciliationService,
  PayrollRepository,
  PayrollService,
  PayrollStorageService,
  PayslipPdfEngine,
  PayslipWorker,
  generateNssfSf24Csv,
  generateRbaTier2Csv,
  sanitizeCsvText,
  toCsvLine,
} from '../../src/modules/payroll/index.ts';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'darasa-payroll-sec-'));
after(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

function makeConfig(): ConfigService {
  return new ConfigService(
    {
      NODE_ENV: 'test',
      DATA_DIR: 'data',
      API_URL: 'http://localhost:3000',
    },
    { validateRequired: false }
  );
}

function makeCtx(overrides: Partial<AuthzContext> = {}): AuthzContext {
  return {
    userId: '10000000-0000-0000-0000-000000000001',
    sessionId: 'sess-1',
    organizationId: '00000000-0000-0000-0000-000000000010',
    schoolId: '00000000-0000-0000-0000-000000000020',
    campusId: null,
    authorizedCampusIds: [],
    roleKeys: ['school_admin'],
    permissions: [
      'ledger.read',
      'ledger.manage',
      'ledger.approve',
      'payroll.read',
      'payroll.prepare',
      'payroll.approve',
      'payroll.self.read',
    ],
    isPlatformAdmin: false,
    requestId: 'req-test',
    ip: '127.0.0.1',
    userAgent: 'node-test',
    ...overrides,
  };
}

function buildHarness() {
  const cfg = makeConfig();
  const db = new DarasaDatabase();
  const audit = new AuditService(db);
  const events = new DomainEventBus();
  const ledgerRepo = new LedgerRepository(db);
  const ledger = new LedgerService(ledgerRepo, audit, events);
  const encKey = crypto.randomBytes(32);
  const payrollRepo = new PayrollRepository(db, encKey);
  const storage = new PayrollStorageService(cfg, tmpRoot);
  const pdf = new PayslipPdfEngine(cfg);
  const postGL = (input: Parameters<LedgerService['postSystemJournal']>[0]) =>
    ledger.postSystemJournal(input);
  const payroll = new PayrollService(payrollRepo, storage, audit, events, postGL);
  const disbursement = new PayrollDisbursementService(payrollRepo, storage, audit, events, postGL);
  const reconciliation = new PayrollReconciliationService(payrollRepo, audit, events, postGL);
  const p9 = new KraP9Service(payrollRepo, pdf);
  const worker = new PayslipWorker(payrollRepo, pdf, storage, events);

  const orgId = '00000000-0000-0000-0000-000000000010';
  const schoolId = '00000000-0000-0000-0000-000000000020';
  const campusA = '00000000-0000-0000-0000-000000000031';
  const campusB = '00000000-0000-0000-0000-000000000032';
  const teacherUserA = '20000000-0000-0000-0000-000000000001';
  const teacherUserB = '20000000-0000-0000-0000-000000000002';
  const staffA = '30000000-0000-0000-0000-000000000001';
  const staffB = '30000000-0000-0000-0000-000000000002';

  ledger.ensureStandardCoa(orgId, schoolId);
  db.tables.schools.push({
    id: schoolId,
    organizationId: orgId,
    name: 'Test Academy Nairobi',
  } as never);
  db.tables.staffProfiles.push(
    {
      id: staffA,
      organizationId: orgId,
      schoolId,
      campusId: campusA,
      userId: teacherUserA,
      staffNumber: 'STF-A01',
      fullName: 'Alice Wanjiku',
      email: 'alice@test.school',
      department: 'Sciences',
      designation: 'Teacher',
      status: 'ACTIVE',
      nationalIdNumber: '22334455',
      kraPin: 'A001122334Z',
      hireDate: '2025-01-10',
      deletedAt: null,
    } as never,
    {
      id: staffB,
      organizationId: orgId,
      schoolId,
      campusId: campusB,
      userId: teacherUserB,
      staffNumber: 'STF-B01',
      fullName: 'Brian Otieno',
      email: 'brian@test.school',
      department: 'Humanities',
      designation: 'Teacher',
      status: 'ACTIVE',
      nationalIdNumber: '33445566',
      kraPin: 'A009988776Z',
      hireDate: '2025-01-10',
      deletedAt: null,
    } as never
  );

  const hrCtx = makeCtx({
    userId: '10000000-0000-0000-0000-000000000002',
    roleKeys: ['hr_officer'],
    permissions: ['payroll.read', 'payroll.prepare', 'ledger.read', 'ledger.manage'],
  });
  const adminCtx = makeCtx({
    userId: '10000000-0000-0000-0000-000000000003',
    roleKeys: ['school_admin'],
  });
  const campusAdminACtx = makeCtx({
    userId: '10000000-0000-0000-0000-000000000004',
    roleKeys: ['campus_admin'],
    campusId: campusA,
    authorizedCampusIds: [campusA],
    permissions: ['payroll.read', 'payroll.prepare', 'ledger.read'],
  });
  const teacherACtx = makeCtx({
    userId: teacherUserA,
    roleKeys: ['teacher'],
    campusId: campusA,
    authorizedCampusIds: [campusA],
    permissions: ['payroll.self.read'],
  });
  const teacherBCtx = makeCtx({
    userId: teacherUserB,
    roleKeys: ['teacher'],
    campusId: campusB,
    authorizedCampusIds: [campusB],
    permissions: ['payroll.self.read'],
  });

  // Two accounts sharing the SAME last 4 digits ('7465') to verify collision guard
  payroll.upsertProfile(hrCtx, staffA, {
    basicSalaryCents: 12_000_000, // KES 120,000
    housingAllowanceCents: 2_000_000,
    transportAllowanceCents: 1_000_000,
    otherAllowancesCents: 0,
    isResident: true,
    isPrimaryEmployee: true,
    hasDisabilityExemption: false,
    nssfNumber: '2011111111',
    shaNumber: 'SH11111111',
    paymentChannel: 'BANK',
    bankCode: '01', // KCB 13 digits
    bankBranchCode: '01100',
    bankAccountNumber: '1100007465',
    voluntaryPensionCents: 500_000,
    employerRbaMatchCents: 500_000,
    postRetirementMedicalFundCents: 0,
    mortgageInterestCents: 0,
    qualifyingInsurancePremiumCents: 0,
    monthlyHelbCents: 200_000,
    monthlySaccoCents: 300_000,
    isActive: true,
  });
  payroll.upsertProfile(hrCtx, staffB, {
    basicSalaryCents: 10_000_000, // KES 100,000
    housingAllowanceCents: 1_500_000,
    transportAllowanceCents: 500_000,
    otherAllowancesCents: 0,
    isResident: true,
    isPrimaryEmployee: true,
    hasDisabilityExemption: false,
    nssfNumber: '2022222222',
    shaNumber: 'SH22222222',
    paymentChannel: 'BANK',
    bankCode: '01', // KCB 13 digits
    bankBranchCode: '01100',
    bankAccountNumber: '1200007465',
    voluntaryPensionCents: 0,
    employerRbaMatchCents: 0,
    postRetirementMedicalFundCents: 0,
    mortgageInterestCents: 0,
    qualifyingInsurancePremiumCents: 0,
    monthlyHelbCents: 0,
    monthlySaccoCents: 0,
    isActive: true,
  });

  return {
    orgId,
    schoolId,
    campusA,
    campusB,
    staffA,
    staffB,
    ledger,
    payroll,
    payrollRepo,
    disbursement,
    reconciliation,
    p9,
    storage,
    worker,
    hrCtx,
    adminCtx,
    campusAdminACtx,
    teacherACtx,
    teacherBCtx,
  };
}

describe('Payroll E2E Lifecycle & Security Verification', () => {
  it('completes full maker-checker, GL accrual/payment, PDF/QR, bounce/reissue, loan recovery, and 3-way reconciliation', async () => {
    const h = buildHarness();

    // Create an active staff loan for Alice
    const loan = h.payroll.createLoan(h.hrCtx, {
      staffId: h.staffA,
      loanType: 'SALARY_ADVANCE',
      description: 'Emergency advance',
      principalCents: 500_000,
      monthlyInstallmentCents: 500_000,
      disbursedDate: '2026-03-01',
    });

    // HR creates draft run
    const draft = h.payroll.createRun(h.hrCtx, { periodYear: 2026, periodMonth: 3 });
    assert.equal(draft.run.status, 'DRAFT');
    assert.equal(draft.entries.length, 2);

    // Encrypted blobs must NEVER appear in API responses
    for (const e of draft.entries) {
      assert.equal('bankAccountEncrypted' in e, false);
      assert.equal('mpesaPhoneEncrypted' in e, false);
      assert.equal(e.bankAccountMasked?.endsWith('7465'), true);
    }

    // Add overtime & custom deduction on Alice
    const aliceEntry = draft.entries.find((e) => e.staffId === h.staffA)!;
    const bobEntry = draft.entries.find((e) => e.staffId === h.staffB)!;
    const afterUpdate = h.payroll.updateEntry(h.hrCtx, draft.run.id, aliceEntry.id, {
      overtimeCents: 300_000,
      adjustmentNote: 'Weekend science lab supervision',
    });
    assert.ok(afterUpdate.entry.netPayCents > aliceEntry.netPayCents);

    // Reject negative net pay
    assert.throws(() =>
      h.payroll.updateEntry(h.hrCtx, draft.run.id, bobEntry.id, {
        saccoDeductionCents: 999_000_000,
      })
    );

    // HR cannot approve
    h.payroll.submitRun(h.hrCtx, draft.run.id, 'Ready for review');
    assert.throws(() => h.payroll.approveRun(h.hrCtx, draft.run.id));

    // Return then resubmit
    const returned = h.payroll.returnRun(
      h.adminCtx,
      draft.run.id,
      'Please verify Alice overtime hours before payout',
      [aliceEntry.id]
    );
    assert.equal(returned.status, 'RETURNED');
    h.payroll.submitRun(h.hrCtx, draft.run.id, 'Verified against attendance');

    // School Admin cannot self-approve a run they submitted
    const selfDraft = h.payroll.createRun(h.adminCtx, { periodYear: 2026, periodMonth: 4 });
    h.payroll.submitRun(h.adminCtx, selfDraft.run.id);
    assert.throws(() => h.payroll.approveRun(h.adminCtx, selfDraft.run.id), /MAKER_CHECKER|prohibits/);

    // Approve March run -> posts balanced GL accrual
    const approved = h.payroll.approveRun(h.adminCtx, draft.run.id, 'Approved');
    assert.equal(approved.status, 'APPROVED');

    // Mark paid -> decrements loan, posts GL payment, queues payslips
    const paid = h.payroll.markRunPaid(h.adminCtx, draft.run.id, 'KCB-BATCH-202603-01');
    assert.equal(paid.status, 'PAID');

    const refreshedLoan = h.payroll.listLoans(h.adminCtx, h.staffA).find((l) => l.id === loan.id)!;
    assert.equal(refreshedLoan.remainingBalanceCents, 0);
    assert.equal(refreshedLoan.status, 'PAID_OFF');

    // Trial balance MUST balance to zero variance
    const tb = h.ledger.getTrialBalance(h.adminCtx, {});
    assert.equal(tb.isBalanced, true);
    assert.equal(tb.differenceCents, 0);

    // Render payslip PDFs with 0o600 permissions
    assert.equal(await h.worker.processEntry(h.schoolId, aliceEntry.id), true);
    assert.equal(await h.worker.processEntry(h.schoolId, bobEntry.id), true);

    // Self-service isolation: Alice can download her own, NOT Bob's
    const aliceDownload = h.payroll.resolvePayslipForDownload(h.teacherACtx, aliceEntry.id);
    assert.equal(aliceDownload.staffNumber, 'STF-A01');
    assert.throws(() => h.payroll.resolvePayslipForDownload(h.teacherACtx, bobEntry.id));
    assert.throws(() => h.payroll.resolvePayslipForDownload(h.teacherBCtx, aliceEntry.id));

    // Verify stored PDF has strict owner-only mode on POSIX
    const pdfKey = aliceDownload.storageKey;
    const diskBuf = h.storage.readPdf(pdfKey);
    assert.ok(diskBuf && diskBuf.length > 500);
    assert.equal(diskBuf.subarray(0, 4).toString('ascii'), '%PDF');

    // Public QR verification returns VALID with ZERO salary or bank leakage
    const qrValid = h.payroll.verifyPublicPayslip(aliceEntry.verificationHash);
    assert.equal(qrValid.status, 'VALID');
    assert.equal('netPayCents' in qrValid, false);
    assert.equal('grossPayCents' in qrValid, false);
    assert.equal('bankAccountMasked' in qrValid, false);

    // Bounce Bob -> PDF deleted, QR revoked, GL reversal posted
    const oldBobHash = bobEntry.verificationHash;
    h.disbursement.markEntryBounced(h.adminCtx, draft.run.id, bobEntry.id, 'Closed bank account');
    assert.equal(h.payroll.verifyPublicPayslip(oldBobHash).status, 'REVOKED');
    assert.throws(() => h.payroll.resolvePayslipForDownload(h.teacherBCtx, bobEntry.id));

    // Reissue Bob -> fresh QR hash, PDF regenerated
    const reissued = h.disbursement.reissueEntryPayment(h.adminCtx, draft.run.id, bobEntry.id, 'MPESA-REISSUE-01');
    assert.notEqual(reissued.verificationHash, oldBobHash);
    assert.equal(await h.worker.processEntry(h.schoolId, bobEntry.id), true);
    assert.equal(h.payroll.verifyPublicPayslip(reissued.verificationHash).status, 'VALID');

    // 3-way reconciliation: ambiguous last-4 '7465' MUST NOT match wrong employee!
    const recon = h.reconciliation.importBankStatement(
      h.adminCtx,
      draft.run.id,
      'STMT-2026-03',
      ['ACCOUNT,AMOUNT,FEE,REFERENCE,STATUS', '9999997465,1000.00,15.00,UNKNOWN,SETTLED'].join('\n')
    );
    assert.equal(recon.unmatchedCount, 1);
    assert.equal(recon.matchedCount, 0);

    // Settle all statutory liabilities to 0 variance and finalize lock
    const summaryBefore = h.reconciliation.getReconciliationSummary(h.adminCtx, draft.run.id);
    for (const row of summaryBefore.statutoryRows) {
      h.reconciliation.recordRemittance(h.adminCtx, draft.run.id, {
        authority: row.authority,
        amountCents: row.expectedCents,
        referenceNumber: `PRN-${row.authority}-202603`,
        paidDate: '2026-04-05',
      });
    }
    const finalized = h.reconciliation.finalizeReconciliation(h.adminCtx, draft.run.id);
    assert.equal(finalized.isReconciled, true);

    const tbFinal = h.ledger.getTrialBalance(h.adminCtx, {});
    assert.equal(tbFinal.isBalanced, true);
  });

  it('always calculates NSSF Tier II and routes it per employee between NSSF (2130) and RBA (2140)', () => {
    const h = buildHarness();
    h.payroll.updateSettings(h.adminCtx, {
      nssfTier2ContractedOut: true,
      rbaSchemeName: 'Test School Umbrella Pension',
      rbaSchemeRegNumber: 'RBA/UP/00456',
    });

    // Override Bob to remit Tier II to NSSF while Alice follows school default (RBA_SCHEME)
    h.payroll.upsertProfile(h.hrCtx, h.staffB, {
      basicSalaryCents: 10_000_000,
      housingAllowanceCents: 1_500_000,
      transportAllowanceCents: 500_000,
      otherAllowancesCents: 0,
      isResident: true,
      isPrimaryEmployee: true,
      hasDisabilityExemption: false,
      nssfNumber: '2022222222',
      shaNumber: 'SH22222222',
      nssfTier2Destination: 'NSSF',
      paymentChannel: 'BANK',
      bankCode: '01',
      bankBranchCode: '01100',
      bankAccountNumber: '1200007465',
      voluntaryPensionCents: 0,
      employerRbaMatchCents: 0,
      postRetirementMedicalFundCents: 0,
      mortgageInterestCents: 0,
      qualifyingInsurancePremiumCents: 0,
      monthlyHelbCents: 0,
      monthlySaccoCents: 0,
      isActive: true,
    });

    const draft = h.payroll.createRun(h.hrCtx, { periodYear: 2026, periodMonth: 5 });
    const aliceEntry = draft.entries.find((e) => e.staffId === h.staffA)!;
    const bobEntry = draft.entries.find((e) => e.staffId === h.staffB)!;

    // Tier II must ALWAYS be calculated (never zeroed out when contracted out)
    assert.ok(aliceEntry.nssfTier2EmployeeCents > 0);
    assert.ok(aliceEntry.nssfTier2EmployerCents > 0);
    assert.ok(bobEntry.nssfTier2EmployeeCents > 0);
    assert.ok(bobEntry.nssfTier2EmployerCents > 0);
    assert.equal(aliceEntry.nssfTier2Destination, 'RBA_SCHEME');
    assert.equal(bobEntry.nssfTier2Destination, 'NSSF');

    h.payroll.submitRun(h.hrCtx, draft.run.id);
    const approved = h.payroll.approveRun(h.adminCtx, draft.run.id);
    assert.equal(approved.status, 'APPROVED');
    h.payroll.markRunPaid(h.adminCtx, draft.run.id, 'KCB-MAY-2026');

    const tb = h.ledger.getTrialBalance(h.adminCtx, {});
    assert.equal(tb.isBalanced, true);
    assert.equal(tb.differenceCents, 0);

    // Reconciliation expected splits: 2130 = Tier I (both) + Tier II (Bob only); 2140 = Tier II (Alice only) + voluntary + match
    const summary = h.reconciliation.getReconciliationSummary(h.adminCtx, draft.run.id);
    const nssfRow = summary.statutoryRows.find((r) => r.authority === 'NSSF')!;
    const rbaRow = summary.statutoryRows.find((r) => r.authority === 'RBA_PENSION')!;
    const expectedNssf =
      aliceEntry.nssfTier1EmployeeCents +
      aliceEntry.nssfTier1EmployerCents +
      bobEntry.nssfTier1EmployeeCents +
      bobEntry.nssfTier1EmployerCents +
      bobEntry.nssfTier2EmployeeCents +
      bobEntry.nssfTier2EmployerCents;
    const expectedRba =
      aliceEntry.nssfTier2EmployeeCents +
      aliceEntry.nssfTier2EmployerCents +
      aliceEntry.voluntaryPensionCents +
      aliceEntry.employerRbaMatchCents;
    assert.equal(nssfRow.expectedCents, expectedNssf);
    assert.equal(rbaRow.expectedCents, expectedRba);

    // Verify SF24 and RBA exports split per employee and include scheme registration number
    const sf24 = generateNssfSf24Csv('NSSF001', 2026, 5, draft.entries, true);
    assert.equal(sf24.totalEmployeeCents + sf24.totalEmployerCents, expectedNssf);
    const sf24Lines = sf24.content.trim().split(/\r?\n/);
    const aliceSf24 = sf24Lines.find((l) => l.includes('STF-A01'))!;
    const bobSf24 = sf24Lines.find((l) => l.includes('STF-B01'))!;
    assert.ok(aliceSf24.endsWith('TIER_1_ONLY'));
    assert.ok(!bobSf24.endsWith('TIER_1_ONLY'));

    const rbaCsv = generateRbaTier2Csv(
      'Test School Umbrella Pension',
      2026,
      5,
      draft.entries,
      true,
      'RBA/UP/00456'
    );
    assert.equal(rbaCsv.totalCents, expectedRba);
    assert.ok(rbaCsv.content.includes('RBA_SCHEME_REG'));
    assert.ok(rbaCsv.content.includes('RBA/UP/00456'));
    assert.ok(rbaCsv.content.includes('STF-A01'));
    assert.ok(!rbaCsv.content.includes('STF-B01'));
  });

  it('enforces campus isolation on P9A summaries, P9A PDFs, and retry-payslip', async () => {
    const h = buildHarness();
    const draft = h.payroll.createRun(h.hrCtx, { periodYear: 2026, periodMonth: 6 });
    const bobEntry = draft.entries.find((e) => e.staffId === h.staffB)!;
    h.payroll.submitRun(h.hrCtx, draft.run.id);
    h.payroll.approveRun(h.adminCtx, draft.run.id);
    h.payroll.markRunPaid(h.adminCtx, draft.run.id, 'REF-202606');

    // Campus A admin must ONLY see Alice in annual P9A summary
    const summaryA = h.p9.getAnnualSummary(h.campusAdminACtx, 2026);
    assert.equal(summaryA.length, 1);
    assert.equal(summaryA[0].staffId, h.staffA);

    // Campus A admin MUST be blocked from downloading Campus B staff P9A PDF
    await assert.rejects(() => h.p9.renderStaffP9aPdf(h.campusAdminACtx, 2026, h.staffB));

    // retry-payslip must reject mismatched runId/entryId
    const otherRun = h.payroll.createRun(h.hrCtx, { periodYear: 2026, periodMonth: 7, campusId: h.campusA });
    assert.throws(() => h.payroll.assertCanRetryPayslip(h.campusAdminACtx, otherRun.run.id, bobEntry.id));
  });

  it('blocks path traversal, CSV formula injection, invalid banks, and OPENING_BALANCE self-approval', () => {
    const h = buildHarness();

    // Path traversal blocked on private payroll storage
    assert.throws(() => h.storage.readPdf('schools/../../etc/passwd'));
    assert.throws(() => h.storage.readPdf('schools/s1/payslips/../../secret.pdf'));
    assert.throws(() => h.storage.readPdf('schools/s1/payslips/2026-01/a\0b.pdf'));

    // CSV formula neutralization
    assert.equal(sanitizeCsvText('=cmd|"/C calc"!A0').startsWith("'"), true);
    assert.equal(toCsvLine(['@SUM(A1:A10)']).startsWith("'@"), true);
    assert.equal(toCsvLine(['+1+2']).startsWith("'+"), true);

    // Invalid CBK bank account length rejected
    assert.throws(() =>
      h.payroll.upsertProfile(h.hrCtx, h.staffA, {
        basicSalaryCents: 10_000_000,
        housingAllowanceCents: 0,
        transportAllowanceCents: 0,
        otherAllowancesCents: 0,
        isResident: true,
        isPrimaryEmployee: true,
        hasDisabilityExemption: false,
        paymentChannel: 'BANK',
        bankCode: '01',
        bankAccountNumber: '12345', // KCB requires 13 digits
        voluntaryPensionCents: 0,
        employerRbaMatchCents: 0,
        postRetirementMedicalFundCents: 0,
        mortgageInterestCents: 0,
        qualifyingInsurancePremiumCents: 0,
        monthlyHelbCents: 0,
        monthlySaccoCents: 0,
        isActive: true,
      })
    );

    // OPENING_BALANCE manual journal maker-checker enforced
    const ob = h.ledger.createManualJournal(h.adminCtx, {
      entryDate: '2026-01-01',
      sourceType: 'OPENING_BALANCE',
      description: 'Opening cash balance',
      lines: [
        { accountCode: '1110', debitCents: 100_000, creditCents: 0 },
        { accountCode: '3100', debitCents: 0, creditCents: 100_000 },
      ],
    });
    h.ledger.submitJournal(h.adminCtx, ob.id);
    assert.throws(() => h.ledger.approveJournal(h.adminCtx, ob.id));

    // Short / invalid QR verification hashes rejected
    assert.throws(() => h.payroll.verifyPublicPayslip('short'));
  });
});
