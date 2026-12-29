import type { AuthzContext } from '../common/types/authz-context.ts';
import type {
  FinanceAdjustmentsService,
  FinanceChannelsService,
  FinanceInvoicingService,
  FinanceReconciliationService,
  FinanceRepository,
} from '../modules/finance/index.ts';
import { generateUuid } from './crypto.ts';
import type { DarasaDatabase } from './db.ts';

function makeSeedCtx(input: {
  userId: string;
  organizationId: string;
  schoolId: string;
  roleKey: string;
  campusIds?: string[];
}): AuthzContext {
  return {
    userId: input.userId,
    sessionId: 'seed-session',
    email: 'seed@darasa360.local',
    fullName: 'Finance Seed Actor',
    twoFactorEnabled: false,
    isPlatformAdmin: false,
    organizationId: input.organizationId,
    schoolId: input.schoolId,
    campusId: input.campusIds?.[0] ?? null,
    scope: input.campusIds && input.campusIds.length > 0 ? 'CAMPUS' : 'SCHOOL',
    roleKeys: [input.roleKey],
    permissions: [],
    authorizedCampusIds: input.campusIds ?? [],
    authorizedSchoolIds: [input.schoolId],
    requestId: 'seed-finance',
    ip: '127.0.0.1',
    userAgent: 'Darasa360-Seed',
  };
}

/**
 * Idempotent Phase 1-4 Finance sample data seeder.
 * Populates realistic Kenyan school voteheads, published day/boarding fee structures,
 * bulk-generated term invoices, payment channels (with deferred M-Pesa Paybill),
 * manual payments, an unallocated suspense item, an approved bursary batch,
 * and a pending maker-checker waiver request so every endpoint has meaningful data.
 */
