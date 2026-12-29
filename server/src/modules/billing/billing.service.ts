import type { DarasaDatabase } from '../../core/db.ts';
import { DbConstraintError } from '../../core/db.ts';
import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../events/domain-event-bus.ts';
import type { AuditService } from '../audit/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';
import type { AcademicsService, PlacementRecord } from '../academics/index.ts';
import type {
  CreditBalanceDisposition,
  CreditNoteLineAdjustment,
  CreditNoteRecord,
  CreditNoteTrigger,
  FeeBehavior,
  FeeLineItem,
  FeeScheduleRecord,
  InvoicePaymentRecord,
  InvoiceRecord,
  InvoiceStatus,
  PaymentMethod,
  StudentBillingSummary,
  StudentCreditBalanceRecord,
} from './billing.types.ts';

export interface BillingActorMeta {
  actorUserId: string | null;
  requestId: string;
  ip: string | null;
  userAgent: string | null;
}

export interface CreateFeeScheduleInput extends BillingActorMeta {
  organizationId: string;
  schoolId: string;
  academicYearId: string;
  termId?: string | null;
  gradeLevelId?: string | null;
  boardingType: 'DAY' | 'BOARDING' | 'ALL';
  name: string;
  lineItems: FeeLineItem[];
  isDefault?: boolean;
}

export interface UpdateFeeScheduleInput extends BillingActorMeta {
  organizationId: string;
  schoolId: string;
  scheduleId: string;
  termId?: string | null;
  gradeLevelId?: string | null;
  boardingType?: 'DAY' | 'BOARDING' | 'ALL';
  name?: string;
  lineItems?: FeeLineItem[];
  isDefault?: boolean;
}

export interface RecordPaymentInput extends BillingActorMeta {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  invoiceId: string;
  amount: number;
  method: PaymentMethod;
  reference?: string | null;
  paidAt?: string;
  notes?: string | null;
}

export interface IssueManualCreditNoteInput extends BillingActorMeta {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  invoiceId: string;
  amount: number;
  triggerEvent: Extract<CreditNoteTrigger, 'BURSARY_ADJUSTMENT' | 'BILLING_CORRECTION'>;
  reason: string;
  voteHeadId?: string;
}

export interface UpdateCreditBalanceInput extends BillingActorMeta {
  organizationId: string;
  schoolId: string;
  balanceId: string;
  disposition: CreditBalanceDisposition;
  notes?: string | null;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function computeInvoiceStatus(originalAmount: number, creditedAmount: number, paidAmount: number): InvoiceStatus {
  const netPayable = Math.max(0, roundMoney(originalAmount - creditedAmount));
  if (paidAmount >= netPayable) return 'PAID';
  if (paidAmount > 0) return 'PARTIALLY_PAID';
  return 'ISSUED';
}

function getWithdrawalCreditRate(elapsedWeeks: number, wasEnrolled: boolean): number {
  if (!wasEnrolled || elapsedWeeks <= 0) return 1.0;
  if (elapsedWeeks <= 2) return 0.8;
  if (elapsedWeeks <= 6) return 0.5;
  return 0.0;
}

export function buildDefaultFeeLineItems(boardingType: 'DAY' | 'BOARDING'): FeeLineItem[] {
  const items: FeeLineItem[] = [
    { voteHeadId: 'vh-tuition', name: 'Term Tuition', behavior: 'PRO_RATABLE', amount: 42000 },
    { voteHeadId: 'vh-lab-ict', name: 'Science & ICT Lab Levy', behavior: 'TRACK_SPECIFIC', amount: 6500 },
    { voteHeadId: 'vh-reg-act', name: 'Activities & Term Registration', behavior: 'NON_REFUNDABLE', amount: 4500 },
  ];
  if (boardingType === 'BOARDING') {
    items.push({
      voteHeadId: 'vh-boarding',
      name: 'Boarding & Accommodation',
      behavior: 'PRO_RATABLE',
      amount: 28000,
    });
  }
  return items;
}

export class BillingService {
  private handlersRegistered = false;

