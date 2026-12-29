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
 * Idempotent Phase 1-4 Finance sample data seeder (non-production only).
 * Populates realistic Kenyan school voteheads, published day/boarding fee structures,
 * bulk-generated term invoices, payment channels (with deferred M-Pesa Paybill),
 * manual payments, an unallocated suspense item, a reversed payment sample,
 * an approved bursary batch, a pending maker-checker waiver request,
 * optional transport opt-ins, a deferred Ratiba standing order, and a reminder log.
 */
export function seedFinanceDataIfEmpty(params: {
  db: DarasaDatabase;
  repo: FinanceRepository;
  channels: FinanceChannelsService;
  invoicing: FinanceInvoicingService;
  reconciliation: FinanceReconciliationService;
  adjustments: FinanceAdjustmentsService;
}): { seededSchools: number; enrichedSchools: number } {
  const { db, repo, channels, invoicing, reconciliation, adjustments } = params;
  if (process.env.NODE_ENV === 'production') {
    return { seededSchools: 0, enrichedSchools: 0 };
  }

  // Ensure previously seeded campus_admin org overrides gain the finance permissions
  const campusAdminRole = db.tables.roles.find((r) => r.key === 'campus_admin');
  if (campusAdminRole) {
    for (const override of db.tables.organizationRolePermissionOverrides) {
      if (override.roleId === campusAdminRole.id) {
        const current = new Set(override.permissionKeys);
        let changed = false;
        for (const key of ['finance.read', 'finance.manage', 'settings.finance.read']) {
          if (!current.has(key)) {
            current.add(key);
            changed = true;
          }
        }
        if (changed) {
          db.upsertOrganizationRolePermissionOverride(
            override.organizationId,
            override.roleId,
            Array.from(current)
          );
        }
      }
    }
  }

  let seededSchools = 0;
  let enrichedSchools = 0;
  const schools = db.tables.schools.filter((s) => s.deletedAt === null);
  const roleMap = new Map(db.tables.roles.map((r) => [r.id, r.key]));

  for (const school of schools) {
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

    const findOrgAdmin = (): { userId: string; campusIds: string[] } | null => {
      const orgAdminRoleIds = new Set(
        db.tables.roles.filter((r) => r.key === 'organization_admin').map((r) => r.id)
      );
      const member = db.tables.schoolMemberships.find(
        (m) =>
          m.organizationId === school.organizationId &&
          m.deletedAt === null &&
          db.tables.membershipRoles.some(
            (mr) => mr.schoolMembershipId === m.id && orgAdminRoleIds.has(mr.roleId)
          )
      );
      if (member) return { userId: member.userId, campusIds: [] };
      const platformAdmin = db.tables.users.find((u) => u.isPlatformAdmin && u.deletedAt === null);
      return platformAdmin ? { userId: platformAdmin.id, campusIds: [] } : null;
    };

    const schoolAdmin = findUserByRole('school_admin') ?? findOrgAdmin();
    const bursar = findUserByRole('bursar') ?? findUserByRole('campus_admin') ?? schoolAdmin;
    if (!schoolAdmin || !bursar) continue;

    const adminCtx = makeSeedCtx({
      userId: schoolAdmin.userId,
      organizationId: school.organizationId,
      schoolId: school.id,
      roleKey: 'school_admin',
    });
    const makerCtx = makeSeedCtx({
      userId: bursar.userId,
      organizationId: school.organizationId,
      schoolId: school.id,
      roleKey: bursar.userId === schoolAdmin.userId ? 'school_admin' : 'bursar',
      campusIds: bursar.campusIds,
    });

    const currentTerm = terms[0];
    const hasVoteheads = repo.listVoteheads(school.id, true).length > 0;

    if (!hasVoteheads) {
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
      const caution = invoicing.createVotehead(adminCtx, {
        name: 'Caution Money',
        code: 'CAU',
        allocationPriority: 7,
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
      const dueDate = new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10);

      for (const campus of campuses) {
        for (const grade of grades) {
          const dayStructure = invoicing.createFeeStructure(adminCtx, {
            campusId: campus.id,
            academicTermId: currentTerm.id,
            gradeLevelId: grade.id,
            boardingType: 'day',
            items: [
              { voteheadId: tuition.id, amount: 18000, applicability: 'mandatory_all' },
              { voteheadId: lunch.id, amount: 5500, applicability: 'mandatory_all' },
              {
                voteheadId: exam.id,
                amount: 2000,
                applicability: 'mandatory_all',
                notes: 'Termly CBC & internal assessments',
              },
              { voteheadId: activity.id, amount: 1500, applicability: 'mandatory_all' },
              {
                voteheadId: caution.id,
                amount: 2000,
                applicability: 'new_admissions_only',
                notes: 'One-time refundable deposit for newly admitted learners',
              },
              { voteheadId: transport.id, amount: 4500, applicability: 'optional_opt_in' },
            ],
          });
          invoicing.publishFeeStructure(adminCtx, dayStructure.id);

          const boardingStructure = invoicing.createFeeStructure(adminCtx, {
            campusId: campus.id,
            academicTermId: currentTerm.id,
            gradeLevelId: grade.id,
            boardingType: 'boarding',
            items: [
              { voteheadId: tuition.id, amount: 22000, applicability: 'mandatory_all' },
              { voteheadId: boarding.id, amount: 16500, applicability: 'mandatory_all' },
              {
                voteheadId: exam.id,
                amount: 2500,
                applicability: 'mandatory_all',
                notes: 'Termly CBC & internal assessments',
              },
              { voteheadId: activity.id, amount: 2000, applicability: 'mandatory_all' },
              {
                voteheadId: caution.id,
                amount: 3500,
                applicability: 'new_admissions_only',
                notes: 'One-time boarding caution deposit for new admissions',
              },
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

    // 7. Idempotent enrichment pass so all schools (existing + newly seeded) have complete realistic data
    let schoolEnriched = false;
    const activeStudents = db.tables.students.filter(
      (s) => s.schoolId === school.id && s.status === 'ACTIVE' && s.deletedAt === null
    );
    const schoolVoteheads = repo.listVoteheads(school.id, true);
    const transportVh =
      schoolVoteheads.find((v) => v.code.toUpperCase() === 'TRN') ??
      schoolVoteheads.find((v) => v.name.toLowerCase().includes('transport')) ??
      null;
    const schoolChannels = repo.listChannels(school.id);
    const mpesaChannel =
      schoolChannels.find((c) => c.channelType === 'mpesa_paybill' || c.channelType === 'mpesa_ratiba') ??
      schoolChannels[0] ??
      null;

    // 7a. Ensure student finance viewing is enabled in dev so Student /app/my-fees works immediately
    const existingSettings = repo.getSettings(school.id, school.organizationId);
    if (!existingSettings.allowStudentView) {
      repo.upsertSettings({
        ...existingSettings,
        allowStudentView: true,
        updatedAt: new Date().toISOString(),
      });
      schoolEnriched = true;
    }

    // 7b. Optional votehead opt-ins (School Transport) for up to 2 day students
    const hasOptIns = repo.store.studentOptionalVoteheads.some((o) => o.schoolId === school.id);
    if (!hasOptIns && transportVh && activeStudents.length > 0) {
      const dayCandidates = activeStudents
        .filter((s) => s.boardingPreference !== 'BOARDING')
        .sort((a, b) => Number(Boolean(b.userId)) - Number(Boolean(a.userId)))
        .slice(0, 2);
      for (const stu of dayCandidates) {
        repo.upsertOptionalVotehead({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          studentId: stu.id,
          academicTermId: currentTerm.id,
          voteheadId: transportVh.id,
          isActive: true,
          createdAt: new Date().toISOString(),
        });
      }
      if (dayCandidates.length > 0) schoolEnriched = true;
    }

    // 7c. Ensure linked student portal accounts have at least 1 reconciled payment & receipt
    const linkedStudents = activeStudents.filter((s) => Boolean(s.userId));
    for (const stu of linkedStudents) {
      const hasPayment = repo.store.feePayments.some(
        (p) => p.schoolId === school.id && p.studentId === stu.id && p.status === 'reconciled'
      );
      if (!hasPayment) {
        reconciliation.recordManualPayment(adminCtx, {
          studentId: stu.id,
          paymentMethod: 'bank_slip',
          amount: 10000,
          providerTxRef: `STU-${school.code}-${stu.admissionNumber.replace(/[^A-Za-z0-9]/g, '').slice(-6)}`,
          payerName: 'Linked Guardian Deposit',
          payerPhone: '0722333444',
        });
        schoolEnriched = true;
      }
    }

    // 7d. Sample deferred M-Pesa Ratiba standing order for a linked parent-child pair
    const hasStandingOrder = repo.store.mpesaStandingOrders.some((so) => so.schoolId === school.id);
    if (!hasStandingOrder && mpesaChannel) {
      const linkedGuardian = db.tables.guardians.find(
        (g) =>
          g.schoolId === school.id &&
          g.userId &&
          g.deletedAt === null &&
          db.tables.studentGuardians.some(
            (sg) =>
              sg.guardianId === g.id &&
              sg.deletedAt === null &&
              activeStudents.some((s) => s.id === sg.studentId)
          )
      );
      if (linkedGuardian && linkedGuardian.userId) {
        const sgLink = db.tables.studentGuardians.find(
          (sg) =>
            sg.guardianId === linkedGuardian.id &&
            sg.deletedAt === null &&
            activeStudents.some((s) => s.id === sg.studentId)
        );
        const child = sgLink ? activeStudents.find((s) => s.id === sgLink.studentId) : null;
        if (child) {
          const startDate = new Date().toISOString().slice(0, 10);
          const end = new Date();
          end.setMonth(end.getMonth() + 3);
          const endDate = end.toISOString().slice(0, 10);
          const nowIso = new Date().toISOString();
          repo.insertStandingOrder({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            studentId: child.id,
            parentUserId: linkedGuardian.userId,
            channelId: mpesaChannel.id,
            standingOrderName: 'Monthly Tuition Installment Plan',
            phone: '254722111222',
            amount: 5000,
            frequency: 'monthly',
            startDate,
            endDate,
            accountReference: child.admissionNumber,
            providerStandingOrderId: null,
            status: 'pending',
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          schoolEnriched = true;
        }
      }
    }

    // 7e. Sample reversed payment (shows reversed badge, filter & audit entry)
    const hasReversed = repo.store.feePayments.some(
      (p) => p.schoolId === school.id && p.status === 'reversed'
    );
    if (!hasReversed && activeStudents.length > 0) {
      const target = activeStudents[activeStudents.length - 1];
      const dupPayment = reconciliation.recordManualPayment(adminCtx, {
        studentId: target.id,
        paymentMethod: 'cash',
        amount: 1500,
        providerTxRef: `DUP-${school.code}-901`,
        payerName: 'Duplicate Entry Sample',
      });
      adjustments.reversePayment(
        adminCtx,
        dupPayment.payment.id,
        'Duplicate receipt entry recorded in error — voided'
      );
      schoolEnriched = true;
    }

    // 7f. Sample consolidated reminder log referencing /app/my-fees
    const hasReminderLog = repo.store.reminderLogs.some((r) => r.schoolId === school.id);
    if (!hasReminderLog) {
      const linkedGuardian = db.tables.guardians.find(
        (g) => g.schoolId === school.id && g.userId && g.deletedAt === null
      );
      if (linkedGuardian && linkedGuardian.userId) {
        const childIds = db.tables.studentGuardians
          .filter((sg) => sg.guardianId === linkedGuardian.id && sg.deletedAt === null)
          .map((sg) => sg.studentId);
        if (childIds.length > 0) {
          const nowIso = new Date().toISOString();
          repo.insertReminderLog({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            guardianUserId: linkedGuardian.userId,
            studentIds: childIds,
            totalBalance: 7500,
            message: `Fee balance reminder: ${childIds.length} learner(s) have an outstanding balance of KES 7,500.00. View & pay: /app/my-fees`,
            deferredForQuietHours: false,
            scheduledFor: nowIso,
            sentAt: nowIso,
          });
          schoolEnriched = true;
        }
      }
    }

    if (schoolEnriched) enrichedSchools += 1;
  }

  return { seededSchools, enrichedSchools };
}
