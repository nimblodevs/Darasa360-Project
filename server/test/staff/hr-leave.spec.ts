import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { AuthzContext } from '../../src/common/types/authz-context.ts';
import { ConfigService } from '../../src/config/config.service.ts';
import { generateUuid } from '../../src/core/crypto.ts';
import { DarasaDatabase } from '../../src/core/db.ts';
import { ApiError } from '../../src/core/errors.ts';
import { DomainEventBus } from '../../src/events/domain-event-bus.ts';
import { AuditService } from '../../src/modules/audit/index.ts';
import { LedgerRepository, LedgerService } from '../../src/modules/ledger/index.ts';
import { OrganizationsService } from '../../src/modules/organizations/index.ts';
import {
  PAYSLIP_TEMPLATE_CATALOG,
  PayrollRepository,
  PayrollService,
  PayrollStorageService,
  PayslipPdfEngine,
} from '../../src/modules/payroll/index.ts';
import {
  calculateMonthlyLeaveAccrual,
  calculateOverlappingLeavePortionForPeriod,
  calculateWorkingLeaveDays,
  computeLeaveEncashmentCents,
  StaffService,
  splitSickLeaveDays,
} from '../../src/modules/staff/index.ts';

const tempStorageDirs: string[] = [];

after(() => {
  for (const dir of tempStorageDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeCtx(input: {
  userId: string;
  organizationId: string;
  schoolId: string;
  roleKeys?: string[];
  permissions?: string[];
  fullName?: string;
}): AuthzContext {
  return {
    userId: input.userId,
    sessionId: `sess-${generateUuid().slice(0, 8)}`,
    email: `${input.userId}@darasa360.test`,
    fullName: input.fullName ?? 'HR Admin',
    twoFactorEnabled: false,
    isPlatformAdmin: false,
    organizationId: input.organizationId,
    schoolId: input.schoolId,
    campusId: null,
    scope: 'SCHOOL',
    roleKeys: input.roleKeys ?? ['school_admin'],
    permissions: input.permissions ?? [
      'staff.read',
      'staff.manage',
      'staff.approve',
      'payroll.read',
      'payroll.prepare',
      'payroll.approve',
      'ledger.read',
      'ledger.manage',
    ],
    authorizedCampusIds: [],
    authorizedSchoolIds: [input.schoolId],
    requestId: `req-${generateUuid().slice(0, 8)}`,
    ip: '127.0.0.1',
    userAgent: 'node:test',
  };
}

function setupHrPayrollFixture() {
  const db = new DarasaDatabase({ persistPath: null });
  const events = new DomainEventBus();
  const audit = new AuditService(db);
  const organizations = new OrganizationsService(db, audit, events);
  const config = new ConfigService();

  const orgId = generateUuid();
  const schoolId = generateUuid();
  const campusId = generateUuid();
  const hrUserId = generateUuid();
  const approverUserId = generateUuid();
  const now = new Date().toISOString();

  db.tables.organizations.push({
    id: orgId,
    name: 'Makini Academy Group',
    slug: 'makini-group',
    country: 'KE',
    currency: 'KES',
    timezone: 'Africa/Nairobi',
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });

  db.tables.schools.push({
    id: schoolId,
    organizationId: orgId,
    name: 'Makini Senior School',
    code: 'MKN-01',
    operatingModel: 'SINGLE_CAMPUS',
    curriculum: '8-4-4 / CBC',
    email: 'hr@makini.test',
    phoneNumber: '+254700000001',
    county: 'Nairobi',
    poAddress: 'P.O. Box 12345-00100, Nairobi',
    logoDataUrl: null,
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });

  db.tables.campuses.push({
    id: campusId,
    organizationId: orgId,
    schoolId,
    name: 'Main Campus',
    code: 'MAIN',
    isDefault: true,
    status: 'ACTIVE',
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });

  const staffService = new StaffService(db, organizations, audit, events);
  const ledgerRepo = new LedgerRepository(db);
  const ledgerService = new LedgerService(ledgerRepo, audit, events);
  ledgerService.ensureStandardCoa(orgId, schoolId);

  const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'darasa-hr-payroll-'));
  tempStorageDirs.push(storageDir);
  const payrollRepo = new PayrollRepository(db, randomBytes(32));
  const payrollStorage = new PayrollStorageService(config, storageDir);
  const payslipPdf = new PayslipPdfEngine(config);

  const payrollService = new PayrollService(
    payrollRepo,
    payrollStorage,
    audit,
    events,
    (journal) => ledgerService.postSystemJournal(journal),
    {
      getPayrollUnpaidLeaveInputs: (sid, y, m) =>
        staffService.leaveManager.getPayrollUnpaidLeaveInputs(sid, y, m),
      getPayrollExitSettlementInputs: (sid, y, m) =>
        staffService.lifecycle.getPayrollExitSettlementInputs(sid, y, m),
      lockLeaveRequestsInPayrollRun: (sid, ids, runId) =>
        staffService.leaveManager.lockLeaveRequestsInPayrollRun(sid, ids, runId),
      releaseLeaveRequestsForVoidedRun: (sid, runId) =>
        staffService.leaveManager.releaseLeaveRequestsForVoidedRun(sid, runId),
      markExitCasesSettledInPayroll: (sid, staffIds, runId, actorUserId) =>
        staffService.lifecycle.markExitCasesSettledInPayroll(sid, staffIds, runId, actorUserId),
      releaseExitCasesForVoidedRun: (sid, runId) =>
        staffService.lifecycle.releaseExitCasesForVoidedRun(sid, runId),
    }
  );

  // Use ACTUAL_CALENDAR_DAYS for clear daily-rate assertions and disable maker-checker if desired,
  // or keep maker-checker enabled and use separate prep/approve contexts.
  const prepCtx = makeCtx({ userId: hrUserId, organizationId: orgId, schoolId, fullName: 'HR Officer' });
  const approveCtx = makeCtx({ userId: approverUserId, organizationId: orgId, schoolId, fullName: 'Principal' });

  payrollService.updateSettings(approveCtx, {
    prorationBasis: 'ACTUAL_CALENDAR_DAYS',
    enforcePayrollMakerChecker: true,
    employerKraPin: 'P051234567K',
    employerNssfCode: 'NSSF-MKN-01',
    employerShaCode: 'SHA-MKN-01',
  });

  return {
    db,
    orgId,
    schoolId,
    campusId,
    hrUserId,
    approverUserId,
    prepCtx,
    approveCtx,
    staffService,
    payrollService,
    payrollRepo,
    payslipPdf,
  };
}

describe('Kenyan Employment Act Leave Calculator Engine', () => {
  const holidays2026 = [
    { holidayDate: '2026-04-03', name: 'Good Friday' },
    { holidayDate: '2026-04-06', name: 'Easter Monday' },
    { holidayDate: '2026-05-01', name: 'Labour Day' },
    { holidayDate: '2026-06-01', name: 'Madaraka Day' },
    { holidayDate: '2026-12-26', name: 'Boxing Day' }, // 2026-12-26 is Saturday!
  ];

  it('distinguishes MON_FRI vs MON_SAT and avoids double-counting weekend holidays', () => {
    // Thu 2026-04-02 -> Tue 2026-04-07 spans:
    // Thu Apr 2 (work), Fri Apr 3 (Good Friday), Sat Apr 4, Sun Apr 5, Mon Apr 6 (Easter Monday), Tue Apr 7 (work)
    const monFri = calculateWorkingLeaveDays({
      startDate: '2026-04-02',
      endDate: '2026-04-07',
      workingDaysBasis: 'MON_FRI',
      publicHolidays: holidays2026,
    });
    assert.equal(monFri.calendarDays, 6);
    assert.equal(monFri.weekendDaysExcluded, 2); // Sat + Sun
    assert.equal(monFri.publicHolidaysExcluded, 2); // Good Friday + Easter Monday
    assert.equal(monFri.chargeableLeaveDays, 2); // Thu + Tue

    const monSat = calculateWorkingLeaveDays({
      startDate: '2026-04-02',
      endDate: '2026-04-07',
      workingDaysBasis: 'MON_SAT',
      publicHolidays: holidays2026,
    });
    assert.equal(monSat.weekendDaysExcluded, 1); // Sun only
    assert.equal(monSat.publicHolidaysExcluded, 2);
    assert.equal(monSat.chargeableLeaveDays, 3); // Thu + Sat + Tue

    // Dec 25 (Fri) + Dec 26 (Sat Boxing Day) on MON_FRI: Dec 26 is counted as weekend, NOT double-counted as holiday
    const boxingDayMonFri = calculateWorkingLeaveDays({
      startDate: '2026-12-24',
      endDate: '2026-12-27',
      workingDaysBasis: 'MON_FRI',
      publicHolidays: [
        { holidayDate: '2026-12-25', name: 'Christmas Day' },
        { holidayDate: '2026-12-26', name: 'Boxing Day' },
      ],
    });
    assert.equal(boxingDayMonFri.weekendDaysExcluded, 2);
    assert.equal(boxingDayMonFri.publicHolidaysExcluded, 1);
    assert.equal(boxingDayMonFri.chargeableLeaveDays, 1);
  });

  it('supports single-day half-day deductions and returns 0 when only weekends/holidays fall in range', () => {
    const half = calculateWorkingLeaveDays({
      startDate: '2026-05-04',
      endDate: '2026-05-04',
      workingDaysBasis: 'MON_FRI',
      publicHolidays: holidays2026,
      isHalfDay: true,
    });
    assert.equal(half.chargeableLeaveDays, 0.5);

    const zeroHoliday = calculateWorkingLeaveDays({
      startDate: '2026-04-03',
      endDate: '2026-04-06',
      workingDaysBasis: 'MON_FRI',
      publicHolidays: holidays2026,
    });
    assert.equal(zeroHoliday.chargeableLeaveDays, 0);
  });

  it('splits cumulative sick leave per Sec. 30 (7 full pay, 7 half pay = 0.5 unpaid eq, then 1.0 unpaid eq)', () => {
    // 4 prior sick days used -> requesting 10 more spans days 5..14 (3 full pay, 7 half pay)
    const splitA = splitSickLeaveDays(10, 4, 7, 7);
    assert.equal(splitA.fullPayDays, 3);
    assert.equal(splitA.halfPayDays, 7);
    assert.equal(splitA.unpaidDays, 0);
    assert.equal(splitA.effectiveUnpaidDays, 3.5);

    // 12 prior sick days used -> requesting 5 more spans days 13..17 (0 full pay, 2 half pay, 3 unpaid)
    const splitB = splitSickLeaveDays(5, 12, 7, 7);
    assert.equal(splitB.fullPayDays, 0);
    assert.equal(splitB.halfPayDays, 2);
    assert.equal(splitB.unpaidDays, 3);
    assert.equal(splitB.effectiveUnpaidDays, 4); // 3 + 2 * 0.5
  });

  it('calculates 1.75/mo prorated accrual and skips SCHOOL_TERM_RECESS scheme', () => {
    const fullJan = calculateMonthlyLeaveAccrual({
      annualEntitlementDays: 21,
      accrualMethod: 'MONTHLY_ACCRUAL',
      leaveScheme: 'ACCRUAL_21_DAYS',
      staffStatus: 'ACTIVE',
      year: 2027,
      month: 1,
      hireDate: '2025-01-01',
    });
    assert.equal(fullJan.accruedDays, 1.75);

    // Joined on 16th of a 30-day month -> 15 active days -> 0.5 * 1.75 = 0.88 (rounded to 2dp)
    const midMonth = calculateMonthlyLeaveAccrual({
      annualEntitlementDays: 21,
      accrualMethod: 'MONTHLY_ACCRUAL',
      leaveScheme: 'ACCRUAL_21_DAYS',
      staffStatus: 'ACTIVE',
      year: 2027,
      month: 4,
      hireDate: '2027-04-16',
    });
    assert.equal(midMonth.activeDaysInMonth, 15);
    assert.equal(midMonth.accruedDays, 0.88);

    const recess = calculateMonthlyLeaveAccrual({
      annualEntitlementDays: 21,
      accrualMethod: 'MONTHLY_ACCRUAL',
      leaveScheme: 'SCHOOL_TERM_RECESS',
      staffStatus: 'ACTIVE',
      year: 2027,
      month: 1,
      hireDate: '2025-01-01',
    });
    assert.equal(recess.accruedDays, 0);
    assert.ok(recess.skippedReason);
  });

  it('splits cross-month leave requests cleanly across payroll periods and computes encashment', () => {
    // Thu Jan 28 -> Thu Feb 4, 2027 on MON_FRI:
    // Jan portion: Thu Jan 28, Fri Jan 29 (2 working days; Sat 30, Sun 31 excluded)
    // Feb portion: Mon Feb 1, Tue Feb 2, Wed Feb 3, Thu Feb 4 (4 working days)
    // Total = 6 working days
    const janPortion = calculateOverlappingLeavePortionForPeriod({
      requestStartDate: '2027-01-28',
      requestEndDate: '2027-02-04',
      periodYear: 2027,
      periodMonth: 1,
      workingDaysBasis: 'MON_FRI',
      publicHolidays: [],
      totalChargeableDays: 6,
      totalEffectiveUnpaidDays: 6,
    });
    const febPortion = calculateOverlappingLeavePortionForPeriod({
      requestStartDate: '2027-01-28',
      requestEndDate: '2027-02-04',
      periodYear: 2027,
      periodMonth: 2,
      workingDaysBasis: 'MON_FRI',
      publicHolidays: [],
      totalChargeableDays: 6,
      totalEffectiveUnpaidDays: 6,
    });
    assert.equal(janPortion.periodChargeableDays, 2);
    assert.equal(janPortion.periodEffectiveUnpaidDays, 2);
    assert.equal(febPortion.periodChargeableDays, 4);
    assert.equal(febPortion.periodEffectiveUnpaidDays, 4);

    assert.equal(
      computeLeaveEncashmentCents({
        basicSalaryCents: 6_000_000, // KES 60,000
        totalPeriodDays: 30,
        unusedAnnualLeaveDays: 5,
      }),
      1_000_000 // KES 10,000
    );
  });
});

describe('HR Leave Workflow, Contracts, Offboarding & Payroll Integration', () => {
  it('enforces medical notes, overlap checks, cancellation, and accrual idempotency', () => {
    const fx = setupHrPayrollFixture();
    const teacherUserId = generateUuid();
    const createdTeacher = fx.staffService.createStaff({
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      allowedCampusIds: null,
      actorUserId: fx.hrUserId,
      requestId: 'req-create-teacher',
      data: {
        campusId: fx.campusId,
        fullName: 'Grace Wanjiku',
        email: 'grace@makini.test',
        designation: 'Senior Mathematics Teacher',
        employmentType: 'PERMANENT',
        hireDate: '2025-01-01',
      },
    });
    // Link teacher user account so self-service flows can test separation of duties
    const teacherProfile = fx.db.tables.staffProfiles.find((s) => s.id === createdTeacher.id)!;
    teacherProfile.userId = teacherUserId;

    const actor = { actorUserId: teacherUserId, requestId: 'req-self-leave' };

    // 1. Sick leave > 2 working days without medical note is rejected
    assert.throws(
      () =>
        fx.staffService.leaveManager.submitLeaveRequest({
          ...actor,
          organizationId: fx.orgId,
          schoolId: fx.schoolId,
          staff: teacherProfile,
          category: 'SICK',
          startDate: '2027-01-04',
          endDate: '2027-01-06', // Mon-Wed = 3 working days
          reason: 'Severe flu',
        }),
      (err: unknown) => err instanceof ApiError && err.code === 'MEDICAL_NOTE_REQUIRED'
    );

    // 2. Weekend-only submission yields NO_WORKING_LEAVE_DAYS
    assert.throws(
      () =>
        fx.staffService.leaveManager.submitLeaveRequest({
          ...actor,
          organizationId: fx.orgId,
          schoolId: fx.schoolId,
          staff: teacherProfile,
          category: 'UNPAID',
          startDate: '2027-01-09',
          endDate: '2027-01-10', // Sat-Sun
          reason: 'Weekend',
        }),
      (err: unknown) => err instanceof ApiError && err.code === 'NO_WORKING_LEAVE_DAYS'
    );

    // 3. Submit valid 4-day sick leave with attachment, then verify overlap rejection
    const sickReq = fx.staffService.leaveManager.submitLeaveRequest({
      ...actor,
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      staff: teacherProfile,
      category: 'SICK',
      startDate: '2027-01-04',
      endDate: '2027-01-07', // 4 working days
      reason: 'Flu recovery with clinic note',
      attachment: {
        name: 'clinic-note.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
        dataUrl: `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n').toString('base64')}`,
      },
    });
    assert.equal(sickReq.chargeableLeaveDays, 4);

    assert.throws(
      () =>
        fx.staffService.leaveManager.submitLeaveRequest({
          ...actor,
          organizationId: fx.orgId,
          schoolId: fx.schoolId,
          staff: teacherProfile,
          category: 'UNPAID',
          startDate: '2027-01-06',
          endDate: '2027-01-08',
          reason: 'Overlap attempt',
        }),
      (err: unknown) => err instanceof ApiError && err.code === 'OVERLAPPING_LEAVE_REQUEST'
    );

    // 4. Cancel pending sick request and re-verify zero pending days
    const cancelled = fx.staffService.leaveManager.cancelSelfLeaveRequest(
      actor,
      fx.orgId,
      fx.schoolId,
      sickReq.id
    );
    assert.equal(cancelled.status, 'CANCELLED');

    const summaryAfterCancel = fx.staffService.leaveManager.getStaffLeaveSummary(
      fx.orgId,
      fx.schoolId,
      teacherProfile,
      2027
    );
    const sickBal = summaryAfterCancel.balances.find((b) => b.category === 'SICK')!;
    assert.equal(sickBal.pendingDays, 0);

    // 5. Run monthly accruals for Jan 2027 (teacher auto-got ACCRUAL_21_DAYS contract on createStaff)
    const run1 = fx.staffService.leaveManager.runMonthlyAccruals({
      actorUserId: fx.hrUserId,
      requestId: 'req-accrual-1',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      year: 2027,
      month: 1,
    });
    assert.equal(run1.accruedCount, 1);
    assert.equal(run1.totalDaysAccrued, 1.75);

    // Idempotent second run skips same staff
    const run2 = fx.staffService.leaveManager.runMonthlyAccruals({
      actorUserId: fx.hrUserId,
      requestId: 'req-accrual-2',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      year: 2027,
      month: 1,
    });
    assert.equal(run2.accruedCount, 0);
    assert.equal(run2.items[0].status, 'ALREADY_ACCRUED');

    // Switch staff to SCHOOL_TERM_RECESS contract and verify Feb 2027 accrual skips them
    fx.staffService.lifecycle.createAndActivateContract({
      actorUserId: fx.hrUserId,
      requestId: 'req-contract-recess',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      staff: teacherProfile,
      contractType: 'PERMANENT',
      workingDaysBasis: 'MON_FRI',
      leaveScheme: 'SCHOOL_TERM_RECESS',
      jobTitle: 'Senior Mathematics Teacher',
      startDate: '2027-02-01',
      noticePeriodDays: 30,
    });

    const runFeb = fx.staffService.leaveManager.runMonthlyAccruals({
      actorUserId: fx.hrUserId,
      requestId: 'req-accrual-feb',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      year: 2027,
      month: 2,
    });
    assert.equal(runFeb.accruedCount, 0);
    assert.equal(runFeb.items[0].status, 'SKIPPED');
  });

  it('auto-deducts split leave & settles offboarding encashment in Payroll, locks/voids cleanly, and renders all 5 PDF templates', async () => {
    const fx = setupHrPayrollFixture();

    // Staff 1: Cross-month UNPAID leave + Sec. 30 half-pay sick leave
    const staffAUserId = generateUuid();
    const staffACreated = fx.staffService.createStaff({
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      allowedCampusIds: null,
      actorUserId: fx.hrUserId,
      requestId: 'req-staff-a',
      data: {
        campusId: fx.campusId,
        fullName: 'Daniel Kiprop',
        email: 'daniel@makini.test',
        designation: 'Lab Technician',
        employmentType: 'PERMANENT',
        hireDate: '2024-01-01',
        kraPin: 'A009876543Z',
        nationalIdNumber: '22334455',
      },
    });
    const staffA = fx.db.tables.staffProfiles.find((s) => s.id === staffACreated.id)!;
    staffA.userId = staffAUserId;

    // Staff 2: Exiting staff with unused annual leave balance
    const staffBCreated = fx.staffService.createStaff({
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      allowedCampusIds: null,
      actorUserId: fx.hrUserId,
      requestId: 'req-staff-b',
      data: {
        campusId: fx.campusId,
        fullName: 'Miriam Muthoni',
        email: 'miriam@makini.test',
        designation: 'Bursar Assistant',
        employmentType: 'PERMANENT',
        hireDate: '2024-01-01',
        kraPin: 'A001122334Z',
        nationalIdNumber: '33445566',
      },
    });
    const staffB = fx.db.tables.staffProfiles.find((s) => s.id === staffBCreated.id)!;

    // Upsert payroll profiles (KES 62,000 basic each; Jan has 31 days, 1 day = KES 2,000)
    for (const st of [staffA, staffB]) {
      fx.payrollService.upsertProfile(fx.prepCtx, st.id, {
        basicSalaryCents: 6_200_000,
        housingAllowanceCents: 0,
        transportAllowanceCents: 0,
        otherAllowancesCents: 0,
        isResident: true,
        isPrimaryEmployee: true,
        hasDisabilityExemption: false,
        paymentChannel: 'BANK',
        bankCode: '01',
        bankBranchCode: '01100',
        bankAccountNumber: '1234567890',
        voluntaryPensionCents: 0,
        employerRbaMatchCents: 0,
        postRetirementMedicalFundCents: 0,
        mortgageInterestCents: 0,
        qualifyingInsurancePremiumCents: 0,
        monthlyHelbCents: 0,
        monthlySaccoCents: 0,
        isActive: true,
      });
    }

    // Give Staff A 5 prior sick days in Jan, then 4 more sick days (2 full + 2 half = 1.0 effective unpaid day)
    // AND a cross-month UNPAID leave Jan 28..Feb 04 (2 days in Jan, 4 days in Feb).
    const sick1 = fx.staffService.leaveManager.submitLeaveRequest({
      actorUserId: staffAUserId,
      requestId: 's1',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      staff: staffA,
      category: 'SICK',
      startDate: '2027-01-04',
      endDate: '2027-01-08', // 5 working days (Mon..Fri) -> all 5 full pay
      reason: 'Surgery',
      attachment: {
        name: 'med1.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 512,
        dataUrl: `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n').toString('base64')}`,
      },
    });
    fx.staffService.leaveManager.reviewLeaveRequest({
      actorUserId: fx.hrUserId,
      requestId: 'r-s1',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      leaveRequestId: sick1.id,
      allowedCampusIds: null,
      reviewerName: 'HR Officer',
      decision: 'APPROVE',
    });

    const sick2 = fx.staffService.leaveManager.submitLeaveRequest({
      actorUserId: staffAUserId,
      requestId: 's2',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      staff: staffA,
      category: 'SICK',
      startDate: '2027-01-11',
      endDate: '2027-01-14', // 4 working days -> 2 full pay (days 6,7) + 2 half pay (days 8,9) => 1.0 effective unpaid
      reason: 'Extended recovery',
      attachment: {
        name: 'med2.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 512,
        dataUrl: `data:application/pdf;base64,${Buffer.from('%PDF-1.4\n').toString('base64')}`,
      },
    });
    const approvedSick2 = fx.staffService.leaveManager.reviewLeaveRequest({
      actorUserId: fx.hrUserId,
      requestId: 'r-s2',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      leaveRequestId: sick2.id,
      allowedCampusIds: null,
      reviewerName: 'HR Officer',
      decision: 'APPROVE',
    });
    assert.equal(approvedSick2.paidDaysPortion, 2);
    assert.equal(approvedSick2.halfPayDaysPortion, 2);
    assert.equal(approvedSick2.effectiveUnpaidLeaveDays, 1);

    const unpaidCross = fx.staffService.leaveManager.submitLeaveRequest({
      actorUserId: staffAUserId,
      requestId: 'u1',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      staff: staffA,
      category: 'UNPAID',
      startDate: '2027-01-28',
      endDate: '2027-02-04', // 2 days in Jan, 4 days in Feb
      reason: 'Personal travel',
    });
    fx.staffService.leaveManager.reviewLeaveRequest({
      actorUserId: fx.hrUserId,
      requestId: 'r-u1',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      leaveRequestId: unpaidCross.id,
      allowedCampusIds: null,
      reviewerName: 'HR Officer',
      decision: 'APPROVE',
    });

    // Give Staff A annual accrual for Jan 2027 (1.75d) and Staff B 6.25d carryover/accrual then initiate exit on 2027-01-31
    fx.staffService.leaveManager.runMonthlyAccruals({
      actorUserId: fx.hrUserId,
      requestId: 'acc-jan',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      year: 2027,
      month: 1,
    });
    fx.staffService.leaveManager.adjustLeaveBalance({
      actorUserId: fx.hrUserId,
      requestId: 'adj-b',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      staff: staffB,
      leaveYear: 2027,
      leaveType: 'ANNUAL',
      daysDelta: 4.5,
      transactionType: 'OPENING_CARRYOVER',
      notes: '2026 carryover',
    }); // Total Staff B annual balance = 1.75 + 4.5 = 6.25 days

    const exitB = fx.staffService.lifecycle.initiateExitCase({
      actorUserId: fx.hrUserId,
      requestId: 'exit-b',
      organizationId: fx.orgId,
      schoolId: fx.schoolId,
      staff: staffB,
      exitType: 'RESIGNATION',
      exitDate: '2027-01-31',
      noticePeriodDays: 30,
      noticeWaived: false,
      reason: 'Relocation',
    });
    assert.equal(exitB.unusedAnnualLeaveDays, 6.25);

    // 1. Create Jan 2027 Payroll Run
    const janRunRes = fx.payrollService.createRun(fx.prepCtx, {
      periodYear: 2027,
      periodMonth: 1,
      notes: 'Jan 2027 HR test run',
    });

    const entryA = janRunRes.entries.find((e) => e.staffId === staffA.id)!;
    // Jan unpaid leave = 1.0 (half-pay sick eq) + 2.0 (Jan portion of cross-month unpaid) = 3.0 days
    assert.equal(entryA.unpaidLeaveDays, 3);
    assert.equal(entryA.halfPaySickDays, 2);
    assert.equal(entryA.payableDays, 28); // 31 - 3
    // Basic salary KES 62,000 * (28 / 31) = KES 56,000 = 5,600,000 cents
    assert.equal(entryA.proratedBasicSalaryCents, 5_600_000);
    assert.equal(entryA.annualLeaveBalanceDays, 1.75);
    assert.equal(entryA.deductedLeaveRequestIds?.includes(sick2.id), true);
    assert.equal(entryA.deductedLeaveRequestIds?.includes(unpaidCross.id), true);

    const entryB = janRunRes.entries.find((e) => e.staffId === staffB.id)!;
    assert.equal(entryB.exitCaseId, exitB.id);
    assert.equal(entryB.leaveEncashmentDays, 6.25);
    // 6,200,000 * 6.25 / 31 = 1,250,000 cents
    assert.equal(entryB.leaveEncashmentCents, 1_250_000);
    assert.equal(entryB.grossPayCents, 6_200_000 + 1_250_000);
    // Pensionable pay excludes non-pensionable leave encashment
    assert.equal(entryB.pensionablePayCents, 6_200_000);
    const encLine = entryB.lineItems.find((li) => li.code === 'LEAVE_ENCASHMENT');
    assert.ok(encLine);
    assert.equal(encLine.isTaxable, true);
    assert.equal(encLine.isPensionable, false);

    // 2. Submit & Approve Jan 2027 run -> locks leave requests and settles exit case
    fx.payrollService.submitRun(fx.prepCtx, janRunRes.run.id);
    fx.payrollService.approveRun(fx.approveCtx, janRunRes.run.id, 'Approved with HR sync');

    // Note: sick2 is single-month Jan 2027 and is now locked; cross-month unpaid request is also tagged
    // with payrollDeductedInRunId, and exitCaseB is SETTLED_IN_PAYROLL with ENCASHMENT_DEBIT transaction.
    const lockedSick2 = fx.db.tables.staffLeaveRequests!.find((r) => r.id === sick2.id)!;
    assert.equal(lockedSick2.payrollDeductedInRunId, janRunRes.run.id);

    const settledExit = fx.db.tables.staffExitCases!.find((ex) => ex.id === exitB.id)!;
    assert.equal(settledExit.status, 'SETTLED_IN_PAYROLL');
    assert.equal(settledExit.settledPayrollRunId, janRunRes.run.id);

    const exitAnnualBalAfterSettle = fx.staffService.leaveManager.getAvailableBalanceItem(
      fx.orgId,
      fx.schoolId,
      staffB,
      2027,
      'ANNUAL'
    );
    assert.equal(exitAnnualBalAfterSettle.remainingDays, 0);

    // 3. Render payslip PDFs across all 5 templates for entryA and entryB
    const settings = fx.payrollRepo.getSettings(fx.schoolId, fx.orgId);
    const rawEntryA = fx.payrollRepo.listEntriesByRun(fx.schoolId, janRunRes.run.id).find((e) => e.id === entryA.id)!;
    for (const tpl of PAYSLIP_TEMPLATE_CATALOG) {
      const pdfBytes = await fx.payslipPdf.renderPayslipPdf({
        schoolName: 'Makini Senior School',
        settings,
        run: { ...janRunRes.run, status: 'PAID', paidAt: new Date().toISOString() },
        entry: rawEntryA,
        template: tpl.key,
      });
      assert.ok(pdfBytes.subarray(0, 5).toString('utf8') === '%PDF-', `${tpl.key} did not output PDF`);
    }

    // 4. Void Jan 2027 run -> unlocks sick2 & restores exitCaseB back to INITIATED
    fx.payrollService.voidRun(fx.approveCtx, janRunRes.run.id, 'Correction needed');
    const unlockedSick2 = fx.db.tables.staffLeaveRequests!.find((r) => r.id === sick2.id)!;
    assert.equal(unlockedSick2.payrollDeductedInRunId, null);

    const reopenedExit = fx.db.tables.staffExitCases!.find((ex) => ex.id === exitB.id)!;
    assert.equal(reopenedExit.status, 'INITIATED');
    assert.equal(reopenedExit.settledPayrollRunId, null);

    // 5. Verify Feb 2027 run picks up the 4-day Feb portion of cross-month unpaid leave
    const febRunRes = fx.payrollService.createRun(fx.prepCtx, {
      periodYear: 2027,
      periodMonth: 2,
    });
    const febEntryA = febRunRes.entries.find((e) => e.staffId === staffA.id)!;
    assert.equal(febEntryA.unpaidLeaveDays, 4);
    assert.equal(febEntryA.payableDays, 24); // 28 - 4
  });
});