  constructor(
    private readonly db: DarasaDatabase,
    private readonly organizations: OrganizationsService,
    private readonly academics: AcademicsService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  public registerEventHandlers(): void {
    if (this.handlersRegistered) return;
    this.handlersRegistered = true;

    this.events.on<{
      termEnrollmentId?: string;
      studentId?: string;
      termId?: string;
      status?: string;
    }>('TermEnrollmentCreated', (event) => {
      if (!event.organizationId || !event.schoolId || !event.payload?.termEnrollmentId) return;
      this.ensureTermEnrollmentInvoice({
        organizationId: event.organizationId,
        schoolId: event.schoolId,
        termEnrollmentId: event.payload.termEnrollmentId,
        actorUserId: event.actorUserId,
        requestId: event.requestId,
        ip: null,
        userAgent: null,
      });
    });

    this.events.on<{
      termEnrollmentId?: string;
      studentId?: string;
      fromStatus?: string;
      toStatus?: string;
    }>('TermEnrollmentStatusChanged', (event) => {
      if (!event.organizationId || !event.schoolId || !event.payload?.termEnrollmentId) return;
      if (event.payload.toStatus !== 'DROPPED') return;
      this.handleWithdrawalBillingJob({
        organizationId: event.organizationId,
        schoolId: event.schoolId,
        termEnrollmentId: event.payload.termEnrollmentId,
        actorUserId: event.actorUserId,
        requestId: event.requestId,
      });
    });

    this.events.on<{
      previousPlacementId?: string;
      nextPlacementId?: string;
      studentId?: string;
      effectiveDate?: string;
    }>('PlacementReassigned', (event) => {
      if (
        !event.organizationId ||
        !event.schoolId ||
        !event.payload?.previousPlacementId ||
        !event.payload?.nextPlacementId
      ) {
        return;
      }
      this.handlePlacementReassignmentBillingJob({
        organizationId: event.organizationId,
        schoolId: event.schoolId,
        oldPlacementId: event.payload.previousPlacementId,
        newPlacementId: event.payload.nextPlacementId,
        effectiveDate: event.payload.effectiveDate ?? event.occurredAt,
        actorUserId: event.actorUserId,
        requestId: event.requestId,
      });
    });
  }

  public getFeeScheduleById(id: string): FeeScheduleRecord | null {
    return this.db.tables.feeSchedules.find((f) => f.id === id && f.deletedAt === null) ?? null;
  }

  public getInvoiceById(id: string): InvoiceRecord | null {
    return this.db.tables.invoices.find((i) => i.id === id) ?? null;
  }

  public getCreditBalanceById(id: string): StudentCreditBalanceRecord | null {
    return this.db.tables.studentCreditBalances.find((b) => b.id === id) ?? null;
  }

  public getSchoolCurrency(organizationId: string, schoolId: string): string {
    const settings = this.db.getSettingsStore();
    return (
      settings.finance?.[schoolId]?.currency ??
      settings.organizations?.[organizationId]?.currency ??
      'KES'
    );
  }

  public listFeeSchedules(organizationId: string, schoolId: string): FeeScheduleRecord[] {
    return this.db.withRls({ currentOrganizationId: organizationId, currentUserId: null }, () =>
      this.db
        .selectFeeSchedules()
        .filter((f) => f.schoolId === schoolId)
        .sort((a, b) => a.name.localeCompare(b.name))
    );
  }

  public createFeeSchedule(input: CreateFeeScheduleInput): FeeScheduleRecord {
    const year = this.academics.getAcademicYearById(input.academicYearId);
    if (!year || year.schoolId !== input.schoolId || year.organizationId !== input.organizationId) {
      throw new ApiError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found in this school.');
    }
    if (input.termId) {
      const term = this.academics.getTermById(input.termId);
      if (!term || term.schoolId !== input.schoolId || term.academicYearId !== year.id) {
        throw new ApiError(404, 'TERM_NOT_FOUND', 'Term does not belong to selected academic year.');
      }
    }
    if (input.gradeLevelId) {
      const grade = this.academics.getGradeLevelById(input.gradeLevelId);
      if (!grade || grade.schoolId !== input.schoolId) {
        throw new ApiError(404, 'GRADE_NOT_FOUND', 'Grade level not found in this school.');
      }
    }

    const now = new Date().toISOString();
    const cleanItems: FeeLineItem[] = input.lineItems.map((l) => ({
      voteHeadId: l.voteHeadId.trim(),
      name: l.name.trim(),
      behavior: l.behavior,
      amount: roundMoney(l.amount),
    }));

    const created = this.db.transaction(() => {
      const row = this.db.insertFeeSchedule({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        academicYearId: year.id,
        termId: input.termId ?? null,
        gradeLevelId: input.gradeLevelId ?? null,
        boardingType: input.boardingType,
        name: input.name.trim(),
        lineItems: cleanItems,
        isDefault: Boolean(input.isDefault),
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: 'fee_schedule.created',
        entityType: 'fee_schedule',
        entityId: row.id,
        metadata: {
          name: row.name,
          boardingType: row.boardingType,
          totalAmount: cleanItems.reduce((sum, l) => sum + l.amount, 0),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    return created;
  }

  public updateFeeSchedule(input: UpdateFeeScheduleInput): FeeScheduleRecord {
    const existing = this.getFeeScheduleById(input.scheduleId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'FEE_SCHEDULE_NOT_FOUND', 'Fee schedule not found.');
    }
    if (input.termId) {
      const term = this.academics.getTermById(input.termId);
      if (!term || term.schoolId !== input.schoolId || term.academicYearId !== existing.academicYearId) {
        throw new ApiError(404, 'TERM_NOT_FOUND', 'Term does not belong to schedule academic year.');
      }
    }
    if (input.gradeLevelId) {
      const grade = this.academics.getGradeLevelById(input.gradeLevelId);
      if (!grade || grade.schoolId !== input.schoolId) {
        throw new ApiError(404, 'GRADE_NOT_FOUND', 'Grade level not found in this school.');
      }
    }

    const cleanItems = input.lineItems?.map((l) => ({
      voteHeadId: l.voteHeadId.trim(),
      name: l.name.trim(),
      behavior: l.behavior,
      amount: roundMoney(l.amount),
    }));

    const updated = this.db.transaction(() => {
      const row = this.db.updateFeeSchedule(existing.id, input.schoolId, input.organizationId, {
        ...(input.termId !== undefined ? { termId: input.termId ?? null } : {}),
        ...(input.gradeLevelId !== undefined ? { gradeLevelId: input.gradeLevelId ?? null } : {}),
        ...(input.boardingType !== undefined ? { boardingType: input.boardingType } : {}),
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(cleanItems !== undefined ? { lineItems: cleanItems } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
      })!;

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: 'fee_schedule.updated',
        entityType: 'fee_schedule',
        entityId: row.id,
        metadata: { name: row.name, boardingType: row.boardingType },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    return updated;
  }

  public deleteFeeSchedule(
    input: BillingActorMeta & { organizationId: string; schoolId: string; scheduleId: string }
  ): void {
    const existing = this.getFeeScheduleById(input.scheduleId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'FEE_SCHEDULE_NOT_FOUND', 'Fee schedule not found.');
    }
    this.db.transaction(() => {
      this.db.softDeleteFeeSchedule(existing.id, input.schoolId, input.organizationId);
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: 'fee_schedule.deleted',
        entityType: 'fee_schedule',
        entityId: existing.id,
        metadata: { name: existing.name },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
  }

  public resolveScheduleForPlacement(
    schoolId: string,
    placement: Pick<PlacementRecord, 'academicYearId' | 'gradeLevelId' | 'boardingType'>,
    termId: string
  ): FeeLineItem[] {
    const candidates = this.db.tables.feeSchedules.filter(
      (f) => f.schoolId === schoolId && f.academicYearId === placement.academicYearId && f.deletedAt === null
    );

    const matchers: Array<(f: FeeScheduleRecord) => boolean> = [
      (f) =>
        f.termId === termId &&
        f.gradeLevelId === placement.gradeLevelId &&
        f.boardingType === placement.boardingType,
      (f) =>
        f.termId === termId &&
        f.gradeLevelId === null &&
        f.boardingType === placement.boardingType,
      (f) =>
        f.termId === null &&
        f.gradeLevelId === placement.gradeLevelId &&
        f.boardingType === placement.boardingType,
      (f) =>
        f.termId === null &&
        f.gradeLevelId === null &&
        f.boardingType === placement.boardingType,
      (f) =>
        f.termId === termId &&
        f.gradeLevelId === placement.gradeLevelId &&
        f.boardingType === 'ALL',
      (f) => f.termId === null && f.gradeLevelId === null && f.boardingType === 'ALL',
      (f) => f.isDefault && f.boardingType === placement.boardingType,
      (f) => f.isDefault,
    ];

    for (const matcher of matchers) {
      const hit = candidates.find(matcher);
      if (hit && hit.lineItems.length > 0) {
        return hit.lineItems.map((l) => ({ ...l, amount: roundMoney(l.amount) }));
      }
    }

    return buildDefaultFeeLineItems(placement.boardingType);
  }

  public ensureTermEnrollmentInvoice(input: {
    organizationId: string;
    schoolId: string;
    termEnrollmentId: string;
    actorUserId: string | null;
    requestId: string;
    ip: string | null;
    userAgent: string | null;
  }): InvoiceRecord | null {
    const idempotencyKey = `inv:term_enrollment:${input.termEnrollmentId}:standard`;
    const existing = this.db.tables.invoices.find(
      (i) => i.schoolId === input.schoolId && i.idempotencyKey === idempotencyKey
    );
    if (existing) {
      return this.enrichInvoices(input.organizationId, input.schoolId, [existing])[0];
    }

    const te = this.academics.getTermEnrollmentById(input.termEnrollmentId);
    if (!te || te.schoolId !== input.schoolId || te.organizationId !== input.organizationId) {
      return null;
    }
    if (te.status === 'DROPPED') return null;

    const placement = this.academics.getPlacementById(te.placementId);
    if (!placement) return null;

    const lineItems = this.resolveScheduleForPlacement(input.schoolId, placement, te.termId);
    const originalAmount = roundMoney(lineItems.reduce((sum, l) => sum + l.amount, 0));
    if (originalAmount <= 0) return null;

    const term = this.academics.getTermById(te.termId);
    const now = new Date().toISOString();

    let created: InvoiceRecord;
    try {
      created = this.db.transaction(() => {
        const inv = this.db.insertInvoice({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: te.campusId,
          studentId: te.studentId,
          termEnrollmentId: te.id,
          termId: te.termId,
          invoiceNumber: this.db.generateNextInvoiceNumber(input.schoolId, 'TERM_STANDARD'),
          invoiceType: 'TERM_STANDARD',
          status: 'ISSUED',
          originalAmount,
          creditedAmount: 0,
          paidAmount: 0,
          netPayable: originalAmount,
          outstandingBalance: originalAmount,
          lineItems,
          idempotencyKey,
          notes: `${term?.name ?? 'Term'} standard fee invoice (${placement.boardingType.toLowerCase()})`,
          createdAt: now,
          updatedAt: now,
        });

        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: te.campusId,
          actorUserId: input.actorUserId,
          action: 'invoice.issued',
          entityType: 'invoice',
          entityId: inv.id,
          metadata: {
            studentId: te.studentId,
            termEnrollmentId: te.id,
            invoiceNumber: inv.invoiceNumber,
            invoiceType: inv.invoiceType,
            amount: inv.originalAmount,
          },
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });

        return inv;
      });
    } catch (err) {
      if (err instanceof DbConstraintError && err.constraint === 'uq_invoices_idempotency') {
        const raceWinner = this.db.tables.invoices.find(
          (i) => i.schoolId === input.schoolId && i.idempotencyKey === idempotencyKey
        );
        return raceWinner ? this.enrichInvoices(input.organizationId, input.schoolId, [raceWinner])[0] : null;
      }
      throw err;
    }

    this.events.emit({
      name: 'InvoiceIssued',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: te.campusId,
      payload: {
        invoiceId: created.id,
        invoiceNumber: created.invoiceNumber,
        studentId: created.studentId,
        amount: created.originalAmount,
      },
    });

    return this.enrichInvoices(input.organizationId, input.schoolId, [created])[0];
  }

  public handleWithdrawalBillingJob(input: {
    organizationId: string;
    schoolId: string;
    termEnrollmentId: string;
    actorUserId: string | null;
    requestId: string;
  }): void {
    const idempotencyKey = `adj:term_enrollment:${input.termEnrollmentId}:dropped`;
    if (
      this.db.tables.creditNotes.some(
        (cn) => cn.schoolId === input.schoolId && cn.idempotencyKey === idempotencyKey
      )
    ) {
      return;
    }

    const te = this.academics.getTermEnrollmentById(input.termEnrollmentId);
    if (!te || te.schoolId !== input.schoolId || te.status !== 'DROPPED') return;

    const invoice = this.db.tables.invoices.find(
      (inv) =>
        inv.schoolId === input.schoolId &&
        inv.termEnrollmentId === te.id &&
        inv.invoiceType === 'TERM_STANDARD'
    );
    if (!invoice || invoice.status === 'VOID') return;

    const term = this.academics.getTermById(te.termId);
    const dropDate = te.droppedAt ? new Date(te.droppedAt) : new Date();
    const termStart = term?.startDate ? new Date(`${term.startDate}T00:00:00Z`) : new Date();
    const msPerWeek = 7 * 24 * 60 * 60 * 1000;
    const elapsedWeeks = Math.ceil((dropDate.getTime() - termStart.getTime()) / msPerWeek);
    const wasEnrolled = Boolean(te.enrolledAt);
    const now = new Date().toISOString();

    if (!wasEnrolled && invoice.paidAmount === 0) {
      this.db.transaction(() => {
        this.db.updateInvoice(invoice.id, input.schoolId, input.organizationId, {
          status: 'VOID',
          outstandingBalance: 0,
          netPayable: 0,
        });
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: te.campusId,
          actorUserId: input.actorUserId,
          action: 'invoice.voided',
          entityType: 'invoice',
          entityId: invoice.id,
          metadata: {
            studentId: te.studentId,
            termEnrollmentId: te.id,
            invoiceNumber: invoice.invoiceNumber,
            reason: 'Pre-attendance term drop voided unpaid invoice',
          },
          requestId: input.requestId,
          ip: null,
          userAgent: null,
        });
      });
      return;
    }

    const creditRate = getWithdrawalCreditRate(elapsedWeeks, wasEnrolled);
    if (creditRate <= 0) return;

    const lineAdjustments: CreditNoteLineAdjustment[] = [];
    let totalCredit = 0;

    for (const line of invoice.lineItems) {
      if (line.behavior === 'NON_REFUNDABLE') continue;
      if (line.behavior === 'TRACK_SPECIFIC' && elapsedWeeks > 2) continue;

      const creditAmount = roundMoney(line.amount * creditRate);
      if (creditAmount > 0) {
        totalCredit = roundMoney(totalCredit + creditAmount);
        lineAdjustments.push({
          voteHeadId: line.voteHeadId,
          name: line.name,
          creditAmount,
        });
      }
    }

    if (totalCredit <= 0) return;

    const result = this.db.transaction(() => {
      const cn = this.db.insertCreditNote({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        studentId: te.studentId,
        invoiceId: invoice.id,
        creditNoteNumber: this.db.generateNextCreditNoteNumber(input.schoolId),
        triggerEvent: 'WITHDRAWAL',
        amount: totalCredit,
        lineAdjustments,
        reason: `Term withdrawal credit (${Math.round(creditRate * 100)}% tier at week ${Math.max(1, elapsedWeeks)})`,
        idempotencyKey,
        approvedBy: input.actorUserId,
        createdAt: now,
      });

      const newCredited = roundMoney(invoice.creditedAmount + totalCredit);
      const netPayable = Math.max(0, roundMoney(invoice.originalAmount - newCredited));
      const outstandingBalance = Math.max(0, roundMoney(netPayable - invoice.paidAmount));
      const status = computeInvoiceStatus(invoice.originalAmount, newCredited, invoice.paidAmount);

      this.db.updateInvoice(invoice.id, input.schoolId, input.organizationId, {
        creditedAmount: newCredited,
        netPayable,
        outstandingBalance,
        status,
      });

      const overpayment = roundMoney(invoice.paidAmount - netPayable);
      if (overpayment > 0) {
        this.db.insertStudentCreditBalance({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          studentId: te.studentId,
          sourceCreditNoteId: cn.id,
          availableBalance: overpayment,
          disposition: 'REFUND_PENDING',
          notes: `Surplus from withdrawal credit note ${cn.creditNoteNumber}`,
          createdAt: now,
          updatedAt: now,
        });
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: te.campusId,
        actorUserId: input.actorUserId,
        action: 'credit_note.issued',
        entityType: 'credit_note',
        entityId: cn.id,
        metadata: {
          studentId: te.studentId,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          creditNoteNumber: cn.creditNoteNumber,
          amount: totalCredit,
          triggerEvent: cn.triggerEvent,
        },
        requestId: input.requestId,
        ip: null,
        userAgent: null,
      });

      return cn;
    });

    this.events.emit({
      name: 'CreditNoteIssued',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: te.campusId,
      payload: {
        creditNoteId: result.id,
        creditNoteNumber: result.creditNoteNumber,
        studentId: result.studentId,
        invoiceId: result.invoiceId,
        amount: result.amount,
      },
    });
  }

  public handlePlacementReassignmentBillingJob(input: {
    organizationId: string;
    schoolId: string;
    oldPlacementId: string;
    newPlacementId: string;
    effectiveDate: string;
    actorUserId: string | null;
    requestId: string;
  }): void {
    const idempotencyKey = `adj:placement:${input.oldPlacementId}:to:${input.newPlacementId}`;
    if (
      this.db.tables.invoices.some(
        (i) => i.schoolId === input.schoolId && i.idempotencyKey === idempotencyKey
      ) ||
      this.db.tables.creditNotes.some(
        (c) => c.schoolId === input.schoolId && c.idempotencyKey === idempotencyKey
      )
    ) {
      return;
    }

    const oldPlacement = this.academics.getPlacementById(input.oldPlacementId);
    const newPlacement = this.academics.getPlacementById(input.newPlacementId);
    if (!oldPlacement || !newPlacement || oldPlacement.schoolId !== input.schoolId) return;

    const activeTermEnrollment = this.db.tables.termEnrollments.find(
      (te) =>
        te.schoolId === input.schoolId &&
        te.placementId === newPlacement.id &&
        (te.status === 'PENDING_FEES' || te.status === 'ENROLLED')
    );
    if (!activeTermEnrollment) return;

    const term = this.academics.getTermById(activeTermEnrollment.termId);
    if (!term) return;

    const msPerWeek = 7 * 24 * 60 * 60 * 1000;
    const termStartMs = new Date(`${term.startDate}T00:00:00Z`).getTime();
    const termEndMs = new Date(`${term.endDate}T23:59:59Z`).getTime();
    const effectiveMs = new Date(input.effectiveDate).getTime();

    const totalWeeks = Math.max(1, Math.ceil((termEndMs - termStartMs) / msPerWeek));
    const elapsedWeeks = Math.max(0, Math.floor((effectiveMs - termStartMs) / msPerWeek));
    const remainingRatio = Math.max(0, (totalWeeks - elapsedWeeks) / totalWeeks);
    if (remainingRatio <= 0) return;

    const oldLines = this.resolveScheduleForPlacement(input.schoolId, oldPlacement, term.id);
    const newLines = this.resolveScheduleForPlacement(input.schoolId, newPlacement, term.id);

    const adjustableBehaviors = new Set<FeeBehavior>(['PRO_RATABLE', 'TRACK_SPECIFIC']);
    const oldAdjMap = new Map<string, FeeLineItem>();
    for (const line of oldLines) {
      if (adjustableBehaviors.has(line.behavior)) {
        oldAdjMap.set(line.voteHeadId, line);
      }
    }
    const newAdjMap = new Map<string, FeeLineItem>();
    for (const line of newLines) {
      if (adjustableBehaviors.has(line.behavior)) {
        newAdjMap.set(line.voteHeadId, line);
      }
    }

    const allVoteHeadIds = new Set<string>([...oldAdjMap.keys(), ...newAdjMap.keys()]);
    let oldTotal = 0;
    let newTotal = 0;
    const upgradeLines: FeeLineItem[] = [];
    const downgradeLines: CreditNoteLineAdjustment[] = [];

    for (const vhId of allVoteHeadIds) {
      const oldLine = oldAdjMap.get(vhId);
      const newLine = newAdjMap.get(vhId);
      const oldAmt = oldLine?.amount ?? 0;
      const newAmt = newLine?.amount ?? 0;
      oldTotal = roundMoney(oldTotal + oldAmt);
      newTotal = roundMoney(newTotal + newAmt);
      const diff = roundMoney(newAmt - oldAmt);
      if (diff > 0 && newLine) {
        const prorated = roundMoney(diff * remainingRatio);
        if (prorated > 0) {
          upgradeLines.push({
            voteHeadId: vhId,
            name: `${newLine.name} (Mid-term upgrade)`,
            behavior: newLine.behavior,
            amount: prorated,
          });
        }
      } else if (diff < 0 && oldLine) {
        const proratedCredit = roundMoney(Math.abs(diff) * remainingRatio);
        if (proratedCredit > 0) {
          downgradeLines.push({
            voteHeadId: vhId,
            name: `${oldLine.name} (Mid-term downgrade)`,
            creditAmount: proratedCredit,
          });
        }
      }
    }

    const netDelta = roundMoney(newTotal - oldTotal);
    const now = new Date().toISOString();

    if (netDelta === 0) {
      this.db.transaction(() => {
        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: newPlacement.campusId,
          actorUserId: input.actorUserId,
          action: 'billing.transfer_no_change',
          entityType: 'placement',
          entityId: newPlacement.id,
          metadata: {
            studentId: newPlacement.studentId,
            oldPlacementId: oldPlacement.id,
            newPlacementId: newPlacement.id,
          },
          requestId: input.requestId,
          ip: null,
          userAgent: null,
        });
      });
      return;
    }

    if (netDelta > 0) {
      const proratedTotal = roundMoney(upgradeLines.reduce((sum, l) => sum + l.amount, 0));
      if (proratedTotal <= 0) return;

      const created = this.db.transaction(() => {
        const inv = this.db.insertInvoice({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: newPlacement.campusId,
          studentId: newPlacement.studentId,
          termEnrollmentId: activeTermEnrollment.id,
          termId: term.id,
          invoiceNumber: this.db.generateNextInvoiceNumber(input.schoolId, 'SUPPLEMENTAL_TRANSFER'),
          invoiceType: 'SUPPLEMENTAL_TRANSFER',
          status: 'ISSUED',
          originalAmount: proratedTotal,
          creditedAmount: 0,
          paidAmount: 0,
          netPayable: proratedTotal,
          outstandingBalance: proratedTotal,
          lineItems: upgradeLines,
          idempotencyKey,
          notes: `Mid-term placement upgrade (${oldPlacement.boardingType} -> ${newPlacement.boardingType}, ${Math.round(remainingRatio * 100)}% term remaining)`,
          createdAt: now,
          updatedAt: now,
        });

        this.audit.record({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: newPlacement.campusId,
          actorUserId: input.actorUserId,
          action: 'invoice.issued',
          entityType: 'invoice',
          entityId: inv.id,
          metadata: {
            studentId: inv.studentId,
            termEnrollmentId: inv.termEnrollmentId,
            invoiceNumber: inv.invoiceNumber,
            invoiceType: inv.invoiceType,
            amount: inv.originalAmount,
          },
          requestId: input.requestId,
          ip: null,
          userAgent: null,
        });

        return inv;
      });

      this.events.emit({
        name: 'InvoiceIssued',
        occurredAt: now,
        requestId: input.requestId,
        actorUserId: input.actorUserId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: created.campusId,
        payload: {
          invoiceId: created.id,
          invoiceNumber: created.invoiceNumber,
          studentId: created.studentId,
          amount: created.originalAmount,
        },
      });
      return;
    }

    // netDelta < 0 -> issue CreditNote against TERM_STANDARD invoice
    let targetInvoice = this.db.tables.invoices.find(
      (i) =>
        i.schoolId === input.schoolId &&
        i.termEnrollmentId === activeTermEnrollment.id &&
        i.invoiceType === 'TERM_STANDARD' &&
        i.status !== 'VOID'
    );
    if (!targetInvoice) {
      // Ensure standard invoice was created before applying credit
      const createdStd = this.ensureTermEnrollmentInvoice({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        termEnrollmentId: activeTermEnrollment.id,
        actorUserId: input.actorUserId,
        requestId: input.requestId,
        ip: null,
        userAgent: null,
      });
      if (createdStd) {
        targetInvoice = this.db.tables.invoices.find((i) => i.id === createdStd.id);
      }
    }
    if (!targetInvoice) return;

    const proratedCredit = roundMoney(Math.abs(netDelta) * remainingRatio);
    const maxCreditAllowed = Math.max(0, roundMoney(targetInvoice.originalAmount - targetInvoice.creditedAmount));
    const appliedCredit = Math.min(proratedCredit, maxCreditAllowed);
    if (appliedCredit <= 0) return;

    const adjustments =
      downgradeLines.length > 0
        ? downgradeLines
        : [
            {
              voteHeadId: 'vh-transfer',
              name: 'Mid-term track adjustment',
              creditAmount: appliedCredit,
            },
          ];

    const createdCn = this.db.transaction(() => {
      const cn = this.db.insertCreditNote({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        studentId: newPlacement.studentId,
        invoiceId: targetInvoice!.id,
        creditNoteNumber: this.db.generateNextCreditNoteNumber(input.schoolId),
        triggerEvent: 'MID_TERM_TRANSFER',
        amount: appliedCredit,
        lineAdjustments: adjustments,
        reason: `Mid-term placement downgrade (${oldPlacement.boardingType} -> ${newPlacement.boardingType}, ${Math.round(remainingRatio * 100)}% term remaining)`,
        idempotencyKey,
        approvedBy: input.actorUserId,
        createdAt: now,
      });

      const newCredited = roundMoney(targetInvoice!.creditedAmount + appliedCredit);
      const netPayable = Math.max(0, roundMoney(targetInvoice!.originalAmount - newCredited));
      const outstandingBalance = Math.max(0, roundMoney(netPayable - targetInvoice!.paidAmount));
      const status = computeInvoiceStatus(
        targetInvoice!.originalAmount,
        newCredited,
        targetInvoice!.paidAmount
      );

      this.db.updateInvoice(targetInvoice!.id, input.schoolId, input.organizationId, {
        creditedAmount: newCredited,
        netPayable,
        outstandingBalance,
        status,
      });

      const overpayment = roundMoney(targetInvoice!.paidAmount - netPayable);
      if (overpayment > 0) {
        this.db.insertStudentCreditBalance({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          studentId: newPlacement.studentId,
          sourceCreditNoteId: cn.id,
          availableBalance: overpayment,
          disposition: 'CARRY_FORWARD',
          notes: `Mid-term transfer credit surplus (${cn.creditNoteNumber})`,
          createdAt: now,
          updatedAt: now,
        });
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: newPlacement.campusId,
        actorUserId: input.actorUserId,
        action: 'credit_note.issued',
        entityType: 'credit_note',
        entityId: cn.id,
        metadata: {
          studentId: cn.studentId,
          invoiceId: targetInvoice!.id,
          invoiceNumber: targetInvoice!.invoiceNumber,
          creditNoteNumber: cn.creditNoteNumber,
          amount: appliedCredit,
          triggerEvent: cn.triggerEvent,
        },
        requestId: input.requestId,
        ip: null,
        userAgent: null,
      });

      return cn;
    });

    this.events.emit({
      name: 'CreditNoteIssued',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: newPlacement.campusId,
      payload: {
        creditNoteId: createdCn.id,
        creditNoteNumber: createdCn.creditNoteNumber,
        studentId: createdCn.studentId,
        invoiceId: createdCn.invoiceId,
        amount: createdCn.amount,
      },
    });
  }

  private enrichInvoices(
    organizationId: string,
    schoolId: string,
    rows: InvoiceRecord[]
  ): InvoiceRecord[] {
    const students = this.db.tables.students.filter(
      (s) => s.organizationId === organizationId && s.schoolId === schoolId
    );
    const studentMap = new Map(students.map((s) => [s.id, s]));
    const terms = this.db.tables.terms.filter(
      (t) => t.organizationId === organizationId && t.schoolId === schoolId && t.deletedAt === null
    );
    const termMap = new Map(terms.map((t) => [t.id, t]));
    const years = this.db.tables.academicYears.filter(
      (y) => y.organizationId === organizationId && y.schoolId === schoolId && y.deletedAt === null
    );
    const yearMap = new Map(years.map((y) => [y.id, y]));

    return rows.map((inv) => {
      const student = studentMap.get(inv.studentId);
      const term = termMap.get(inv.termId);
      const year = term ? yearMap.get(term.academicYearId) : undefined;
      const netPayable =
        inv.status === 'VOID' ? 0 : Math.max(0, roundMoney(inv.originalAmount - inv.creditedAmount));
      const outstandingBalance =
        inv.status === 'VOID' ? 0 : Math.max(0, roundMoney(netPayable - inv.paidAmount));
      return {
        ...inv,
        netPayable,
        outstandingBalance,
        studentName: student
          ? [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ')
          : 'Unknown Learner',
        admissionNumber: student?.admissionNumber,
        termName: term?.name,
        academicYearId: year?.id,
        academicYearName: year?.name,
      };
    });
  }

  private enrichCreditNotes(
    organizationId: string,
    schoolId: string,
    rows: CreditNoteRecord[]
  ): CreditNoteRecord[] {
    const students = this.db.tables.students.filter(
      (s) => s.organizationId === organizationId && s.schoolId === schoolId
    );
    const studentMap = new Map(students.map((s) => [s.id, s]));
    const invMap = new Map(
      this.db.tables.invoices
        .filter((i) => i.organizationId === organizationId && i.schoolId === schoolId)
        .map((i) => [i.id, i.invoiceNumber])
    );
    const userMap = new Map(this.db.tables.users.map((u) => [u.id, u.fullName]));

    return rows.map((cn) => {
      const student = studentMap.get(cn.studentId);
      return {
        ...cn,
        studentName: student
          ? [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ')
          : 'Unknown Learner',
        admissionNumber: student?.admissionNumber,
        invoiceNumber: invMap.get(cn.invoiceId),
        approvedByName: cn.approvedBy ? (userMap.get(cn.approvedBy) ?? null) : 'System',
      };
    });
  }

  private enrichCreditBalances(
    organizationId: string,
    schoolId: string,
    rows: StudentCreditBalanceRecord[]
  ): StudentCreditBalanceRecord[] {
    const students = this.db.tables.students.filter(
      (s) => s.organizationId === organizationId && s.schoolId === schoolId
    );
    const studentMap = new Map(students.map((s) => [s.id, s]));
    const cnMap = new Map(
      this.db.tables.creditNotes
        .filter((c) => c.organizationId === organizationId && c.schoolId === schoolId)
        .map((c) => [c.id, c.creditNoteNumber])
    );

    return rows.map((b) => {
      const student = studentMap.get(b.studentId);
      return {
        ...b,
        studentName: student
          ? [student.firstName, student.middleName, student.lastName].filter(Boolean).join(' ')
          : 'Unknown Learner',
        admissionNumber: student?.admissionNumber,
        sourceCreditNoteNumber: b.sourceCreditNoteId ? (cnMap.get(b.sourceCreditNoteId) ?? null) : null,
      };
    });
  }

  private enrichPayments(
    organizationId: string,
    schoolId: string,
    rows: InvoicePaymentRecord[]
  ): InvoicePaymentRecord[] {
    const invMap = new Map(
      this.db.tables.invoices
        .filter((i) => i.organizationId === organizationId && i.schoolId === schoolId)
        .map((i) => [i.id, i.invoiceNumber])
    );
    const userMap = new Map(this.db.tables.users.map((u) => [u.id, u.fullName]));
    return rows.map((p) => ({
      ...p,
      invoiceNumber: invMap.get(p.invoiceId),
      recordedByName: p.recordedBy ? (userMap.get(p.recordedBy) ?? null) : 'System',
    }));
  }

  public getStudentBillingSummary(input: {
    organizationId: string;
    schoolId: string;
    studentId: string;
  }): StudentBillingSummary {
    return this.db.withRls({ currentOrganizationId: input.organizationId, currentUserId: null }, () => {
      const invoices = this.enrichInvoices(
        input.organizationId,
        input.schoolId,
        this.db
          .selectInvoices()
          .filter((i) => i.schoolId === input.schoolId && i.studentId === input.studentId)
      ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const creditNotes = this.enrichCreditNotes(
        input.organizationId,
        input.schoolId,
        this.db
          .selectCreditNotes()
          .filter((c) => c.schoolId === input.schoolId && c.studentId === input.studentId)
      ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const creditBalances = this.enrichCreditBalances(
        input.organizationId,
        input.schoolId,
        this.db
          .selectStudentCreditBalances()
          .filter((b) => b.schoolId === input.schoolId && b.studentId === input.studentId)
      ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const payments = this.enrichPayments(
        input.organizationId,
        input.schoolId,
        this.db
          .selectInvoicePayments()
          .filter((p) => p.schoolId === input.schoolId && p.studentId === input.studentId)
      ).sort((a, b) => b.paidAt.localeCompare(a.paidAt));

      const activeInvoices = invoices.filter((i) => i.status !== 'VOID');
      const totalBilled = roundMoney(activeInvoices.reduce((s, i) => s + i.originalAmount, 0));
      const totalCredited = roundMoney(activeInvoices.reduce((s, i) => s + i.creditedAmount, 0));
      const totalPaid = roundMoney(activeInvoices.reduce((s, i) => s + i.paidAmount, 0));
      const outstandingBalance = roundMoney(
        activeInvoices.reduce((s, i) => s + i.outstandingBalance, 0)
      );
      const availableCreditBalance = roundMoney(
        creditBalances
          .filter((b) => b.disposition === 'CARRY_FORWARD')
          .reduce((s, b) => s + b.availableBalance, 0)
      );

      return {
        currency: this.getSchoolCurrency(input.organizationId, input.schoolId),
        totalBilled,
        totalCredited,
        totalPaid,
        outstandingBalance,
        availableCreditBalance,
        invoices,
        creditNotes,
        creditBalances,
        payments,
      };
    });
  }

  public getSchoolBillingLedger(input: {
    organizationId: string;
    schoolId: string;
    allowedCampusIds: string[] | null;
    termId?: string;
    status?: InvoiceStatus;
    studentId?: string;
  }) {
    return this.db.withRls({ currentOrganizationId: input.organizationId, currentUserId: null }, () => {
      const invoices = this.enrichInvoices(
        input.organizationId,
        input.schoolId,
        this.db.selectInvoices().filter((i) => {
          if (i.schoolId !== input.schoolId) return false;
          if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(i.campusId)) return false;
          if (input.termId && i.termId !== input.termId) return false;
          if (input.status && i.status !== input.status) return false;
          if (input.studentId && i.studentId !== input.studentId) return false;
          return true;
        })
      ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const allowedStudentIds = new Set(
        this.db
          .selectStudents()
          .filter(
            (s) =>
              s.schoolId === input.schoolId &&
              (input.allowedCampusIds === null || input.allowedCampusIds.includes(s.campusId)) &&
              (!input.studentId || s.id === input.studentId)
          )
          .map((s) => s.id)
      );

      const creditNotes = this.enrichCreditNotes(
        input.organizationId,
        input.schoolId,
        this.db
          .selectCreditNotes()
          .filter((c) => c.schoolId === input.schoolId && allowedStudentIds.has(c.studentId))
      ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const creditBalances = this.enrichCreditBalances(
        input.organizationId,
        input.schoolId,
        this.db
          .selectStudentCreditBalances()
          .filter((b) => b.schoolId === input.schoolId && allowedStudentIds.has(b.studentId))
      ).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const payments = this.enrichPayments(
        input.organizationId,
        input.schoolId,
        this.db
          .selectInvoicePayments()
          .filter(
            (p) =>
              p.schoolId === input.schoolId &&
              (input.allowedCampusIds === null || input.allowedCampusIds.includes(p.campusId)) &&
              (!input.studentId || p.studentId === input.studentId)
          )
      ).sort((a, b) => b.paidAt.localeCompare(a.paidAt));

      return {
        currency: this.getSchoolCurrency(input.organizationId, input.schoolId),
        invoices,
        creditNotes,
        creditBalances,
        payments,
      };
    });
  }

  public recordInvoicePayment(input: RecordPaymentInput): {
    payment: InvoicePaymentRecord;
    invoice: InvoiceRecord;
    termCleared: boolean;
  } {
    const existing = this.getInvoiceById(input.invoiceId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Invoice not found in this school.');
    }
    if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(existing.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this invoice campus scope.');
    }
    if (existing.status === 'VOID') {
      throw new ApiError(409, 'INVOICE_VOID', 'Cannot record payment against a voided invoice.');
    }

    const netPayable = Math.max(0, roundMoney(existing.originalAmount - existing.creditedAmount));
    const currentOutstanding = Math.max(0, roundMoney(netPayable - existing.paidAmount));
    if (currentOutstanding <= 0) {
      throw new ApiError(409, 'INVOICE_ALREADY_PAID', 'This invoice has no remaining balance.');
    }

    const payAmount = roundMoney(input.amount);
    if (payAmount <= 0) {
      throw new ApiError(400, 'INVALID_PAYMENT_AMOUNT', 'Payment amount must be greater than zero.');
    }
    if (payAmount > currentOutstanding) {
      throw new ApiError(
        409,
        'PAYMENT_EXCEEDS_BALANCE',
        `Payment amount (${payAmount.toLocaleString()}) exceeds remaining invoice balance (${currentOutstanding.toLocaleString()}).`
      );
    }

    const now = new Date().toISOString();
    const paidAt = input.paidAt?.trim() || now;

    const txResult = this.db.transaction(() => {
      if (input.method === 'CREDIT_BALANCE') {
        const carryBalances = this.db.tables.studentCreditBalances
          .filter(
            (b) =>
              b.schoolId === input.schoolId &&
              b.studentId === existing.studentId &&
              b.disposition === 'CARRY_FORWARD' &&
              b.availableBalance > 0
          )
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

        const totalCarry = roundMoney(carryBalances.reduce((sum, b) => sum + b.availableBalance, 0));
        if (totalCarry < payAmount) {
          throw new ApiError(
            409,
            'INSUFFICIENT_CREDIT_BALANCE',
            `Available carry-forward credit (${totalCarry.toLocaleString()}) is less than ${payAmount.toLocaleString()}.`
          );
        }

        let remainingToApply = payAmount;
        for (const bal of carryBalances) {
          if (remainingToApply <= 0) break;
          const deduction = Math.min(bal.availableBalance, remainingToApply);
          const nextBal = roundMoney(bal.availableBalance - deduction);
          this.db.updateStudentCreditBalance(bal.id, input.schoolId, input.organizationId, {
            availableBalance: nextBal,
          });
          remainingToApply = roundMoney(remainingToApply - deduction);
        }
      }

      const payment = this.db.insertInvoicePayment({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        studentId: existing.studentId,
        invoiceId: existing.id,
        receiptNumber: this.db.generateNextReceiptNumber(input.schoolId),
        amount: payAmount,
        method: input.method,
        reference: input.reference?.trim() || null,
        paidAt,
        recordedBy: input.actorUserId,
        notes: input.notes?.trim() || null,
        createdAt: now,
      });

      const nextPaid = roundMoney(existing.paidAmount + payAmount);
      const nextOutstanding = Math.max(0, roundMoney(netPayable - nextPaid));
      const nextStatus = computeInvoiceStatus(existing.originalAmount, existing.creditedAmount, nextPaid);

      const updatedInvoice = this.db.updateInvoice(existing.id, input.schoolId, input.organizationId, {
        paidAmount: nextPaid,
        netPayable,
        outstandingBalance: nextOutstanding,
        status: nextStatus,
      })!;

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'payment.recorded',
        entityType: 'payment',
        entityId: payment.id,
        metadata: {
          studentId: existing.studentId,
          invoiceId: existing.id,
          invoiceNumber: existing.invoiceNumber,
          receiptNumber: payment.receiptNumber,
          amount: payAmount,
          method: input.method,
          ...(input.reference ? { reference: input.reference.trim() } : {}),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return { payment, updatedInvoice, nextOutstanding };
    });

    // If all non-void invoices for this termEnrollment are cleared, advance PENDING_FEES -> ENROLLED
    let termCleared = false;
    const termEnrollment = this.academics.getTermEnrollmentById(existing.termEnrollmentId);
    if (termEnrollment && termEnrollment.status === 'PENDING_FEES') {
      const siblingOutstanding = this.db.tables.invoices
        .filter(
          (i) =>
            i.schoolId === input.schoolId &&
            i.termEnrollmentId === termEnrollment.id &&
            i.status !== 'VOID'
        )
        .reduce((sum, i) => {
          const np = Math.max(0, roundMoney(i.originalAmount - i.creditedAmount));
          return sum + Math.max(0, roundMoney(np - i.paidAmount));
        }, 0);

      if (siblingOutstanding <= 0) {
        try {
          this.academics.transitionTermEnrollmentStatus({
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            allowedCampusIds: input.allowedCampusIds,
            termEnrollmentId: termEnrollment.id,
            status: 'ENROLLED',
            reason: `Fee clearance completed via receipt ${txResult.payment.receiptNumber}`,
            actorUserId: input.actorUserId ?? 'system',
            requestId: input.requestId,
            ip: input.ip,
            userAgent: input.userAgent,
          });
          termCleared = true;
        } catch {
          // Leave term enrollment state untouched if student/placement cannot yet activate
        }
      }
    }

    this.events.emit({
      name: 'PaymentRecorded',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      payload: {
        paymentId: txResult.payment.id,
        receiptNumber: txResult.payment.receiptNumber,
        invoiceId: existing.id,
        studentId: existing.studentId,
        amount: payAmount,
        termCleared,
      },
    });

    return {
      payment: this.enrichPayments(input.organizationId, input.schoolId, [txResult.payment])[0],
      invoice: this.enrichInvoices(input.organizationId, input.schoolId, [txResult.updatedInvoice])[0],
      termCleared,
    };
  }

  public issueManualCreditNote(input: IssueManualCreditNoteInput): {
    creditNote: CreditNoteRecord;
    invoice: InvoiceRecord;
  } {
    const existing = this.getInvoiceById(input.invoiceId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'INVOICE_NOT_FOUND', 'Invoice not found in this school.');
    }
    if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(existing.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this invoice campus scope.');
    }
    if (existing.status === 'VOID') {
      throw new ApiError(409, 'INVOICE_VOID', 'Cannot issue a credit note for a voided invoice.');
    }

    const maxCreditAllowed = Math.max(0, roundMoney(existing.originalAmount - existing.creditedAmount));
    const creditAmount = roundMoney(input.amount);
    if (creditAmount <= 0 || creditAmount > maxCreditAllowed) {
      throw new ApiError(
        409,
        'CREDIT_EXCEEDS_INVOICE',
        `Credit amount cannot exceed remaining uncredited invoice total (${maxCreditAllowed.toLocaleString()}).`
      );
    }

    const matchedLine = input.voteHeadId
      ? existing.lineItems.find((l) => l.voteHeadId === input.voteHeadId)
      : existing.lineItems[0];

    const now = new Date().toISOString();
    const idempotencyKey = `adj:manual:${existing.id}:${generateUuid()}`;

    const out = this.db.transaction(() => {
      const cn = this.db.insertCreditNote({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        studentId: existing.studentId,
        invoiceId: existing.id,
        creditNoteNumber: this.db.generateNextCreditNoteNumber(input.schoolId),
        triggerEvent: input.triggerEvent,
        amount: creditAmount,
        lineAdjustments: [
          {
            voteHeadId: matchedLine?.voteHeadId ?? 'vh-adjustment',
            name: matchedLine?.name ?? 'Fee Adjustment',
            creditAmount,
          },
        ],
        reason: input.reason.trim(),
        idempotencyKey,
        approvedBy: input.actorUserId,
        createdAt: now,
      });

      const newCredited = roundMoney(existing.creditedAmount + creditAmount);
      const netPayable = Math.max(0, roundMoney(existing.originalAmount - newCredited));
      const outstandingBalance = Math.max(0, roundMoney(netPayable - existing.paidAmount));
      const status = computeInvoiceStatus(existing.originalAmount, newCredited, existing.paidAmount);

      const updatedInvoice = this.db.updateInvoice(existing.id, input.schoolId, input.organizationId, {
        creditedAmount: newCredited,
        netPayable,
        outstandingBalance,
        status,
      })!;

      const overpayment = roundMoney(existing.paidAmount - netPayable);
      if (overpayment > 0) {
        this.db.insertStudentCreditBalance({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          studentId: existing.studentId,
          sourceCreditNoteId: cn.id,
          availableBalance: overpayment,
          disposition: 'CARRY_FORWARD',
          notes: `Surplus from ${cn.creditNoteNumber}`,
          createdAt: now,
          updatedAt: now,
        });
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'credit_note.issued',
        entityType: 'credit_note',
        entityId: cn.id,
        metadata: {
          studentId: existing.studentId,
          invoiceId: existing.id,
          invoiceNumber: existing.invoiceNumber,
          creditNoteNumber: cn.creditNoteNumber,
          amount: creditAmount,
          triggerEvent: cn.triggerEvent,
          reason: cn.reason,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return { cn, updatedInvoice };
    });

    // Clear PENDING_FEES if full bursary/adjustment settled balance
    const termEnrollment = this.academics.getTermEnrollmentById(existing.termEnrollmentId);
    if (termEnrollment && termEnrollment.status === 'PENDING_FEES') {
      const siblingOutstanding = this.db.tables.invoices
        .filter(
          (i) =>
            i.schoolId === input.schoolId &&
            i.termEnrollmentId === termEnrollment.id &&
            i.status !== 'VOID'
        )
        .reduce((sum, i) => {
          const np = Math.max(0, roundMoney(i.originalAmount - i.creditedAmount));
          return sum + Math.max(0, roundMoney(np - i.paidAmount));
        }, 0);

      if (siblingOutstanding <= 0) {
        try {
          this.academics.transitionTermEnrollmentStatus({
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            allowedCampusIds: input.allowedCampusIds,
            termEnrollmentId: termEnrollment.id,
            status: 'ENROLLED',
            reason: `Fee clearance settled via credit note ${out.cn.creditNoteNumber}`,
            actorUserId: input.actorUserId ?? 'system',
            requestId: input.requestId,
            ip: input.ip,
            userAgent: input.userAgent,
          });
        } catch {
          // Ignore if non-active
        }
      }
    }

    this.events.emit({
      name: 'CreditNoteIssued',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      payload: {
        creditNoteId: out.cn.id,
        creditNoteNumber: out.cn.creditNoteNumber,
        studentId: out.cn.studentId,
        invoiceId: out.cn.invoiceId,
        amount: out.cn.amount,
      },
    });

    return {
      creditNote: this.enrichCreditNotes(input.organizationId, input.schoolId, [out.cn])[0],
      invoice: this.enrichInvoices(input.organizationId, input.schoolId, [out.updatedInvoice])[0],
    };
  }

  public updateCreditBalanceDisposition(input: UpdateCreditBalanceInput): StudentCreditBalanceRecord {
    const existing = this.getCreditBalanceById(input.balanceId);
    if (!existing || existing.schoolId !== input.schoolId || existing.organizationId !== input.organizationId) {
      throw new ApiError(404, 'CREDIT_BALANCE_NOT_FOUND', 'Student credit balance record not found.');
    }

    const updated = this.db.transaction(() => {
      const row = this.db.updateStudentCreditBalance(
        existing.id,
        input.schoolId,
        input.organizationId,
        {
          disposition: input.disposition,
          ...(input.disposition === 'REFUNDED' ? { availableBalance: 0 } : {}),
          ...(input.notes !== undefined ? { notes: input.notes?.trim() || null } : {}),
        }
      )!;

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: null,
        actorUserId: input.actorUserId,
        action: 'credit_balance.updated',
        entityType: 'credit_balance',
        entityId: row.id,
        metadata: {
          studentId: row.studentId,
          fromDisposition: existing.disposition,
          toDisposition: input.disposition,
          ...(input.notes ? { reason: input.notes.trim() } : {}),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    return this.enrichCreditBalances(input.organizationId, input.schoolId, [updated])[0];
  }
}
