import type { AuthzContext } from '../../common/types/authz-context.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import {
  assertCampusScope,
  assertParentGuardianLink,
  canSeeCampus,
  resolveFinanceActor,
  resolveStudentIdForUser,
} from './finance.policy.ts';
import type { FinanceRepository } from './finance.repository.ts';
import {
  addMoney,
  fromCents,
  subtractMoney,
  toCents,
  type FeeStructureWithItems,
  type FeeVoteheadRecord,
  type FinanceInvoiceStatus,
  type StudentBoardingType,
  type StudentInvoiceItemRecord,
  type StudentInvoiceWithItems,
} from './finance.types.ts';

export interface BulkInvoicingSummary {
  jobId: string;
  campusId: string;
  academicTermId: string;
  gradeLevelId: string | null;
  dueDate: string;
  includeCarryForward: boolean;
  invoicedCount: number;
  skippedExistingCount: number;
  missingStructureCount: number;
  totalBilled: number;
  totalCarryForwardApplied: number;
  totalCreditAutoApplied: number;
}

export class FinanceInvoicingService {
  constructor(private readonly repo: FinanceRepository) {}

  // ---- Voteheads ----
  public createVotehead(
    ctx: AuthzContext,
    input: { name: string; code: string; allocationPriority: number; isActive?: boolean }
  ): FeeVoteheadRecord {
    const actor = resolveFinanceActor(ctx, ['school_admin']);
    const now = new Date().toISOString();
    const record = this.repo.insertVotehead({
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      name: input.name,
      code: input.code.toUpperCase(),
      allocationPriority: input.allocationPriority,
      isActive: input.isActive ?? true,
      createdAt: now,
      updatedAt: now,
    });
    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'votehead_created',
      entityType: 'fee_votehead',
      entityId: record.id,
      metadataJson: { name: record.name, code: record.code, allocationPriority: record.allocationPriority },
    });
    return record;
  }

  public listVoteheads(ctx: AuthzContext, includeInactive = false): FeeVoteheadRecord[] {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    return this.repo.listVoteheads(actor.schoolId, includeInactive);
  }

  // ---- Fee Structures ----
  public createFeeStructure(
    ctx: AuthzContext,
    input: {
      campusId: string;
      academicTermId: string;
      gradeLevelId: string;
      boardingType: StudentBoardingType;
      name?: string;
      items: Array<{ voteheadId: string; amount: number; isOptional?: boolean }>;
    }
  ): FeeStructureWithItems {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    assertCampusScope(actor, input.campusId);

    const db = this.repo.getDb();
    const campus = db.tables.campuses.find(
      (c) =>
        c.id === input.campusId &&
        c.schoolId === actor.schoolId &&
        c.organizationId === actor.organizationId &&
        c.deletedAt === null
    );
    if (!campus) {
      throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus not found in this school.');
    }
    const term = db.tables.terms.find(
      (t) =>
        t.id === input.academicTermId &&
        t.schoolId === actor.schoolId &&
        t.organizationId === actor.organizationId &&
        t.deletedAt === null
    );
    if (!term) {
      throw new ApiError(404, 'TERM_NOT_FOUND', 'Academic term not found in this school.');
    }
    const grade = db.tables.gradeLevels.find(
      (g) =>
        g.id === input.gradeLevelId &&
        g.schoolId === actor.schoolId &&
        g.organizationId === actor.organizationId &&
        g.deletedAt === null
    );
    if (!grade) {
      throw new ApiError(404, 'GRADE_NOT_FOUND', 'Grade level not found in this school.');
    }

    for (const item of input.items) {
      const vh = this.repo.findVoteheadById(actor.schoolId, item.voteheadId);
      if (!vh) {
        throw new ApiError(400, 'VOTEHEAD_NOT_FOUND', `Votehead "${item.voteheadId}" does not belong to this school.`);
      }
    }

    const structureId = generateUuid();
    const now = new Date().toISOString();
    const header = {
      id: structureId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: input.campusId,
      academicTermId: input.academicTermId,
      gradeLevelId: input.gradeLevelId,
      boardingType: input.boardingType,
      name:
        input.name ??
        `${grade.name} ${term.name} (${input.boardingType === 'boarding' ? 'Boarding' : 'Day'})`,
      status: 'draft' as const,
      publishedAt: null,
      createdBy: actor.userId,
      createdAt: now,
      updatedAt: now,
    };
    const items = input.items.map((item) => ({
      id: generateUuid(),
      schoolId: actor.schoolId,
      feeStructureId: structureId,
      voteheadId: item.voteheadId,
      amount: fromCents(toCents(item.amount)),
      isOptional: Boolean(item.isOptional),
    }));

    this.repo.insertFeeStructure(header, items);
    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: header.campusId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'fee_structure_created',
      entityType: 'fee_structure',
      entityId: header.id,
      metadataJson: { name: header.name, boardingType: header.boardingType, itemCount: items.length },
    });

    return this.hydrateFeeStructure(actor.schoolId, header.id);
  }

  public publishFeeStructure(ctx: AuthzContext, id: string): FeeStructureWithItems {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    const existing = this.repo.findFeeStructureById(actor.schoolId, id);
    if (!existing) {
      throw new ApiError(404, 'FEE_STRUCTURE_NOT_FOUND', 'Fee structure not found.');
    }
    assertCampusScope(actor, existing.campusId);
    if (existing.status === 'published') {
      return this.hydrateFeeStructure(actor.schoolId, id);
    }
    const items = this.repo.listFeeStructureItems(actor.schoolId, id);
    if (items.length === 0) {
      throw new ApiError(400, 'EMPTY_FEE_STRUCTURE', 'Cannot publish a fee structure with no items.');
    }
    this.repo.updateFeeStructure(actor.schoolId, id, {
      status: 'published',
      publishedAt: new Date().toISOString(),
    });
    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: existing.campusId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'fee_structure_published',
      entityType: 'fee_structure',
      entityId: id,
      metadataJson: { name: existing.name },
    });
    return this.hydrateFeeStructure(actor.schoolId, id);
  }

  public listFeeStructures(
    ctx: AuthzContext,
    filters: { campusId?: string; academicTermId?: string; gradeLevelId?: string; status?: 'draft' | 'published' }
  ): FeeStructureWithItems[] {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    if (filters.campusId) assertCampusScope(actor, filters.campusId);
    return this.repo
      .listFeeStructures(actor.schoolId, filters)
      .filter((fs) => canSeeCampus(actor, fs.campusId))
      .map((fs) => this.hydrateFeeStructure(actor.schoolId, fs.id));
  }

  public setOptionalVoteheadSubscription(
    ctx: AuthzContext,
    input: { studentId: string; academicTermId: string; voteheadId: string; isActive: boolean }
  ) {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    const student = this.repo.getDb().tables.students.find(
      (s) => s.id === input.studentId && s.schoolId === actor.schoolId && s.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    assertCampusScope(actor, student.campusId);
    const vh = this.repo.findVoteheadById(actor.schoolId, input.voteheadId);
    if (!vh) throw new ApiError(404, 'VOTEHEAD_NOT_FOUND', 'Votehead not found.');

    return this.repo.upsertOptionalVotehead({
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      studentId: input.studentId,
      academicTermId: input.academicTermId,
      voteheadId: input.voteheadId,
      isActive: input.isActive,
      createdAt: new Date().toISOString(),
    });
  }

  // ---- Bulk Term Invoicing (idempotent, batched, exact minor-unit math) ----
  public bulkGenerateInvoices(
    ctx: AuthzContext,
    input: {
      campusId: string;
      academicTermId: string;
      gradeLevelId?: string;
      dueDate: string;
      includeCarryForward: boolean;
    }
  ): BulkInvoicingSummary {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    assertCampusScope(actor, input.campusId);

    const db = this.repo.getDb();
    const term = db.tables.terms.find(
      (t) =>
        t.id === input.academicTermId &&
        t.schoolId === actor.schoolId &&
        t.organizationId === actor.organizationId &&
        t.deletedAt === null
    );
    if (!term) throw new ApiError(404, 'TERM_NOT_FOUND', 'Academic term not found.');

    const academicYear = db.tables.academicYears.find((y) => y.id === term.academicYearId);
    const yearNum = academicYear ? Number(academicYear.name.replace(/\D+/g, '')) || new Date().getFullYear() : new Date().getFullYear();
    const termNum = term.sequenceOrder || 1;

    // Load published fee structures indexed by gradeLevelId:boardingType
    const structures = this.repo.listFeeStructures(actor.schoolId, {
      campusId: input.campusId,
      academicTermId: input.academicTermId,
      gradeLevelId: input.gradeLevelId,
      status: 'published',
    });
    const structureMap = new Map<string, { id: string; items: ReturnType<FinanceRepository['listFeeStructureItems']> }>();
    for (const st of structures) {
      structureMap.set(`${st.gradeLevelId}:${st.boardingType}`, {
        id: st.id,
        items: this.repo.listFeeStructureItems(actor.schoolId, st.id),
      });
    }

    const gradeByName = new Map(
      db.tables.gradeLevels
        .filter((g) => g.schoolId === actor.schoolId && g.deletedAt === null)
        .map((g) => [g.name.trim().toLowerCase(), g.id])
    );
    const activeStudents = db.tables.students.filter(
      (s) =>
        s.schoolId === actor.schoolId &&
        s.organizationId === actor.organizationId &&
        s.campusId === input.campusId &&
        s.status === 'ACTIVE' &&
        s.deletedAt === null
    );

    const jobId = generateUuid();
    let invoicedCount = 0;
    let skippedExistingCount = 0;
    let missingStructureCount = 0;
    let totalBilledCents = 0;
    let totalCarryForwardCents = 0;
    let totalCreditAutoAppliedCents = 0;

    this.repo.transaction(() => {
      for (const student of activeStudents) {
        const placement = db.tables.placements.find(
          (p) =>
            p.schoolId === actor.schoolId &&
            p.studentId === student.id &&
            p.status === 'ASSIGNED'
        );
        const gradeLevelId =
          placement?.gradeLevelId ?? gradeByName.get(student.gradeLevel.trim().toLowerCase()) ?? null;
        if (!gradeLevelId) {
          missingStructureCount += 1;
          continue;
        }
        if (input.gradeLevelId && gradeLevelId !== input.gradeLevelId) {
          continue;
        }

        const boardingType: StudentBoardingType =
          (placement?.boardingType ?? student.boardingPreference) === 'BOARDING'
            ? 'boarding'
            : 'day';
        const matched = structureMap.get(`${gradeLevelId}:${boardingType}`);
        if (!matched) {
          missingStructureCount += 1;
          continue;
        }

        // Strict idempotency / anti-double-billing guard
        if (
          this.repo.findNonVoidedInvoiceForStructure(
            actor.schoolId,
            input.academicTermId,
            student.id,
            matched.id
          )
        ) {
          skippedExistingCount += 1;
          continue;
        }

        const optIns = this.repo.getOptedInVoteheadIds(
          actor.schoolId,
          student.id,
          input.academicTermId
        );
        const invoiceId = generateUuid();
        const invoiceItems: StudentInvoiceItemRecord[] = [];
        let subtotalCents = 0;

        for (const item of matched.items) {
          if (item.isOptional && !optIns.has(item.voteheadId)) continue;
          const vh = this.repo.findVoteheadById(actor.schoolId, item.voteheadId);
          const amtCents = toCents(item.amount);
          subtotalCents += amtCents;
          invoiceItems.push({
            id: generateUuid(),
            schoolId: actor.schoolId,
            invoiceId,
            voteheadId: item.voteheadId,
            description: vh?.name ?? 'Fee Item',
            amount: fromCents(amtCents),
            amountPaid: 0,
            isCarryForward: false,
          });
        }

        // Carry-forward unpaid balances from prior terms
        if (input.includeCarryForward) {
          const priorUnpaidCents = this.repo.store.studentInvoices
            .filter(
              (inv) =>
                inv.schoolId === actor.schoolId &&
                inv.studentId === student.id &&
                inv.academicTermId !== input.academicTermId &&
                (inv.status === 'issued' || inv.status === 'partially_paid')
            )
            .reduce((acc, inv) => acc + Math.max(0, toCents(inv.totalAmount) - toCents(inv.amountPaid)), 0);

          if (priorUnpaidCents > 0) {
            subtotalCents += priorUnpaidCents;
            totalCarryForwardCents += priorUnpaidCents;
            invoiceItems.push({
              id: generateUuid(),
              schoolId: actor.schoolId,
              invoiceId,
              voteheadId: null,
              description: 'Balance Brought Forward',
              amount: fromCents(priorUnpaidCents),
              amountPaid: 0,
              isCarryForward: true,
            });
          }
        }

        // Auto-apply prior overpayment credit balance
        const availableCredit = this.repo.getAvailableCreditBalance(actor.schoolId, student.id);
        const autoAppliedCredit =
          availableCredit > 0
            ? this.repo.consumeCreditBalance(
                actor.schoolId,
                student.id,
                Math.min(availableCredit, fromCents(subtotalCents))
              )
            : 0;
        const creditCents = toCents(autoAppliedCredit);
        totalCreditAutoAppliedCents += creditCents;

        const netTotalCents = Math.max(0, subtotalCents - creditCents);
        const status: FinanceInvoiceStatus = netTotalCents === 0 ? 'paid' : 'issued';
        const now = new Date().toISOString();
        const invoiceNumber = this.repo.nextInvoiceNumber(
          actor.schoolId,
          input.academicTermId,
          yearNum,
          termNum
        );

        this.repo.insertInvoice(
          {
            id: invoiceId,
            organizationId: actor.organizationId,
            schoolId: actor.schoolId,
            campusId: input.campusId,
            academicTermId: input.academicTermId,
            studentId: student.id,
            feeStructureId: matched.id,
            invoiceNumber,
            subtotalAmount: fromCents(subtotalCents),
            discountAmount: fromCents(creditCents),
            totalAmount: fromCents(netTotalCents),
            amountPaid: 0,
            status,
            dueDate: input.dueDate,
            issuedAt: now,
            createdAt: now,
            updatedAt: now,
          },
          invoiceItems
        );

        invoicedCount += 1;
        totalBilledCents += netTotalCents;
      }

      this.repo.appendAuditLog({
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: input.campusId,
        actorUserId: actor.userId,
        actorRole: actor.roleKey,
        action: 'bulk_invoices_generated',
        entityType: 'invoice_batch',
        entityId: jobId,
        metadataJson: {
          academicTermId: input.academicTermId,
          gradeLevelId: input.gradeLevelId ?? null,
          invoicedCount,
          skippedExistingCount,
          missingStructureCount,
          totalBilled: fromCents(totalBilledCents),
        },
      });
    });

    return {
      jobId,
      campusId: input.campusId,
      academicTermId: input.academicTermId,
      gradeLevelId: input.gradeLevelId ?? null,
      dueDate: input.dueDate,
      includeCarryForward: input.includeCarryForward,
      invoicedCount,
      skippedExistingCount,
      missingStructureCount,
      totalBilled: fromCents(totalBilledCents),
      totalCarryForwardApplied: fromCents(totalCarryForwardCents),
      totalCreditAutoApplied: fromCents(totalCreditAutoAppliedCents),
    };
  }

  public listInvoices(
    ctx: AuthzContext,
    query: {
      campusId?: string;
      academicTermId?: string;
      gradeLevelId?: string;
      studentId?: string;
      status?: FinanceInvoiceStatus;
      search?: string;
      limit: number;
      offset: number;
    }
  ): { items: StudentInvoiceWithItems[]; total: number; limit: number; offset: number } {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    if (query.campusId) assertCampusScope(actor, query.campusId);

    const studentsMap = this.repo.getStudentNameMap(actor.schoolId);
    const searchLower = query.search?.trim().toLowerCase();

    const filtered = this.repo.store.studentInvoices
      .filter((inv) => {
        if (inv.schoolId !== actor.schoolId) return false;
        if (!canSeeCampus(actor, inv.campusId)) return false;
        if (query.campusId && inv.campusId !== query.campusId) return false;
        if (query.academicTermId && inv.academicTermId !== query.academicTermId) return false;
        if (query.studentId && inv.studentId !== query.studentId) return false;
        if (query.status && inv.status !== query.status) return false;
        if (searchLower) {
          const st = studentsMap.get(inv.studentId);
          const hay = `${inv.invoiceNumber} ${st?.fullName ?? ''} ${st?.admissionNumber ?? ''}`.toLowerCase();
          if (!hay.includes(searchLower)) return false;
        }
        return true;
      })
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));

    const total = filtered.length;
    const page = filtered.slice(query.offset, query.offset + query.limit);
    return {
      items: page.map((inv) => this.hydrateInvoice(inv.schoolId, inv.id)),
      total,
      limit: query.limit,
      offset: query.offset,
    };
  }

  public getInvoiceById(ctx: AuthzContext, id: string): StudentInvoiceWithItems {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    const inv = this.repo.findInvoiceById(actor.schoolId, id);
    if (!inv) throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
    assertCampusScope(actor, inv.campusId);
    return this.hydrateInvoice(actor.schoolId, id);
  }

  public getParentChildFinanceSummary(ctx: AuthzContext, studentId: string) {
    const actor = resolveFinanceActor(ctx, ['parent']);
    assertParentGuardianLink(this.repo.getDb(), actor, studentId);
    return this.buildStudentFinanceSummary(actor.schoolId, actor.organizationId, studentId);
  }

  public getStudentFinanceSummary(ctx: AuthzContext) {
    const actor = resolveFinanceActor(ctx, ['student']);
    const settings = this.repo.getSettings(actor.schoolId, actor.organizationId);
    if (!settings.allowStudentView) {
      throw new ApiError(
        403,
        'STUDENT_FINANCE_VIEW_DISABLED',
        'Student fee balance viewing is currently disabled by school settings.'
      );
    }
    const studentId = resolveStudentIdForUser(this.repo.getDb(), actor);
    return this.buildStudentFinanceSummary(actor.schoolId, actor.organizationId, studentId);
  }

  public buildStudentFinanceSummary(schoolId: string, organizationId: string, studentId: string) {
    const student = this.repo.getDb().tables.students.find(
      (s) => s.id === studentId && s.schoolId === schoolId && s.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');

    const invoices = this.repo.store.studentInvoices
      .filter((i) => i.schoolId === schoolId && i.studentId === studentId && i.status !== 'voided')
      .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt))
      .map((i) => this.hydrateInvoice(schoolId, i.id));

    const payments = this.repo.store.feePayments
      .filter((p) => p.schoolId === schoolId && p.studentId === studentId)
      .sort((a, b) => b.paidAt.localeCompare(a.paidAt));

    const adjustments = this.repo.store.feeAdjustments
      .filter((a) => a.schoolId === schoolId && a.studentId === studentId && a.status === 'approved')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const totalInvoiced = invoices.reduce((acc, inv) => addMoney(acc, inv.totalAmount), 0);
    const totalPaidOnInvoices = invoices.reduce((acc, inv) => addMoney(acc, inv.amountPaid), 0);
    const outstandingBalance = fromCents(
      Math.max(0, toCents(subtractMoney(totalInvoiced, totalPaidOnInvoices)))
    );
    const creditBalance = this.repo.getAvailableCreditBalance(schoolId, studentId);

    return {
      currency: this.repo.getSchoolCurrency(schoolId, organizationId),
      student: {
        id: student.id,
        fullName: [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' '),
        admissionNumber: student.admissionNumber,
        gradeLevel: student.gradeLevel,
        stream: student.stream,
        campusId: student.campusId,
      },
      summary: {
        totalInvoiced,
        totalPaid: totalPaidOnInvoices,
        outstandingBalance,
        creditBalance,
        netBalance: subtractMoney(outstandingBalance, creditBalance),
      },
      invoices,
      payments,
      adjustments,
      mpesaEnabled: false,
    };
  }

  public hydrateFeeStructure(schoolId: string, id: string): FeeStructureWithItems {
    const header = this.repo.findFeeStructureById(schoolId, id);
    if (!header) throw new ApiError(404, 'FEE_STRUCTURE_NOT_FOUND', 'Fee structure not found.');
    const rawItems = this.repo.listFeeStructureItems(schoolId, id);
    const items = rawItems
      .map((it) => {
        const vh = this.repo.findVoteheadById(schoolId, it.voteheadId);
        return {
          ...it,
          voteheadName: vh?.name ?? 'Unknown Votehead',
          voteheadCode: vh?.code ?? 'UNK',
          allocationPriority: vh?.allocationPriority ?? 10,
        };
      })
      .sort((a, b) => a.allocationPriority - b.allocationPriority);

    const totalMandatory = items
      .filter((i) => !i.isOptional)
      .reduce((acc, i) => addMoney(acc, i.amount), 0);
    const totalOptional = items
      .filter((i) => i.isOptional)
      .reduce((acc, i) => addMoney(acc, i.amount), 0);

    return { ...header, items, totalMandatory, totalOptional };
  }

  public hydrateInvoice(schoolId: string, id: string): StudentInvoiceWithItems {
    const inv = this.repo.findInvoiceById(schoolId, id);
    if (!inv) throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
    const items = this.repo.listInvoiceItems(schoolId, id);
    const db = this.repo.getDb();
    const stu = db.tables.students.find((s) => s.id === inv.studentId);
    const campus = db.tables.campuses.find((c) => c.id === inv.campusId);
    const term = db.tables.terms.find((t) => t.id === inv.academicTermId);
    return {
      ...inv,
      items,
      balanceDue: fromCents(Math.max(0, toCents(inv.totalAmount) - toCents(inv.amountPaid))),
      studentName: stu ? [stu.firstName, stu.middleName, stu.lastName].filter(Boolean).join(' ') : undefined,
      admissionNumber: stu?.admissionNumber,
      campusName: campus?.name,
      termName: term?.name,
    };
  }
}
