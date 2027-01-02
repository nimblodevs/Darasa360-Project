import { encryptSecret, generateUuid, hashPassword } from './crypto.ts';
import type { DarasaDatabase } from './db.ts';
import type { GradingScaleBandRecord } from '../modules/academics/index.ts';
import type { AttendanceAuditLogRecord } from '../modules/attendance/index.ts';
import type {
  FinanceCreditBalanceRecord,
  FinanceStoreState,
  PaymentWebhookLogRecord,
} from '../modules/finance/index.ts';
import type { ParentNotificationLogRecord } from '../modules/parent/index.ts';
import {
  calculateKenyaPayroll,
  calculateProration,
  KENYA_2026_STATUTORY_CONFIG,
  maskTail,
  PAYSLIP_TEMPLATE_VERSION,
  prorateAmountCents,
  type PayrollEntryRecord,
  type PayrollReconciliationRecord,
  type PayrollStatutoryRemittanceRecord,
  type PayrollStorageService,
  type PayrollStoreState,
  type PayslipPdfEngine,
  type StaffLoanRepaymentRecord,
  type StaffPayrollProfileRecord,
} from '../modules/payroll/index.ts';
import {
  buildDefaultKenyaHolidaysForYear,
  calculateWorkingLeaveDays,
  computeLeaveEncashmentCents,
  roundLeaveDays,
  splitSickLeaveDays,
  type ComplianceAlertsWorker,
  type LeavePolicyRecord,
  type PublicHolidayRecord,
  type StaffContractRecord,
  type StaffDocumentRecord,
  type StaffExitCaseRecord,
  type StaffLeaveBalanceRecord,
  type StaffLeaveEntitlementRecord,
  type StaffLeaveRequestRecord,
  type StaffLeaveTransactionRecord,
  type StaffProfileRecord,
} from '../modules/staff/index.ts';

// Minimal valid 1-page PDF (base64) for realistic compliance & medical note previews
const TINY_PDF_DATA_URL =
  'data:application/pdf;base64,JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCAzMDAgMTQ0XSA+PgplbmRvYmoKdHJhaWxlcgo8PCAvUm9vdCAxIDAgUiA+PgolJUVPRgo=';
const TINY_PDF_SIZE_BYTES = 186;

function ymdOffset(daysOffset: number): string {
  return new Date(Date.now() + daysOffset * 86_400_000).toISOString().slice(0, 10);
}

function isoDaysAgo(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * 86_400_000).toISOString();
}

function makeDoc(
  type: StaffDocumentRecord['type'],
  name: string,
  expiresAt: string | null
): StaffDocumentRecord {
  return {
    id: generateUuid(),
    type,
    name,
    mimeType: 'application/pdf',
    sizeBytes: TINY_PDF_SIZE_BYTES,
    dataUrl: TINY_PDF_DATA_URL,
    uploadedAt: isoDaysAgo(45),
    expiresAt,
  };
}

/**
 * Idempotent sample data enrichment covering every remaining empty/sparse page:
 * - Custom organization roles & 1 customized system role override (/app/roles, /app/permissions)
 * - BOM vs. TSC-seconded staff, multi-campus cost-center splits, probation/contract dates & docs (/app/staff, /app/payroll/profiles)
 * - 30-day compliance expiry alerts via ComplianceAlertsWorker (/app/staff Compliance Alerts tab)
 * - Staff leave entitlements & leave requests with medical note upload (/app/staff Leave Requests tab & /app/my-staff)
 * - Bank & M-Pesa change requests, Kenya 2026 statutory rates, loan repayments, reconciliations & remittances (/app/payroll/*)
 * - Grading scale bands (/app/academics)
 * - Attendance audit logs (/app/attendance)
 * - Finance overpayment credit balances & M-Pesa webhook logs (/app/finance)
 * - Parent notification logs (/app/parent-management)
 */
