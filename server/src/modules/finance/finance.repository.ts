import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import {
  createEmptyFinanceState,
  type FeeAdjustmentRecord,
  type FeePaymentRecord,
  type FeeStructureItemRecord,
  type FeeStructureRecord,
  type FeeVoteheadRecord,
  type FinanceAuditAction,
  type FinanceAuditLogRecord,
  type FinanceCreditBalanceRecord,
  type FinanceReminderLogRecord,
  type FinanceStoreState,
  type MpesaStandingOrderRecord,
  type PaymentAllocationRecord,
  type PaymentWebhookLogRecord,
  type SchoolFinanceSettingsRecord,
  type SchoolPaymentChannelRecord,
  type StudentInvoiceItemRecord,
  type StudentInvoiceRecord,
  type StudentOptionalVoteheadRecord,
  addMoney,
  fromCents,
  toCents,
} from './finance.types.ts';

/**
 * Tenant-scoped Finance repository over DarasaDatabase.
 * Uses strict school_id/organization_id filtering and atomic sequence generators.
 * Append-only audit logs expose NO update or delete methods.
 */
export class FinanceRepository {
  constructor(private readonly db: DarasaDatabase) {}

  public get store(): FinanceStoreState {
    const tables = this.db.tables as { finance?: FinanceStoreState };
    if (!tables.finance) {
      tables.finance = createEmptyFinanceState();
    }
    return tables.finance;
  }

  public persist(): void {
    // Trigger DarasaDatabase flush inside/outside transactions using the public helper
    this.db.flushFinanceState();
  }

  public transaction<T>(fn: () => T): T {
    return this.db.transaction(fn);
  }

  // ---- School Finance Settings ----
  public getSettings(schoolId: string, organizationId: string): SchoolFinanceSettingsRecord {
    const existing = this.store.schoolFinanceSettings.find(
      (s) => s.schoolId === schoolId && s.organizationId === organizationId
    );
    if (existing) return existing;
    return {
      schoolId,
      organizationId,
      allowStudentView: false,
      minReminderThreshold: 500,
      waiverApprovalThreshold: 0,
      quietHoursStart: '20:00',
      quietHoursEnd: '06:30',
      currency: 'KES',
      requireFeeClearanceForReportCard: false,
      feeClearanceThreshold: 0,
      updatedAt: new Date().toISOString(),
    };
  }

  public upsertSettings(row: SchoolFinanceSettingsRecord): SchoolFinanceSettingsRecord {
    const idx = this.store.schoolFinanceSettings.findIndex(
      (s) => s.schoolId === row.schoolId && s.organizationId === row.organizationId
    );
    if (idx === -1) this.store.schoolFinanceSettings.push(row);
    else this.store.schoolFinanceSettings[idx] = row;
    this.persist();
    return row;
  }

  // ---- Voteheads ----
  public findVoteheadByCode(schoolId: string, code: string): FeeVoteheadRecord | null {
    const norm = code.trim().toUpperCase();
    return (
      this.store.voteheads.find(
        (v) => v.schoolId === schoolId && v.code.toUpperCase() === norm
      ) ?? null
    );
  }

  public findVoteheadById(schoolId: string, id: string): FeeVoteheadRecord | null {
    return this.store.voteheads.find((v) => v.schoolId === schoolId && v.id === id) ?? null;
  }

  public listVoteheads(schoolId: string, includeInactive = false): FeeVoteheadRecord[] {
    return this.store.voteheads
      .filter((v) => v.schoolId === schoolId && (includeInactive || v.isActive))
      .sort((a, b) => a.allocationPriority - b.allocationPriority || a.name.localeCompare(b.name));
  }

  public insertVotehead(row: FeeVoteheadRecord): FeeVoteheadRecord {
    if (this.findVoteheadByCode(row.schoolId, row.code)) {
      throw new ApiError(409, 'VOTEHEAD_CODE_EXISTS', `Votehead code "${row.code}" already exists in this school.`);
    }
    this.store.voteheads.push(row);
    this.persist();
    return row;
  }