export function seedFinanceDataIfEmpty(params: {
  db: DarasaDatabase;
  repo: FinanceRepository;
  channels: FinanceChannelsService;
  invoicing: FinanceInvoicingService;
  reconciliation: FinanceReconciliationService;
  adjustments: FinanceAdjustmentsService;
}): { seededSchools: number } {
  const { db, repo, channels, invoicing, reconciliation, adjustments } = params;
  if (process.env.NODE_ENV === 'production') {
    return { seededSchools: 0 };
  }

  let seededSchools = 0;
  const schools = db.tables.schools.filter((s) => s.deletedAt === null);

  for (const school of schools) {
    if (repo.listVoteheads(school.id, true).length > 0) {
      continue;
    }

    const campuses = db.tables.campuses.filter(
      (c) => c.schoolId === school.id && c.deletedAt === null
    );
    const terms = db.tables.terms
      .filter((t) => t.schoolId === school.id && t.deletedAt === null)
      .sort((a, b) => b.sequenceOrder - a.sequenceOrder);
    const grades = db.tables.gradeLevels.filter(
      (g) => g.schoolId === school.id && g.deletedAt === null
    );
    if (campuses.length === 0 || terms.length === 0 || grades.length === 0) {
      continue;
    }

    const schoolMemberships = db.tables.schoolMemberships.filter(
      (m) => m.schoolId === school.id && m.deletedAt === null
    );
    const roleMap = new Map(db.tables.roles.map((r) => [r.id, r.key]));
    const findUserByRole = (roleKey: string): { userId: string; campusIds: string[] } | null => {
      for (const m of schoolMemberships) {
        const assignedRoleKeys = db.tables.membershipRoles
          .filter((mr) => mr.schoolMembershipId === m.id)
          .map((mr) => roleMap.get(mr.roleId))
          .filter(Boolean);
        if (assignedRoleKeys.includes(roleKey)) {
          const campusIds = db.tables.campusMemberships
            .filter((cm) => cm.schoolMembershipId === m.id && cm.deletedAt === null)
            .map((cm) => cm.campusId);
          return { userId: m.userId, campusIds };
        }
      }
      return null;
    };

    const schoolAdmin = findUserByRole('school_admin');
    const bursar = findUserByRole('bursar') ?? findUserByRole('campus_admin') ?? schoolAdmin;
    if (!schoolAdmin || !bursar) continue;

    const adminCtx = makeSeedCtx({
      userId: schoolAdmin.userId,
      organizationId: school.organizationId,
      schoolId: school.id,
      roleKey: 'school_admin',
    });
    const makerCtx = makeSeedCtx({
      userId: bursar.userId === schoolAdmin.userId ? schoolAdmin.userId : bursar.userId,
      organizationId: school.organizationId,
      schoolId: school.id,
      roleKey: bursar.userId === schoolAdmin.userId ? 'school_admin' : 'bursar',
      campusIds: bursar.campusIds,
    });

    // 1. Settings
    repo.upsertSettings({
      schoolId: school.id,
      organizationId: school.organizationId,
      allowStudentView: true,
      minReminderThreshold: 500,
      waiverApprovalThreshold: 2000,
      quietHoursStart: '20:00',
      quietHoursEnd: '06:30',
      currency: 'KES',
      updatedAt: new Date().toISOString(),
    });

    // 2. Voteheads with realistic Kenyan allocation priorities
    const tuition = invoicing.createVotehead(adminCtx, {
      name: 'Tuition',
      code: 'TUI',
      allocationPriority: 1,
      isActive: true,
    });
    const boarding = invoicing.createVotehead(adminCtx, {
      name: 'Boarding & Accommodation',
      code: 'BRD',
      allocationPriority: 2,
      isActive: true,
    });
    const lunch = invoicing.createVotehead(adminCtx, {
      name: 'Lunch Program',
      code: 'LNC',
      allocationPriority: 3,
      isActive: true,
    });
    const exam = invoicing.createVotehead(adminCtx, {
      name: 'Assessment & Exams',
      code: 'EXM',
      allocationPriority: 4,
      isActive: true,
    });
    const activity = invoicing.createVotehead(adminCtx, {
      name: 'Co-Curricular Activities',
      code: 'ACT',
      allocationPriority: 5,
      isActive: true,
    });
    const transport = invoicing.createVotehead(adminCtx, {
      name: 'School Transport',
      code: 'TRN',
      allocationPriority: 6,
      isActive: true,
    });

    // 3. Payment channels (Cash, Bank, and deferred M-Pesa Paybill placeholder without secrets)
    channels.createChannel(adminCtx, {
      campusId: null,
      channelType: 'cash',
      displayName: 'Bursar Cashier Desk',
      accountNumber: `CASH-${school.code}`,
      isActive: true,
    });
    const bankChannel = channels.createChannel(adminCtx, {
      campusId: null,
      channelType: 'bank_account',
      displayName: `${school.name} Fee Collection Bank`,
      accountNumber: `0110099${school.code}`,
      isActive: true,
    });
    const mpesaChannel = channels.createChannel(adminCtx, {
      campusId: null,
      channelType: 'mpesa_paybill',
      displayName: 'M-Pesa Paybill (Deferred)',
      accountNumber: '522533',
      isActive: true,
    });

    // 4. Published Day & Boarding fee structures for every campus & grade on latest term
    const currentTerm = terms[0];
    const dueDate = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);

    for (const campus of campuses) {
      for (const grade of grades) {
        const dayStructure = invoicing.createFeeStructure(adminCtx, {
          campusId: campus.id,
          academicTermId: currentTerm.id,
          gradeLevelId: grade.id,
          boardingType: 'day',
          items: [
            { voteheadId: tuition.id, amount: 18000, isOptional: false },
            { voteheadId: lunch.id, amount: 5500, isOptional: false },
            { voteheadId: exam.id, amount: 2000, isOptional: false },
            { voteheadId: activity.id, amount: 1500, isOptional: false },
            { voteheadId: transport.id, amount: 4500, isOptional: true },
          ],
        });
        invoicing.publishFeeStructure(adminCtx, dayStructure.id);

        const boardingStructure = invoicing.createFeeStructure(adminCtx, {
          campusId: campus.id,
          academicTermId: currentTerm.id,
          gradeLevelId: grade.id,
          boardingType: 'boarding',
          items: [
            { voteheadId: tuition.id, amount: 22000, isOptional: false },
            { voteheadId: boarding.id, amount: 16500, isOptional: false },
            { voteheadId: exam.id, amount: 2500, isOptional: false },
            { voteheadId: activity.id, amount: 2000, isOptional: false },
          ],
        });
        invoicing.publishFeeStructure(adminCtx, boardingStructure.id);
      }

      // 5. Bulk generate invoices for active students in this campus
      invoicing.bulkGenerateInvoices(adminCtx, {
        campusId: campus.id,
        academicTermId: currentTerm.id,
        dueDate,
        includeCarryForward: true,
      });
    }

    // 6. Seed realistic manual payments, 1 unallocated suspense entry, 1 approved bursary, and 1 pending waiver
    const activeStudents = db.tables.students.filter(
      (s) => s.schoolId === school.id && s.status === 'ACTIVE' && s.deletedAt === null
    );
    if (activeStudents.length > 0) {
      reconciliation.recordManualPayment(adminCtx, {
        studentId: activeStudents[0].id,
        channelId: bankChannel.id,
        paymentMethod: 'bank_slip',
        amount: 20000,
        providerTxRef: `BK-${school.code}-1001`,
        payerName: 'Primary Guardian',
        payerPhone: '0722111222',
      });
    }
    if (activeStudents.length > 1) {
      reconciliation.recordManualPayment(adminCtx, {
        studentId: activeStudents[1].id,
        paymentMethod: 'cash',
        amount: 12500,
        providerTxRef: `CSH-${school.code}-1002`,
        payerName: 'Guardian Cash Deposit',
      });
    }
    if (activeStudents.length > 2) {
      reconciliation.recordManualPayment(adminCtx, {
        studentId: activeStudents[2].id,
        channelId: bankChannel.id,
        paymentMethod: 'cheque',
        amount: 15000,
        providerTxRef: `CHQ-${school.code}-1003`,
        payerName: 'Sponsor Cheque',
      });

      // Pending maker-checker waiver request (requested by bursar so school_admin can approve)
      adjustments.requestAdjustment(makerCtx, {
        academicTermId: currentTerm.id,
        campusId: activeStudents[2].campusId,
        studentId: activeStudents[2].id,
        type: 'sibling_discount',
        amount: 2500,
        referenceNo: `SIB-${school.code}-01`,
        reason: 'Third sibling enrolled in the same academic year (10% tuition relief).',
      });
    }

    if (activeStudents.length >= 2 && activeStudents[0].campusId === activeStudents[1].campusId) {
      adjustments.postBulkBursary(adminCtx, {
        academicTermId: currentTerm.id,
        campusId: activeStudents[0].campusId,
        referenceNo: `NGCDF-${school.code}-2026-01`,
        sourceName: 'Constituency NG-CDF Bursary Fund',
        totalAmount: 10000,
        reason: 'Term constituency bursary allocation',
        allocations: [
          { admissionNumber: activeStudents[0].admissionNumber, amount: 5000 },
          { admissionNumber: activeStudents[1].admissionNumber, amount: 5000 },
        ],
      });
    }

    // One unallocated suspense payment (e.g. mistyped admission number waiting for bursar matching)
    repo.insertPayment({
      id: generateUuid(),
      organizationId: school.organizationId,
      schoolId: school.id,
      campusId: null,
      studentId: null,
      channelId: mpesaChannel.id,
      paymentMethod: 'mpesa_c2b',
      providerTxRef: `SUSP-${school.code}-001`,
      checkoutRequestId: null,
      accountRefEntered: 'UNKNOWN-ADM-999',
      receiptNumber: null,
      amount: 7500,
      payerName: 'Unmatched Payer Sample',
      payerPhone: '254712345678',
      status: 'unallocated',
      paidAt: new Date(Date.now() - 86_400_000).toISOString(),
      recordedBy: null,
      reversalReason: null,
      reversedAt: null,
      reversedBy: null,
      createdAt: new Date().toISOString(),
    });

    seededSchools += 1;
  }

  return { seededSchools };
}
