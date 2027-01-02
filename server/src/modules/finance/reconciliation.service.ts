import type { AuthzContext } from '../../common/types/authz-context.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { FinanceChannelsService } from './channels.service.ts';
import {
  assertCampusScope,
  assertParentGuardianLink,
  canSeeCampus,
  resolveFinanceActor,
  resolveParentFinanceActor,
} from './finance.policy.ts';
import type { PostSystemJournalInput } from '../ledger/index.ts';
import type { FinanceRepository } from './finance.repository.ts';
import {
  addMoney,
  fromCents,
  normalizeAdmissionRef,
  normalizeKenyanPhone,
  toCents,
  type FeePaymentRecord,
  type FinancePaymentMethod,
  type FinancePaymentStatus,
  type MpesaStandingOrderRecord,
  type StandingOrderFrequency,
} from './finance.types.ts';

export interface AllocationOutcome {
  paymentId: string;
  allocatedTotal: number;
  surplusCredited: number;
  allocationsCount: number;
}

export type ActiveSignatureLookup = (
  schoolId: string,
  userId: string
) => { id: string; sha256Hex: string } | null;

export class FinanceReconciliationService {
  constructor(
    private readonly repo: FinanceRepository,
    private readonly channels: FinanceChannelsService,
    private readonly resolveActiveSignature?: ActiveSignatureLookup,
    private readonly postLedgerJournal?: (input: PostSystemJournalInput) => unknown
  ) {}

