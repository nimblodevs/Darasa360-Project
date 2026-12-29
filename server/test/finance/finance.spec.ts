import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuthzContext } from '../../src/common/types/authz-context.ts';
import { ConfigService } from '../../src/config/config.service.ts';
import { generateUuid } from '../../src/core/crypto.ts';
import { DarasaDatabase } from '../../src/core/db.ts';
import { ApiError } from '../../src/core/errors.ts';
import {
  FINANCE_CRON_JOBS,
  FINANCE_QUEUE_NAMES,
  FinanceAdjustmentsService,
  FinanceChannelsService,
  FinanceExportService,
  FinanceInvoicingService,
  FinancePdfService,
  FinanceReconciliationService,
  FinanceReminderWorker,
  FinanceReportingService,
  FinanceRepository,
  normalizeKenyanPhone,
} from '../../src/modules/finance/index.ts';
import {
  bulkBursarySchema,
  createFeeStructureSchema,
  createVoteheadSchema,
  stkPushRequestSchema,
} from '../../src/modules/finance/finance.validation.ts';

function makeCtx(input: {
  userId: string;
  organizationId: string;
  schoolId: string;
  roleKeys: string[];
  authorizedCampusIds?: string[];
  scope?: 'ORGANIZATION' | 'SCHOOL' | 'CAMPUS';
}): AuthzContext {
  const campuses = input.authorizedCampusIds ?? [];
  return {
    userId: input.userId,
    sessionId: `sess-${generateUuid().slice(0, 8)}`,
    email: `${input.roleKeys[0]}@test.local`,
    fullName: `Test ${input.roleKeys[0]}`,
    twoFactorEnabled: false,
    isPlatformAdmin: false,
    organizationId: input.organizationId,
    schoolId: input.schoolId,
    campusId: campuses[0] ?? null,
    scope: input.scope ?? (campuses.length > 0 ? 'CAMPUS' : 'SCHOOL'),
    roleKeys: input.roleKeys,
    permissions: [],
    authorizedCampusIds: campuses,
    authorizedSchoolIds: [input.schoolId],
    requestId: `req-${generateUuid().slice(0, 8)}`,
    ip: '127.0.0.1',
    userAgent: 'node:test',
  };
}

