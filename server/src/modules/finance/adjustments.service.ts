import type { AuthzContext } from '../../common/types/authz-context.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import {
  assertCampusScope,
  assertMakerCheckerApproval,
  canSeeCampus,
  resolveFinanceActor,
} from './finance.policy.ts';
import type { PostSystemJournalInput } from '../ledger/index.ts';
import type { FinanceRepository } from './finance.repository.ts';
import {
  addMoney,
  fromCents,
  normalizeAdmissionRef,
  subtractMoney,
  toCents,
  type ApprovalStatus,
  type FeeAdjustmentRecord,
  type FeeAdjustmentType,
} from './finance.types.ts';

export class FinanceAdjustmentsService {
  constructor(
    private readonly repo: FinanceRepository,
    private readonly postLedgerJournal?: (input: PostSystemJournalInput) => unknown
  ) {}

  /**
   * Internal credit application helper (exact minor-unit math across open invoices).
   */
  private applyCreditToOpenInvoices(input: {
    organizationId: string;
    schoolId: string;
    studentId: string;
    amount: number;
    adjustmentId: string;
    targetInvoiceId?: string | null;
  }): { appliedTotal: number; surplusCredited: number } {
    let remainingCents = toCents(input.amount);
    let appliedCents = 0;

    const candidates = input.targetInvoiceId
      ? this.repo
          .listOpenInvoicesForStudent(input.schoolId, input.studentId)
          .filter((i) => i.id === input.targetInvoiceId)
      : this.repo.listOpenInvoicesForStudent(input.schoolId, input.studentId);

    for (const inv of candidates) {
      if (remainingCents <= 0) break;
      const items = this.repo
        .listInvoiceItems(input.schoolId, inv.id)
        .filter((it) => toCents(it.amount) > toCents(it.amountPaid))
        .map((it) => ({
          item: it,
          priority: it.isCarryForward
            ? 0
            : (it.voteheadId
                ? this.repo.findVoteheadById(input.schoolId, it.voteheadId)?.allocationPriority
                : 10) ?? 10,
        }))
        .sort((a, b) => a.priority - b.priority);

      let invDeltaCents = 0;
      for (const { item } of items) {
        if (remainingCents <= 0) break;
        const itemDueCents = toCents(item.amount) - toCents(item.amountPaid);
        if (itemDueCents <= 0) continue;
        const takeCents = Math.min(remainingCents, itemDueCents);
        const takeAmt = fromCents(takeCents);
        this.repo.updateInvoiceItemPaid(
          input.schoolId,
          item.id,
          addMoney(item.amountPaid, takeAmt)
        );
        remainingCents -= takeCents;
        appliedCents += takeCents;
        invDeltaCents += takeCents;
      }

      if (invDeltaCents > 0) {
        this.repo.updateInvoice(input.schoolId, inv.id, {
          amountPaid: fromCents(toCents(inv.amountPaid) + invDeltaCents),
        });
        this.repo.recomputeStudentInvoiceStatus(input.schoolId, inv.id);
      }
    }

    let surplusCredited = 0;
    if (remainingCents > 0) {
      surplusCredited = fromCents(remainingCents);
      this.repo.addCreditBalance({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        studentId: input.studentId,
        amount: surplusCredited,
        sourceAdjustmentId: input.adjustmentId,
      });
    }

    return { appliedTotal: fromCents(appliedCents), surplusCredited };
  }