export function seedCompleteSampleData(input: {
  db: DarasaDatabase;
  encryptionKey: Buffer;
  complianceWorker: ComplianceAlertsWorker;
  payrollStorage?: PayrollStorageService;
  payrollPdf?: PayslipPdfEngine;
}): { insertedCount: number } {
  if (process.env.NODE_ENV === 'production') {
    return { insertedCount: 0 };
  }

  const { db, encryptionKey, complianceWorker, payrollStorage, payrollPdf } = input;
  const schools = db.tables.schools.filter((s) => s.deletedAt === null);
  if (schools.length === 0) return { insertedCount: 0 };

  let insertedCount = 0;
  let staffMutated = false;
  let payrollMutated = false;
  let financeMutated = false;
  const nowIso = new Date().toISOString();
  const currentYear = new Date().getUTCFullYear();
  const adminUser = db.tables.users.find((u) => u.isPlatformAdmin) ?? db.tables.users[0];
  const actorId = adminUser?.id ?? schools[0].id;
  const actorName = adminUser?.fullName ?? 'Platform Administrator';

  // ------------------------------------------------------------------
  // 1. Custom organization roles + 1 customized system role override
  // ------------------------------------------------------------------
  const primaryOrg = db.tables.organizations[0];
  if (primaryOrg) {
    const permsByKey = new Map(db.tables.permissions.map((p) => [p.key, p.id]));
    const customRoleDefs: Array<{
      key: string;
      name: string;
      description: string;
      scopeDefault: 'SCHOOL' | 'CAMPUS';
      permissionKeys: string[];
    }> = [
      {
        key: 'boarding_master',
        name: 'Boarding Master / Matron',
        description: 'Manages dormitory roll calls, student welfare, medical alerts, and authorized pickups.',
        scopeDefault: 'CAMPUS',
        permissionKeys: [
          'school.read',
          'student.read',
          'staff.read',
          'attendance.read',
          'attendance.manage',
          'parent.read',
          'medical.read',
        ],
      },
      {
        key: 'sports_coordinator',
        name: 'Sports & Co-Curricular Coordinator',
        description: 'Coordinates athletics, clubs, student rosters, and event schedules across campuses.',
        scopeDefault: 'SCHOOL',
        permissionKeys: [
          'school.read',
          'student.read',
          'staff.read',
          'academics.read',
          'attendance.read',
        ],
      },
    ];

    for (const def of customRoleDefs) {
      let existing = db.tables.roles.find(
        (r) => !r.isSystem && r.organizationId === primaryOrg.id && r.key === def.key
      );
      if (!existing) {
        existing = {
          id: generateUuid(),
          key: def.key,
          name: def.name,
          description: def.description,
          scopeDefault: def.scopeDefault,
          isSystem: false,
          organizationId: primaryOrg.id,
          createdAt: nowIso,
        };
        db.tables.roles.push(existing);
        insertedCount += 1;
        for (const pk of def.permissionKeys) {
          const permId = permsByKey.get(pk);
          if (!permId) continue;
          const hasLink = db.tables.rolePermissions.some(
            (rp) => rp.roleId === existing!.id && rp.permissionId === permId
          );
          if (!hasLink) {
            db.tables.rolePermissions.push({
              roleId: existing.id,
              permissionId: permId,
            });
          }
        }
      }
      const roleId = existing.id;
      // Assign custom role to one existing non-admin school membership so Assigned > 0
      const hasAssignment = db.tables.membershipRoles.some((mr) => mr.roleId === roleId);
      if (!hasAssignment) {
        const primarySchoolIds = new Set(
          schools.filter((s) => s.organizationId === primaryOrg.id).map((s) => s.id)
        );
        const targetMembership = db.tables.schoolMemberships.find(
          (sm) => primarySchoolIds.has(sm.schoolId) && sm.userId !== adminUser?.id
        );
        if (targetMembership) {
          db.tables.membershipRoles.push({
            id: generateUuid(),
            schoolMembershipId: targetMembership.id,
            roleId,
            grantedAt: nowIso,
            grantedBy: actorId,
          });
          insertedCount += 1;
        }
      }
    }

    // Add 1 organization-level override on the built-in "teacher" role so Customized tab shows data
    const teacherRole = db.tables.roles.find((r) => r.isSystem && r.key === 'teacher');
    if (teacherRole) {
      const hasOverride = db.tables.organizationRolePermissionOverrides.some(
        (ov) => ov.organizationId === primaryOrg.id && ov.roleId === teacherRole.id
      );
      if (!hasOverride) {
        const permKeyById = new Map(db.tables.permissions.map((p) => [p.id, p.key]));
        const currentKeys = db.tables.rolePermissions
          .filter((rp) => rp.roleId === teacherRole.id)
          .map((rp) => permKeyById.get(rp.permissionId))
          .filter((k): k is string => Boolean(k));
        const extraKey = permsByKey.has('report.read')
          ? 'report.read'
          : permsByKey.has('academics.read')
            ? 'academics.read'
            : null;
        const nextKeys = Array.from(new Set(extraKey ? [...currentKeys, extraKey] : currentKeys));
        if (nextKeys.length > 0) {
          db.tables.organizationRolePermissionOverrides.push({
            organizationId: primaryOrg.id,
            roleId: teacherRole.id,
            permissionKeys: nextKeys,
            updatedAt: nowIso,
          });
          insertedCount += 1;
        }
      }
    }
  }

  // ------------------------------------------------------------------
  // 2. Staff HR Enrichment: BOM/TSC, multi-campus splits, probation, docs
  // ------------------------------------------------------------------
  const staffTables = db.tables as unknown as {
    staffLeaveEntitlements?: StaffLeaveEntitlementRecord[];
    staffLeaveRequests?: StaffLeaveRequestRecord[];
    staffLeavePolicies?: LeavePolicyRecord[];
    schoolPublicHolidays?: PublicHolidayRecord[];
    staffLeaveBalances?: StaffLeaveBalanceRecord[];
    staffLeaveTransactions?: StaffLeaveTransactionRecord[];
    staffContracts?: StaffContractRecord[];
    staffExitCases?: StaffExitCaseRecord[];
  };
  if (!Array.isArray(staffTables.staffLeaveEntitlements)) {
    staffTables.staffLeaveEntitlements = [];
  }
  if (!Array.isArray(staffTables.staffLeaveRequests)) {
    staffTables.staffLeaveRequests = [];
  }
  if (!Array.isArray(staffTables.staffLeavePolicies)) {
    staffTables.staffLeavePolicies = [];
  }
  if (!Array.isArray(staffTables.schoolPublicHolidays)) {
    staffTables.schoolPublicHolidays = [];
  }
  if (!Array.isArray(staffTables.staffLeaveBalances)) {
    staffTables.staffLeaveBalances = [];
  }
  if (!Array.isArray(staffTables.staffLeaveTransactions)) {
    staffTables.staffLeaveTransactions = [];
  }
  if (!Array.isArray(staffTables.staffContracts)) {
    staffTables.staffContracts = [];
  }
  if (!Array.isArray(staffTables.staffExitCases)) {
    staffTables.staffExitCases = [];
  }

  const payrollState = db.tables.payroll as PayrollStoreState;
  const financeState = db.tables.finance as FinanceStoreState;
  if (!Array.isArray(payrollState.bankChangeRequests)) {
    payrollState.bankChangeRequests = [];
  }

  // ------------------------------------------------------------------
  // 1b. Bidirectional Staff <-> User Account Linking (0 unlinked staff)
  // ------------------------------------------------------------------
  const roleByKey = new Map(db.tables.roles.map((r) => [r.key, r]));
  const teacherRoleRef = roleByKey.get('teacher');
  const staffRoleRef = roleByKey.get('staff');
  const demoPasswordHash = hashPassword('Password123!');

  // A) Link every unlinked StaffProfileRecord to a matching user account
  for (const member of db.tables.staffProfiles) {
    if (member.deletedAt !== null || member.userId) continue;
    const normalizedEmail = member.email.trim().toLowerCase();
    let userRow = db.tables.users.find(
      (u) => u.deletedAt === null && u.email.toLowerCase() === normalizedEmail
    );
    if (!userRow) {
      const isTeaching = /teacher|head|dean|robotics|lead|principal/i.test(member.designation ?? '');
      const assignedRole = (isTeaching ? teacherRoleRef : staffRoleRef) ?? teacherRoleRef ?? staffRoleRef;
      userRow = {
        id: generateUuid(),
        email: normalizedEmail,
        passwordHash: demoPasswordHash,
        fullName: member.fullName,
        status: 'ACTIVE',
        roleKey: assignedRole?.key ?? 'staff',
        isPlatformAdmin: false,
        mustChangePassword: false,
        emailVerified: true,
        emailVerifiedAt: nowIso,
        emailVerificationTokenHash: null,
        emailVerificationExpiresAt: null,
        twoFactorEnabled: false,
        twoFactorMethod: null,
        twoFactorSecretEncrypted: null,
        twoFactorRecoveryCodesHash: [],
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
      };
      db.tables.users.push(userRow);
      insertedCount += 1;

      const schMemId = generateUuid();
      db.tables.schoolMemberships.push({
        id: schMemId,
        organizationId: member.organizationId,
        schoolId: member.schoolId,
        userId: userRow.id,
        scope: 'CAMPUS',
        status: 'ACTIVE',
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
      });
      db.tables.campusMemberships.push({
        id: generateUuid(),
        schoolMembershipId: schMemId,
        campusId: member.campusId,
        organizationId: member.organizationId,
        schoolId: member.schoolId,
        createdAt: nowIso,
        deletedAt: null,
      });
      if (assignedRole) {
        db.tables.membershipRoles.push({
          id: generateUuid(),
          schoolMembershipId: schMemId,
          roleId: assignedRole.id,
          grantedBy: actorId,
          grantedAt: nowIso,
        });
      }
      insertedCount += 1;
    }
    member.userId = userRow.id;
    member.updatedAt = nowIso;
    staffMutated = true;

    const pProfile = payrollState.profiles.find((p) => p.staffId === member.id);
    if (pProfile && !pProfile.userId) {
      pProfile.userId = userRow.id;
      payrollMutated = true;
    }
  }

  // B) Create linked StaffProfileRecord for every unlinked employee user account
  const EMPLOYEE_ROLE_KEYS = new Set([
    'organization_admin',
    'school_admin',
    'campus_admin',
    'academic_head',
    'admissions_officer',
    'teacher',
    'nurse',
    'bursar',
    'hr_officer',
    'auditor',
    'gate_security',
    'staff',
  ]);
  const DESIGNATION_BY_ROLE: Record<string, { dept: string; title: string }> = {
    organization_admin: { dept: 'Executive Leadership', title: 'Organization Administrator' },
    school_admin: { dept: 'Administration', title: 'School Principal' },
    campus_admin: { dept: 'Administration', title: 'Campus Administrator' },
    academic_head: { dept: 'Academics', title: 'Academic Dean / HOD' },
    admissions_officer: { dept: 'Admissions', title: 'Admissions Officer' },
    teacher: { dept: 'Academics', title: 'Teacher' },
    nurse: { dept: 'Health & Welfare', title: 'School Nurse / Matron' },
    bursar: { dept: 'Finance', title: 'School Bursar' },
    hr_officer: { dept: 'Human Resources', title: 'HR Officer' },
    auditor: { dept: 'Compliance & Audit', title: 'Internal Auditor' },
    gate_security: { dept: 'Operations & Security', title: 'Gate Security Officer' },
    staff: { dept: 'Operations', title: 'Staff Member' },
  };
  for (const membership of db.tables.schoolMemberships) {
    if (membership.deletedAt !== null || membership.status !== 'ACTIVE') continue;
    const roleIds = db.tables.membershipRoles
      .filter((mr) => mr.schoolMembershipId === membership.id)
      .map((mr) => mr.roleId);
    const roleKeys = roleIds
      .map((rid) => db.tables.roles.find((r) => r.id === rid)?.key)
      .filter((k): k is string => Boolean(k));
    const matchedEmployeeKey = roleKeys.find((k) => EMPLOYEE_ROLE_KEYS.has(k));
    if (!matchedEmployeeKey) continue;

    const alreadyLinked = db.tables.staffProfiles.some(
      (s) =>
        s.deletedAt === null &&
        s.schoolId === membership.schoolId &&
        s.userId === membership.userId
    );
    if (alreadyLinked) continue;

    const userRow = db.tables.users.find(
      (u) => u.deletedAt === null && u.id === membership.userId
    );
    const school = schools.find((s) => s.id === membership.schoolId);
    if (!userRow || !school) continue;
    const schoolCampuses = db.tables.campuses.filter(
      (c) => c.schoolId === school.id && c.deletedAt === null
    );
    const primaryCampus = schoolCampuses[0];
    if (!primaryCampus) continue;

    const existingCount = db.tables.staffProfiles.filter((s) => s.schoolId === school.id).length;
    const schoolPrefix = school.name
      .split(/\s+/)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('')
      .slice(0, 3) || 'SCH';
    const meta = DESIGNATION_BY_ROLE[matchedEmployeeKey] ?? { dept: 'Operations', title: 'Staff Member' };
    const newStaff: StaffProfileRecord = {
      id: generateUuid(),
      organizationId: school.organizationId,
      schoolId: school.id,
      campusId: primaryCampus.id,
      userId: userRow.id,
      staffNumber: `${schoolPrefix}-STF-${String(existingCount + 1).padStart(3, '0')}`,
      fullName: userRow.fullName.replace(/\s*\(Gate Security\)\s*$/i, '').trim(),
      email: userRow.email,
      phone: '+254 712 000 000',
      department: meta.dept,
      designation: meta.title,
      employmentType: 'PERMANENT',
      staffEmployerType: 'BOM',
      status: 'ACTIVE',
      contractEndDate: ymdOffset(365),
      documents: [
        makeDoc('EMPLOYMENT_CONTRACT', `${userRow.email.split('@')[0]}_contract.pdf`, ymdOffset(365)),
        makeDoc('NATIONAL_ID', `${userRow.email.split('@')[0]}_national_id.pdf`, null),
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
      deletedAt: null,
    };
    db.tables.staffProfiles.push(newStaff);
    staffMutated = true;
    insertedCount += 1;
  }

  for (const school of schools) {
    const schoolCampuses = db.tables.campuses.filter(
      (c) => c.schoolId === school.id && c.deletedAt === null
    );
    const schoolStaff = db.tables.staffProfiles.filter(
      (s) => s.schoolId === school.id && s.deletedAt === null && s.status !== 'INACTIVE'
    );
    if (schoolStaff.length === 0) continue;

    schoolStaff.forEach((member, idx) => {
      // Classify BOM vs TSC_SECONDED (every 4th teacher is TSC-seconded on school top-up allowances)
      if (!member.staffEmployerType) {
        const isTsc = idx % 4 === 1 && /teacher|head|dean/i.test(member.designation ?? '');
        member.staffEmployerType = isTsc ? 'TSC_SECONDED' : 'BOM';
        staffMutated = true;

        const pProfile = payrollState.profiles.find((p) => p.staffId === member.id);
        if (pProfile) {
          pProfile.staffEmployerType = member.staffEmployerType;
          if (isTsc) {
            pProfile.isPrimaryEmployee = false;
            pProfile.secondaryFlatPayeRateBps = 3000;
          }
          payrollMutated = true;
        }
      }

      // Multi-campus split allocations for first 2 staff in multi-campus schools
      if (
        schoolCampuses.length >= 2 &&
        idx < 2 &&
        (!member.campusAllocations || member.campusAllocations.length === 0)
      ) {
        const primaryCampus = schoolCampuses.find((c) => c.id === member.campusId) ?? schoolCampuses[0];
        const secondaryCampus = schoolCampuses.find((c) => c.id !== primaryCampus.id)!;
        const pctPrimary = idx === 0 ? 60 : 70;
        const pctSecondary = 100 - pctPrimary;
        member.authorizedCampusIds = [primaryCampus.id, secondaryCampus.id];
        member.campusAllocations = [
          { campusId: primaryCampus.id, percentage: pctPrimary },
          { campusId: secondaryCampus.id, percentage: pctSecondary },
        ];
        staffMutated = true;

        const pProfile = payrollState.profiles.find((p) => p.staffId === member.id);
        if (pProfile) {
          pProfile.campusAllocations = member.campusAllocations.map((a) => ({ ...a }));
          payrollMutated = true;
        }
      }

      // Probation & contract end dates for compliance alerts demo
      if (idx === 0 && !member.contractEndDate) {
        member.contractEndDate = ymdOffset(22); // expiring soon (< 30 days)
        staffMutated = true;
      } else if (idx === 1 && !member.probationEndDate) {
        member.probationEndDate = ymdOffset(14); // expiring soon (< 30 days)
        staffMutated = true;
      } else if (idx === 2 && !member.contractEndDate) {
        member.contractEndDate = ymdOffset(240); // valid future contract
        staffMutated = true;
      }

      // Seed compliance documents if none exist yet on first 4 active staff
      if (idx < 4 && (!member.documents || member.documents.length === 0)) {
        const slug = member.fullName.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24);
        const docs: StaffDocumentRecord[] = [
          makeDoc(
            'EMPLOYMENT_CONTRACT',
            `${slug}_contract.pdf`,
            ymdOffset(idx === 0 ? 22 : 365)
          ),
          makeDoc('NATIONAL_ID', `${slug}_national_id.pdf`, null),
          makeDoc(
            'GOOD_CONDUCT',
            `${slug}_good_conduct.pdf`,
            idx === 1 ? ymdOffset(-6) : idx === 0 ? ymdOffset(18) : ymdOffset(210)
          ),
        ];
        if (/teacher|head|dean/i.test(member.designation ?? '')) {
          docs.push(
            makeDoc(
              'TSC_CERTIFICATE',
              `${slug}_tsc_practicing.pdf`,
              idx === 2 ? ymdOffset(25) : ymdOffset(320)
            )
          );
        }
        if (idx === 3) {
          docs.push(
            makeDoc('WORK_PERMIT', `${slug}_work_permit.pdf`, ymdOffset(11))
          );
        }
        member.documents = docs;
        staffMutated = true;
        insertedCount += docs.length;
      }

      // ----------------------------------------------------------------
      // 3. Kenyan Public Holidays, Contracts, Accruals & Leave Requests
      // ----------------------------------------------------------------
      for (const yr of Array.from(new Set([2026, currentYear]))) {
        const hasEnt = staffTables.staffLeaveEntitlements!.some(
          (e) => e.schoolId === school.id && e.staffId === member.id && e.year === yr
        );
        if (!hasEnt) {
          staffTables.staffLeaveEntitlements!.push({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            staffId: member.id,
            year: yr,
            annualDays: 21,
            sickDays: 14,
            compassionateDays: 3,
            updatedBy: actorId,
            updatedAt: nowIso,
          });
          staffMutated = true;
          insertedCount += 1;
        }
      }

      // Active Employment Contract (if missing)
      const hasContract = staffTables.staffContracts!.some(
        (c) => c.schoolId === school.id && c.staffId === member.id
      );
      if (!hasContract) {
        const isTeaching = /teacher|head|dean|tutor|principal|curriculum|robotics/i.test(
          `${member.designation ?? ''} ${member.department ?? ''}`
        );
        const isSupportShift = /security|driver|matron|cook|caretaker|grounds|cleaner/i.test(
          `${member.designation ?? ''} ${member.department ?? ''}`
        );
        const matchingProfile = payrollState.profiles.find(
          (p) => p.schoolId === school.id && p.staffId === member.id
        );
        staffTables.staffContracts!.push({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          staffId: member.id,
          contractNumber: `CTR-${currentYear}-${member.staffNumber.replace(/[^A-Z0-9-]/gi, '')}`,
          contractType:
            member.employmentType === 'CONTRACT'
              ? 'FIXED_TERM'
              : member.employmentType === 'INTERN'
                ? 'INTERNSHIP'
                : 'PERMANENT_PENSIONABLE',
          workingDaysBasis: isSupportShift ? 'MON_SAT' : 'MON_FRI',
          leaveScheme: isTeaching ? 'SCHOOL_TERM_RECESS' : 'ACCRUAL_21_DAYS',
          jobTitle: member.designation || 'Staff Member',
          department: member.department || 'Administration',
          reportingToStaffId: null,
          basicSalaryCents: matchingProfile?.basicSalaryCents ?? null,
          startDate: member.hireDate ?? `${currentYear}-01-05`,
          endDate: member.contractEndDate ?? null,
          probationEndDate: member.probationEndDate ?? null,
          noticePeriodDays: 30,
          status: member.status === 'ACTIVE' ? 'ACTIVE' : 'TERMINATED',
          notes: isTeaching
            ? 'Kenyan school academic calendar term-recess schedule.'
            : 'Employment Act 21-day monthly prorated annual leave accrual (1.75d/mo).',
          createdBy: actorId,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        staffMutated = true;
        insertedCount += 1;
      }

      // Opening carryover + YTD monthly accruals for current year (non-recess staff)
      const activeContract = staffTables.staffContracts!.find(
        (c) => c.schoolId === school.id && c.staffId === member.id && c.status === 'ACTIVE'
      );
      const hasAnyTx = staffTables.staffLeaveTransactions!.some(
        (t) => t.schoolId === school.id && t.staffId === member.id && t.leaveYear === currentYear
      );
      if (!hasAnyTx) {
        const carryOver = idx % 2 === 0 ? 3.5 : 2.0;
        staffTables.staffLeaveTransactions!.push({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          staffId: member.id,
          leaveYear: currentYear,
          leaveType: 'ANNUAL',
          transactionType: 'OPENING_CARRYOVER',
          daysDelta: carryOver,
          referenceId: null,
          periodMonth: null,
          notes: `Prior year approved carryover (capped max 10 days)`,
          createdBy: actorId,
          createdAt: `${currentYear}-01-02T06:00:00.000Z`,
        });
        let accruedTotal = 0;
        const completedMonths = Math.max(1, new Date().getUTCMonth() + 1);
        if (activeContract?.leaveScheme !== 'SCHOOL_TERM_RECESS') {
          for (let m = 1; m <= completedMonths; m += 1) {
            staffTables.staffLeaveTransactions!.push({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              staffId: member.id,
              leaveYear: currentYear,
              leaveType: 'ANNUAL',
              transactionType: 'MONTHLY_ACCRUAL',
              daysDelta: 1.75,
              referenceId: null,
              periodMonth: m,
              notes: `Monthly accrual 21/12 = 1.75 days (${currentYear}-${String(m).padStart(2, '0')})`,
              createdBy: actorId,
              createdAt: `${currentYear}-${String(m).padStart(2, '0')}-28T06:00:00.000Z`,
            });
            accruedTotal = roundLeaveDays(accruedTotal + 1.75);
          }
        }
        staffTables.staffLeaveBalances!.push({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          staffId: member.id,
          leaveYear: currentYear,
          leaveType: 'ANNUAL',
          openingCarryOverDays: carryOver,
          accruedDays: accruedTotal,
          takenPaidDays: 0,
          takenHalfPayDays: 0,
          takenUnpaidDays: 0,
          pendingApprovalDays: 0,
          availableDays: roundLeaveDays(carryOver + accruedTotal),
          updatedAt: nowIso,
        });
        staffMutated = true;
        insertedCount += 2;
      }
    });

    // Ensure Kenyan Public Holidays exist for 2026 & currentYear per school
    for (const yr of Array.from(new Set([2026, currentYear]))) {
      const defaults = buildDefaultKenyaHolidaysForYear(school.organizationId, school.id, yr, nowIso);
      for (const h of defaults) {
        const exists = staffTables.schoolPublicHolidays!.some(
          (row) => row.schoolId === school.id && row.holidayDate === h.holidayDate
        );
        if (!exists) {
          staffTables.schoolPublicHolidays!.push({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            holidayDate: h.holidayDate,
            name: h.name,
            isNationalKenya: true,
            isRecurring: true,
            createdAt: nowIso,
          });
          staffMutated = true;
          insertedCount += 1;
        }
      }
    }

    // Seed sample Staff Leave Requests for linked staff (with Kenyan working-day & sick-split fields)
    const linkedStaff = schoolStaff.filter((s) => Boolean(s.userId));
    const schoolHolidays = staffTables.schoolPublicHolidays!.filter((h) => h.schoolId === school.id);
    if (
      linkedStaff.length > 0 &&
      !staffTables.staffLeaveRequests!.some((r) => r.schoolId === school.id)
    ) {
      const reviewer = linkedStaff.find((s) => s.userId !== linkedStaff[0].userId) ?? null;
      const samples: Array<{
        member: (typeof linkedStaff)[number];
        category: StaffLeaveRequestRecord['category'];
        startOffset: number;
        endOffset: number;
        reason: string;
        status: StaffLeaveRequestRecord['status'];
        isHalfDay?: boolean;
        withMedicalNote?: boolean;
        reviewNote?: string | null;
      }> = [
        {
          member: linkedStaff[0],
          category: 'ANNUAL',
          startOffset: 14,
          endOffset: 18,
          reason: 'Family annual break before mid-term assessments.',
          status: 'PENDING',
        },
        {
          member: linkedStaff[0],
          category: 'SICK',
          startOffset: -10,
          endOffset: -7,
          reason: 'Outpatient recovery advised by attending clinician.',
          status: 'APPROVED',
          withMedicalNote: true,
          reviewNote: 'Medical note verified and cover arranged.',
        },
      ];
      if (linkedStaff[1]) {
        samples.push({
          member: linkedStaff[1],
          category: 'COMPASSIONATE',
          startOffset: 6,
          endOffset: 7,
          reason: 'Attending immediate family bereavement in Nyeri.',
          status: 'PENDING',
        });
      }
      if (linkedStaff[2]) {
        samples.push({
          member: linkedStaff[2],
          category: 'ANNUAL',
          startOffset: 2,
          endOffset: 4,
          reason: 'Requested leave during exam marking window.',
          status: 'REJECTED',
          reviewNote: 'Please reschedule after term report card submission.',
        });
      }

      for (const s of samples) {
        const campus = schoolCampuses.find((c) => c.id === s.member.campusId);
        const startDate = ymdOffset(s.startOffset);
        const endDate = ymdOffset(s.endOffset);
        const contract = staffTables.staffContracts!.find(
          (c) => c.schoolId === school.id && c.staffId === s.member.id && c.status === 'ACTIVE'
        );
        const workingDaysBasis = contract?.workingDaysBasis ?? 'MON_FRI';
        const calc = calculateWorkingLeaveDays({
          startDate,
          endDate,
          workingDaysBasis,
          excludeWeekendsAndPublicHolidays:
            s.category !== 'MATERNITY' && s.category !== 'PATERNITY',
          publicHolidays: schoolHolidays,
          isHalfDay: s.isHalfDay,
        });
        const chargeable = Math.max(0.5, calc.chargeableLeaveDays || 1);
        const split =
          s.category === 'SICK'
            ? (() => {
                const res = splitSickLeaveDays(chargeable, 0, 7, 7);
                return {
                  paidDaysPortion: res.fullPayDays,
                  halfPayDaysPortion: res.halfPayDays,
                  unpaidDaysPortion: res.unpaidDays,
                  effectiveUnpaidLeaveDays: res.effectiveUnpaidDays,
                };
              })()
            : s.category === 'UNPAID'
              ? {
                  paidDaysPortion: 0,
                  halfPayDaysPortion: 0,
                  unpaidDaysPortion: chargeable,
                  effectiveUnpaidLeaveDays: chargeable,
                }
              : {
                  paidDaysPortion: chargeable,
                  halfPayDaysPortion: 0,
                  unpaidDaysPortion: 0,
                  effectiveUnpaidLeaveDays: 0,
                };
        const reqId = generateUuid();
        staffTables.staffLeaveRequests!.push({
          id: reqId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: s.member.campusId,
          campusName: campus?.name ?? 'Main Campus',
          staffId: s.member.id,
          staffNumber: s.member.staffNumber,
          staffName: s.member.fullName,
          userId: s.member.userId!,
          category: s.category,
          startDate,
          endDate,
          daysCount: chargeable,
          isHalfDay: Boolean(s.isHalfDay),
          workingDaysBasis,
          chargeableLeaveDays: chargeable,
          calendarDaysCount: calc.calendarDays,
          weekendDaysExcluded: calc.weekendDaysExcluded,
          publicHolidaysExcluded: calc.publicHolidaysExcluded,
          matchedHolidays: calc.matchedHolidays,
          paidDaysPortion: split.paidDaysPortion,
          halfPayDaysPortion: split.halfPayDaysPortion,
          unpaidDaysPortion: split.unpaidDaysPortion,
          effectiveUnpaidLeaveDays: split.effectiveUnpaidLeaveDays,
          payrollDeductedInRunId: null,
          reason: s.reason,
          attachment: s.withMedicalNote
            ? {
                name: 'medical_note_verified.pdf',
                mimeType: 'application/pdf',
                sizeBytes: TINY_PDF_SIZE_BYTES,
                dataUrl: TINY_PDF_DATA_URL,
              }
            : null,
          status: s.status,
          reviewedBy: s.status === 'PENDING' ? null : reviewer?.userId ?? actorId,
          reviewedByName: s.status === 'PENDING' ? null : reviewer?.fullName ?? actorName,
          reviewedAt: s.status === 'PENDING' ? null : isoDaysAgo(3),
          reviewNote: s.reviewNote ?? null,
          createdAt: isoDaysAgo(s.status === 'PENDING' ? 1 : 6),
          updatedAt: isoDaysAgo(s.status === 'PENDING' ? 1 : 3),
        });
        if (s.status === 'APPROVED') {
          staffTables.staffLeaveTransactions!.push({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            staffId: s.member.id,
            leaveYear: Number(startDate.slice(0, 4)),
            leaveType: s.category,
            transactionType: 'LEAVE_TAKEN_PAID',
            daysDelta: -split.paidDaysPortion,
            referenceId: reqId,
            periodMonth: null,
            notes: `Approved ${s.category} leave (${startDate} -> ${endDate})`,
            createdBy: reviewer?.userId ?? actorId,
            createdAt: isoDaysAgo(3),
          });
        }
        staffMutated = true;
        insertedCount += 1;
      }
    }

    // Seed 1 sample CLEARED Offboarding Exit Case (non-disruptive demo on staff index >= 4)
    const exitCandidate = schoolStaff[4];
    if (
      exitCandidate &&
      !staffTables.staffExitCases!.some((ex) => ex.schoolId === school.id)
    ) {
      const candidateProfile = payrollState.profiles.find(
        (p) => p.schoolId === school.id && p.staffId === exitCandidate.id
      );
      const basicCents = candidateProfile?.basicSalaryCents ?? 4_500_000;
      const unusedDays = 6.5;
      const exitDay = `${currentYear}-${String(new Date().getUTCMonth() + 1).padStart(2, '0')}-28`;
      staffTables.staffExitCases!.push({
        id: generateUuid(),
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: exitCandidate.campusId,
        staffId: exitCandidate.id,
        staffNumber: exitCandidate.staffNumber,
        staffName: exitCandidate.fullName,
        exitType: 'CONTRACT_END',
        exitDate: exitDay,
        noticePeriodDays: 30,
        noticeWaived: false,
        reason: 'Fixed-term contract completion with cleared handover and annual leave encashment.',
        clearanceItems: [
          { key: 'LAPTOP_IT', label: 'Laptop, Keys & School IT Access', completed: true, completedAt: isoDaysAgo(2), completedBy: actorName },
          { key: 'LIBRARY_ASSETS', label: 'Library Books & Teaching Resources', completed: true, completedAt: isoDaysAgo(2), completedBy: actorName },
          { key: 'STAFF_LOANS_FINANCE', label: 'Finance Clearance & Staff Advance/Loan Review', completed: true, completedAt: isoDaysAgo(1), completedBy: actorName },
          { key: 'HANDOVER_NOTES', label: 'Departmental Handover Sign-Off', completed: true, completedAt: isoDaysAgo(1), completedBy: actorName },
          { key: 'STAFF_ID_BADGE', label: 'Staff ID Badge & Gate Access Card', completed: true, completedAt: isoDaysAgo(1), completedBy: actorName },
        ],
        unusedAnnualLeaveDays: unusedDays,
        basicSalaryCents: basicCents,
        estimatedLeaveEncashmentCents: computeLeaveEncashmentCents({
          basicSalaryCents: basicCents,
          totalPeriodDays: 30,
          unusedAnnualLeaveDays: unusedDays,
        }),
        status: 'CLEARED',
        settledPayrollRunId: null,
        settledAt: null,
        createdBy: actorId,
        createdAt: isoDaysAgo(4),
        updatedAt: isoDaysAgo(1),
      });
      staffMutated = true;
      insertedCount += 1;
    }

    // ----------------------------------------------------------------
    // 4. Payroll: bank change requests, loan repayments, reconciliations, remittances
    // ----------------------------------------------------------------
    if (
      linkedStaff.length > 0 &&
      !payrollState.bankChangeRequests!.some((b) => b.schoolId === school.id)
    ) {
      const m1 = linkedStaff[0];
      const m2 = linkedStaff[1];
      const p1 = payrollState.profiles.find((p) => p.staffId === m1.id);
      const newBankAcct = '0110928374651';
      payrollState.bankChangeRequests!.push({
        id: generateUuid(),
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: m1.campusId,
        staffId: m1.id,
        staffNumber: m1.staffNumber,
        staffName: m1.fullName,
        userId: m1.userId!,
        paymentChannel: 'BANK',
        bankCode: '01',
        bankBranchCode: '01100',
        bankAccountEncrypted: encryptSecret(newBankAcct, encryptionKey),
        bankAccountMasked: maskTail(newBankAcct, 4),
        mpesaPhoneEncrypted: null,
        mpesaPhoneMasked: null,
        previousChannel: p1?.paymentChannel ?? 'BANK',
        previousAccountMasked: p1?.bankAccountMasked ?? p1?.mpesaPhoneMasked ?? '••••4321',
        reason: 'Migrating salary disbursement to KCB primary checking account.',
        status: 'PENDING',
        reviewedBy: null,
        reviewedByName: null,
        reviewedAt: null,
        reviewNote: null,
        createdAt: isoDaysAgo(2),
        updatedAt: isoDaysAgo(2),
      });
      payrollMutated = true;
      insertedCount += 1;

      if (m2) {
        const p2 = payrollState.profiles.find((p) => p.staffId === m2.id);
        const newPhone = '254722881199';
        payrollState.bankChangeRequests!.push({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: m2.campusId,
          staffId: m2.id,
          staffNumber: m2.staffNumber,
          staffName: m2.fullName,
          userId: m2.userId!,
          paymentChannel: 'MPESA',
          bankCode: null,
          bankBranchCode: null,
          bankAccountEncrypted: null,
          bankAccountMasked: null,
          mpesaPhoneEncrypted: encryptSecret(newPhone, encryptionKey),
          mpesaPhoneMasked: maskTail(newPhone, 4),
          previousChannel: p2?.paymentChannel ?? 'BANK',
          previousAccountMasked: p2?.bankAccountMasked ?? '••••9876',
          reason: 'Verified M-Pesa registered line updated for monthly stipends.',
          status: 'APPROVED',
          reviewedBy: actorId,
          reviewedByName: actorName,
          reviewedAt: isoDaysAgo(8),
          reviewNote: 'Confirmed ID match with Safaricom M-Pesa statement.',
          createdAt: isoDaysAgo(10),
          updatedAt: isoDaysAgo(8),
        });
        payrollMutated = true;
        insertedCount += 1;
      }
    }

    // Recent PAID payroll run -> seed loan repayments, reconciliation, and statutory remittances
    const paidRuns = payrollState.runs
      .filter((r) => r.schoolId === school.id && r.status === 'PAID')
      .sort((a, b) => b.periodYear - a.periodYear || b.periodMonth - a.periodMonth);
    const latestPaidRun = paidRuns[0];
    if (latestPaidRun) {
      const runEntries = payrollState.entries.filter((e) => e.runId === latestPaidRun.id);

      // Loan repayments
      const schoolLoans = payrollState.loans.filter((l) => l.schoolId === school.id);
      for (const loan of schoolLoans) {
        const hasRep = payrollState.loanRepayments.some((r) => r.loanId === loan.id);
        if (!hasRep) {
          const matchedEntry = runEntries.find((e) => e.staffId === loan.staffId) ?? runEntries[0];
          if (matchedEntry) {
            const rep: StaffLoanRepaymentRecord = {
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              loanId: loan.id,
              payrollRunId: latestPaidRun.id,
              payrollEntryId: matchedEntry.id,
              amountCents: loan.monthlyInstallmentCents,
              balanceBeforeCents: loan.remainingBalanceCents + loan.monthlyInstallmentCents,
              balanceAfterCents: loan.remainingBalanceCents,
              recordedAt: latestPaidRun.paidAt ?? isoDaysAgo(5),
            };
            payrollState.loanRepayments.push(rep);
            payrollMutated = true;
            insertedCount += 1;
          }
        }
      }

      // Bank reconciliation
      if (!payrollState.reconciliations.some((rec) => rec.runId === latestPaidRun.id)) {
        const items = runEntries.slice(0, 6).map((e, i) => ({
          rowIndex: i + 1,
          accountOrPhone: e.bankAccountMasked ?? e.mpesaPhoneMasked ?? '••••0000',
          amountCents: e.netPayCents,
          bankFeeCents: 11000, // KES 110 EFT fee
          reference: `${latestPaidRun.runNumber}-EFT-${String(i + 1).padStart(3, '0')}`,
          status: 'MATCHED' as const,
          matchedEntryId: e.id,
          matchedStaffName: e.fullName,
        }));
        const rec: PayrollReconciliationRecord = {
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          runId: latestPaidRun.id,
          statementReference: `STMT-${latestPaidRun.periodYear}${String(latestPaidRun.periodMonth).padStart(2, '0')}-KCB`,
          matchedCount: items.length,
          unmatchedCount: 0,
          reversedCount: 0,
          totalBankFeesCents: items.reduce((acc, it) => acc + it.bankFeeCents, 0),
          items,
          createdBy: actorId,
          createdAt: latestPaidRun.paidAt ?? isoDaysAgo(4),
        };
        payrollState.reconciliations.push(rec);
        payrollMutated = true;
        insertedCount += 1;
      }

      // Statutory remittances (PAYE, NSSF, SHIF, HOUSING_LEVY)
      if (!payrollState.remittances.some((rem) => rem.runId === latestPaidRun.id)) {
        const sumPaye = runEntries.reduce((acc, e) => acc + (e.netPayeCents ?? 0), 0);
        const sumNssf = runEntries.reduce(
          (acc, e) => acc + (e.nssfTotalEmployeeCents ?? 0) + (e.nssfTotalEmployerCents ?? 0),
          0
        );
        const sumShif = runEntries.reduce((acc, e) => acc + (e.shifEmployeeCents ?? 0), 0);
        const sumAhl = runEntries.reduce(
          (acc, e) =>
            acc + (e.housingLevyEmployeeCents ?? 0) + (e.housingLevyEmployerCents ?? 0),
          0
        );
        const periodTag = `${latestPaidRun.periodYear}${String(latestPaidRun.periodMonth).padStart(2, '0')}`;
        const rows: Array<{
          authority: PayrollStatutoryRemittanceRecord['authority'];
          amountCents: number;
          ref: string;
          notes: string;
        }> = [
          { authority: 'KRA_PAYE', amountCents: sumPaye, ref: `KRA-PRN-${periodTag}-01`, notes: 'iTax P10 monthly filing settled' },
          { authority: 'NSSF', amountCents: sumNssf, ref: `NSSF-SF24-${periodTag}`, notes: 'Tier I & II remittance cleared' },
          { authority: 'SHA_SHIF', amountCents: sumShif, ref: `SHA-REF-${periodTag}`, notes: 'Social Health Authority monthly schedule' },
          { authority: 'KRA_AHL', amountCents: sumAhl, ref: `AHL-KRA-${periodTag}`, notes: 'Affordable Housing Levy (employee + employer)' },
        ];
        for (const r of rows) {
          if (r.amountCents <= 0) continue;
          payrollState.remittances.push({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            runId: latestPaidRun.id,
            authority: r.authority,
            amountCents: r.amountCents,
            referenceNumber: r.ref,
            paidDate: ymdOffset(-3),
            notes: r.notes,
            recordedBy: actorId,
            createdAt: isoDaysAgo(3),
          });
          payrollMutated = true;
          insertedCount += 1;
        }
      }
    }

    // ----------------------------------------------------------------
    // 5. Academics: Grading Scale Bands (CBE + IGCSE)
    // ----------------------------------------------------------------
    if (!db.tables.gradingScaleBands.some((b) => b.schoolId === school.id && b.deletedAt === null)) {
      const cbeBands: Array<[string, string, number, number, number, string]> = [
        ['EE1', 'Exceeding Expectations (High)', 90, 100, 8, 'Outstanding mastery'],
        ['EE2', 'Exceeding Expectations', 80, 89, 7, 'Strong independent work'],
        ['ME1', 'Meeting Expectations (High)', 70, 79, 6, 'Solid proficiency'],
        ['ME2', 'Meeting Expectations', 60, 69, 5, 'Consistent performance'],
        ['AE1', 'Approaching Expectations (High)', 50, 59, 4, 'Developing competence'],
        ['AE2', 'Approaching Expectations', 40, 49, 3, 'Needs guided practice'],
        ['BE1', 'Below Expectations', 25, 39, 2, 'Targeted intervention advised'],
        ['BE2', 'Below Expectations (Support)', 0, 24, 1, 'Intensive support required'],
      ];
      cbeBands.forEach(([grade, label, minP, maxP, pts, remark], idx) => {
        const band: GradingScaleBandRecord = {
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          curriculumCode: 'CBC',
          grade,
          label,
          minPercentage: minP,
          maxPercentage: maxP,
          points: pts,
          remark,
          sequenceOrder: idx + 1,
          createdAt: nowIso,
          updatedAt: nowIso,
          deletedAt: null,
        };
        db.tables.gradingScaleBands.push(band);
        insertedCount += 1;
      });
    }

    // ----------------------------------------------------------------
    // 6. Attendance Audit Logs
    // ----------------------------------------------------------------
    if (!db.tables.attendanceAuditLogs.some((l) => l.schoolId === school.id)) {
      const sessions = db.tables.attendanceSessions
        .filter((s) => s.schoolId === school.id)
        .slice(0, 3);
      sessions.forEach((sess, idx) => {
        const log: AttendanceAuditLogRecord = {
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          sessionId: sess.id,
          studentId: null,
          actorUserId: actorId,
          actorRole: idx === 0 ? 'teacher' : 'school_admin',
          action: idx === 0 ? 'session.submitted' : idx === 1 ? 'record.updated_late' : 'session.locked',
          changesJson: {
            sessionDate: sess.sessionDate,
            status: sess.status,
            note: idx === 1 ? 'Updated arrival time from gate register' : 'Routine roll call verification',
          },
          reason: idx === 1 ? 'Morning school bus delay verified by gate desk.' : null,
          createdAt: isoDaysAgo(idx + 1),
        };
        db.tables.attendanceAuditLogs.push(log);
        insertedCount += 1;
      });
    }

    // ----------------------------------------------------------------
    // 7. Finance: Credit Balances & M-Pesa Payment Webhook Logs
    // ----------------------------------------------------------------
    const schoolStudents = db.tables.students.filter(
      (st) => st.schoolId === school.id && st.deletedAt === null
    );
    if (
      schoolStudents.length > 0 &&
      !financeState.creditBalances.some((cb) => cb.schoolId === school.id)
    ) {
      const firstPayment = financeState.feePayments.find((fp) => fp.schoolId === school.id);
      const cb: FinanceCreditBalanceRecord = {
        id: generateUuid(),
        organizationId: school.organizationId,
        schoolId: school.id,
        studentId: schoolStudents[0].id,
        availableAmount: 4500,
        sourcePaymentId: firstPayment?.id ?? null,
        sourceAdjustmentId: null,
        updatedAt: isoDaysAgo(4),
      };
      financeState.creditBalances.push(cb);
      financeMutated = true;
      insertedCount += 1;
    }

    if (!financeState.paymentWebhookLogs.some((w) => w.schoolId === school.id)) {
      const sampleLogs: Array<{
        ref: string;
        status: PaymentWebhookLogRecord['processingStatus'];
        amount: number;
        error: string | null;
        daysAgo: number;
      }> = [
        { ref: `UC${school.id.slice(0, 4).toUpperCase()}81K2L`, status: 'processed', amount: 25000, error: null, daysAgo: 2 },
        { ref: `UC${school.id.slice(0, 4).toUpperCase()}81K2L`, status: 'duplicate', amount: 25000, error: 'Idempotent replay ignored', daysAgo: 2 },
        { ref: `UC${school.id.slice(0, 4).toUpperCase()}93M7Q`, status: 'unallocated', amount: 12000, error: 'Account reference missing admission number', daysAgo: 1 },
      ];
      for (const s of sampleLogs) {
        financeState.paymentWebhookLogs.push({
          id: generateUuid(),
          schoolId: school.id,
          provider: 'mpesa_daraja_c2b',
          providerTxRef: s.ref,
          rawPayload: {
            TransactionType: 'Pay Bill',
            TransID: s.ref,
            TransAmount: String(s.amount),
            BusinessShortCode: '402910',
            BillRefNumber: s.status === 'unallocated' ? 'SCHOOL FEES' : 'ADM-001',
          },
          processingStatus: s.status,
          errorMessage: s.error,
          receivedAt: isoDaysAgo(s.daysAgo),
        });
        financeMutated = true;
        insertedCount += 1;
      }
    }

    // ----------------------------------------------------------------
    // 8. Parent Notification Logs
    // ----------------------------------------------------------------
    if (!db.tables.parentNotificationLogs.some((n) => n.schoolId === school.id)) {
      const parentUsers = db.tables.parentProfiles
        .filter((p) => p.schoolId === school.id)
        .slice(0, 3);
      parentUsers.forEach((pp, idx) => {
        const types = [
          {
            type: 'fee_reminder',
            channel: 'sms' as const,
            subject: 'Term Fee Balance Reminder',
            body: `Dear parent, kindly note the upcoming term fee installment is due at ${school.name}.`,
            status: 'sent' as const,
          },
          {
            type: 'announcement_published',
            channel: 'email' as const,
            subject: 'New School Circular Published',
            body: `A new circular has been posted in the ${school.name} Parent Portal for your review.`,
            status: 'sent' as const,
          },
          {
            type: 'leave_request_approved',
            channel: 'in_app' as const,
            subject: 'Exit Pass Approved',
            body: `Your child's leave request has been approved. Please carry your ID at the gate.`,
            status: 'deferred_quiet_hours' as const,
          },
        ];
        const t = types[idx % types.length];
        const log: ParentNotificationLogRecord = {
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          recipientUserId: pp.userId,
          notificationType: t.type,
          channel: t.channel,
          language: 'en',
          subject: t.subject,
          body: t.body,
          status: t.status,
          metadataJson: { seeded: true },
          dedupeKey: `seed:${school.id}:${pp.userId}:${t.type}`,
          createdAt: isoDaysAgo(idx + 1),
        };
        db.tables.parentNotificationLogs.push(log);
        insertedCount += 1;
      });
    }
  }

  // Platform default Kenya 2026 statutory configuration
  if (payrollState.statutoryConfigs.length === 0) {
    payrollState.statutoryConfigs.push({
      ...KENYA_2026_STATUTORY_CONFIG,
      id: generateUuid(),
      schoolId: null,
      createdAt: nowIso,
    });
    payrollMutated = true;
    insertedCount += 1;
  }

  // ------------------------------------------------------------------
  // 9. Backfill userId on existing payroll records & seed payslips for
  //    all newly-linked staff accounts lacking payroll profiles/entries
  // ------------------------------------------------------------------
  const staffByIdGlobal = new Map(
    db.tables.staffProfiles
      .filter((s) => s.deletedAt === null)
      .map((s) => [s.id, s])
  );

  // 9a. Backfill missing userId links on existing payroll profiles & entries
  for (const profile of payrollState.profiles) {
    const staff = staffByIdGlobal.get(profile.staffId);
    if (staff?.userId && profile.userId !== staff.userId) {
      profile.userId = staff.userId;
      payrollMutated = true;
    }
    if (staff?.staffEmployerType && !profile.staffEmployerType) {
      profile.staffEmployerType = staff.staffEmployerType;
      payrollMutated = true;
    }
  }
  for (const entry of payrollState.entries) {
    const staff = staffByIdGlobal.get(entry.staffId);
    if (staff?.userId && entry.userId !== staff.userId) {
      entry.userId = staff.userId;
      payrollMutated = true;
    }
  }

  // 9b. Create payroll profiles + full-year PAID entries for linked active staff without payroll profiles
  const bankPool = [
    { code: '01', branch: '01100', acct: '1102345678901' }, // KCB
    { code: '68', branch: '68001', acct: '0170192837465' }, // Equity
    { code: '11', branch: '11002', acct: '01128493028194' }, // Co-op
    { code: '03', branch: '03001', acct: '2039481029' }, // Absa
  ];

  const salaryForDesignation = (designation: string | null | undefined, idx: number) => {
    const d = (designation ?? '').toLowerCase();
    if (d.includes('principal') || d.includes('headteacher') || d.includes('org admin') || d.includes('administrator') || d.includes('director')) {
      return { basic: 16_500_000, house: 3_500_000, trans: 1_800_000, other: 700_000 };
    }
    if (d.includes('bursar') || d.includes('accountant') || d.includes('auditor') || d.includes('campus')) {
      return { basic: 11_200_000, house: 2_400_000, trans: 1_200_000, other: 500_000 };
    }
    if (d.includes('security') || d.includes('gate') || d.includes('watch')) {
      return { basic: 3_200_000, house: 600_000, trans: 350_000, other: 150_000 };
    }
    if (d.includes('teacher') || d.includes('tutor')) {
      return { basic: 7_800_000, house: 1_500_000, trans: 800_000, other: 300_000 };
    }
    return idx % 2 === 0
      ? { basic: 6_800_000, house: 1_400_000, trans: 700_000, other: 250_000 }
      : { basic: 5_400_000, house: 1_000_000, trans: 550_000, other: 200_000 };
  };

  const latestEntriesToRender: Array<{
    schoolName: string;
    settings: PayrollStoreState['settings'][number];
    run: PayrollStoreState['runs'][number];
    entry: PayrollEntryRecord;
  }> = [];

  for (const school of schools) {
    const schoolId = school.id;
    const orgId = school.organizationId;
    const settings =
      payrollState.settings.find((s) => s.schoolId === schoolId) ?? null;
    if (!settings) continue;

    const existingProfileStaffIds = new Set(
      payrollState.profiles
        .filter((p) => p.schoolId === schoolId)
        .map((p) => p.staffId)
    );

    const missingStaff = db.tables.staffProfiles.filter(
      (s) =>
        s.schoolId === schoolId &&
        s.deletedAt === null &&
        s.status !== 'INACTIVE' &&
        Boolean(s.userId) &&
        !existingProfileStaffIds.has(s.id)
    );

    if (missingStaff.length === 0) continue;

    const paidRuns = payrollState.runs
      .filter((r) => r.schoolId === schoolId && r.status === 'PAID')
      .sort((a, b) => a.periodYear - b.periodYear || a.periodMonth - b.periodMonth);

    const touchedRunIds = new Set<string>();

    missingStaff.forEach((staff, idx) => {
      const tier = salaryForDesignation(staff.designation, idx);
      const bank = bankPool[(idx + existingProfileStaffIds.size) % bankPool.length];
      const isMpesa = (staff.designation ?? '').toLowerCase().includes('gate') || idx === 4;
      const seq = existingProfileStaffIds.size + idx + 1;
      const nssfPlain = `20${String(20000000 + seq * 135791).slice(0, 8)}`;
      const shaPlain = `SH${String(80000000 + seq * 65432).slice(0, 8)}`;
      const mpesaPlain = `0722${String(100000 + seq * 8191).slice(0, 6)}`;
      const synthKra =
        staff.kraPin ||
        `A00${String(410000 + seq * 1237).slice(0, 6)}${String.fromCharCode(65 + (seq % 26))}`;
      const isTsc = staff.staffEmployerType === 'TSC_SECONDED';

      const newProfile: StaffPayrollProfileRecord = {
        id: generateUuid(),
        organizationId: orgId,
        schoolId,
        campusId: staff.campusId,
        staffId: staff.id,
        userId: staff.userId ?? null,
        basicSalaryCents: isTsc ? Math.round(tier.basic * 0.35) : tier.basic,
        housingAllowanceCents: isTsc ? Math.round(tier.house * 0.4) : tier.house,
        transportAllowanceCents: isTsc ? Math.round(tier.trans * 0.5) : tier.trans,
        otherAllowancesCents: tier.other,
        isResident: true,
        isPrimaryEmployee: !isTsc,
        staffEmployerType: staff.staffEmployerType ?? 'BOM',
        secondaryFlatPayeRateBps: isTsc ? 3000 : null,
        campusAllocations: staff.campusAllocations,
        hasDisabilityExemption: false,
        disabilityCertificateRef: null,
        nssfNumberEncrypted: encryptSecret(nssfPlain, encryptionKey),
        nssfNumberMasked: maskTail(nssfPlain, 4),
        shaNumberEncrypted: encryptSecret(shaPlain, encryptionKey),
        shaNumberMasked: maskTail(shaPlain, 4),
        helbAccountEncrypted: seq % 3 === 0 ? encryptSecret(`H${seq + 201050}`, encryptionKey) : null,
        helbAccountMasked: seq % 3 === 0 ? maskTail(`H${seq + 201050}`, 4) : null,
        kraPinOverride: synthKra,
        paymentChannel: isMpesa ? 'MPESA' : 'BANK',
        bankCode: isMpesa ? null : bank.code,
        bankBranchCode: isMpesa ? null : bank.branch,
        bankAccountEncrypted: isMpesa ? null : encryptSecret(bank.acct, encryptionKey),
        bankAccountMasked: isMpesa ? null : maskTail(bank.acct, 4),
        mpesaPhoneEncrypted: isMpesa ? encryptSecret(mpesaPlain, encryptionKey) : null,
        mpesaPhoneMasked: isMpesa ? maskTail(mpesaPlain, 4) : null,
        voluntaryPensionCents: !isTsc && tier.basic >= 10_000_000 ? 400_000 : 0,
        employerRbaMatchCents: !isTsc && tier.basic >= 10_000_000 ? 400_000 : 0,
        postRetirementMedicalFundCents: 0,
        mortgageInterestCents: 0,
        qualifyingInsurancePremiumCents: seq % 2 === 0 ? 350_000 : 0,
        monthlyHelbCents: seq % 3 === 0 ? 250_000 : 0,
        monthlySaccoCents: tier.basic >= 5_000_000 ? 300_000 : 150_000,
        isActive: true,
        updatedBy: actorId,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      payrollState.profiles.push(newProfile);
      payrollMutated = true;
      insertedCount += 1;

      for (const run of paidRuns) {
        const exists = payrollState.entries.some(
          (e) => e.runId === run.id && e.staffId === staff.id
        );
        if (exists) continue;

        const proration = calculateProration({
          periodYear: run.periodYear,
          periodMonth: run.periodMonth,
          unpaidLeaveDays: 0,
          basis: settings.prorationBasis,
        });
        const pBasic = prorateAmountCents(newProfile.basicSalaryCents, proration);
        const pHouse = prorateAmountCents(newProfile.housingAllowanceCents, proration);
        const pTrans = prorateAmountCents(newProfile.transportAllowanceCents, proration);
        const pOther = prorateAmountCents(newProfile.otherAllowancesCents, proration);

        const leavePayCents = run.periodMonth === 1 ? (idx % 2 === 0 ? 900_000 : 0) : 0;
        const overtimeCents = run.periodMonth === 8 ? 500_000 : 0;
        const bonusCents = run.periodMonth === 12 ? Math.round(pBasic * 0.1) : 0;
        const cashGross = pBasic + pHouse + pTrans + pOther + overtimeCents + bonusCents + leavePayCents;

        const calc = calculateKenyaPayroll(
          {
            grossPayCents: cashGross,
            pensionablePayCents: pBasic + pHouse,
            nonCashBenefitsCents: 0,
            nssfTier1Only: settings.nssfTier2ContractedOut,
            isResident: newProfile.isResident,
            isPrimaryEmployee: newProfile.isPrimaryEmployee,
            secondaryFlatPayeRateBps: newProfile.secondaryFlatPayeRateBps ?? null,
            hasDisabilityExemption: newProfile.hasDisabilityExemption,
            voluntaryPensionCents: newProfile.voluntaryPensionCents,
            employerRbaMatchCents: newProfile.employerRbaMatchCents,
            postRetirementMedicalFundCents: newProfile.postRetirementMedicalFundCents,
            mortgageInterestCents: newProfile.mortgageInterestCents,
            qualifyingInsurancePremiumCents: newProfile.qualifyingInsurancePremiumCents,
            helbDeductionCents: newProfile.monthlyHelbCents,
            saccoDeductionCents: newProfile.monthlySaccoCents,
          },
          KENYA_2026_STATUTORY_CONFIG
        );

        const entryId = generateUuid();
        const parts = staff.fullName.trim().split(/\s+/);
        const paidIso = run.paidAt ?? `${run.periodYear}-${String(run.periodMonth).padStart(2, '0')}-28T14:00:00.000Z`;
        const verificationHash = payrollStorage
          ? payrollStorage.signVerificationHash(run.id, entryId, calc.netPayCents, generateUuid())
          : generateUuid().replace(/-/g, '');
        const payslipStorageKey = payrollStorage
          ? payrollStorage.buildPayslipKey(schoolId, run.periodYear, run.periodMonth, staff.id)
          : `${schoolId}/${run.periodYear}/${String(run.periodMonth).padStart(2, '0')}/${staff.id}.pdf`;

        const entry: PayrollEntryRecord = {
          id: entryId,
          organizationId: orgId,
          schoolId,
          campusId: staff.campusId,
          runId: run.id,
          staffId: staff.id,
          userId: staff.userId ?? null,
          staffNumber: staff.staffNumber,
          fullName: staff.fullName,
          firstName: parts.slice(0, -1).join(' ') || parts[0],
          lastName: parts[parts.length - 1] || parts[0],
          department: staff.department ?? null,
          designation: staff.designation ?? null,
          nationalIdNumber: staff.nationalIdNumber ?? '30123456',
          kraPin: synthKra.toUpperCase(),
          nssfNumber: nssfPlain,
          shaNumber: shaPlain,
          isResident: newProfile.isResident,
          isPrimaryEmployee: newProfile.isPrimaryEmployee,
          staffEmployerType: newProfile.staffEmployerType,
          secondaryFlatPayeRateBps: newProfile.secondaryFlatPayeRateBps,
          campusAllocations: newProfile.campusAllocations,
          hasDisabilityExemption: newProfile.hasDisabilityExemption,
          paymentChannel: newProfile.paymentChannel,
          bankCode: newProfile.bankCode,
          bankBranchCode: newProfile.bankBranchCode,
          bankAccountEncrypted: newProfile.bankAccountEncrypted,
          bankAccountMasked: newProfile.bankAccountMasked,
          mpesaPhoneEncrypted: newProfile.mpesaPhoneEncrypted,
          mpesaPhoneMasked: newProfile.mpesaPhoneMasked,
          totalPeriodDays: proration.totalPeriodDays,
          employedDays: proration.employedDays,
          unpaidLeaveDays: 0,
          payableDays: proration.payableDays,
          isProrated: false,
          baseBasicSalaryCents: newProfile.basicSalaryCents,
          baseHousingAllowanceCents: newProfile.housingAllowanceCents,
          baseTransportAllowanceCents: newProfile.transportAllowanceCents,
          baseOtherAllowancesCents: newProfile.otherAllowancesCents,
          proratedBasicSalaryCents: pBasic,
          proratedHousingAllowanceCents: pHouse,
          proratedTransportAllowanceCents: pTrans,
          proratedOtherAllowancesCents: pOther,
          overtimeCents,
          bonusCents,
          leavePayCents,
          nonCashBenefitsCents: 0,
          unpaidLeaveDeductionCents: 0,
          scheduledLoanIds: [],
          lineItems: [],
          ...calc,
          adjustmentNote:
            run.periodMonth === 1 && leavePayCents > 0
              ? 'Term 1 leave allowance'
              : run.periodMonth === 8 && overtimeCents > 0
                ? 'Mid-year extra duties'
                : run.periodMonth === 12 && bonusCents > 0
                  ? 'Annual festive bonus'
                  : null,
          disbursementStatus: 'DISBURSED',
          bouncedAt: null,
          bouncedBy: null,
          bounceReason: null,
          reissuedAt: null,
          reissuedBy: null,
          reissueReference: null,
          payslipStatus: 'GENERATED',
          payslipStorageKey,
          payslipGeneratedAt: paidIso,
          payslipTemplateVersion: PAYSLIP_TEMPLATE_VERSION,
          payslipError: null,
          verificationHash,
          createdAt: paidIso,
          updatedAt: paidIso,
        };
        payrollState.entries.push(entry);
        touchedRunIds.add(run.id);
        payrollMutated = true;
        insertedCount += 1;

        if (run.periodMonth === 12 && payrollStorage && payrollPdf) {
          latestEntriesToRender.push({
            schoolName: school.name,
            settings,
            run,
            entry,
          });
        }
      }
    });

    // Recompute aggregate totals for runs we appended entries to
    for (const runId of touchedRunIds) {
      const run = payrollState.runs.find((r) => r.id === runId);
      if (!run) continue;
      const runEntries = payrollState.entries.filter((e) => e.runId === runId);
      const sum = (fn: (e: PayrollEntryRecord) => number) =>
        runEntries.reduce((acc, e) => acc + fn(e), 0);
      run.entryCount = runEntries.length;
      run.totalGrossCents = sum((e) => e.grossPayCents);
      run.totalTaxableCents = sum((e) => e.taxableIncomeCents);
      run.totalPayeCents = sum((e) => e.netPayeCents);
      run.totalNssfEmployeeCents = sum((e) => e.nssfTotalEmployeeCents);
      run.totalNssfEmployerCents = sum((e) => e.nssfTotalEmployerCents);
      run.totalShifCents = sum((e) => e.shifEmployeeCents);
      run.totalAhlEmployeeCents = sum((e) => e.housingLevyEmployeeCents);
      run.totalAhlEmployerCents = sum((e) => e.housingLevyEmployerCents);
      run.totalNitaCents = sum((e) => e.nitaEmployerLevyCents);
      run.totalDeductionsCents = sum((e) => e.totalDeductionsCents);
      run.totalNetCents = sum((e) => e.netPayCents);
      run.totalEmployerCostCents = sum((e) => e.totalCostToCompanyCents);
      run.updatedAt = nowIso;
    }
  }

  if (staffMutated) {
    db.flushStaffState();
  }
  if (payrollMutated) {
    db.flushPayrollState();
  }
  if (financeMutated) {
    db.flushFinanceState();
  }

  // Pre-render December payslip PDFs in the background so first download is instantaneous
  if (latestEntriesToRender.length > 0 && payrollStorage && payrollPdf) {
    void (async () => {
      for (const item of latestEntriesToRender) {
        try {
          if (!item.entry.payslipStorageKey) continue;
          if (payrollStorage.readPdf(item.entry.payslipStorageKey)) continue;
          const pdfBuf = await payrollPdf.renderPayslipPdf({
            schoolName: item.schoolName,
            settings: item.settings,
            run: item.run,
            entry: item.entry,
          });
          payrollStorage.writePdfAtomic(item.entry.payslipStorageKey, pdfBuf);
        } catch {
          // On-demand download route renders automatically if background pre-render fails
        }
      }
    })();
  }

  // Immediately populate 30-day compliance expiry alerts
  const scanRes = complianceWorker.runScan(undefined, 30);
  insertedCount += scanRes.alertsCount;

  return { insertedCount };
}