  public updateVotehead(
    schoolId: string,
    id: string,
    patch: Partial<Pick<FeeVoteheadRecord, 'name' | 'code' | 'allocationPriority' | 'isActive'>>
  ): FeeVoteheadRecord | null {
    const idx = this.store.voteheads.findIndex((v) => v.schoolId === schoolId && v.id === id);
    if (idx === -1) return null;
    if (patch.code) {
      const conflict = this.store.voteheads.find(
        (v) =>
          v.schoolId === schoolId &&
          v.id !== id &&
          v.code.toUpperCase() === patch.code!.trim().toUpperCase()
      );
      if (conflict) {
        throw new ApiError(409, 'VOTEHEAD_CODE_EXISTS', `Votehead code "${patch.code}" already exists in this school.`);
      }
    }
    this.store.voteheads[idx] = {
      ...this.store.voteheads[idx],
      ...patch,
      ...(patch.code ? { code: patch.code.trim().toUpperCase() } : {}),
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.store.voteheads[idx];
  }

  // ---- Fee Structures ----
  public findActiveFeeStructureByScope(
    schoolId: string,
    campusId: string,
    academicTermId: string,
    gradeLevelId: string,
    boardingType: 'day' | 'boarding'
  ): FeeStructureRecord | null {
    return (
      this.store.feeStructures.find(
        (fs) =>
          fs.schoolId === schoolId &&
          fs.campusId === campusId &&
          fs.academicTermId === academicTermId &&
          fs.gradeLevelId === gradeLevelId &&
          fs.boardingType === boardingType &&
          fs.status !== 'archived'
      ) ?? null
    );
  }

  public insertFeeStructure(
    header: FeeStructureRecord,
    items: FeeStructureItemRecord[]
  ): FeeStructureRecord {
    const duplicate = this.findActiveFeeStructureByScope(
      header.schoolId,
      header.campusId,
      header.academicTermId,
      header.gradeLevelId,
      header.boardingType
    );
    if (duplicate && header.status !== 'archived') {
      throw new ApiError(
        409,
        'FEE_STRUCTURE_EXISTS',
        'A fee structure already exists for this campus, term, grade level, and boarding type.'
      );
    }
    this.store.feeStructures.push(header);
    this.store.feeStructureItems.push(...items);
    this.persist();
    return header;
  }

  public replaceFeeStructureItems(
    schoolId: string,
    feeStructureId: string,
    items: FeeStructureItemRecord[]
  ): void {
    this.store.feeStructureItems = this.store.feeStructureItems.filter(
      (i) => !(i.schoolId === schoolId && i.feeStructureId === feeStructureId)
    );
    this.store.feeStructureItems.push(...items);
    this.persist();
  }

  public deleteFeeStructureDraft(schoolId: string, feeStructureId: string): boolean {
    const existing = this.findFeeStructureById(schoolId, feeStructureId);
    if (!existing) return false;
    if (existing.status === 'published') {
      throw new ApiError(
        409,
        'FEE_STRUCTURE_PUBLISHED_LOCKED',
        'Published fee structure cannot be modified or deleted.'
      );
    }
    this.store.feeStructureItems = this.store.feeStructureItems.filter(
      (i) => !(i.schoolId === schoolId && i.feeStructureId === feeStructureId)
    );
    this.store.feeStructures = this.store.feeStructures.filter(
      (fs) => !(fs.schoolId === schoolId && fs.id === feeStructureId)
    );
    this.persist();
    return true;
  }

  public findFeeStructureById(schoolId: string, id: string): FeeStructureRecord | null {
    return this.store.feeStructures.find((fs) => fs.schoolId === schoolId && fs.id === id) ?? null;
  }

  public listFeeStructureItems(schoolId: string, feeStructureId: string): FeeStructureItemRecord[] {
    return this.store.feeStructureItems.filter(
      (i) => i.schoolId === schoolId && i.feeStructureId === feeStructureId
    );
  }

  public listFeeStructures(
    schoolId: string,
    filters: { campusId?: string; academicTermId?: string; gradeLevelId?: string; status?: string }
  ): FeeStructureRecord[] {
    return this.store.feeStructures.filter((fs) => {
      if (fs.schoolId !== schoolId) return false;
      if (filters.campusId && fs.campusId !== filters.campusId) return false;
      if (filters.academicTermId && fs.academicTermId !== filters.academicTermId) return false;
      if (filters.gradeLevelId && fs.gradeLevelId !== filters.gradeLevelId) return false;
      if (filters.status && fs.status !== filters.status) return false;
      return true;
    });
  }

  public updateFeeStructure(
    schoolId: string,
    id: string,
    patch: Partial<FeeStructureRecord>
  ): FeeStructureRecord | null {
    const idx = this.store.feeStructures.findIndex((fs) => fs.schoolId === schoolId && fs.id === id);
    if (idx === -1) return null;
    this.store.feeStructures[idx] = {
      ...this.store.feeStructures[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.store.feeStructures[idx];
  }

  public hasPriorInvoiceWithVotehead(
    schoolId: string,
    studentId: string,
    voteheadId: string
  ): boolean {
    const nonVoidedInvoiceIds = new Set(
      this.store.studentInvoices
        .filter(
          (inv) =>
            inv.schoolId === schoolId &&
            inv.studentId === studentId &&
            inv.status !== 'voided'
        )
        .map((inv) => inv.id)
    );
    if (nonVoidedInvoiceIds.size === 0) return false;
    return this.store.studentInvoiceItems.some(
      (it) =>
        it.schoolId === schoolId &&
        it.voteheadId === voteheadId &&
        nonVoidedInvoiceIds.has(it.invoiceId)
    );
  }

  // ---- Optional Votehead Opt-Ins ----
  public upsertOptionalVotehead(row: StudentOptionalVoteheadRecord): StudentOptionalVoteheadRecord {
    const idx = this.store.studentOptionalVoteheads.findIndex(
      (s) =>
        s.schoolId === row.schoolId &&
        s.studentId === row.studentId &&
        s.academicTermId === row.academicTermId &&
        s.voteheadId === row.voteheadId
    );
    if (idx === -1) this.store.studentOptionalVoteheads.push(row);
    else this.store.studentOptionalVoteheads[idx] = row;
    this.persist();
    return row;
  }

  public getOptedInVoteheadIds(
    schoolId: string,
    studentId: string,
    academicTermId: string
  ): Set<string> {
    return new Set(
      this.store.studentOptionalVoteheads
        .filter(
          (s) =>
            s.schoolId === schoolId &&
            s.studentId === studentId &&
            s.academicTermId === academicTermId &&
            s.isActive
        )
        .map((s) => s.voteheadId)
    );
  }

  // ---- Atomic Sequences ----
  public nextInvoiceNumber(schoolId: string, academicTermId: string, year: number, termNum: number): string {
    const key = `${schoolId}:${academicTermId}`;
    const seq = (this.store.invoiceSequences[key] ?? 0) + 1;
    this.store.invoiceSequences[key] = seq;
    this.persist();
    return `INV-${year}-T${termNum}-${String(seq).padStart(5, '0')}`;
  }

  public nextReceiptNumber(schoolId: string, year = new Date().getFullYear()): string {
    const key = `${schoolId}:${year}`;
    const seq = (this.store.receiptSequences[key] ?? 0) + 1;
    this.store.receiptSequences[key] = seq;
    this.persist();
    return `RCP-${year}-${String(seq).padStart(6, '0')}`;
  }

  // ---- Invoices ----
  public findNonVoidedInvoiceForStructure(
    schoolId: string,
    academicTermId: string,
    studentId: string,
    feeStructureId: string
  ): StudentInvoiceRecord | null {
    return (
      this.store.studentInvoices.find(
        (i) =>
          i.schoolId === schoolId &&
          i.academicTermId === academicTermId &&
          i.studentId === studentId &&
          i.feeStructureId === feeStructureId &&
          i.status !== 'voided'
      ) ?? null
    );
  }

  public insertInvoice(
    invoice: StudentInvoiceRecord,
    items: StudentInvoiceItemRecord[]
  ): StudentInvoiceRecord {
    if (
      invoice.feeStructureId &&
      this.findNonVoidedInvoiceForStructure(
        invoice.schoolId,
        invoice.academicTermId,
        invoice.studentId,
        invoice.feeStructureId
      )
    ) {
      throw new ApiError(
        409,
        'DUPLICATE_TERM_INVOICE',
        'A non-voided invoice already exists for this student, term, and fee structure.'
      );
    }
    this.store.studentInvoices.push(invoice);
    this.store.studentInvoiceItems.push(...items);
    this.persist();
    return invoice;
  }

  public findInvoiceById(schoolId: string, id: string): StudentInvoiceRecord | null {
    return this.store.studentInvoices.find((i) => i.schoolId === schoolId && i.id === id) ?? null;
  }

  public listInvoiceItems(schoolId: string, invoiceId: string): StudentInvoiceItemRecord[] {
    return this.store.studentInvoiceItems.filter(
      (it) => it.schoolId === schoolId && it.invoiceId === invoiceId
    );
  }

  public listOpenInvoicesForStudent(schoolId: string, studentId: string): StudentInvoiceRecord[] {
    return this.store.studentInvoices
      .filter(
        (i) =>
          i.schoolId === schoolId &&
          i.studentId === studentId &&
          (i.status === 'issued' || i.status === 'partially_paid')
      )
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.issuedAt.localeCompare(b.issuedAt));
  }

  public updateInvoice(
    schoolId: string,
    id: string,
    patch: Partial<StudentInvoiceRecord>
  ): StudentInvoiceRecord | null {
    const idx = this.store.studentInvoices.findIndex((i) => i.schoolId === schoolId && i.id === id);
    if (idx === -1) return null;
    this.store.studentInvoices[idx] = {
      ...this.store.studentInvoices[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.persist();
    return this.store.studentInvoices[idx];
  }

  public updateInvoiceItemPaid(schoolId: string, itemId: string, newAmountPaid: number): void {
    const idx = this.store.studentInvoiceItems.findIndex(
      (it) => it.schoolId === schoolId && it.id === itemId
    );
    if (idx === -1) return;
    this.store.studentInvoiceItems[idx] = {
      ...this.store.studentInvoiceItems[idx],
      amountPaid: fromCents(Math.max(0, toCents(newAmountPaid))),
    };
    this.persist();
  }

  // ---- Student Credit Balances ----
  public getAvailableCreditBalance(schoolId: string, studentId: string): number {
    const cents = this.store.creditBalances
      .filter((c) => c.schoolId === schoolId && c.studentId === studentId && c.availableAmount > 0)
      .reduce((acc, c) => acc + toCents(c.availableAmount), 0);
    return fromCents(cents);
  }

  public addCreditBalance(input: {
    organizationId: string;
    schoolId: string;
    studentId: string;
    amount: number;
    sourcePaymentId?: string | null;
    sourceAdjustmentId?: string | null;
  }): FinanceCreditBalanceRecord {
    const row: FinanceCreditBalanceRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      studentId: input.studentId,
      availableAmount: fromCents(toCents(input.amount)),
      sourcePaymentId: input.sourcePaymentId ?? null,
      sourceAdjustmentId: input.sourceAdjustmentId ?? null,
      updatedAt: new Date().toISOString(),
    };
    this.store.creditBalances.push(row);
    this.persist();
    return row;
  }

  public consumeCreditBalance(schoolId: string, studentId: string, maxAmount: number): number {
    let remainingCents = toCents(maxAmount);
    let consumedCents = 0;
    const now = new Date().toISOString();
    for (const row of this.store.creditBalances) {
      if (remainingCents <= 0) break;
      if (row.schoolId !== schoolId || row.studentId !== studentId) continue;
      const availCents = toCents(row.availableAmount);
      if (availCents <= 0) continue;
      const take = Math.min(availCents, remainingCents);
      row.availableAmount = fromCents(availCents - take);
      row.updatedAt = now;
      remainingCents -= take;
      consumedCents += take;
    }
    if (consumedCents > 0) this.persist();
    return fromCents(consumedCents);
  }

  public voidCreditBalanceByPayment(schoolId: string, paymentId: string): number {
    let removedCents = 0;
    const now = new Date().toISOString();
    for (const row of this.store.creditBalances) {
      if (row.schoolId === schoolId && row.sourcePaymentId === paymentId && row.availableAmount > 0) {
        removedCents += toCents(row.availableAmount);
        row.availableAmount = 0;
        row.updatedAt = now;
      }
    }
    if (removedCents > 0) this.persist();
    return fromCents(removedCents);
  }

  // ---- Payment Channels ----
  public insertChannel(row: SchoolPaymentChannelRecord): SchoolPaymentChannelRecord {
    const dup = this.store.paymentChannels.some(
      (c) =>
        c.schoolId === row.schoolId &&
        c.channelType === row.channelType &&
        c.accountNumber.toUpperCase() === row.accountNumber.toUpperCase()
    );
    if (dup) {
      throw new ApiError(
        409,
        'CHANNEL_EXISTS',
        `Channel "${row.channelType}" with account "${row.accountNumber}" already exists.`
      );
    }
    this.store.paymentChannels.push(row);
    this.persist();
    return row;
  }

  public findChannelById(schoolId: string, id: string): SchoolPaymentChannelRecord | null {
    return this.store.paymentChannels.find((c) => c.schoolId === schoolId && c.id === id) ?? null;
  }

  public listChannels(schoolId: string): SchoolPaymentChannelRecord[] {
    return this.store.paymentChannels.filter((c) => c.schoolId === schoolId);
  }

  // ---- Payments & Allocations ----
  public findPaymentByTxRef(
    schoolId: string,
    channelId: string,
    providerTxRef: string
  ): FeePaymentRecord | null {
    const norm = providerTxRef.trim().toUpperCase();
    return (
      this.store.feePayments.find(
        (p) =>
          p.schoolId === schoolId &&
          p.channelId === channelId &&
          p.providerTxRef &&
          p.providerTxRef.toUpperCase() === norm
      ) ?? null
    );
  }

  public findPaymentByCheckoutRequestId(checkoutRequestId: string): FeePaymentRecord | null {
    return (
      this.store.feePayments.find((p) => p.checkoutRequestId === checkoutRequestId) ?? null
    );
  }

  public findPaymentById(schoolId: string, id: string): FeePaymentRecord | null {
    return this.store.feePayments.find((p) => p.schoolId === schoolId && p.id === id) ?? null;
  }

  public findPaymentByReceiptNumber(receiptNumber: string): FeePaymentRecord | null {
    const norm = receiptNumber.trim().toUpperCase();
    return (
      this.store.feePayments.find(
        (p) => p.receiptNumber && p.receiptNumber.toUpperCase() === norm
      ) ?? null
    );
  }

  public insertPayment(row: FeePaymentRecord): FeePaymentRecord {
    if (row.providerTxRef && this.findPaymentByTxRef(row.schoolId, row.channelId, row.providerTxRef)) {
      throw new ApiError(
        409,
        'DUPLICATE_PAYMENT_REF',
        `Payment reference "${row.providerTxRef}" has already been recorded on this channel.`
      );
    }
    this.store.feePayments.push(row);
    this.persist();
    return row;
  }

  public updatePayment(
    schoolId: string,
    id: string,
    patch: Partial<FeePaymentRecord>
  ): FeePaymentRecord | null {
    const idx = this.store.feePayments.findIndex((p) => p.schoolId === schoolId && p.id === id);
    if (idx === -1) return null;
    this.store.feePayments[idx] = { ...this.store.feePayments[idx], ...patch };
    this.persist();
    return this.store.feePayments[idx];
  }

  public insertAllocation(row: PaymentAllocationRecord): PaymentAllocationRecord {
    this.store.paymentAllocations.push(row);
    this.persist();
    return row;
  }

  public listAllocationsByPayment(schoolId: string, paymentId: string): PaymentAllocationRecord[] {
    return this.store.paymentAllocations.filter(
      (a) => a.schoolId === schoolId && a.paymentId === paymentId
    );
  }

  // ---- Standing Orders (M-Pesa Ratiba) ----
  public insertStandingOrder(row: MpesaStandingOrderRecord): MpesaStandingOrderRecord {
    this.store.mpesaStandingOrders.push(row);
    this.persist();
    return row;
  }

  public hasActiveStandingOrder(schoolId: string, studentId: string): boolean {
    return this.store.mpesaStandingOrders.some(
      (so) => so.schoolId === schoolId && so.studentId === studentId && so.status === 'active'
    );
  }

  // ---- Webhook Logs ----
  public insertWebhookLog(row: PaymentWebhookLogRecord): PaymentWebhookLogRecord {
    this.store.paymentWebhookLogs.push(row);
    this.persist();
    return row;
  }

  public updateWebhookLog(
    id: string,
    patch: Partial<Pick<PaymentWebhookLogRecord, 'processingStatus' | 'errorMessage' | 'schoolId' | 'providerTxRef'>>
  ): void {
    const idx = this.store.paymentWebhookLogs.findIndex((l) => l.id === id);
    if (idx === -1) return;
    this.store.paymentWebhookLogs[idx] = { ...this.store.paymentWebhookLogs[idx], ...patch };
    this.persist();
  }

  // ---- Adjustments ----
  public insertAdjustment(row: FeeAdjustmentRecord): FeeAdjustmentRecord {
    this.store.feeAdjustments.push(row);
    this.persist();
    return row;
  }

  public findAdjustmentById(schoolId: string, id: string): FeeAdjustmentRecord | null {
    return this.store.feeAdjustments.find((a) => a.schoolId === schoolId && a.id === id) ?? null;
  }

  public updateAdjustment(
    schoolId: string,
    id: string,
    patch: Partial<FeeAdjustmentRecord>
  ): FeeAdjustmentRecord | null {
    const idx = this.store.feeAdjustments.findIndex((a) => a.schoolId === schoolId && a.id === id);
    if (idx === -1) return null;
    this.store.feeAdjustments[idx] = { ...this.store.feeAdjustments[idx], ...patch };
    this.persist();
    return this.store.feeAdjustments[idx];
  }

  // ---- Immutable Append-Only Finance Audit Logs ----
  public appendAuditLog(input: {
    organizationId: string;
    schoolId: string;
    campusId?: string | null;
    actorUserId: string;
    actorRole: string;
    action: FinanceAuditAction;
    entityType: string;
    entityId: string;
    metadataJson?: Record<string, unknown>;
  }): FinanceAuditLogRecord {
    const frozen = Object.freeze({
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.campusId ?? null,
      actorUserId: input.actorUserId,
      actorRole: input.actorRole,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      metadataJson: input.metadataJson ?? {},
      createdAt: new Date().toISOString(),
    }) as FinanceAuditLogRecord;
    this.store.financeAuditLogs.push(frozen);
    this.persist();
    return frozen;
  }

  public insertReminderLog(row: FinanceReminderLogRecord): FinanceReminderLogRecord {
    this.store.reminderLogs.push(row);
    this.persist();
    return row;
  }

  public sumStudentApprovedAdjustments(schoolId: string, studentId: string): number {
    const cents = this.store.feeAdjustments
      .filter((a) => a.schoolId === schoolId && a.studentId === studentId && a.status === 'approved')
      .reduce((acc, a) => {
        // Positive adjustments reduce balance; carry_forward increases debit
        return a.type === 'carry_forward' ? acc - toCents(a.amount) : acc + toCents(a.amount);
      }, 0);
    return fromCents(cents);
  }

  public recomputeStudentInvoiceStatus(
    schoolId: string,
    invoiceId: string
  ): StudentInvoiceRecord | null {
    const inv = this.findInvoiceById(schoolId, invoiceId);
    if (!inv || inv.status === 'voided' || inv.status === 'draft') return inv;
    const totalCents = toCents(inv.totalAmount);
    const paidCents = toCents(inv.amountPaid);
    const clampedPaid = Math.max(0, Math.min(totalCents, paidCents));
    const status =
      clampedPaid >= totalCents
        ? 'paid'
        : clampedPaid > 0
          ? 'partially_paid'
          : 'issued';
    return this.updateInvoice(schoolId, invoiceId, {
      amountPaid: fromCents(clampedPaid),
      status,
    });
  }

  public getSchoolCurrency(schoolId: string, organizationId: string): string {
    return this.getSettings(schoolId, organizationId).currency || 'KES';
  }

  public getStudentNameMap(schoolId: string): Map<string, { fullName: string; admissionNumber: string; campusId: string; gradeLevel: string }> {
    const map = new Map<string, { fullName: string; admissionNumber: string; campusId: string; gradeLevel: string }>();
    for (const s of this.db.tables.students) {
      if (s.schoolId !== schoolId || s.deletedAt !== null) continue;
      map.set(s.id, {
        fullName: [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' '),
        admissionNumber: s.admissionNumber,
        campusId: s.campusId,
        gradeLevel: s.gradeLevel,
      });
    }
    return map;
  }

  public findStudentByNormalizedAdmissionNumber(schoolId: string, normalizedRef: string) {
    return (
      this.db.tables.students.find((s) => {
        if (s.schoolId !== schoolId || s.deletedAt !== null) return false;
        const clean = s.admissionNumber.replace(/[\s\-_/]+/g, '').toUpperCase();
        return clean === normalizedRef;
      }) ?? null
    );
  }

  public getDb(): DarasaDatabase {
    return this.db;
  }

  public addAmountToItem(schoolId: string, itemId: string, delta: number): number {
    const it = this.store.studentInvoiceItems.find(
      (i) => i.schoolId === schoolId && i.id === itemId
    );
    if (!it) return 0;
    const next = Math.max(0, Math.min(toCents(it.amount), toCents(addMoney(it.amountPaid, delta))));
    this.updateInvoiceItemPaid(schoolId, itemId, fromCents(next));
    return fromCents(next);
  }
}