  /**
   * Bulk Bursary Splitting (NG-CDF, County Government, corporate vouchers).
   * - Validates sum(allocations) === totalAmount exact to 2 decimal places.
   * - Rejects duplicate admission numbers or unknown students BEFORE any write.
   * - Applies all bursary credits atomically in one transaction.
   */
  public postBulkBursary(
    ctx: AuthzContext,
    input: {
      academicTermId: string;
      campusId: string;
      referenceNo: string;
      sourceName: string;
      totalAmount: number;
      reason?: string;
      allocations: Array<{ admissionNumber: string; amount: number }>;
    }
  ) {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    assertCampusScope(actor, input.campusId);

    const totalCents = toCents(input.totalAmount);
    const sumCents = input.allocations.reduce((acc, a) => acc + toCents(a.amount), 0);
    if (sumCents !== totalCents) {
      throw new ApiError(
        400,
        'BURSARY_TOTAL_MISMATCH',
        `Allocation sum (${fromCents(sumCents).toFixed(2)}) does not match totalAmount (${fromCents(totalCents).toFixed(2)}).`
      );
    }

    const seenAdms = new Set<string>();
    const duplicates: string[] = [];
    const unrecognized: string[] = [];
    const resolved: Array<{ studentId: string; admissionNumber: string; amount: number }> = [];

    for (const alloc of input.allocations) {
      const norm = normalizeAdmissionRef(alloc.admissionNumber);
      if (seenAdms.has(norm)) {
        duplicates.push(alloc.admissionNumber);
        continue;
      }
      seenAdms.add(norm);
      const stu = this.repo.findStudentByNormalizedAdmissionNumber(actor.schoolId, norm);
      if (!stu || stu.campusId !== input.campusId) {
        unrecognized.push(alloc.admissionNumber);
        continue;
      }
      resolved.push({
        studentId: stu.id,
        admissionNumber: stu.admissionNumber,
        amount: fromCents(toCents(alloc.amount)),
      });
    }

    if (duplicates.length > 0) {
      throw new ApiError(
        400,
        'BURSARY_DUPLICATE_ADMISSION_NUMBERS',
        `Duplicate admission numbers found: ${duplicates.join(', ')}.`
      );
    }
    if (unrecognized.length > 0) {
      throw new ApiError(
        400,
        'BURSARY_UNKNOWN_STUDENTS',
        `Unrecognized admission numbers in this campus: ${unrecognized.join(', ')}.`
      );
    }

    const now = new Date().toISOString();
    const batchId = generateUuid();
    const created: FeeAdjustmentRecord[] = [];

    return this.repo.transaction(() => {
      for (const item of resolved) {
        const adjId = generateUuid();
        const adj = this.repo.insertAdjustment({
          id: adjId,
          organizationId: actor.organizationId,
          schoolId: actor.schoolId,
          campusId: input.campusId,
          academicTermId: input.academicTermId,
          studentId: item.studentId,
          invoiceId: null,
          type: 'bursary',
          amount: item.amount,
          referenceNo: input.referenceNo,
          reason: input.reason ?? `${input.sourceName} bulk bursary (${input.referenceNo})`,
          status: 'approved',
          requestedBy: actor.userId,
          approvedBy: actor.userId,
          approvedAt: now,
          rejectionReason: null,
          createdAt: now,
        });
        this.applyCreditToOpenInvoices({
          organizationId: actor.organizationId,
          schoolId: actor.schoolId,
          studentId: item.studentId,
          amount: item.amount,
          adjustmentId: adjId,
        });
        created.push(adj);
      }

      this.repo.appendAuditLog({
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: input.campusId,
        actorUserId: actor.userId,
        actorRole: actor.roleKey,
        action: 'bursary_bulk_posted',
        entityType: 'fee_adjustment_batch',
        entityId: batchId,
        metadataJson: {
          referenceNo: input.referenceNo,
          sourceName: input.sourceName,
          totalAmount: fromCents(totalCents),
          studentCount: created.length,
        },
      });

      return {
        batchId,
        referenceNo: input.referenceNo,
        sourceName: input.sourceName,
        totalAmount: fromCents(totalCents),
        postedCount: created.length,
        adjustments: created,
      };
    });
  }