function createFixture() {
  const db = new DarasaDatabase({ persistPath: null });
  const config = new ConfigService();
  const repo = new FinanceRepository(db);
  const channels = new FinanceChannelsService(repo, config);
  const invoicing = new FinanceInvoicingService(repo);
  const reconciliation = new FinanceReconciliationService(repo, channels);
  const adjustments = new FinanceAdjustmentsService(repo);
  const pdf = new FinancePdfService(repo, config);
  const reporting = new FinanceReportingService(repo);
  const exportsService = new FinanceExportService(repo);
  const reminders = new FinanceReminderWorker(repo);
  const now = new Date().toISOString();

  const seedTenant = (suffix: string) => {
    const orgId = generateUuid();
    db.insertOrganization({
      id: orgId,
      name: `Org ${suffix}`,
      slug: `org-${suffix.toLowerCase()}-${generateUuid().slice(0, 6)}`,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    const schoolId = generateUuid();
    db.insertSchool({
      id: schoolId,
      organizationId: orgId,
      name: `School ${suffix}`,
      code: `SCH-${suffix}`,
      operatingModel: 'MULTI_CAMPUS',
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    const campusA = generateUuid();
    const campusB = generateUuid();
    db.insertCampus({
      id: campusA,
      organizationId: orgId,
      schoolId,
      name: `Campus A ${suffix}`,
      code: `CA-${suffix}`,
      isDefault: true,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    db.insertCampus({
      id: campusB,
      organizationId: orgId,
      schoolId,
      name: `Campus B ${suffix}`,
      code: `CB-${suffix}`,
      isDefault: false,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const yearId = generateUuid();
    db.insertAcademicYear({
      id: yearId,
      organizationId: orgId,
      schoolId,
      name: '2026',
      startDate: '2026-01-05',
      endDate: '2026-11-27',
      isCurrent: true,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    const term1Id = generateUuid();
    const term2Id = generateUuid();
    db.insertTerm({
      id: term1Id,
      organizationId: orgId,
      schoolId,
      academicYearId: yearId,
      code: `T1-${suffix}`,
      name: 'Term 1',
      sequenceOrder: 1,
      startDate: '2026-01-05',
      endDate: '2026-04-03',
      isCurrent: false,
      status: 'CLOSED',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    db.insertTerm({
      id: term2Id,
      organizationId: orgId,
      schoolId,
      academicYearId: yearId,
      code: `T2-${suffix}`,
      name: 'Term 2',
      sequenceOrder: 2,
      startDate: '2026-04-27',
      endDate: '2026-08-07',
      isCurrent: true,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    const gradeId = generateUuid();
    db.insertGradeLevel({
      id: gradeId,
      organizationId: orgId,
      schoolId,
      curriculumId: null,
      name: 'Grade 7',
      code: `G7-${suffix}`,
      stage: 'Junior Secondary',
      sortOrder: 7,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const addStudent = (opts: {
      campusId: string;
      adm: string;
      firstName: string;
      lastName: string;
      boarding?: 'DAY' | 'BOARDING';
      userId?: string | null;
    }) => {
      const id = generateUuid();
      db.insertStudent({
        id,
        organizationId: orgId,
        schoolId,
        campusId: opts.campusId,
        userId: opts.userId ?? null,
        admissionNumber: opts.adm,
        firstName: opts.firstName,
        middleName: null,
        lastName: opts.lastName,
        gender: 'FEMALE',
        dateOfBirth: '2013-05-10',
        gradeLevel: 'Grade 7',
        stream: 'East',
        boardingPreference: opts.boarding ?? 'DAY',
        admissionDate: '2026-01-05',
        status: 'ACTIVE',
        nemisUpi: null,
        notes: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      return id;
    };

    const parent1UserId = generateUuid();
    const parent2UserId = generateUuid();
    const student1UserId = generateUuid();

    const s1 = addStudent({ campusId: campusA, adm: `ADM/${suffix}/001`, firstName: 'Amina', lastName: 'Hassan', userId: student1UserId });
    const s2 = addStudent({ campusId: campusA, adm: `ADM/${suffix}/002`, firstName: 'Brian', lastName: 'Otieno' });
    const s3 = addStudent({ campusId: campusA, adm: `ADM/${suffix}/003`, firstName: '=CMD|Calc', lastName: 'Test', boarding: 'BOARDING' });
    const sCampusB = addStudent({ campusId: campusB, adm: `ADM/${suffix}/004`, firstName: 'Claire', lastName: 'Wanjiku' });

    // Link parent1 to s1 and s2 (multi-child parent)
    const g1 = generateUuid();
    db.insertGuardian({
      id: g1,
      organizationId: orgId,
      schoolId,
      userId: parent1UserId,
      fullName: 'Parent One',
      relationship: 'MOTHER',
      phone: '+254722100100',
      email: `parent1-${suffix}@test.local`,
      nationalId: null,
      occupation: null,
      address: null,
      isPrimaryContact: true,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    for (const sid of [s1, s2]) {
      db.insertStudentGuardian({
        id: generateUuid(),
        organizationId: orgId,
        schoolId,
        studentId: sid,
        guardianId: g1,
        relationship: 'MOTHER',
        isPrimary: true,
        canPickup: true,
        receivesBilling: true,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
    }

    // Link parent2 to sCampusB only
    const g2 = generateUuid();
    db.insertGuardian({
      id: g2,
      organizationId: orgId,
      schoolId,
      userId: parent2UserId,
      fullName: 'Parent Two',
      relationship: 'FATHER',
      phone: '+254722200200',
      email: `parent2-${suffix}@test.local`,
      nationalId: null,
      occupation: null,
      address: null,
      isPrimaryContact: true,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    db.insertStudentGuardian({
      id: generateUuid(),
      organizationId: orgId,
      schoolId,
      studentId: sCampusB,
      guardianId: g2,
      relationship: 'FATHER',
      isPrimary: true,
      canPickup: true,
      receivesBilling: true,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    const admin1Id = generateUuid();
    const admin2Id = generateUuid();
    const bursarId = generateUuid();
    const campusAdminAId = generateUuid();
    const teacherId = generateUuid();

    return {
      orgId,
      schoolId,
      campusA,
      campusB,
      term1Id,
      term2Id,
      gradeId,
      s1,
      s2,
      s3,
      sCampusB,
      admin1Ctx: makeCtx({ userId: admin1Id, organizationId: orgId, schoolId, roleKeys: ['school_admin'] }),
      admin2Ctx: makeCtx({ userId: admin2Id, organizationId: orgId, schoolId, roleKeys: ['school_admin'] }),
      bursarCtx: makeCtx({ userId: bursarId, organizationId: orgId, schoolId, roleKeys: ['bursar'] }),
      campusAdminACtx: makeCtx({
        userId: campusAdminAId,
        organizationId: orgId,
        schoolId,
        roleKeys: ['campus_admin'],
        authorizedCampusIds: [campusA],
      }),
      teacherCtx: makeCtx({ userId: teacherId, organizationId: orgId, schoolId, roleKeys: ['teacher'] }),
      parent1Ctx: makeCtx({ userId: parent1UserId, organizationId: orgId, schoolId, roleKeys: ['parent'] }),
      parent2Ctx: makeCtx({ userId: parent2UserId, organizationId: orgId, schoolId, roleKeys: ['parent'] }),
      student1Ctx: makeCtx({ userId: student1UserId, organizationId: orgId, schoolId, roleKeys: ['student'] }),
    };
  };

  const t1 = seedTenant('A');
  const t2 = seedTenant('B');
  return {
    db,
    repo,
    channels,
    invoicing,
    reconciliation,
    adjustments,
    pdf,
    reporting,
    exportsService,
    reminders,
    t1,
    t2,
  };
}

function expectApiError(fn: () => unknown, status: number, code?: string) {
  assert.throws(
    fn,
    (err: unknown) => {
      assert.ok(err instanceof ApiError, `Expected ApiError, got ${String(err)}`);
      assert.equal(err.statusCode, status);
      if (code) assert.equal(err.code, code);
      return true;
    }
  );
}

describe('Finance Module (Phases 1-4, M-Pesa deferred)', () => {
  it('validates money precision, duplicate voteheads, and Kenyan phone normalization', () => {
    assert.equal(normalizeKenyanPhone('0722123456'), '254722123456');
    assert.equal(normalizeKenyanPhone('+254112123456'), '254112123456');
    assert.equal(normalizeKenyanPhone('12345'), null);

    assert.throws(() => createVoteheadSchema.parse({ name: 'Tuition', code: 'TUI', allocationPriority: 0 }));
    const dupVh = generateUuid();
    assert.throws(() =>
      createFeeStructureSchema.parse({
        campusId: generateUuid(),
        academicTermId: generateUuid(),
        gradeLevelId: generateUuid(),
        boardingType: 'day',
        items: [
          { voteheadId: dupVh, amount: 1000 },
          { voteheadId: dupVh, amount: 500 },
        ],
      })
    );
    assert.throws(() => stkPushRequestSchema.parse({ amount: 100.123, phone: '0722123456' }));
    assert.throws(() => stkPushRequestSchema.parse({ amount: -50, phone: '0722123456' }));
    assert.throws(() =>
      bulkBursarySchema.parse({
        academicTermId: generateUuid(),
        campusId: generateUuid(),
        referenceNo: 'REF1',
        sourceName: 'NG-CDF',
        totalAmount: 0,
        allocations: [{ admissionNumber: 'ADM1', amount: 100 }],
      })
    );
  });

  it('strictly blocks teachers across finance routes and isolates tenants/campuses/guardians', () => {
    const f = createFixture();
    const { t1, t2 } = f;

    // Teacher blocked on every Finance route
    expectApiError(() => f.invoicing.listVoteheads(t1.teacherCtx), 403);
    expectApiError(() => f.invoicing.listInvoices(t1.teacherCtx, { limit: 20, offset: 0 }), 403);
    expectApiError(() => f.channels.listChannels(t1.teacherCtx), 403);
    expectApiError(() => f.reporting.getOverview(t1.teacherCtx, {}), 403);
    expectApiError(() => f.reporting.getArrearsReport(t1.teacherCtx, { limit: 20, offset: 0 }), 403);
    expectApiError(() => f.invoicing.getParentChildFinanceSummary(t1.teacherCtx, t1.s1), 403);
    expectApiError(() => f.invoicing.getStudentFinanceSummary(t1.teacherCtx), 403);

    // Campus admin A cannot read or bill Campus B
    const vh = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Tuition', code: 'TUI', allocationPriority: 1 });
    expectApiError(
      () =>
        f.invoicing.createFeeStructure(t1.campusAdminACtx, {
          campusId: t1.campusB,
          academicTermId: t1.term1Id,
          gradeLevelId: t1.gradeId,
          boardingType: 'day',
          items: [{ voteheadId: vh.id, amount: 10000 }],
        }),
      403,
      'FINANCE_CAMPUS_FORBIDDEN'
    );

    // Tenant B cannot see Tenant A voteheads
    assert.equal(f.invoicing.listVoteheads(t2.admin1Ctx).length, 0);

    // Parent 1 linked to s1, NOT sCampusB
    expectApiError(() => f.invoicing.getParentChildFinanceSummary(t1.parent1Ctx, t1.sCampusB), 403, 'CHILD_ACCESS_FORBIDDEN');
    const summary = f.invoicing.getParentChildFinanceSummary(t1.parent1Ctx, t1.s1);
    assert.equal(summary.mpesaEnabled, false);

    // Student view blocked when disabled by default, allowed when enabled
    expectApiError(() => f.invoicing.getStudentFinanceSummary(t1.student1Ctx), 403, 'STUDENT_FINANCE_VIEW_DISABLED');
    f.repo.upsertSettings({
      ...f.repo.getSettings(t1.schoolId, t1.orgId),
      allowStudentView: true,
    });
    assert.equal(f.invoicing.getStudentFinanceSummary(t1.student1Ctx).student.id, t1.s1);
  });

  it('prevents double billing, handles optional voteheads, carry-forward arrears & overpayment credit auto-apply', () => {
    const f = createFixture();
    const { t1 } = f;

    const tuition = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Tuition', code: 'TUI', allocationPriority: 1 });
    const lunch = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Lunch', code: 'LNC', allocationPriority: 2 });
    const bus = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Transport', code: 'TRN', allocationPriority: 3 });

    // Opt student 1 into optional transport for Term 1
    f.invoicing.setOptionalVoteheadSubscription(t1.bursarCtx, {
      studentId: t1.s1,
      academicTermId: t1.term1Id,
      voteheadId: bus.id,
      isActive: true,
    });

    const fsT1Day = f.invoicing.createFeeStructure(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      boardingType: 'day',
      items: [
        { voteheadId: tuition.id, amount: 10000 },
        { voteheadId: lunch.id, amount: 4000 },
        { voteheadId: bus.id, amount: 3000, isOptional: true },
      ],
    });
    f.invoicing.publishFeeStructure(t1.admin1Ctx, fsT1Day.id);

    const run1 = f.invoicing.bulkGenerateInvoices(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      dueDate: '2026-01-20',
      includeCarryForward: false,
    });
    assert.equal(run1.invoicedCount, 2); // s1 & s2 (s3 is boarding, no boarding structure yet)
    assert.equal(run1.missingStructureCount, 1);

    // Second run must skip existing (zero double billing)
    const run2 = f.invoicing.bulkGenerateInvoices(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      dueDate: '2026-01-20',
      includeCarryForward: false,
    });
    assert.equal(run2.invoicedCount, 0);
    assert.equal(run2.skippedExistingCount, 2);

    const s1Inv1 = f.invoicing.listInvoices(t1.admin1Ctx, { studentId: t1.s1, limit: 10, offset: 0 }).items[0];
    const s2Inv1 = f.invoicing.listInvoices(t1.admin1Ctx, { studentId: t1.s2, limit: 10, offset: 0 }).items[0];
    assert.equal(s1Inv1.totalAmount, 17000); // includes optional bus 3000
    assert.equal(s2Inv1.totalAmount, 14000); // no bus

    // Overpay student 2 by 2000 -> creates credit balance
    const overpay = f.reconciliation.recordManualPayment(t1.bursarCtx, {
      studentId: t1.s2,
      paymentMethod: 'cash',
      amount: 16000,
    });
    assert.equal(overpay.allocation.surplusCredited, 2000);

    // Generate Term 2 invoice -> s1 gets carry-forward 17000, s2 gets auto-credit -2000
    const fsT2Day = f.invoicing.createFeeStructure(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term2Id,
      gradeLevelId: t1.gradeId,
      boardingType: 'day',
      items: [{ voteheadId: tuition.id, amount: 12000 }],
    });
    f.invoicing.publishFeeStructure(t1.admin1Ctx, fsT2Day.id);

    const runT2 = f.invoicing.bulkGenerateInvoices(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term2Id,
      dueDate: '2026-05-15',
      includeCarryForward: true,
    });
    assert.equal(runT2.totalCarryForwardApplied, 17000);
    assert.equal(runT2.totalCreditAutoApplied, 2000);

    const s1T2 = f.invoicing.listInvoices(t1.admin1Ctx, { studentId: t1.s1, academicTermId: t1.term2Id, limit: 10, offset: 0 }).items[0];
    const s2T2 = f.invoicing.listInvoices(t1.admin1Ctx, { studentId: t1.s2, academicTermId: t1.term2Id, limit: 10, offset: 0 }).items[0];
    assert.equal(s1T2.totalAmount, 29000);
    assert.equal(s2T2.totalAmount, 10000);
  });

  it('encrypts & masks channel secrets, defers M-Pesa STK push (503), deduplicates callbacks & resolves suspense', async () => {
    const f = createFixture();
    const { t1 } = f;

    const tuition = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Tuition', code: 'TUI', allocationPriority: 1 });
    const lunch = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Lunch', code: 'LNC', allocationPriority: 2 });
    const fs = f.invoicing.createFeeStructure(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      boardingType: 'day',
      items: [
        { voteheadId: tuition.id, amount: 10000 },
        { voteheadId: lunch.id, amount: 5000 },
      ],
    });
    f.invoicing.publishFeeStructure(t1.admin1Ctx, fs.id);
    f.invoicing.bulkGenerateInvoices(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      dueDate: '2026-01-20',
      includeCarryForward: false,
    });

    const mpesaChannel = f.channels.createChannel(t1.admin1Ctx, {
      channelType: 'mpesa_paybill',
      displayName: 'Paybill Test',
      accountNumber: '522533',
      credentials: {
        consumerKey: 'super-secret-consumer-key',
        consumerSecret: 'super-secret-value',
        passkey: 'super-secret-passkey',
        environment: 'sandbox',
      },
    });
    assert.equal(mpesaChannel.hasCredentials, true);
    assert.equal(mpesaChannel.integrationStatus, 'mpesa_deferred');
    assert.equal('encryptedCredentials' in mpesaChannel, false);
    assert.equal(JSON.stringify(f.channels.listChannels(t1.campusAdminACtx)).includes('super-secret'), false);

    // Raw record in store is AES-256-GCM encrypted (not plaintext)
    const rawChannel = f.repo.findChannelById(t1.schoolId, mpesaChannel.id)!;
    assert.ok(rawChannel.encryptedCredentials && !rawChannel.encryptedCredentials.includes('super-secret'));

    // Live STK Push throws 503 MPESA_NOT_ENABLED while deferred
    await assert.rejects(
      () => f.reconciliation.initiateParentStkPush(t1.parent1Ctx, t1.s1, { amount: 5000, phone: '254722123456' }),
      (err: unknown) => err instanceof ApiError && err.statusCode === 503 && err.code === 'MPESA_NOT_ENABLED'
    );

    // Standing order saves as pending (deferred seam)
    const so = await f.reconciliation.createParentStandingOrder(t1.parent1Ctx, t1.s1, {
      name: 'Monthly Fee Plan',
      phone: '254722123456',
      amount: 5000,
      frequency: 'monthly',
      startDate: '2026-02-01',
      endDate: '2026-11-01',
    });
    assert.equal(so.status, 'pending');

    // Duplicate callback deduplication
    const cb1 = f.reconciliation.ingestIncomingCallback({
      provider: 'mpesa_c2b',
      schoolId: t1.schoolId,
      channelId: mpesaChannel.id,
      providerTxRef: 'QWE123ABC',
      amount: 12000,
      accountRefEntered: `  adm/${'A'}/001  `,
      payerPhone: '0722111222',
      rawPayload: { TransID: 'QWE123ABC' },
    });
    assert.equal(cb1.status, 'reconciled');
    const cb2 = f.reconciliation.ingestIncomingCallback({
      provider: 'mpesa_c2b',
      schoolId: t1.schoolId,
      channelId: mpesaChannel.id,
      providerTxRef: 'QWE123ABC',
      amount: 12000,
      accountRefEntered: `ADM/A/001`,
      rawPayload: { TransID: 'QWE123ABC' },
    });
    assert.equal(cb2.status, 'duplicate');
    assert.equal(cb2.payment.id, cb1.payment.id);

    // Verify priority allocation: Tuition (10000) paid fully first, Lunch gets 2000
    const s1Inv = f.invoicing.listInvoices(t1.admin1Ctx, { studentId: t1.s1, limit: 10, offset: 0 }).items[0];
    assert.equal(s1Inv.items.find((i) => i.voteheadId === tuition.id)?.amountPaid, 10000);
    assert.equal(s1Inv.items.find((i) => i.voteheadId === lunch.id)?.amountPaid, 2000);

    // Unmatched ref parks in unallocated suspense -> match to s2
    const susp = f.reconciliation.ingestIncomingCallback({
      provider: 'mpesa_c2b',
      schoolId: t1.schoolId,
      channelId: mpesaChannel.id,
      providerTxRef: 'TYPO999',
      amount: 4000,
      accountRefEntered: 'MISTYPED-REF',
      rawPayload: { TransID: 'TYPO999' },
    });
    assert.equal(susp.status, 'unallocated');
    assert.equal(f.reconciliation.listUnallocatedPayments(t1.bursarCtx).length, 1);
    const resolved = f.reconciliation.allocateSuspensePayment(t1.bursarCtx, susp.payment.id, {
      studentId: t1.s2,
    });
    assert.equal(resolved.payment.status, 'reconciled');
    assert.equal(resolved.allocation.allocatedTotal, 4000);
  });

  it('enforces atomic bulk bursaries, maker-checker dual approval, reversals & HMAC PDF verification', () => {
    const f = createFixture();
    const { t1 } = f;

    const tuition = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Tuition', code: 'TUI', allocationPriority: 1 });
    const fs = f.invoicing.createFeeStructure(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      boardingType: 'day',
      items: [{ voteheadId: tuition.id, amount: 10000 }],
    });
    f.invoicing.publishFeeStructure(t1.admin1Ctx, fs.id);
    f.invoicing.bulkGenerateInvoices(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      dueDate: '2026-01-20',
      includeCarryForward: false,
    });

    // Reject total mismatch & unknown student with zero partial writes
    expectApiError(
      () =>
        f.adjustments.postBulkBursary(t1.bursarCtx, {
          academicTermId: t1.term1Id,
          campusId: t1.campusA,
          referenceNo: 'CDF-BAD-1',
          sourceName: 'NG-CDF',
          totalAmount: 10000,
          allocations: [{ admissionNumber: 'ADM/A/001', amount: 4000 }],
        }),
      400,
      'BURSARY_TOTAL_MISMATCH'
    );
    expectApiError(
      () =>
        f.adjustments.postBulkBursary(t1.bursarCtx, {
          academicTermId: t1.term1Id,
          campusId: t1.campusA,
          referenceNo: 'CDF-BAD-2',
          sourceName: 'NG-CDF',
          totalAmount: 5000,
          allocations: [
            { admissionNumber: 'ADM/A/001', amount: 2500 },
            { admissionNumber: 'DOES-NOT-EXIST', amount: 2500 },
          ],
        }),
      400,
      'BURSARY_UNKNOWN_STUDENTS'
    );
    assert.equal(f.repo.store.feeAdjustments.length, 0);

    // Valid atomic bursary posts cleanly
    const batch = f.adjustments.postBulkBursary(t1.bursarCtx, {
      academicTermId: t1.term1Id,
      campusId: t1.campusA,
      referenceNo: 'CDF-OK-1',
      sourceName: 'NG-CDF',
      totalAmount: 6000,
      allocations: [
        { admissionNumber: 'ADM/A/001', amount: 4000 },
        { admissionNumber: 'ADM/A/002', amount: 2000 },
      ],
    });
    assert.equal(batch.postedCount, 2);

    // Maker-Checker blocks self-approval and non-admin approvals
    const waiver = f.adjustments.requestAdjustment(t1.admin1Ctx, {
      academicTermId: t1.term1Id,
      campusId: t1.campusA,
      studentId: t1.s2,
      type: 'waiver',
      amount: 1000,
      reason: 'Sibling relief requested by admin1',
    });
    expectApiError(() => f.adjustments.approveAdjustment(t1.admin1Ctx, waiver.id), 403, 'SELF_APPROVAL_FORBIDDEN');
    expectApiError(() => f.adjustments.approveAdjustment(t1.bursarCtx, waiver.id), 403, 'APPROVAL_ROLE_FORBIDDEN');
    const approved = f.adjustments.approveAdjustment(t1.admin2Ctx, waiver.id);
    assert.equal(approved.adjustment.status, 'approved');

    // Overpay s1 (remaining balance 6000, pay 8000 -> 2000 surplus credit), then reverse payment
    const paid = f.reconciliation.recordManualPayment(t1.bursarCtx, {
      studentId: t1.s1,
      paymentMethod: 'cheque',
      amount: 8000,
    });
    assert.equal(paid.allocation.surplusCredited, 2000);
    assert.equal(f.repo.getAvailableCreditBalance(t1.schoolId, t1.s1), 2000);

    // Verify PDF generation & HMAC signature (valid + tampered)
    const receipt = f.pdf.generateReceiptPdf(t1.parent1Ctx, paid.payment.id);
    assert.ok(receipt.buffer.toString('utf8').startsWith('%PDF-1.4'));
    const verifyOk = f.pdf.verifyReceiptSignature(paid.payment.receiptNumber!, receipt.verificationHash);
    assert.equal(verifyOk.valid, true);
    const verifyTampered = f.pdf.verifyReceiptSignature(paid.payment.receiptNumber!, 'DEADBEEF0000');
    assert.equal(verifyTampered.valid, false);

    const stmt = f.pdf.generateStatementPdf(t1.parent1Ctx, t1.s1);
    assert.ok(stmt.buffer.toString('utf8').startsWith('%PDF-1.4'));

    // Reverse bounced cheque -> unwinds allocations, restores invoice balance, voids surplus credit
    const rev = f.adjustments.reversePayment(t1.admin1Ctx, paid.payment.id, 'Cheque returned unpaid (RD)');
    assert.equal(rev.payment.status, 'reversed');
    assert.equal(rev.voidedSurplus, 2000);
    assert.equal(f.repo.getAvailableCreditBalance(t1.schoolId, t1.s1), 0);
    const invAfter = f.invoicing.listInvoices(t1.admin1Ctx, { studentId: t1.s1, limit: 10, offset: 0 }).items[0];
    assert.equal(invAfter.amountPaid, 4000); // bursary only remains
    assert.equal(invAfter.status, 'partially_paid');
  });

  it('reconciles votehead collections to exact cent, handles reminders/quiet hours, and neutralizes CSV formula injection', () => {
    const f = createFixture();
    const { t1 } = f;

    const tuition = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Tuition', code: 'TUI', allocationPriority: 1 });
    const lunch = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Lunch', code: 'LNC', allocationPriority: 2 });
    const fsDay = f.invoicing.createFeeStructure(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      boardingType: 'day',
      items: [
        { voteheadId: tuition.id, amount: 10000.35 },
        { voteheadId: lunch.id, amount: 4000.15 },
      ],
    });
    const fsBoard = f.invoicing.createFeeStructure(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      boardingType: 'boarding',
      items: [{ voteheadId: tuition.id, amount: 15000 }],
    });
    f.invoicing.publishFeeStructure(t1.admin1Ctx, fsDay.id);
    f.invoicing.publishFeeStructure(t1.admin1Ctx, fsBoard.id);
    f.invoicing.bulkGenerateInvoices(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      dueDate: '2026-01-01', // > 60d overdue
      includeCarryForward: false,
    });

    f.reconciliation.recordManualPayment(t1.bursarCtx, {
      studentId: t1.s1,
      paymentMethod: 'bank_slip',
      amount: 11000.5,
    });
    // Record & reverse another payment -> must NOT appear in votehead collections
    const revPay = f.reconciliation.recordManualPayment(t1.bursarCtx, {
      studentId: t1.s2,
      paymentMethod: 'cash',
      amount: 5000,
    });
    f.adjustments.reversePayment(t1.admin1Ctx, revPay.payment.id, 'Duplicate entry');

    const vhReport = f.reporting.getVoteheadCollections(t1.admin1Ctx, {});
    assert.equal(vhReport.totalCollectedFromAllocations, 11000.5);
    assert.equal(vhReport.items.find((i) => i.code === 'TUI')?.collectedFromPayments, 10000.35);
    assert.equal(vhReport.items.find((i) => i.code === 'LNC')?.collectedFromPayments, 1000.15);

    const arrears = f.reporting.getArrearsReport(t1.admin1Ctx, { agingBucket: '60d+', limit: 20, offset: 0 });
    assert.equal(arrears.total, 3);

    // Multi-child parent consolidated into 1 reminder; quiet hours detected at 22:00 EAT (19:00 UTC)
    const reminderRes = f.reminders.sendFeeReminders(
      t1.admin1Ctx,
      { campusId: t1.campusA },
      new Date('2026-06-01T19:00:00Z')
    );
    assert.equal(reminderRes.queuedCount, 1);
    assert.equal(reminderRes.deferredForQuietHours, true);
    assert.equal(reminderRes.reminders[0].studentIds.length, 2);

    // Skip student with active Ratiba standing order
    f.repo.insertStandingOrder({
      id: generateUuid(),
      organizationId: t1.orgId,
      schoolId: t1.schoolId,
      studentId: t1.s2,
      parentUserId: t1.parent1Ctx.userId,
      channelId: generateUuid(),
      standingOrderName: 'Active Plan',
      phone: '254722100100',
      amount: 5000,
      frequency: 'monthly',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      accountReference: 'ADM/A/002',
      providerStandingOrderId: 'SO-123',
      status: 'active',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const reminderRes2 = f.reminders.sendFeeReminders(
      t1.admin1Ctx,
      { campusId: t1.campusA },
      new Date('2026-06-01T08:00:00Z') // 11:00 EAT
    );
    assert.equal(reminderRes2.skippedRatibaCount, 1);
    assert.equal(reminderRes2.deferredForQuietHours, false);

    // CSV formula-injection neutralization (student s3 has firstName '=CMD|Calc')
    const csv = Array.from(f.exportsService.generateLedgerCsvChunks(t1.admin1Ctx, {})).join('');
    assert.ok(csv.includes('"\'=CMD|Calc Test"'), 'Expected spreadsheet formula to be neutralized');

    // Audit log trail populated & frozen
    const logs = f.reporting.listAuditLogs(t1.admin1Ctx, { limit: 50, offset: 0 });
    assert.ok(logs.total >= 5);
    assert.equal(Object.isFrozen(logs.items[0]), true);
  });

  it('supports Per-Grade Fee Structure Builder, RBAC, immutability, clone/copy shortcuts, new_admissions_only billing, and published parent/student views', () => {
    const f = createFixture();
    const { t1 } = f;
    const now = new Date().toISOString();

    // Add a second grade (Grade 8) for Copy-from-Grade tests
    const grade8Id = generateUuid();
    f.db.insertGradeLevel({
      id: grade8Id,
      organizationId: t1.orgId,
      schoolId: t1.schoolId,
      curriculumId: null,
      name: 'Grade 8',
      code: 'G8-A',
      stage: 'Junior Secondary',
      sortOrder: 8,
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });

    // 1. Votehead create & update RBAC
    const tuition = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Tuition', code: 'TUI', allocationPriority: 1 });
    const boarding = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Boarding', code: 'BRD', allocationPriority: 2 });
    const caution = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Caution Money', code: 'CAU', allocationPriority: 5 });
    const transport = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Transport', code: 'TRN', allocationPriority: 8 });

    const renamed = f.invoicing.updateVotehead(t1.admin1Ctx, caution.id, { name: 'Caution Deposit', allocationPriority: 4 });
    assert.equal(renamed.name, 'Caution Deposit');
    assert.equal(renamed.allocationPriority, 4);
    expectApiError(
      () => f.invoicing.updateVotehead(t1.campusAdminACtx, caution.id, { name: 'Blocked' }),
      403,
      'FINANCE_ROLE_FORBIDDEN'
    );
    expectApiError(
      () => f.invoicing.updateVotehead(t1.teacherCtx, caution.id, { name: 'Blocked' }),
      403,
      'FINANCE_FORBIDDEN'
    );

    // 2. Grade workspace RBAC & summary strip
    expectApiError(
      () => f.invoicing.getGradeWorkspace(t1.campusAdminACtx, { campusId: t1.campusB, academicTermId: t1.term1Id }),
      403,
      'FINANCE_CAMPUS_FORBIDDEN'
    );
    expectApiError(
      () => f.invoicing.getGradeWorkspace(t1.teacherCtx, { campusId: t1.campusA, academicTermId: t1.term1Id }),
      403,
      'FINANCE_FORBIDDEN'
    );

    const initialWs = f.invoicing.getGradeWorkspace(t1.campusAdminACtx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
    });
    assert.equal(initialWs.gradeSummaryStrip.length, 2);
    assert.equal(initialWs.activeGrade?.day, null);
    assert.equal(initialWs.activeGrade?.boarding, null);

    // 3. Save drafts atomically (Day + Boarding)
    const saved = f.invoicing.saveByGradeFeeStructures(t1.campusAdminACtx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      day: {
        enabled: true,
        items: [
          { voteheadId: tuition.id, amount: 10000, applicability: 'mandatory_all', notes: 'Term tuition' },
          { voteheadId: caution.id, amount: 2500, applicability: 'new_admissions_only', notes: 'Refundable once' },
          { voteheadId: transport.id, amount: 3000, applicability: 'optional_opt_in' },
        ],
      },
      boarding: {
        enabled: true,
        items: [
          { voteheadId: tuition.id, amount: 12000, applicability: 'mandatory_all' },
          { voteheadId: boarding.id, amount: 15000, applicability: 'mandatory_all' },
        ],
      },
    });
    assert.equal(saved.activeGrade?.day?.status, 'draft');
    assert.equal(saved.activeGrade?.day?.totals?.mandatoryAll, '10000.00');
    assert.equal(saved.activeGrade?.day?.totals?.newAdmissionsOnly, '2500.00');
    assert.equal(saved.activeGrade?.day?.totals?.optionalOptIn, '3000.00');
    assert.equal(saved.activeGrade?.boarding?.totals?.mandatoryAll, '27000.00');

    // Disable unpublished Boarding draft deletes it cleanly (Day-only campus)
    const dayOnly = f.invoicing.saveByGradeFeeStructures(t1.campusAdminACtx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      day: {
        enabled: true,
        items: [
          { voteheadId: tuition.id, amount: 10000, applicability: 'mandatory_all', notes: 'Term tuition' },
          { voteheadId: caution.id, amount: 2500, applicability: 'new_admissions_only', notes: 'Refundable once' },
          { voteheadId: transport.id, amount: 3000, applicability: 'optional_opt_in' },
        ],
      },
      boarding: { enabled: false, items: [] },
    });
    assert.equal(dayOnly.activeGrade?.boarding, null);
    assert.equal(
      dayOnly.gradeSummaryStrip.find((g) => g.gradeLevelId === t1.gradeId)?.boardingStatus,
      'none'
    );

    // Re-add Boarding with only optional items -> publish MUST reject zero mandatory total
    f.invoicing.saveByGradeFeeStructures(t1.campusAdminACtx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      day: {
        enabled: true,
        items: [
          { voteheadId: tuition.id, amount: 10000, applicability: 'mandatory_all', notes: 'Term tuition' },
          { voteheadId: caution.id, amount: 2500, applicability: 'new_admissions_only', notes: 'Refundable once' },
          { voteheadId: transport.id, amount: 3000, applicability: 'optional_opt_in' },
        ],
      },
      boarding: {
        enabled: true,
        items: [{ voteheadId: transport.id, amount: 3000, applicability: 'optional_opt_in' }],
      },
    });
    expectApiError(
      () =>
        f.invoicing.publishByGradeFeeStructures(t1.campusAdminACtx, {
          campusId: t1.campusA,
          academicTermId: t1.term1Id,
          gradeLevelId: t1.gradeId,
          boardingTypes: ['boarding'],
        }),
      400,
      'MANDATORY_FEE_REQUIRED'
    );

    // Fix boarding mandatory item & publish both Day and Boarding
    f.invoicing.saveByGradeFeeStructures(t1.campusAdminACtx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      day: {
        enabled: true,
        items: [
          { voteheadId: tuition.id, amount: 10000, applicability: 'mandatory_all', notes: 'Term tuition' },
          { voteheadId: caution.id, amount: 2500, applicability: 'new_admissions_only', notes: 'Refundable once' },
          { voteheadId: transport.id, amount: 3000, applicability: 'optional_opt_in' },
        ],
      },
      boarding: {
        enabled: true,
        items: [
          { voteheadId: tuition.id, amount: 12000, applicability: 'mandatory_all' },
          { voteheadId: boarding.id, amount: 15000, applicability: 'mandatory_all' },
        ],
      },
    });

    const published = f.invoicing.publishByGradeFeeStructures(t1.campusAdminACtx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      boardingTypes: ['day', 'boarding'],
    });
    assert.equal(published.activeGrade?.day?.status, 'published');
    assert.equal(published.activeGrade?.day?.publishedBy, t1.campusAdminACtx.userId);
    assert.equal(published.activeGrade?.boarding?.status, 'published');

    // 4. Immutability: 409 on mutating or disabling a published track
    expectApiError(
      () =>
        f.invoicing.saveByGradeFeeStructures(t1.admin1Ctx, {
          campusId: t1.campusA,
          academicTermId: t1.term1Id,
          gradeLevelId: t1.gradeId,
          day: {
            enabled: true,
            items: [{ voteheadId: tuition.id, amount: 9999, applicability: 'mandatory_all' }],
          },
          boarding: { enabled: true, items: [] },
        }),
      409,
      'FEE_STRUCTURE_PUBLISHED_LOCKED'
    );
    expectApiError(
      () =>
        f.invoicing.saveByGradeFeeStructures(t1.admin1Ctx, {
          campusId: t1.campusA,
          academicTermId: t1.term1Id,
          gradeLevelId: t1.gradeId,
          day: { enabled: false, items: [] },
          boarding: { enabled: true, items: [] },
        }),
      409,
      'FEE_STRUCTURE_PUBLISHED_LOCKED'
    );

    // 5. Copy from Grade (Grade 7 -> Grade 8) preserves applicability & notes, rejects same grade / published target
    expectApiError(
      () =>
        f.invoicing.copyFeeStructuresFromGrade(t1.campusAdminACtx, {
          campusId: t1.campusA,
          academicTermId: t1.term1Id,
          sourceGradeLevelId: t1.gradeId,
          targetGradeLevelId: t1.gradeId,
          boardingTypes: ['day'],
          overwriteExistingDrafts: true,
        }),
      400,
      'SAME_GRADE_LEVEL'
    );
    const copied = f.invoicing.copyFeeStructuresFromGrade(t1.campusAdminACtx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      sourceGradeLevelId: t1.gradeId,
      targetGradeLevelId: grade8Id,
      boardingTypes: ['day', 'boarding'],
      overwriteExistingDrafts: true,
    });
    assert.equal(copied.activeGrade?.gradeLevelId, grade8Id);
    assert.equal(copied.activeGrade?.day?.status, 'draft');
    const copiedCaution = copied.activeGrade?.day?.items.find((i) => i.voteheadId === caution.id);
    assert.equal(copiedCaution?.applicability, 'new_admissions_only');
    assert.equal(copiedCaution?.notes, 'Refundable once');

    // Reject copying into a published grade
    expectApiError(
      () =>
        f.invoicing.copyFeeStructuresFromGrade(t1.campusAdminACtx, {
          campusId: t1.campusA,
          academicTermId: t1.term1Id,
          sourceGradeLevelId: grade8Id,
          targetGradeLevelId: t1.gradeId,
          boardingTypes: ['day'],
          overwriteExistingDrafts: true,
        }),
      409,
      'FEE_STRUCTURE_PUBLISHED_LOCKED'
    );

    // 6. Clone from Previous Term (Term 1 -> Term 2) with +7.5% adjustment
    const cloned = f.invoicing.cloneGradeFromPreviousTerm(t1.campusAdminACtx, {
      campusId: t1.campusA,
      sourceAcademicTermId: t1.term1Id,
      targetAcademicTermId: t1.term2Id,
      gradeLevelId: t1.gradeId,
      percentageAdjustment: 7.5,
      overwriteExistingDrafts: true,
    });
    assert.equal(cloned.activeGrade?.day?.status, 'draft');
    assert.equal(cloned.activeGrade?.day?.totals?.mandatoryAll, '10750.00');
    assert.equal(cloned.activeGrade?.day?.totals?.newAdmissionsOnly, '2687.50');
    assert.equal(cloned.activeGrade?.day?.totals?.optionalOptIn, '3225.00');

    // 7. Bulk invoicing: new_admissions_only billed ONLY when student.admittedTermId === academicTermId AND never re-billed
    const s1Record = f.db.tables.students.find((s) => s.id === t1.s1)!;
    s1Record.admittedTermId = t1.term1Id; // new admission in Term 1

    f.invoicing.bulkGenerateInvoices(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      dueDate: '2026-02-01',
      includeCarryForward: false,
    });
    const s1Term1Inv = f.invoicing.listInvoices(t1.admin1Ctx, { studentId: t1.s1, academicTermId: t1.term1Id, limit: 5, offset: 0 }).items[0];
    const s2Term1Inv = f.invoicing.listInvoices(t1.admin1Ctx, { studentId: t1.s2, academicTermId: t1.term1Id, limit: 5, offset: 0 }).items[0];
    assert.equal(s1Term1Inv.totalAmount, 12500); // Tuition 10000 + Caution 2500
    assert.equal(s2Term1Inv.totalAmount, 10000); // Tuition 10000 only (not admitted in Term 1)

    // Publish Term 2 & move s1's admittedTermId to term2Id -> still must NOT re-bill caution because Term 1 already billed it
    f.invoicing.publishByGradeFeeStructures(t1.campusAdminACtx, {
      campusId: t1.campusA,
      academicTermId: t1.term2Id,
      gradeLevelId: t1.gradeId,
      boardingTypes: ['day', 'boarding'],
    });
    s1Record.admittedTermId = t1.term2Id;
    f.invoicing.bulkGenerateInvoices(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term2Id,
      dueDate: '2026-05-15',
      includeCarryForward: false,
    });
    const s1Term2Inv = f.invoicing.listInvoices(t1.admin1Ctx, { studentId: t1.s1, academicTermId: t1.term2Id, limit: 5, offset: 0 }).items[0];
    assert.equal(s1Term2Inv.totalAmount, 10750); // Caution NOT re-billed

    // 8. Parent & Student published fee schedules
    const parentSchedule = f.invoicing.getParentChildPublishedFeeStructure(t1.parent1Ctx, t1.s1, t1.term1Id);
    assert.equal(parentSchedule.totals.mandatoryAll, '10000.00');
    assert.equal(parentSchedule.totals.newAdmissionsOnly, '2500.00');
    assert.equal(parentSchedule.totals.optionalOptIn, '3000.00');
    assert.equal(parentSchedule.groups.termlyMandatoryFees.length, 1);
    assert.equal(parentSchedule.groups.oneTimeAdmissionFees.length, 1);
    assert.equal(parentSchedule.groups.optionalAddOns.length, 1);

    expectApiError(
      () => f.invoicing.getParentChildPublishedFeeStructure(t1.parent2Ctx, t1.s1, t1.term1Id),
      403,
      'CHILD_ACCESS_FORBIDDEN'
    );
    expectApiError(
      () => f.invoicing.getParentChildPublishedFeeStructure(t1.teacherCtx, t1.s1, t1.term1Id),
      403,
      'FINANCE_FORBIDDEN'
    );

    // Disabled by default -> 403 for student; enabled -> returns published schedule
    expectApiError(
      () => f.invoicing.getStudentPublishedFeeStructure(t1.student1Ctx, t1.term1Id),
      403,
      'STUDENT_FINANCE_VIEW_DISABLED'
    );
    const settings = f.repo.getSettings(t1.schoolId, t1.orgId);
    f.repo.upsertSettings({ ...settings, allowStudentView: true, updatedAt: now });
    const studentSchedule = f.invoicing.getStudentPublishedFeeStructure(t1.student1Ctx, t1.term1Id);
    assert.equal(studentSchedule.totals.mandatoryAll, '10000.00');
  });

  it('enforces grade/campus report filters, 2-step Maker-Checker reversals, student PDF RBAC, multi-page PDFs & scheduler exports', () => {
    const f = createFixture();
    const { t1 } = f;
    const now = new Date().toISOString();

    // 1. Scheduler exports
    assert.ok(FINANCE_CRON_JOBS.length >= 2);
    assert.ok(FINANCE_CRON_JOBS.every((j) => j.timezone === 'Africa/Nairobi' && j.cron.split(' ').length === 5));
    assert.ok(FINANCE_QUEUE_NAMES.FEE_REMINDERS && FINANCE_QUEUE_NAMES.EOD_SUMMARY);

    // 2. Setup invoices on Campus A & Campus B
    const tuition = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Tuition', code: 'TUI', allocationPriority: 1 });
    const fsA = f.invoicing.createFeeStructure(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      boardingType: 'day',
      items: [{ voteheadId: tuition.id, amount: 10000 }],
    });
    f.invoicing.publishFeeStructure(t1.admin1Ctx, fsA.id);
    f.invoicing.bulkGenerateInvoices(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      dueDate: '2026-01-01',
      includeCarryForward: false,
    });
    const fsB = f.invoicing.createFeeStructure(t1.admin1Ctx, {
      campusId: t1.campusB,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      boardingType: 'day',
      items: [{ voteheadId: tuition.id, amount: 8000 }],
    });
    f.invoicing.publishFeeStructure(t1.admin1Ctx, fsB.id);
    f.invoicing.bulkGenerateInvoices(t1.admin1Ctx, {
      campusId: t1.campusB,
      academicTermId: t1.term1Id,
      dueDate: '2026-01-01',
      includeCarryForward: false,
    });

    // 3. gradeLevelId filter in getArrearsReport & sendFeeReminders (UUID resolved to grade name)
    const matchingArrears = f.reporting.getArrearsReport(t1.admin1Ctx, {
      gradeLevelId: t1.gradeId,
      limit: 50,
      offset: 0,
    });
    assert.ok(matchingArrears.total >= 2);
    const missingArrears = f.reporting.getArrearsReport(t1.admin1Ctx, {
      gradeLevelId: generateUuid(),
      limit: 50,
      offset: 0,
    });
    assert.equal(missingArrears.total, 0);

    const remMatch = f.reminders.sendFeeReminders(t1.admin1Ctx, { gradeLevelId: t1.gradeId });
    assert.ok(remMatch.queuedCount >= 1);
    const remLog = f.repo.store.reminderLogs.find((r) => r.schoolId === t1.schoolId);
    assert.ok(remLog?.message.includes('/app/my-fees'));
    const remMiss = f.reminders.sendFeeReminders(t1.admin1Ctx, { gradeLevelId: generateUuid() });
    assert.equal(remMiss.queuedCount, 0);

    // 4. Payments & EOD campusId filter
    const payA = f.reconciliation.recordManualPayment(t1.bursarCtx, {
      studentId: t1.s1,
      paymentMethod: 'cash',
      amount: 5000,
    });
    const payB = f.reconciliation.recordManualPayment(t1.admin1Ctx, {
      studentId: t1.sCampusB,
      paymentMethod: 'bank_slip',
      amount: 3000,
    });
    const today = new Date().toISOString().slice(0, 10);
    const eodA = f.reporting.getEndOfDaySummary(t1.admin1Ctx, today, t1.campusA);
    assert.ok(eodA.groups.length > 0);
    assert.ok(eodA.groups.every((g) => g.campusId === t1.campusA));
    assert.ok(eodA.groups.some((g) => g.totalAmount === 5000));
    const eodB = f.reporting.getEndOfDaySummary(t1.admin1Ctx, today, t1.campusB);
    assert.ok(eodB.groups.every((g) => g.campusId === t1.campusB));
    assert.ok(payB.payment.id);

    // 5. 2-step Maker-Checker payment reversal for bursar / campus_admin
    const revReq = f.adjustments.reversePayment(t1.bursarCtx, payA.payment.id, 'Duplicate deposit slip');
    assert.equal(revReq.status, 'pending_approval');
    assert.ok(revReq.adjustment);
    assert.equal(revReq.adjustment!.type, 'payment_reversal');
    // Payment must NOT be reversed yet
    assert.equal(f.repo.findPaymentById(t1.schoolId, payA.payment.id)?.status, 'reconciled');
    // Duplicate pending request blocked with 409
    expectApiError(
      () => f.adjustments.reversePayment(t1.campusAdminACtx, payA.payment.id, 'Second request'),
      409,
      'REVERSAL_ALREADY_PENDING'
    );
    // Non-admin approval blocked
    expectApiError(
      () => f.adjustments.approveAdjustment(t1.campusAdminACtx, revReq.adjustment!.id),
      403,
      'APPROVAL_ROLE_FORBIDDEN'
    );
    // School admin approves -> executes reversal atomically
    const revApproved = f.adjustments.approveAdjustment(t1.admin1Ctx, revReq.adjustment!.id);
    assert.equal(revApproved.adjustment.status, 'approved');
    assert.equal(f.repo.findPaymentById(t1.schoolId, payA.payment.id)?.status, 'reversed');
    const s1InvAfter = f.invoicing.listInvoices(t1.admin1Ctx, { studentId: t1.s1, limit: 5, offset: 0 }).items[0];
    assert.equal(s1InvAfter.amountPaid, 0);
    assert.ok(
      f.repo.store.financeAuditLogs.some(
        (l) =>
          l.action === 'payment_reversal_requested' &&
          l.entityId === revReq.adjustment!.id &&
          l.metadataJson.paymentId === payA.payment.id
      )
    );

    // 6. Student PDF RBAC & ownership enforcement
    expectApiError(
      () => f.pdf.generateReceiptPdf(t1.student1Ctx, payA.payment.id),
      403,
      'STUDENT_FINANCE_VIEW_DISABLED'
    );
    expectApiError(
      () => f.pdf.generateStatementPdf(t1.student1Ctx, t1.s1),
      403,
      'STUDENT_FINANCE_VIEW_DISABLED'
    );

    const settings = f.repo.getSettings(t1.schoolId, t1.orgId);
    f.repo.upsertSettings({ ...settings, allowStudentView: true, updatedAt: now });

    const ownReceipt = f.pdf.generateReceiptPdf(t1.student1Ctx, payA.payment.id);
    assert.ok(ownReceipt.buffer.toString('utf8').startsWith('%PDF-1.4'));
    const ownStmt = f.pdf.generateStatementPdf(t1.student1Ctx, t1.s1);
    assert.ok(ownStmt.buffer.toString('utf8').startsWith('%PDF-1.4'));

    expectApiError(
      () => f.pdf.generateReceiptPdf(t1.student1Ctx, payB.payment.id),
      403,
      'CHILD_ACCESS_FORBIDDEN'
    );
    expectApiError(
      () => f.pdf.generateStatementPdf(t1.student1Ctx, t1.sCampusB),
      403,
      'CHILD_ACCESS_FORBIDDEN'
    );

    // 7. Multi-page PDF pagination (50+ payments -> /Count > 1)
    for (let i = 0; i < 45; i++) {
      f.reconciliation.recordManualPayment(t1.bursarCtx, {
        studentId: t1.s1,
        paymentMethod: 'cash',
        amount: 100,
        providerTxRef: `MP-${i}`,
      });
    }
    const bigStmt = f.pdf.generateStatementPdf(t1.admin1Ctx, t1.s1);
    const bigText = bigStmt.buffer.toString('utf8');
    assert.ok(bigText.startsWith('%PDF-1.4'));
    const countMatch = bigText.match(/\/Count\s+(\d+)/);
    assert.ok(countMatch && Number(countMatch[1]) > 1, `Expected multi-page PDF, got /Count ${countMatch?.[1]}`);
    assert.ok(bigText.includes('Page 2 of'));
  });

  it('allows staff who are linked parents to view their own child fees & PDFs while blocking other students', () => {
    const f = createFixture();
    const { t1 } = f;
    const now = new Date().toISOString();

    const tuition = f.invoicing.createVotehead(t1.admin1Ctx, { name: 'Tuition', code: 'TUI', allocationPriority: 1 });
    const fs = f.invoicing.createFeeStructure(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      gradeLevelId: t1.gradeId,
      boardingType: 'day',
      items: [{ voteheadId: tuition.id, amount: 12000 }],
    });
    f.invoicing.publishFeeStructure(t1.admin1Ctx, fs.id);
    f.invoicing.bulkGenerateInvoices(t1.admin1Ctx, {
      campusId: t1.campusA,
      academicTermId: t1.term1Id,
      dueDate: '2026-02-01',
      includeCarryForward: false,
    });
    const payChild = f.reconciliation.recordManualPayment(t1.bursarCtx, {
      studentId: t1.s1,
      paymentMethod: 'cash',
      amount: 4000,
    });
    const payOther = f.reconciliation.recordManualPayment(t1.admin1Ctx, {
      studentId: t1.sCampusB,
      paymentMethod: 'cash',
      amount: 3000,
    });

    // Non-parent teacher still strictly blocked
    expectApiError(
      () => f.invoicing.getParentChildFinanceSummary(t1.teacherCtx, t1.s1),
      403,
      'FINANCE_FORBIDDEN'
    );
    expectApiError(
      () => f.pdf.generateReceiptPdf(t1.teacherCtx, payChild.payment.id),
      403,
      'FINANCE_FORBIDDEN'
    );

    // Link teacherCtx AND admin1Ctx as guardians of s1 ONLY
    const linkStaffAsGuardian = (userId: string, name: string) => {
      const guardianId = generateUuid();
      f.db.tables.guardians.push({
        id: guardianId,
        organizationId: t1.orgId,
        schoolId: t1.schoolId,
        campusId: t1.campusA,
        userId,
        fullName: name,
        phone: '+254711000111',
        email: `${name.toLowerCase().replace(/\s+/g, '.')}@test.local`,
        occupation: 'Staff',
        nationalId: null,
        address: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      f.db.tables.studentGuardians.push({
        id: generateUuid(),
        organizationId: t1.orgId,
        schoolId: t1.schoolId,
        studentId: t1.s1,
        guardianId,
        relationship: 'FATHER',
        isPrimary: false,
        canPickup: true,
        emergencyContact: true,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
    };

    linkStaffAsGuardian(t1.teacherCtx.userId, 'Teacher Parent');
    linkStaffAsGuardian(t1.admin1Ctx.userId, 'Admin Parent');

    // Teacher who is a parent can view/download ONLY their linked child's records
    const teacherSum = f.invoicing.getParentChildFinanceSummary(t1.teacherCtx, t1.s1);
    assert.equal(teacherSum.student.id, t1.s1);
    const teacherSched = f.invoicing.getParentChildPublishedFeeStructure(t1.teacherCtx, t1.s1, t1.term1Id);
    assert.equal(teacherSched.totals.mandatoryAll, '12000.00');
    const teacherReceipt = f.pdf.generateReceiptPdf(t1.teacherCtx, payChild.payment.id);
    assert.ok(teacherReceipt.buffer.toString('utf8').startsWith('%PDF-1.4'));
    const teacherStmt = f.pdf.generateStatementPdf(t1.teacherCtx, t1.s1);
    assert.ok(teacherStmt.buffer.toString('utf8').startsWith('%PDF-1.4'));

    // Still strictly forbidden from accessing another student's fees or PDFs
    expectApiError(
      () => f.invoicing.getParentChildFinanceSummary(t1.teacherCtx, t1.sCampusB),
      403,
      'CHILD_ACCESS_FORBIDDEN'
    );
    expectApiError(
      () => f.pdf.generateReceiptPdf(t1.teacherCtx, payOther.payment.id),
      403,
      'CHILD_ACCESS_FORBIDDEN'
    );
    expectApiError(
      () => f.pdf.generateStatementPdf(t1.teacherCtx, t1.sCampusB),
      403,
      'CHILD_ACCESS_FORBIDDEN'
    );

    // School admin who is also a parent can use parent child endpoints for their own child
    const adminSum = f.invoicing.getParentChildFinanceSummary(t1.admin1Ctx, t1.s1);
    assert.equal(adminSum.student.id, t1.s1);
    expectApiError(
      () => f.invoicing.getParentChildFinanceSummary(t1.admin1Ctx, t1.sCampusB),
      403,
      'CHILD_ACCESS_FORBIDDEN'
    );
  });
});