  /**
   * Core Priority Auto-Allocation Engine:
   * - Runs inside a transaction.
   * - Orders open invoices by (dueDate ASC, issuedAt ASC).
   * - Orders unpaid items by (isCarryForward ? 0 : votehead.allocationPriority ASC).
   * - Inserts exact minor-unit payment_allocations rows and parks any surplus in creditBalances.
   */
  public allocatePaymentToStudentInvoices(input: {
    organizationId: string;
    schoolId: string;
    paymentId: string;
    studentId: string;
    amount: number;
  }): AllocationOutcome {
    let remainingCents = toCents(input.amount);
    let allocatedCents = 0;
    let allocationsCount = 0;
    const now = new Date().toISOString();

    const openInvoices = this.repo.listOpenInvoicesForStudent(input.schoolId, input.studentId);

    for (const inv of openInvoices) {
      if (remainingCents <= 0) break;
      const items = this.repo
        .listInvoiceItems(input.schoolId, inv.id)
        .filter((it) => toCents(it.amount) > toCents(it.amountPaid))
        .map((it) => {
          const priority = it.isCarryForward
            ? 0
            : (it.voteheadId
                ? this.repo.findVoteheadById(input.schoolId, it.voteheadId)?.allocationPriority
                : 10) ?? 10;
          return { item: it, priority };
        })
        .sort((a, b) => a.priority - b.priority || a.item.description.localeCompare(b.item.description));

      let invoiceDeltaCents = 0;

      for (const { item } of items) {
        if (remainingCents <= 0) break;
        const itemDueCents = toCents(item.amount) - toCents(item.amountPaid);
        if (itemDueCents <= 0) continue;

        const takeCents = Math.min(remainingCents, itemDueCents);
        const takeAmount = fromCents(takeCents);

        this.repo.insertAllocation({
          id: generateUuid(),
          schoolId: input.schoolId,
          paymentId: input.paymentId,
          invoiceId: inv.id,
          invoiceItemId: item.id,
          amountAllocated: takeAmount,
          createdAt: now,
        });
        this.repo.updateInvoiceItemPaid(
          input.schoolId,
          item.id,
          addMoney(item.amountPaid, takeAmount)
        );
        remainingCents -= takeCents;
        allocatedCents += takeCents;
        invoiceDeltaCents += takeCents;
        allocationsCount += 1;
      }

      if (invoiceDeltaCents > 0) {
        this.repo.updateInvoice(input.schoolId, inv.id, {
          amountPaid: fromCents(toCents(inv.amountPaid) + invoiceDeltaCents),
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
        sourcePaymentId: input.paymentId,
      });
    }

    return {
      paymentId: input.paymentId,
      allocatedTotal: fromCents(allocatedCents),
      surplusCredited,
      allocationsCount,
    };
  }

  /**
   * Manual Cash, Cheque, or Bank Deposit Slip recording.
   */
  public recordManualPayment(
    ctx: AuthzContext,
    input: {
      studentId: string;
      channelId?: string;
      paymentMethod: 'bank_slip' | 'cheque' | 'cash';
      amount: number;
      providerTxRef?: string;
      payerName?: string;
      payerPhone?: string;
      paidAt?: string;
    }
  ): { payment: FeePaymentRecord; allocation: AllocationOutcome } {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    const student = this.repo.getDb().tables.students.find(
      (s) =>
        s.id === input.studentId &&
        s.schoolId === actor.schoolId &&
        s.organizationId === actor.organizationId &&
        s.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found in this school.');
    assertCampusScope(actor, student.campusId);

    const channel = this.channels.resolveChannelForManualPayment(
      actor.schoolId,
      student.campusId,
      input.paymentMethod,
      input.channelId
    );
    const normalizedPhone = input.payerPhone ? normalizeKenyanPhone(input.payerPhone) : null;
    const paidAt = input.paidAt ?? new Date().toISOString();

    return this.repo.transaction(() => {
      const receiptNumber = this.repo.nextReceiptNumber(actor.schoolId);
      const pinnedSig = this.resolveActiveSignature?.(actor.schoolId, actor.userId) ?? null;
      const payment = this.repo.insertPayment({
        id: generateUuid(),
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: student.campusId,
        studentId: student.id,
        channelId: channel.id,
        paymentMethod: input.paymentMethod,
        providerTxRef: input.providerTxRef ?? null,
        checkoutRequestId: null,
        accountRefEntered: student.admissionNumber,
        receiptNumber,
        amount: fromCents(toCents(input.amount)),
        payerName: input.payerName ?? null,
        payerPhone: normalizedPhone,
        status: 'reconciled',
        paidAt,
        recordedBy: actor.userId,
        reversalReason: null,
        reversedAt: null,
        reversedBy: null,
        signatureId: pinnedSig?.id ?? null,
        signatureSha256Hex: pinnedSig?.sha256Hex ?? null,
        createdAt: new Date().toISOString(),
      });

      const allocation = this.allocatePaymentToStudentInvoices({
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        paymentId: payment.id,
        studentId: student.id,
        amount: payment.amount,
      });

      this.repo.appendAuditLog({
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: student.campusId,
        actorUserId: actor.userId,
        actorRole: actor.roleKey,
        action: 'manual_payment_recorded',
        entityType: 'fee_payment',
        entityId: payment.id,
        metadataJson: {
          receiptNumber,
          studentId: student.id,
          paymentMethod: input.paymentMethod,
          amount: payment.amount,
          allocatedTotal: allocation.allocatedTotal,
          surplusCredited: allocation.surplusCredited,
        },
      });

      if (this.postLedgerJournal && toCents(payment.amount) > 0) {
        const payCents = toCents(payment.amount);
        this.postLedgerJournal({
          organizationId: actor.organizationId,
          schoolId: actor.schoolId,
          campusId: student.campusId,
          entryDate: paidAt.slice(0, 10),
          sourceType: 'FEE_PAYMENT',
          sourceId: payment.id,
          idempotencyKey: `finance:payment:${payment.id}`,
          reference: receiptNumber,
          description: `Student fee payment ${receiptNumber} (${input.paymentMethod})`,
          actorUserId: actor.userId,
          lines: [
            { accountCode: '1110', debitCents: payCents, creditCents: 0, description: `Receipt ${receiptNumber}` },
            { accountCode: '1210', debitCents: 0, creditCents: payCents, description: `Receivable settled (${receiptNumber})` },
          ],
        });
      }

      return { payment, allocation };
    });
  }

  /**
   * Idempotent webhook/callback ingestion engine (ready for Daraja STK/C2B once M-Pesa is enabled).
   * Always logs the raw payload first, deduplicates on (schoolId, channelId, providerTxRef),
   * and parks unmatched references into `unallocated` suspense instead of losing money.
   */
  public ingestIncomingCallback(input: {
    provider: 'mpesa_stk' | 'mpesa_c2b';
    schoolId: string;
    channelId: string;
    providerTxRef: string;
    amount: number;
    accountRefEntered: string;
    payerName?: string | null;
    payerPhone?: string | null;
    checkoutRequestId?: string | null;
    paidAt?: string;
    rawPayload: Record<string, unknown>;
  }): { status: 'duplicate' | 'reconciled' | 'unallocated'; payment: FeePaymentRecord; resultCode: 0 } {
    const log = this.repo.insertWebhookLog({
      id: generateUuid(),
      schoolId: input.schoolId,
      provider: input.provider,
      providerTxRef: input.providerTxRef,
      rawPayload: input.rawPayload,
      processingStatus: 'received',
      errorMessage: null,
      receivedAt: new Date().toISOString(),
    });

    // Strict idempotency guard: ignore duplicate MpesaReceiptNumber across STK & C2B
    const existing = this.repo.findPaymentByTxRef(
      input.schoolId,
      input.channelId,
      input.providerTxRef
    );
    if (existing) {
      this.repo.updateWebhookLog(log.id, { processingStatus: 'duplicate' });
      return { status: 'duplicate', payment: existing, resultCode: 0 };
    }

    const school = this.repo.getDb().tables.schools.find((s) => s.id === input.schoolId);
    if (!school) {
      this.repo.updateWebhookLog(log.id, {
        processingStatus: 'failed',
        errorMessage: 'School not found.',
      });
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
    }

    const normalizedRef = normalizeAdmissionRef(input.accountRefEntered);
    const matchedStudent = this.repo.findStudentByNormalizedAdmissionNumber(
      input.schoolId,
      normalizedRef
    );
    const pendingStk = input.checkoutRequestId
      ? this.repo.findPaymentByCheckoutRequestId(input.checkoutRequestId)
      : null;
    const isRatiba =
      matchedStudent !== null &&
      this.repo.hasActiveStandingOrder(input.schoolId, matchedStudent.id);
    const method: FinancePaymentMethod = isRatiba ? 'mpesa_ratiba' : input.provider;
    const phone = input.payerPhone ? normalizeKenyanPhone(input.payerPhone) : null;
    const paidAt = input.paidAt ?? new Date().toISOString();

    return this.repo.transaction(() => {
      if (matchedStudent) {
        const receiptNumber = this.repo.nextReceiptNumber(input.schoolId);
        const payment = pendingStk
          ? this.repo.updatePayment(input.schoolId, pendingStk.id, {
              studentId: matchedStudent.id,
              campusId: matchedStudent.campusId,
              paymentMethod: method,
              providerTxRef: input.providerTxRef,
              accountRefEntered: input.accountRefEntered,
              receiptNumber,
              payerName: input.payerName ?? null,
              payerPhone: phone,
              status: 'reconciled',
              paidAt,
            })!
          : this.repo.insertPayment({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: input.schoolId,
              campusId: matchedStudent.campusId,
              studentId: matchedStudent.id,
              channelId: input.channelId,
              paymentMethod: method,
              providerTxRef: input.providerTxRef,
              checkoutRequestId: input.checkoutRequestId ?? null,
              accountRefEntered: input.accountRefEntered,
              receiptNumber,
              amount: fromCents(toCents(input.amount)),
              payerName: input.payerName ?? null,
              payerPhone: phone,
              status: 'reconciled',
              paidAt,
              recordedBy: null,
              reversalReason: null,
              reversedAt: null,
              reversedBy: null,
              createdAt: new Date().toISOString(),
            });

        this.allocatePaymentToStudentInvoices({
          organizationId: school.organizationId,
          schoolId: input.schoolId,
          paymentId: payment.id,
          studentId: matchedStudent.id,
          amount: payment.amount,
        });
        this.repo.updateWebhookLog(log.id, { processingStatus: 'processed' });
        this.repo.appendAuditLog({
          organizationId: school.organizationId,
          schoolId: input.schoolId,
          campusId: matchedStudent.campusId,
          actorUserId: matchedStudent.id,
          actorRole: 'webhook',
          action: 'webhook_payment_reconciled',
          entityType: 'fee_payment',
          entityId: payment.id,
          metadataJson: { providerTxRef: input.providerTxRef, method, amount: payment.amount },
        });
        if (this.postLedgerJournal && toCents(payment.amount) > 0) {
          const payCents = toCents(payment.amount);
          this.postLedgerJournal({
            organizationId: school.organizationId,
            schoolId: input.schoolId,
            campusId: matchedStudent.campusId,
            entryDate: paidAt.slice(0, 10),
            sourceType: 'FEE_PAYMENT',
            sourceId: payment.id,
            idempotencyKey: `finance:webhook:${payment.id}`,
            reference: receiptNumber,
            description: `Incoming ${method} payment ${receiptNumber}`,
            actorUserId: matchedStudent.id,
            lines: [
              { accountCode: '1110', debitCents: payCents, creditCents: 0, description: `Receipt ${receiptNumber}` },
              { accountCode: '1210', debitCents: 0, creditCents: payCents, description: `Receivable settled (${receiptNumber})` },
            ],
          });
        }
        return { status: 'reconciled' as const, payment, resultCode: 0 as const };
      }

      // Unmatched reference -> park safely in suspense (`unallocated`)
      const channel = this.repo.findChannelById(input.schoolId, input.channelId);
      const payment = this.repo.insertPayment({
        id: generateUuid(),
        organizationId: school.organizationId,
        schoolId: input.schoolId,
        campusId: channel?.campusId ?? null,
        studentId: null,
        channelId: input.channelId,
        paymentMethod: input.provider,
        providerTxRef: input.providerTxRef,
        checkoutRequestId: input.checkoutRequestId ?? null,
        accountRefEntered: input.accountRefEntered,
        receiptNumber: null,
        amount: fromCents(toCents(input.amount)),
        payerName: input.payerName ?? null,
        payerPhone: phone,
        status: 'unallocated',
        paidAt,
        recordedBy: null,
        reversalReason: null,
        reversedAt: null,
        reversedBy: null,
        createdAt: new Date().toISOString(),
      });
      this.repo.updateWebhookLog(log.id, { processingStatus: 'unallocated' });
      this.repo.appendAuditLog({
        organizationId: school.organizationId,
        schoolId: input.schoolId,
        campusId: payment.campusId,
        actorUserId: 'system',
        actorRole: 'webhook',
        action: 'webhook_payment_unallocated',
        entityType: 'fee_payment',
        entityId: payment.id,
        metadataJson: {
          providerTxRef: input.providerTxRef,
          accountRefEntered: input.accountRefEntered,
          amount: payment.amount,
        },
      });
      if (this.postLedgerJournal && toCents(payment.amount) > 0) {
        const payCents = toCents(payment.amount);
        this.postLedgerJournal({
          organizationId: school.organizationId,
          schoolId: input.schoolId,
          campusId: payment.campusId,
          entryDate: paidAt.slice(0, 10),
          sourceType: 'FEE_PAYMENT',
          sourceId: payment.id,
          idempotencyKey: `finance:webhook-suspense:${payment.id}`,
          reference: input.providerTxRef,
          description: `Unallocated ${input.provider} payment parked in suspense`,
          actorUserId: 'system',
          lines: [
            { accountCode: '1110', debitCents: payCents, creditCents: 0, description: `Ref ${input.providerTxRef}` },
            { accountCode: '2160', debitCents: 0, creditCents: payCents, description: 'Unallocated fee suspense' },
          ],
        });
      }
      return { status: 'unallocated' as const, payment, resultCode: 0 as const };
    });
  }

  public listUnallocatedPayments(ctx: AuthzContext, campusId?: string): FeePaymentRecord[] {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor']);
    if (campusId) assertCampusScope(actor, campusId);
    return this.repo.store.feePayments
      .filter((p) => {
        if (p.schoolId !== actor.schoolId || p.status !== 'unallocated') return false;
        if (!canSeeCampus(actor, p.campusId)) return false;
        if (campusId && p.campusId !== campusId) return false;
        return true;
      })
      .sort((a, b) => b.paidAt.localeCompare(a.paidAt));
  }

  public allocateSuspensePayment(
    ctx: AuthzContext,
    paymentId: string,
    input: { studentId: string; campusId?: string }
  ): { payment: FeePaymentRecord; allocation: AllocationOutcome } {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin']);
    const payment = this.repo.findPaymentById(actor.schoolId, paymentId);
    if (!payment) throw new ApiError(404, 'PAYMENT_NOT_FOUND', 'Payment not found.');
    if (payment.status !== 'unallocated') {
      throw new ApiError(400, 'PAYMENT_NOT_UNALLOCATED', 'Only unallocated suspense payments can be matched.');
    }
    const student = this.repo.getDb().tables.students.find(
      (s) =>
        s.id === input.studentId &&
        s.schoolId === actor.schoolId &&
        s.organizationId === actor.organizationId &&
        s.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Target student not found.');
    const targetCampusId = input.campusId ?? student.campusId;
    assertCampusScope(actor, targetCampusId);

    return this.repo.transaction(() => {
      const receiptNumber = this.repo.nextReceiptNumber(actor.schoolId);
      const pinnedSig =
        payment.signatureId
          ? { id: payment.signatureId, sha256Hex: payment.signatureSha256Hex ?? null }
          : (this.resolveActiveSignature?.(actor.schoolId, actor.userId) ?? null);
      const updated = this.repo.updatePayment(actor.schoolId, paymentId, {
        studentId: student.id,
        campusId: targetCampusId,
        receiptNumber,
        status: 'reconciled',
        signatureId: pinnedSig?.id ?? null,
        signatureSha256Hex: pinnedSig?.sha256Hex ?? null,
      })!;
      const allocation = this.allocatePaymentToStudentInvoices({
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        paymentId,
        studentId: student.id,
        amount: updated.amount,
      });
      this.repo.appendAuditLog({
        organizationId: actor.organizationId,
        schoolId: actor.schoolId,
        campusId: targetCampusId,
        actorUserId: actor.userId,
        actorRole: actor.roleKey,
        action: 'suspense_payment_allocated',
        entityType: 'fee_payment',
        entityId: paymentId,
        metadataJson: {
          studentId: student.id,
          receiptNumber,
          amount: updated.amount,
          allocatedTotal: allocation.allocatedTotal,
        },
      });
      if (this.postLedgerJournal && toCents(updated.amount) > 0) {
        const amtCents = toCents(updated.amount);
        this.postLedgerJournal({
          organizationId: actor.organizationId,
          schoolId: actor.schoolId,
          campusId: targetCampusId,
          entryDate: new Date().toISOString().slice(0, 10),
          sourceType: 'FEE_PAYMENT',
          sourceId: updated.id,
          idempotencyKey: `finance:suspense-match:${updated.id}`,
          reference: receiptNumber,
          description: `Suspense fee payment matched (${receiptNumber})`,
          actorUserId: actor.userId,
          lines: [
            { accountCode: '2160', debitCents: amtCents, creditCents: 0, description: 'Clear unallocated fee suspense' },
            { accountCode: '1210', debitCents: 0, creditCents: amtCents, description: `Receivable settled (${receiptNumber})` },
          ],
        });
      }
      return { payment: updated, allocation };
    });
  }

  public listPayments(
    ctx: AuthzContext,
    query: {
      campusId?: string;
      studentId?: string;
      channelId?: string;
      method?: FinancePaymentMethod;
      status?: FinancePaymentStatus;
      fromDate?: string;
      toDate?: string;
      limit: number;
      offset: number;
    }
  ) {
    const actor = resolveFinanceActor(ctx, ['school_admin', 'bursar', 'campus_admin', 'auditor']);
    if (query.campusId) assertCampusScope(actor, query.campusId);

    const studentsMap = this.repo.getStudentNameMap(actor.schoolId);
    const filtered = this.repo.store.feePayments
      .filter((p) => {
        if (p.schoolId !== actor.schoolId) return false;
        if (!canSeeCampus(actor, p.campusId)) return false;
        if (query.campusId && p.campusId !== query.campusId) return false;
        if (query.studentId && p.studentId !== query.studentId) return false;
        if (query.channelId && p.channelId !== query.channelId) return false;
        if (query.method && p.paymentMethod !== query.method) return false;
        if (query.status && p.status !== query.status) return false;
        if (query.fromDate && p.paidAt.slice(0, 10) < query.fromDate) return false;
        if (query.toDate && p.paidAt.slice(0, 10) > query.toDate) return false;
        return true;
      })
      .sort((a, b) => b.paidAt.localeCompare(a.paidAt));

    const total = filtered.length;
    const items = filtered.slice(query.offset, query.offset + query.limit).map((p) => {
      const stu = p.studentId ? studentsMap.get(p.studentId) : undefined;
      return {
        ...p,
        studentName: stu?.fullName ?? null,
        admissionNumber: stu?.admissionNumber ?? null,
      };
    });
    return { items, total, limit: query.limit, offset: query.offset };
  }

  // ---- Deferred M-Pesa STK Push & Ratiba Standing Orders ----
  public async initiateParentStkPush(
    ctx: AuthzContext,
    studentId: string,
    input: { amount: number; phone: string; channelId?: string }
  ) {
    const actor = resolveParentFinanceActor(ctx, this.repo.getDb());
    assertParentGuardianLink(this.repo.getDb(), actor, studentId);
    const student = this.repo.getDb().tables.students.find(
      (s) => s.id === studentId && s.schoolId === actor.schoolId && s.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    const channel = this.channels.resolveMpesaChannel(
      actor.schoolId,
      student.campusId,
      input.channelId
    );
    // Cleanly throws 503 MPESA_NOT_ENABLED while M-Pesa integration is deferred
    return this.channels.mpesaAdapter.initiateStkPush({
      channel,
      phone: input.phone,
      amount: input.amount,
      accountReference: student.admissionNumber,
      callbackUrl: '/api/v1/webhooks/mpesa/stk-callback',
    });
  }

  public async createParentStandingOrder(
    ctx: AuthzContext,
    studentId: string,
    input: {
      name: string;
      phone: string;
      amount: number;
      frequency: StandingOrderFrequency;
      startDate: string;
      endDate: string;
      channelId?: string;
      accountReference?: string;
    }
  ): Promise<MpesaStandingOrderRecord> {
    const actor = resolveParentFinanceActor(ctx, this.repo.getDb());
    assertParentGuardianLink(this.repo.getDb(), actor, studentId);
    const student = this.repo.getDb().tables.students.find(
      (s) => s.id === studentId && s.schoolId === actor.schoolId && s.deletedAt === null
    );
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');

    const channel = this.channels.resolveMpesaChannel(
      actor.schoolId,
      student.campusId,
      input.channelId
    );
    const accountReference = input.accountReference?.trim() || student.admissionNumber;
    const providerRes = await this.channels.mpesaAdapter.registerStandingOrder({
      channel,
      phone: input.phone,
      amount: input.amount,
      name: input.name,
      startDate: input.startDate,
      endDate: input.endDate,
      frequency: input.frequency,
      accountReference,
    });

    const now = new Date().toISOString();
    const record = this.repo.insertStandingOrder({
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      studentId: student.id,
      parentUserId: actor.userId,
      channelId: channel.id,
      standingOrderName: input.name,
      phone: input.phone,
      amount: fromCents(toCents(input.amount)),
      frequency: input.frequency,
      startDate: input.startDate,
      endDate: input.endDate,
      accountReference,
      providerStandingOrderId: providerRes.providerStandingOrderId,
      status: providerRes.status,
      createdAt: now,
      updatedAt: now,
    });

    this.repo.appendAuditLog({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: student.campusId,
      actorUserId: actor.userId,
      actorRole: actor.roleKey,
      action: 'standing_order_requested',
      entityType: 'mpesa_standing_order',
      entityId: record.id,
      metadataJson: {
        studentId: student.id,
        frequency: record.frequency,
        amount: record.amount,
        mpesaDeferred: !this.channels.mpesaAdapter.isLiveEnabled,
      },
    });
    return record;
  }

  public listParentStandingOrders(ctx: AuthzContext, studentId: string): MpesaStandingOrderRecord[] {
    const actor = resolveParentFinanceActor(ctx, this.repo.getDb());
    assertParentGuardianLink(this.repo.getDb(), actor, studentId);
    return this.repo.store.mpesaStandingOrders
      .filter((so) => so.schoolId === actor.schoolId && so.studentId === studentId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}