  /**
   * Maker-Checker Step 1: Request waiver, sibling discount, scholarship, bursary, or credit note.
   * Always saved as `pending_approval` so a separate School Admin must approve it.
   */
  public requestAdjustment(
    ctx: AuthzContext,
    input: {
      academicTermId: string;
      campusId: string;
      studentId: string;
      invoiceId?: string | null;
      type: Exclude<FeeAdjustmentType, 'carry_forward'>;
      amount: number;
      referenceNo?: string;
      reason: string;
    }
  ): FeeAdjustmentRecord {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    assertCampusScope(actor, input.campusId);

    const student = this.repo.getDb().tables.students.find(
      (s) =>
        s.id === input.studentId &&
        s.schoolId === actor.schoolId &&
        s.organizationId === actor.organizationId &&
        s.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in this school.');
    assertCampusScope(actor, student.campusId);

    if (input.invoiceId) {
      const inv = this.repo.findInvoiceById(actor.schoolId, input.invoiceId);
      if (!inv || inv.studentId !== student.id) {
        throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Invoice not found for this student.');
      }
    }

    const adj = this.repo.insertAdjustment({
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: input.campusId,
      academicTermId: input.academicTermId,
      studentId: student.id,
      invoiceId: input.invoiceId ?? null,
      type: input.type,
      amount: fromCents(toCents(input.amount)),
      referenceNo: input.referenceNo ?? null,
      reason: input.reason,
      status: 'pending_approval',
      requestedBy: actor.userId,
      approvedBy: null,
      approvedAt: null,
      rejectionReason: null,
      createdAt: new Date().toISOString(),
    });

    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: input.campusId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'adjustment_requested',
      entityType: 'fee_adjustment',
      entityId: adj.id,
      metadataJson: {
        type: adj.type,
        amount: adj.amount,
        studentId: adj.studentId,
        reason: adj.reason,
      },
    });
    return adj;
  }

  public approveAdjustment(ctx: AuthzContext, id: string): { adjustment: FeeAdjustmentRecord; appliedTotal: number; surplusCredited: number } {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    const existing = this.repo.findAdjustmentById(actor.schoolId, id);
    if (!existing) throw new ApiError(404, 'ADJUSTMENT_NOT_FOUND', 'Adjustment not found.');
    // Strictly enforces school_admin AND actor.userId !== existing.requestedBy
    assertMakerCheckerApproval(actor, existing.requestedBy);

    if (existing.status !== 'pending_approval') {
      throw new ApiError(400, 'ADJUSTMENT_NOT_PENDING', `Adjustment is already "${existing.status}".`);
    }

    return this.repo.transaction(() => {
      const now = new Date().toISOString();
      if (existing.type === 'payment_reversal') {
        if (!existing.paymentId) {
          throw new ApiError(400, 'REVERSAL_PAYMENT_MISSING', 'Reversal request is missing target paymentId.');
        }
        const reversalResult = this.executePaymentReversalTx(
          actor,
          existing.paymentId,
          existing.reason,
          existing.requestedBy
        );
        const updated = this.repo.updateAdjustment(actor.schoolId, id, {
          status: 'approved',
          approvedBy: actor.userId,
          approvedAt: now,
        })!;
        this.repo.appendAuditLog({
          organizationId: actor.organizationId,
          schoolId: actor.schoolId,
          campusId: updated.campusId,
          actorUserId: actor.userId,
          actorRole: actor.roleKey,
          action: 'adjustment_approved',
          entityType: 'fee_adjustment',
          entityId: updated.id,
          metadataJson: {
            type: updated.type,
            paymentId: existing.paymentId,
            amount: updated.amount,
            requestedBy: updated.requestedBy,
          },
        });
        return {
          adjustment: updated,
          appliedTotal: 0,
          surplusCredited: 0,
          reversal: reversalResult,
        };
      }

      const updated = this.repo.updateAdjustment(actor.schoolId, id, {
        status: 'approved',
        approvedBy: actor.userId,
        approvedAt: now,
      })!;

      const outcome = this.applyCreditToOpenInvoices({
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        studentId: updated.studentId,
        amount: updated.amount,
        adjustmentId: updated.id,
        targetInvoiceId: updated.invoiceId,
      });

      this.repo.appendAuditLog({
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: updated.campusId,
        actorUserId: actor.userId,
        actorRole: actor.roleKey,
        action: 'adjustment_approved',
        entityType: 'fee_adjustment',
        entityId: updated.id,
        metadataJson: {
          type: updated.type,
          amount: updated.amount,
          requestedBy: updated.requestedBy,
          appliedTotal: outcome.appliedTotal,
          surplusCredited: outcome.surplusCredited,
        },
      });
      if (this.postLedgerJournal && toCents(updated.amount) > 0) {
        const adjCents = toCents(updated.amount);
        this.postLedgerJournal({
          organizationId: actor.organizationId,
          schoolId: actor.schoolId,
          campusId: updated.campusId,
          entryDate: now.slice(0, 10),
          sourceType: 'FEE_ADJUSTMENT',
          sourceId: updated.id,
          idempotencyKey: `finance:adjustment:${updated.id}`,
          reference: updated.referenceNo ?? updated.id,
          description: `Approved fee ${updated.type}: ${updated.reason}`,
          actorUserId: actor.userId,
          lines: [
            { accountCode: '5220', debitCents: adjCents, creditCents: 0, description: `Fee ${updated.type} expense` },
            { accountCode: '1210', debitCents: 0, creditCents: adjCents, description: 'Reduce fees receivable' },
          ],
        });
      }
      return { adjustment: updated, ...outcome };
    });
  }

  public rejectAdjustment(
    ctx: AuthzContext,
    id: string,
    rejectionReason: string
  ): FeeAdjustmentRecord {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    const existing = this.repo.findAdjustmentById(actor.schoolId, id);
    if (!existing) throw new ApiError(404, 'ADJUSTMENT_NOT_FOUND', 'Adjustment not found.');
    assertMakerCheckerApproval(actor, existing.requestedBy);

    if (existing.status !== 'pending_approval') {
      throw new ApiError(400, 'ADJUSTMENT_NOT_PENDING', `Adjustment is already "${existing.status}".`);
    }

    const updated = this.repo.updateAdjustment(actor.schoolId, id, {
      status: 'rejected',
      approvedBy: actor.userId,
      approvedAt: new Date().toISOString(),
      rejectionReason,
    })!;

    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: updated.campusId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'adjustment_rejected',
      entityType: 'fee_adjustment',
      entityId: updated.id,
      metadataJson: { rejectionReason, requestedBy: updated.requestedBy },
    });
    return updated;
  }

  private executePaymentReversalTx(
    actor: ReturnType<typeof resolveFinanceActor>,
    paymentId: string,
    reason: string,
    requestedBy?: string
  ) {
    const payment = this.repo.findPaymentById(actor.schoolId, paymentId);
    if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
    if (payment.status !== 'reconciled') {
      throw new ApiError(
        400,
        'PAYMENT_NOT_REVERSIBLE',
        `Only reconciled payments can be reversed (current status: "${payment.status}").`
      );
    }

    const allocations = this.repo.listAllocationsByPayment(actor.schoolId, paymentId);
    const invoiceDeltas = new Map<string, number>();

    for (const alloc of allocations) {
      const item = this.repo.store.studentInvoiceItems.find(
        (i) => i.schoolId === actor.schoolId && i.id === alloc.invoiceItemId
      );
      if (item) {
        const nextPaid = Math.max(0, toCents(subtractMoney(item.amountPaid, alloc.amountAllocated)));
        this.repo.updateInvoiceItemPaid(actor.schoolId, item.id, fromCents(nextPaid));
      }
      invoiceDeltas.set(
        alloc.invoiceId,
        (invoiceDeltas.get(alloc.invoiceId) ?? 0) + toCents(alloc.amountAllocated)
      );
    }

    const affectedInvoices: Array<{ invoiceId: string; status: string; amountPaid: number }> = [];
    for (const [invoiceId, unwoundCents] of invoiceDeltas.entries()) {
      const inv = this.repo.findInvoiceById(actor.schoolId, invoiceId);
      if (!inv) continue;
      const nextPaidCents = Math.max(0, toCents(inv.amountPaid) - unwoundCents);
      this.repo.updateInvoice(actor.schoolId, invoiceId, {
        amountPaid: fromCents(nextPaidCents),
      });
      const updatedInv = this.repo.recomputeStudentInvoiceStatus(actor.schoolId, invoiceId);
      if (updatedInv) {
        affectedInvoices.push({
          invoiceId: updatedInv.id,
          status: updatedInv.status,
          amountPaid: updatedInv.amountPaid,
        });
      }
    }

    const voidedSurplus = this.repo.voidCreditBalanceByPayment(actor.schoolId, paymentId);
    const updatedPayment = this.repo.updatePayment(actor.schoolId, paymentId, {
      status: 'reversed',
      reversalReason: reason,
      reversedAt: new Date().toISOString(),
      reversedBy: actor.userId,
    })!;

    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: payment.campusId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'payment_reversed',
      entityType: 'fee_payment',
      entityId: paymentId,
      metadataJson: {
        reason,
        requestedBy: requestedBy ?? actor.userId,
        amount: payment.amount,
        receiptNumber: payment.receiptNumber,
        unwoundAllocationsCount: allocations.length,
        voidedSurplus,
        affectedInvoices,
      },
    });

    if (this.postLedgerJournal && toCents(payment.amount) > 0) {
      const revCents = toCents(payment.amount);
      this.postLedgerJournal({
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: payment.campusId,
        entryDate: new Date().toISOString().slice(0, 10),
        sourceType: 'FEE_REVERSAL',
        sourceId: payment.id,
        idempotencyKey: `finance:reversal:${payment.id}`,
        reference: payment.receiptNumber ?? payment.id,
        description: `Reversed payment ${payment.receiptNumber ?? payment.id}: ${reason}`,
        actorUserId: actor.userId,
        lines: [
          { accountCode: '1210', debitCents: revCents, creditCents: 0, description: 'Restore fees receivable' },
          { accountCode: '1110', debitCents: 0, creditCents: revCents, description: 'Reverse bank/cash receipt' },
        ],
      });
    }

    return {
      payment: updatedPayment,
      unwoundAllocationsCount: allocations.length,
      voidedSurplus,
      affectedInvoices,
    };
  }

  /**
   * Reverses a reconciled payment (e.g., bounced cheque RD or Safaricom reversal).
   * - If called by campus_admin or bursar, queues a Maker-Checker `pending_approval`
   *   `payment_reversal` request requiring approval by a separate school_admin.
   * - If called by school_admin, executes atomically immediately.
   */
  public reversePayment(ctx: AuthzContext, paymentId: string, reason: string) {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    const payment = this.repo.findPaymentById(actor.schoolId, paymentId);
    if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
    assertCampusScope(actor, payment.campusId);

    if (payment.status !== 'reconciled') {
      throw new ApiError(
        400,
        'PAYMENT_NOT_REVERSIBLE',
        `Only reconciled payments can be reversed (current status: "${payment.status}").`
      );
    }

    if (actor.roleCategory !== 'school_admin') {
      const existingPending = this.repo.store.feeAdjustments.find(
        (a) =>
          a.schoolId === actor.schoolId &&
          a.type === 'payment_reversal' &&
          a.paymentId === paymentId &&
          a.status === 'pending_approval'
      );
      if (existingPending) {
        throw new ApiError(
          409,
          'REVERSAL_ALREADY_PENDING',
          'A reversal request for this payment is already awaiting School Admin approval.'
        );
      }
      if (!payment.studentId || !payment.campusId) {
        throw new ApiError(
          400,
          'PAYMENT_NOT_REVERSIBLE',
          'Only student-linked reconciled payments can be queued for reversal.'
        );
      }

      const activeTerm =
        this.repo
          .getDb()
          .tables.terms.find(
            (t) => t.schoolId === actor.schoolId && t.deletedAt === null && t.isCurrent
          ) ??
        this.repo.getDb().tables.terms.find((t) => t.schoolId === actor.schoolId && t.deletedAt === null);

      const adj = this.repo.insertAdjustment({
        id: generateUuid(),
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: payment.campusId,
        academicTermId: activeTerm?.id ?? payment.campusId,
        studentId: payment.studentId,
        invoiceId: null,
        paymentId: payment.id,
        type: 'payment_reversal',
        amount: payment.amount,
        referenceNo: payment.receiptNumber,
        reason,
        status: 'pending_approval',
        requestedBy: actor.userId,
        approvedBy: null,
        approvedAt: null,
        rejectionReason: null,
        createdAt: new Date().toISOString(),
      });

      this.repo.appendAuditLog({
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: payment.campusId,
        actorUserId: actor.userId,
        actorRole: actor.roleKey,
        action: 'payment_reversal_requested',
        entityType: 'fee_adjustment',
        entityId: adj.id,
        metadataJson: {
          paymentId: payment.id,
          receiptNumber: payment.receiptNumber,
          amount: payment.amount,
          reason,
        },
      });

      return {
        status: 'pending_approval' as const,
        adjustment: adj,
        payment,
        unwoundAllocationsCount: 0,
        voidedSurplus: 0,
        affectedInvoices: [] as Array<{ invoiceId: string; status: string; amountPaid: number }>,
      };
    }

    return this.repo.transaction(() => ({
      status: 'reversed' as const,
      ...this.executePaymentReversalTx(actor, paymentId, reason),
    }));
  }

  public listAdjustments(
    ctx: AuthzContext,
    query: {
      campusId?: string;
      status?: ApprovalStatus;
      type?: FeeAdjustmentType;
      studentId?: string;
      limit: number;
      offset: number;
    }
  ) {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor']);
    if (query.campusId) assertCampusScope(actor, query.campusId);

    const studentsMap = this.repo.getStudentNameMap(actor.schoolId);
    const filtered = this.repo.store.feeAdjustments
      .filter((a) => {
        if (a.schoolId !== actor.schoolId) return false;
        if (!canSeeCampus(actor, a.campusId)) return false;
        if (query.campusId && a.campusId !== query.campusId) return false;
        if (query.status && a.status !== query.status) return false;
        if (query.type && a.type !== query.type) return false;
        if (query.studentId && a.studentId !== query.studentId) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const total = filtered.length;
    const items = filtered.slice(query.offset, query.offset + query.limit).map((a) => {
      const stu = studentsMap.get(a.studentId);
      return {
        ...a,
        studentName: stu?.fullName ?? null,
        admissionNumber: stu?.admissionNumber ?? null,
      };
    });
    return { items, total, limit: query.limit, offset: query.offset };
  }
}
