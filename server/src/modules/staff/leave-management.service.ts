import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import {
  buildDefaultKenyaHolidaysForYear,
  calculateMonthlyLeaveAccrual,
  calculateOverlappingLeavePortionForPeriod,
  calculateWorkingLeaveDays,
  roundLeaveDays,
  splitSickLeaveDays,
} from './engines/leave-calculator.engine.ts';
import type {
  HrPayrollUnpaidLeaveInput,
  LeaveAccrualMethod,
  LeavePolicyRecord,
  LeaveTransactionType,
  PublicHolidayRecord,
  StaffContractLeaveScheme,
  StaffContractRecord,
  StaffExitCaseRecord,
  StaffLeaveAttachmentRecord,
  StaffLeaveBalanceItem,
  StaffLeaveBalanceRecord,
  StaffLeaveCategory,
  StaffLeaveEntitlementRecord,
  StaffLeaveRequestRecord,
  StaffLeaveRequestStatus,
  StaffLeaveRequestView,
  StaffLeaveTransactionRecord,
  StaffProfileRecord,
  WorkingDaysBasis,
} from './staff.types.ts';

export interface LeaveActorMeta {
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

const ALL_LEAVE_TYPES: StaffLeaveCategory[] = [
  'ANNUAL',
  'SICK',
  'MATERNITY',
  'PATERNITY',
  'COMPASSIONATE',
  'UNPAID',
];

function buildDefaultPolicy(
  organizationId: string,
  schoolId: string,
  leaveType: StaffLeaveCategory
): LeavePolicyRecord {
  const base = {
    id: `default-policy:${schoolId}:${leaveType}`,
    organizationId,
    schoolId,
    leaveType,
    updatedBy: null,
    updatedAt: '',
  };
  switch (leaveType) {
    case 'ANNUAL':
      return {
        ...base,
        name: 'Annual Leave (Employment Act Sec. 28)',
        annualEntitlementDays: 21,
        accrualMethod: 'MONTHLY_ACCRUAL',
        maxCarryOverDays: 10,
        isPaid: true,
        sickFullPayDays: 0,
        sickHalfPayDays: 0,
        requiresMedicalNoteAfterDays: 0,
        excludeWeekendsAndPublicHolidays: true,
      };
    case 'SICK':
      return {
        ...base,
        name: 'Sick Leave (Employment Act Sec. 30)',
        annualEntitlementDays: 14,
        accrualMethod: 'UPFRONT_ANNUAL',
        maxCarryOverDays: 0,
        isPaid: true,
        sickFullPayDays: 7,
        sickHalfPayDays: 7,
        requiresMedicalNoteAfterDays: 2,
        excludeWeekendsAndPublicHolidays: true,
      };
    case 'MATERNITY':
      return {
        ...base,
        name: 'Maternity Leave (Employment Act Sec. 29)',
        annualEntitlementDays: 90,
        accrualMethod: 'UPFRONT_ANNUAL',
        maxCarryOverDays: 0,
        isPaid: true,
        sickFullPayDays: 0,
        sickHalfPayDays: 0,
        requiresMedicalNoteAfterDays: 0,
        excludeWeekendsAndPublicHolidays: false,
      };
    case 'PATERNITY':
      return {
        ...base,
        name: 'Paternity Leave (Employment Act Sec. 29)',
        annualEntitlementDays: 14,
        accrualMethod: 'UPFRONT_ANNUAL',
        maxCarryOverDays: 0,
        isPaid: true,
        sickFullPayDays: 0,
        sickHalfPayDays: 0,
        requiresMedicalNoteAfterDays: 0,
        excludeWeekendsAndPublicHolidays: false,
      };
    case 'COMPASSIONATE':
      return {
        ...base,
        name: 'Compassionate / Bereavement Leave',
        annualEntitlementDays: 5,
        accrualMethod: 'UPFRONT_ANNUAL',
        maxCarryOverDays: 0,
        isPaid: true,
        sickFullPayDays: 0,
        sickHalfPayDays: 0,
        requiresMedicalNoteAfterDays: 0,
        excludeWeekendsAndPublicHolidays: true,
      };
    case 'UNPAID':
      return {
        ...base,
        name: 'Unpaid Leave',
        annualEntitlementDays: 60,
        accrualMethod: 'UPFRONT_ANNUAL',
        maxCarryOverDays: 0,
        isPaid: false,
        sickFullPayDays: 0,
        sickHalfPayDays: 0,
        requiresMedicalNoteAfterDays: 0,
        excludeWeekendsAndPublicHolidays: true,
      };
  }
}

export class LeaveManagementService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  // ---- Typed State Store Accessors ----
  private get policyStore(): LeavePolicyRecord[] {
    const tables = this.db.tables as { staffLeavePolicies?: LeavePolicyRecord[] };
    if (!Array.isArray(tables.staffLeavePolicies)) tables.staffLeavePolicies = [];
    return tables.staffLeavePolicies;
  }

  private get holidayStore(): PublicHolidayRecord[] {
    const tables = this.db.tables as { schoolPublicHolidays?: PublicHolidayRecord[] };
    if (!Array.isArray(tables.schoolPublicHolidays)) tables.schoolPublicHolidays = [];
    return tables.schoolPublicHolidays;
  }

  private get entitlementStore(): StaffLeaveEntitlementRecord[] {
    const tables = this.db.tables as { staffLeaveEntitlements?: StaffLeaveEntitlementRecord[] };
    if (!Array.isArray(tables.staffLeaveEntitlements)) tables.staffLeaveEntitlements = [];
    return tables.staffLeaveEntitlements;
  }

  private get balanceStore(): StaffLeaveBalanceRecord[] {
    const tables = this.db.tables as { staffLeaveBalances?: StaffLeaveBalanceRecord[] };
    if (!Array.isArray(tables.staffLeaveBalances)) tables.staffLeaveBalances = [];
    return tables.staffLeaveBalances;
  }

  private get transactionStore(): StaffLeaveTransactionRecord[] {
    const tables = this.db.tables as { staffLeaveTransactions?: StaffLeaveTransactionRecord[] };
    if (!Array.isArray(tables.staffLeaveTransactions)) tables.staffLeaveTransactions = [];
    return tables.staffLeaveTransactions;
  }

  private get requestStore(): StaffLeaveRequestRecord[] {
    const tables = this.db.tables as { staffLeaveRequests?: StaffLeaveRequestRecord[] };
    if (!Array.isArray(tables.staffLeaveRequests)) tables.staffLeaveRequests = [];
    return tables.staffLeaveRequests;
  }

  private get contractStore(): StaffContractRecord[] {
    const tables = this.db.tables as { staffContracts?: StaffContractRecord[] };
    if (!Array.isArray(tables.staffContracts)) tables.staffContracts = [];
    return tables.staffContracts;
  }

  private get exitCaseStore(): StaffExitCaseRecord[] {
    const tables = this.db.tables as { staffExitCases?: StaffExitCaseRecord[] };
    if (!Array.isArray(tables.staffExitCases)) tables.staffExitCases = [];
    return tables.staffExitCases;
  }

  public toLeaveRequestView(row: StaffLeaveRequestRecord): StaffLeaveRequestView {
    const { attachment, ...rest } = row;
    return {
      ...rest,
      chargeableLeaveDays: row.chargeableLeaveDays ?? row.daysCount,
      paidDaysPortion: row.paidDaysPortion ?? (row.status === 'APPROVED' && row.category !== 'UNPAID' ? row.daysCount : 0),
      halfPayDaysPortion: row.halfPayDaysPortion ?? 0,
      unpaidDaysPortion: row.unpaidDaysPortion ?? (row.status === 'APPROVED' && row.category === 'UNPAID' ? row.daysCount : 0),
      effectiveUnpaidLeaveDays: row.effectiveUnpaidLeaveDays ?? (row.status === 'APPROVED' && row.category === 'UNPAID' ? row.daysCount : 0),
      hasAttachment: Boolean(attachment),
      attachmentName: attachment?.name ?? null,
      attachmentMimeType: attachment?.mimeType ?? null,
      attachmentSizeBytes: attachment?.sizeBytes ?? null,
    };
  }

  // ---- Policies ----
  public listPolicies(organizationId: string, schoolId: string): LeavePolicyRecord[] {
    const byType = new Map<StaffLeaveCategory, LeavePolicyRecord>();
    for (const p of this.policyStore) {
      if (p.schoolId === schoolId) byType.set(p.leaveType, p);
    }
    return ALL_LEAVE_TYPES.map((lt) => byType.get(lt) ?? buildDefaultPolicy(organizationId, schoolId, lt));
  }

  public getPolicy(organizationId: string, schoolId: string, leaveType: StaffLeaveCategory): LeavePolicyRecord {
    const custom = this.policyStore.find((p) => p.schoolId === schoolId && p.leaveType === leaveType);
    return custom ?? buildDefaultPolicy(organizationId, schoolId, leaveType);
  }

  public upsertPolicy(
    input: LeaveActorMeta & {
      organizationId: string;
      schoolId: string;
      leaveType: StaffLeaveCategory;
      name?: string;
      annualEntitlementDays: number;
      accrualMethod: LeaveAccrualMethod;
      maxCarryOverDays: number;
      isPaid: boolean;
      sickFullPayDays: number;
      sickHalfPayDays: number;
      requiresMedicalNoteAfterDays: number;
      excludeWeekendsAndPublicHolidays: boolean;
    }
  ): LeavePolicyRecord {
    const def = buildDefaultPolicy(input.organizationId, input.schoolId, input.leaveType);
    const store = this.policyStore;
    const idx = store.findIndex((p) => p.schoolId === input.schoolId && p.leaveType === input.leaveType);
    const now = new Date().toISOString();
    const record: LeavePolicyRecord = {
      id: idx === -1 ? generateUuid() : store[idx].id,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      leaveType: input.leaveType,
      name: input.name?.trim() || (idx === -1 ? def.name : store[idx].name),
      annualEntitlementDays: input.annualEntitlementDays,
      accrualMethod: input.accrualMethod,
      maxCarryOverDays: input.maxCarryOverDays,
      isPaid: input.isPaid,
      sickFullPayDays: input.sickFullPayDays,
      sickHalfPayDays: input.sickHalfPayDays,
      requiresMedicalNoteAfterDays: input.requiresMedicalNoteAfterDays,
      excludeWeekendsAndPublicHolidays: input.excludeWeekendsAndPublicHolidays,
      updatedBy: input.actorUserId,
      updatedAt: now,
    };
    if (idx === -1) store.push(record);
    else store[idx] = record;
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'hr.leave_policy.updated',
      entityType: 'leave_policy',
      entityId: record.id,
      metadata: { leaveType: input.leaveType, annualEntitlementDays: input.annualEntitlementDays },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    return record;
  }

  // ---- Public Holidays ----
  public ensureYearHolidaysSeeded(organizationId: string, schoolId: string, year: number): PublicHolidayRecord[] {
    const prefix = `${year}-`;
    const existing = this.holidayStore.filter(
      (h) => h.schoolId === schoolId && h.holidayDate.startsWith(prefix)
    );
    if (existing.length > 0) return existing;

    const defaults = buildDefaultKenyaHolidaysForYear(organizationId, schoolId, year);
    for (const d of defaults) {
      if (!this.holidayStore.some((h) => h.schoolId === schoolId && h.holidayDate === d.holidayDate)) {
        this.holidayStore.push(d);
      }
    }
    this.db.flushStaffState();
    return this.holidayStore
      .filter((h) => h.schoolId === schoolId && h.holidayDate.startsWith(prefix))
      .sort((a, b) => a.holidayDate.localeCompare(b.holidayDate));
  }

  public seedKenyaHolidays(
    actor: LeaveActorMeta,
    organizationId: string,
    schoolId: string,
    year: number
  ): { added: number; holidays: PublicHolidayRecord[] } {
    const defaults = buildDefaultKenyaHolidaysForYear(organizationId, schoolId, year);
    let added = 0;
    for (const d of defaults) {
      const exists = this.holidayStore.some(
        (h) => h.schoolId === schoolId && h.holidayDate === d.holidayDate
      );
      if (!exists) {
        this.holidayStore.push(d);
        added += 1;
      }
    }
    if (added > 0) {
      this.db.flushStaffState();
      this.audit.record({
        organizationId,
        schoolId,
        campusId: null,
        actorUserId: actor.actorUserId,
        action: 'hr.public_holidays.seeded',
        entityType: 'public_holiday',
        entityId: null,
        metadata: { year, added },
        requestId: actor.requestId,
        ip: actor.ip,
        userAgent: actor.userAgent,
      });
    }
    return {
      added,
      holidays: this.listPublicHolidays(organizationId, schoolId, year),
    };
  }

  public listPublicHolidays(
    organizationId: string,
    schoolId: string,
    year?: number
  ): PublicHolidayRecord[] {
    const targetYear = year ?? new Date().getFullYear();
    this.ensureYearHolidaysSeeded(organizationId, schoolId, targetYear);
    const prefix = year ? `${year}-` : null;
    return this.holidayStore
      .filter((h) => h.schoolId === schoolId && (!prefix || h.holidayDate.startsWith(prefix)))
      .sort((a, b) => a.holidayDate.localeCompare(b.holidayDate));
  }

  public createPublicHoliday(
    input: LeaveActorMeta & {
      organizationId: string;
      schoolId: string;
      holidayDate: string;
      name: string;
      isNationalKenya: boolean;
      isRecurring: boolean;
    }
  ): PublicHolidayRecord {
    const dup = this.holidayStore.find(
      (h) => h.schoolId === input.schoolId && h.holidayDate === input.holidayDate
    );
    if (dup) {
      throw new ApiError(409, 'HOLIDAY_DATE_EXISTS', `A public holiday (${dup.name}) already exists on ${input.holidayDate}.`);
    }
    const record: PublicHolidayRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      holidayDate: input.holidayDate,
      name: input.name.trim(),
      isNationalKenya: input.isNationalKenya,
      isRecurring: input.isRecurring,
      createdAt: new Date().toISOString(),
    };
    this.holidayStore.push(record);
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'hr.public_holiday.created',
      entityType: 'public_holiday',
      entityId: record.id,
      metadata: { holidayDate: record.holidayDate, name: record.name },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    return record;
  }

  public deletePublicHoliday(
    actor: LeaveActorMeta,
    organizationId: string,
    schoolId: string,
    holidayId: string
  ): void {
    const idx = this.holidayStore.findIndex((h) => h.schoolId === schoolId && h.id === holidayId);
    if (idx === -1) {
      throw new ApiError(404, 'HOLIDAY_NOT_FOUND', 'Public holiday record not found.');
    }
    const removed = this.holidayStore[idx];
    this.holidayStore.splice(idx, 1);
    this.db.flushStaffState();

    this.audit.record({
      organizationId,
      schoolId,
      campusId: null,
      actorUserId: actor.actorUserId,
      action: 'hr.public_holiday.deleted',
      entityType: 'public_holiday',
      entityId: removed.id,
      metadata: { holidayDate: removed.holidayDate, name: removed.name },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });
  }

  // ---- Active Contract Helpers ----
  public getActiveContract(schoolId: string, staffId: string): StaffContractRecord | null {
    return (
      this.contractStore
        .filter((c) => c.schoolId === schoolId && c.staffId === staffId && c.status === 'ACTIVE')
        .sort((a, b) => b.startDate.localeCompare(a.startDate))[0] ?? null
    );
  }

  public resolveWorkingDaysBasis(schoolId: string, staffId: string): WorkingDaysBasis {
    return this.getActiveContract(schoolId, staffId)?.workingDaysBasis ?? 'MON_FRI';
  }

  public resolveLeaveScheme(schoolId: string, staff: StaffProfileRecord): StaffContractLeaveScheme {
    return this.getActiveContract(schoolId, staff.id)?.leaveScheme ?? 'ACCRUAL_21_DAYS';
  }

  private resolveHolidaysForRange(
    organizationId: string,
    schoolId: string,
    startDate: string,
    endDate: string
  ): PublicHolidayRecord[] {
    const yStart = Number(startDate.slice(0, 4));
    const yEnd = Number(endDate.slice(0, 4));
    for (let y = yStart; y <= yEnd; y += 1) {
      this.ensureYearHolidaysSeeded(organizationId, schoolId, y);
    }
    return this.holidayStore.filter((h) => h.schoolId === schoolId);
  }

  // ---- Ledger & Materialized Balances ----
  public appendTransaction(input: {
    organizationId: string;
    schoolId: string;
    staff: StaffProfileRecord;
    leaveYear: number;
    leaveType: StaffLeaveCategory;
    transactionType: LeaveTransactionType;
    daysDelta: number;
    referenceId?: string | null;
    periodMonth?: number | null;
    notes?: string | null;
    createdBy?: string | null;
  }): StaffLeaveTransactionRecord {
    const record: StaffLeaveTransactionRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      staffId: input.staff.id,
      staffName: input.staff.fullName,
      staffNumber: input.staff.staffNumber,
      leaveYear: input.leaveYear,
      leaveType: input.leaveType,
      transactionType: input.transactionType,
      daysDelta: roundLeaveDays(input.daysDelta),
      referenceId: input.referenceId ?? null,
      periodMonth: input.periodMonth ?? null,
      notes: input.notes ?? null,
      createdBy: input.createdBy ?? null,
      createdAt: new Date().toISOString(),
    };
    this.transactionStore.push(record);
    this.recomputeBalanceRecord(
      input.organizationId,
      input.schoolId,
      input.staff.id,
      input.leaveYear,
      input.leaveType
    );
    return record;
  }

  public recomputeBalanceRecord(
    organizationId: string,
    schoolId: string,
    staffId: string,
    leaveYear: number,
    leaveType: StaffLeaveCategory
  ): StaffLeaveBalanceRecord {
    const policy = this.getPolicy(organizationId, schoolId, leaveType);
    const legacyEnt = this.entitlementStore.find(
      (e) => e.schoolId === schoolId && e.staffId === staffId && e.year === leaveYear
    );
    const txs = this.transactionStore.filter(
      (t) =>
        t.schoolId === schoolId &&
        t.staffId === staffId &&
        t.leaveYear === leaveYear &&
        t.leaveType === leaveType
    );

    let openingCarryOverDays = 0;
    let accruedDays = 0;
    let manualAdjustments = 0;
    let encashmentDebits = 0;
    let takenPaidFromTx = 0;
    let takenHalfPayFromTx = 0;
    let takenUnpaidFromTx = 0;

    for (const tx of txs) {
      if (tx.transactionType === 'OPENING_CARRYOVER') openingCarryOverDays += tx.daysDelta;
      else if (tx.transactionType === 'MONTHLY_ACCRUAL') accruedDays += tx.daysDelta;
      else if (tx.transactionType === 'MANUAL_ADJUSTMENT') manualAdjustments += tx.daysDelta;
      else if (tx.transactionType === 'ENCASHMENT_DEBIT') encashmentDebits += Math.abs(tx.daysDelta);
      else if (tx.transactionType === 'LEAVE_TAKEN_PAID') takenPaidFromTx += Math.abs(tx.daysDelta);
      else if (tx.transactionType === 'LEAVE_TAKEN_HALF_PAY') takenHalfPayFromTx += Math.abs(tx.daysDelta);
      else if (tx.transactionType === 'LEAVE_TAKEN_UNPAID') takenUnpaidFromTx += Math.abs(tx.daysDelta);
    }

    const yearPrefix = `${leaveYear}-`;
    const requests = this.requestStore.filter(
      (r) =>
        r.schoolId === schoolId &&
        r.staffId === staffId &&
        r.category === leaveType &&
        r.startDate.startsWith(yearPrefix)
    );
    let pendingApprovalDays = 0;
    let approvedLegacyDays = 0;
    for (const r of requests) {
      const days = r.chargeableLeaveDays ?? r.daysCount;
      if (r.status === 'PENDING') pendingApprovalDays += days;
      else if (r.status === 'APPROVED') approvedLegacyDays += days;
    }

    const takenPaidDays = roundLeaveDays(Math.max(takenPaidFromTx, leaveType === 'UNPAID' ? 0 : (takenHalfPayFromTx + takenUnpaidFromTx === 0 ? approvedLegacyDays : takenPaidFromTx)));
    const takenHalfPayDays = roundLeaveDays(takenHalfPayFromTx);
    const takenUnpaidDays = roundLeaveDays(
      leaveType === 'UNPAID' ? Math.max(takenUnpaidFromTx, approvedLegacyDays) : takenUnpaidFromTx
    );

    const hasAnnualLedgerEntries = txs.some(
      (t) =>
        t.transactionType === 'OPENING_CARRYOVER' ||
        t.transactionType === 'MONTHLY_ACCRUAL' ||
        t.transactionType === 'MANUAL_ADJUSTMENT'
    );

    let entitledPool = 0;
    if (leaveType === 'ANNUAL') {
      if (legacyEnt) {
        entitledPool = legacyEnt.annualDays + accruedDays + openingCarryOverDays + manualAdjustments;
      } else if (policy.accrualMethod === 'UPFRONT_ANNUAL') {
        entitledPool = policy.annualEntitlementDays + openingCarryOverDays + manualAdjustments;
      } else if (policy.accrualMethod === 'MONTHLY_ACCRUAL') {
        // Strict accrual ledger when MONTHLY_ACCRUAL is configured
        entitledPool = openingCarryOverDays + accruedDays + manualAdjustments;
      } else {
        entitledPool = openingCarryOverDays + manualAdjustments;
      }
      // If policy is MONTHLY_ACCRUAL and legacy entitlement override exists without ledger entries, legacyEnt covers it cleanly.
      if (!hasAnnualLedgerEntries && legacyEnt) {
        entitledPool = legacyEnt.annualDays;
      }
    } else if (leaveType === 'SICK') {
      entitledPool = (legacyEnt ? legacyEnt.sickDays : policy.annualEntitlementDays) + manualAdjustments;
    } else if (leaveType === 'COMPASSIONATE') {
      entitledPool = (legacyEnt ? legacyEnt.compassionateDays : policy.annualEntitlementDays) + manualAdjustments;
    } else {
      entitledPool = policy.annualEntitlementDays + manualAdjustments;
    }

    const consumedTotal =
      leaveType === 'UNPAID'
        ? takenUnpaidDays
        : takenPaidDays + takenHalfPayDays + (leaveType === 'SICK' ? takenUnpaidDays : 0) + encashmentDebits;

    const availableDays = Math.max(0, roundLeaveDays(entitledPool - consumedTotal - pendingApprovalDays));
    const now = new Date().toISOString();

    const record: StaffLeaveBalanceRecord = {
      id: `${schoolId}:${staffId}:${leaveYear}:${leaveType}`,
      organizationId,
      schoolId,
      staffId,
      leaveYear,
      leaveType,
      openingCarryOverDays: roundLeaveDays(openingCarryOverDays),
      accruedDays: roundLeaveDays(accruedDays),
      takenPaidDays,
      takenHalfPayDays,
      takenUnpaidDays,
      pendingApprovalDays: roundLeaveDays(pendingApprovalDays),
      availableDays,
      updatedAt: now,
    };

    const idx = this.balanceStore.findIndex((b) => b.id === record.id);
    if (idx === -1) this.balanceStore.push(record);
    else this.balanceStore[idx] = record;

    return record;
  }

  public getAvailableBalanceItem(
    organizationId: string,
    schoolId: string,
    staff: StaffProfileRecord,
    leaveYear: number,
    leaveType: StaffLeaveCategory
  ): StaffLeaveBalanceItem {
    const policy = this.getPolicy(organizationId, schoolId, leaveType);
    const bal = this.recomputeBalanceRecord(organizationId, schoolId, staff.id, leaveYear, leaveType);
    const scheme = this.resolveLeaveScheme(schoolId, staff);
    const legacyEnt = this.entitlementStore.find(
      (e) => e.schoolId === schoolId && e.staffId === staff.id && e.year === leaveYear
    );
    const txs = this.transactionStore.filter(
      (t) => t.schoolId === schoolId && t.staffId === staff.id && t.leaveYear === leaveYear && t.leaveType === leaveType
    );
    const manualAdj = txs
      .filter((t) => t.transactionType === 'MANUAL_ADJUSTMENT')
      .reduce((sum, t) => sum + t.daysDelta, 0);

    let entitledDays = 0;
    if (leaveType === 'ANNUAL') {
      if (legacyEnt) {
        entitledDays = roundLeaveDays(legacyEnt.annualDays + bal.openingCarryOverDays + bal.accruedDays + manualAdj);
      } else if (scheme === 'SCHOOL_TERM_RECESS') {
        entitledDays = roundLeaveDays(bal.openingCarryOverDays + manualAdj);
      } else if (policy.accrualMethod === 'MONTHLY_ACCRUAL') {
        entitledDays = roundLeaveDays(bal.openingCarryOverDays + bal.accruedDays + manualAdj);
      } else {
        entitledDays = roundLeaveDays(policy.annualEntitlementDays + bal.openingCarryOverDays + manualAdj);
      }
    } else if (leaveType === 'SICK') {
      entitledDays = roundLeaveDays((legacyEnt ? legacyEnt.sickDays : policy.annualEntitlementDays) + manualAdj);
    } else if (leaveType === 'COMPASSIONATE') {
      entitledDays = roundLeaveDays((legacyEnt ? legacyEnt.compassionateDays : policy.annualEntitlementDays) + manualAdj);
    } else {
      entitledDays = roundLeaveDays(policy.annualEntitlementDays + manualAdj);
    }

    const encashmentDebits = roundLeaveDays(
      txs
        .filter((t) => t.transactionType === 'ENCASHMENT_DEBIT')
        .reduce((sum, t) => sum + Math.abs(t.daysDelta), 0)
    );

    const totalUsed = roundLeaveDays(
      leaveType === 'UNPAID'
        ? bal.takenUnpaidDays
        : bal.takenPaidDays + bal.takenHalfPayDays + bal.takenUnpaidDays + encashmentDebits
    );
    const remainingDays = Math.max(0, roundLeaveDays(entitledDays - totalUsed));

    let sickFullPayRemainingDays: number | undefined;
    let sickHalfPayRemainingDays: number | undefined;
    if (leaveType === 'SICK') {
      const sickUsed = roundLeaveDays(bal.takenPaidDays + bal.takenHalfPayDays + bal.takenUnpaidDays);
      sickFullPayRemainingDays = Math.max(0, roundLeaveDays(policy.sickFullPayDays - sickUsed));
      const usedHalf = Math.max(0, roundLeaveDays(sickUsed - policy.sickFullPayDays));
      sickHalfPayRemainingDays = Math.max(0, roundLeaveDays(policy.sickHalfPayDays - usedHalf));
    }

    return {
      category: leaveType,
      entitledDays,
      openingCarryOverDays: bal.openingCarryOverDays,
      accruedDays: bal.accruedDays,
      usedDays: totalUsed,
      takenHalfPayDays: bal.takenHalfPayDays,
      takenUnpaidDays: bal.takenUnpaidDays,
      pendingDays: bal.pendingApprovalDays,
      remainingDays,
      sickFullPayRemainingDays,
      sickHalfPayRemainingDays,
    };
  }

  public getStaffLeaveSummary(
    organizationId: string,
    schoolId: string,
    staff: StaffProfileRecord,
    year: number
  ) {
    const categories: StaffLeaveCategory[] = ['ANNUAL', 'SICK', 'COMPASSIONATE', 'MATERNITY', 'PATERNITY', 'UNPAID'];
    const balances = categories.map((cat) =>
      this.getAvailableBalanceItem(organizationId, schoolId, staff, year, cat)
    );
    const requests = this.requestStore
      .filter((r) => r.schoolId === schoolId && r.staffId === staff.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => this.toLeaveRequestView(r));
    const transactions = this.transactionStore
      .filter((t) => t.schoolId === schoolId && t.staffId === staff.id && t.leaveYear === year)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const activeContract = this.getActiveContract(schoolId, staff.id);
    return {
      year,
      staffId: staff.id,
      staffNumber: staff.staffNumber,
      fullName: staff.fullName,
      workingDaysBasis: activeContract?.workingDaysBasis ?? 'MON_FRI',
      leaveScheme: activeContract?.leaveScheme ?? 'ACCRUAL_21_DAYS',
      balances,
      requests,
      transactions,
      policies: this.listPolicies(organizationId, schoolId),
    };
  }

  public getSelfLeaveSummary(schoolId: string, organizationId: string, userId: string, year: number) {
    const staff = this.db.tables.staffProfiles.find(
      (s) => s.deletedAt === null && s.schoolId === schoolId && s.userId === userId
    );
    if (!staff) {
      return {
        linked: false,
        year,
        balances: [] as StaffLeaveBalanceItem[],
        requests: [] as StaffLeaveRequestView[],
        transactions: [] as StaffLeaveTransactionRecord[],
      };
    }
    const detail = this.getStaffLeaveSummary(organizationId, schoolId, staff, year);
    return {
      linked: true,
      ...detail,
    };
  }

  // ---- Leave Working Days Preview ----
  public previewLeaveDays(input: {
    organizationId: string;
    schoolId: string;
    staffId?: string;
    category: StaffLeaveCategory;
    startDate: string;
    endDate: string;
    isHalfDay?: boolean;
  }) {
    if (input.endDate < input.startDate) {
      throw new ApiError(400, 'INVALID_LEAVE_DATES', 'End date cannot precede start date.');
    }
    const policy = this.getPolicy(input.organizationId, input.schoolId, input.category);
    const workingDaysBasis = input.staffId
      ? this.resolveWorkingDaysBasis(input.schoolId, input.staffId)
      : 'MON_FRI';
    const holidays = this.resolveHolidaysForRange(
      input.organizationId,
      input.schoolId,
      input.startDate,
      input.endDate
    );
    const calc = calculateWorkingLeaveDays({
      startDate: input.startDate,
      endDate: input.endDate,
      workingDaysBasis,
      publicHolidays: holidays,
      isHalfDay: input.isHalfDay,
      excludeWeekendsAndPublicHolidays: policy.excludeWeekendsAndPublicHolidays,
    });

    const staff = input.staffId
      ? this.db.tables.staffProfiles.find((s) => s.id === input.staffId && s.schoolId === input.schoolId)
      : undefined;
    const reqYear = Number(input.startDate.slice(0, 4));
    let sickSplitPreview: ReturnType<typeof splitSickLeaveDays> | null = null;
    if (input.category === 'SICK' && staff) {
      const bal = this.recomputeBalanceRecord(
        input.organizationId,
        input.schoolId,
        staff.id,
        reqYear,
        'SICK'
      );
      const usedSick = bal.takenPaidDays + bal.takenHalfPayDays + bal.takenUnpaidDays;
      sickSplitPreview = splitSickLeaveDays(
        calc.chargeableLeaveDays,
        usedSick,
        policy.sickFullPayDays,
        policy.sickHalfPayDays
      );
    }

    const requiresMedicalNote =
      input.category === 'SICK' &&
      policy.requiresMedicalNoteAfterDays > 0 &&
      calc.chargeableLeaveDays > policy.requiresMedicalNoteAfterDays;

    return {
      category: input.category,
      workingDaysBasis,
      excludeWeekendsAndPublicHolidays: policy.excludeWeekendsAndPublicHolidays,
      ...calc,
      requiresMedicalNote,
      requiresMedicalNoteAfterDays: policy.requiresMedicalNoteAfterDays,
      sickSplitPreview,
    };
  }

  // ---- Submit Leave Request ----
  public submitLeaveRequest(
    input: LeaveActorMeta & {
      organizationId: string;
      schoolId: string;
      staff: StaffProfileRecord;
      category: StaffLeaveCategory;
      startDate: string;
      endDate: string;
      isHalfDay?: boolean;
      reason: string;
      attachment?: StaffLeaveAttachmentRecord | null;
    }
  ): StaffLeaveRequestView {
    const policy = this.getPolicy(input.organizationId, input.schoolId, input.category);
    const workingDaysBasis = this.resolveWorkingDaysBasis(input.schoolId, input.staff.id);
    const holidays = this.resolveHolidaysForRange(
      input.organizationId,
      input.schoolId,
      input.startDate,
      input.endDate
    );

    const calc = calculateWorkingLeaveDays({
      startDate: input.startDate,
      endDate: input.endDate,
      workingDaysBasis,
      publicHolidays: holidays,
      isHalfDay: input.isHalfDay,
      excludeWeekendsAndPublicHolidays: policy.excludeWeekendsAndPublicHolidays,
    });

    if (calc.chargeableLeaveDays <= 0 || calc.chargeableLeaveDays > 180) {
      throw new ApiError(
        400,
        'NO_WORKING_LEAVE_DAYS',
        'Selected dates contain 0 chargeable leave days (only weekends/public holidays).'
      );
    }

    // Prevent overlapping PENDING or APPROVED leave requests
    const overlap = this.requestStore.find(
      (r) =>
        r.schoolId === input.schoolId &&
        r.staffId === input.staff.id &&
        (r.status === 'PENDING' || r.status === 'APPROVED') &&
        !(input.endDate < r.startDate || input.startDate > r.endDate)
    );
    if (overlap) {
      throw new ApiError(
        409,
        'OVERLAPPING_LEAVE_REQUEST',
        `Overlaps existing ${overlap.status.toLowerCase()} ${overlap.category.toLowerCase()} leave (${overlap.startDate} to ${overlap.endDate}).`
      );
    }

    // Kenyan Employment Act Sec. 30(2): medical certificate after >2 consecutive sick days
    if (
      input.category === 'SICK' &&
      policy.requiresMedicalNoteAfterDays > 0 &&
      calc.chargeableLeaveDays > policy.requiresMedicalNoteAfterDays &&
      !input.attachment
    ) {
      throw new ApiError(
        400,
        'MEDICAL_NOTE_REQUIRED',
        `A medical certificate is required for sick leave exceeding ${policy.requiresMedicalNoteAfterDays} working day(s).`
      );
    }

    const reqYear = Number(input.startDate.slice(0, 4));
    const bal = this.getAvailableBalanceItem(
      input.organizationId,
      input.schoolId,
      input.staff,
      reqYear,
      input.category
    );
    const availableAfterPending = roundLeaveDays(bal.remainingDays - bal.pendingDays);

    if (input.category === 'ANNUAL') {
      const scheme = this.resolveLeaveScheme(input.schoolId, input.staff);
      if (scheme === 'SCHOOL_TERM_RECESS' && availableAfterPending < calc.chargeableLeaveDays) {
        throw new ApiError(
          400,
          'TERM_RECESS_SCHEME',
          'Staff on School Term Recess leave scheme do not accrue regular monthly annual leave; apply for Compassionate, Sick, or Unpaid leave.'
        );
      }
      if (calc.chargeableLeaveDays > availableAfterPending) {
        throw new ApiError(
          400,
          'INSUFFICIENT_LEAVE_BALANCE',
          `Insufficient annual leave balance (${Math.max(0, availableAfterPending)} day(s) available after pending requests).`
        );
      }
    } else if (
      input.category === 'COMPASSIONATE' ||
      input.category === 'MATERNITY' ||
      input.category === 'PATERNITY' ||
      input.category === 'UNPAID'
    ) {
      if (calc.chargeableLeaveDays > availableAfterPending) {
        throw new ApiError(
          400,
          'INSUFFICIENT_LEAVE_BALANCE',
          `Insufficient ${input.category.toLowerCase()} leave allowance (${Math.max(0, availableAfterPending)} day(s) remaining).`
        );
      }
    }

    const campus = this.db.tables.campuses.find((c) => c.id === input.staff.campusId);
    const now = new Date().toISOString();
    const record: StaffLeaveRequestRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.staff.campusId,
      campusName: campus?.name ?? 'Campus',
      staffId: input.staff.id,
      staffNumber: input.staff.staffNumber,
      staffName: input.staff.fullName,
      userId: input.staff.userId ?? input.actorUserId,
      category: input.category,
      startDate: input.startDate,
      endDate: input.endDate,
      daysCount: calc.chargeableLeaveDays,
      isHalfDay: Boolean(input.isHalfDay),
      workingDaysBasis,
      chargeableLeaveDays: calc.chargeableLeaveDays,
      calendarDaysCount: calc.calendarDays,
      weekendDaysExcluded: calc.weekendDaysExcluded,
      publicHolidaysExcluded: calc.publicHolidaysExcluded,
      matchedHolidays: calc.matchedHolidays,
      paidDaysPortion: 0,
      halfPayDaysPortion: 0,
      unpaidDaysPortion: 0,
      effectiveUnpaidLeaveDays: 0,
      payrollDeductedInRunId: null,
      reason: input.reason.trim(),
      attachment: input.attachment ?? null,
      status: 'PENDING',
      reviewedBy: null,
      reviewedByName: null,
      reviewedAt: null,
      reviewNote: null,
      createdAt: now,
      updatedAt: now,
    };

    this.requestStore.push(record);
    this.recomputeBalanceRecord(
      input.organizationId,
      input.schoolId,
      input.staff.id,
      reqYear,
      input.category
    );
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.staff.campusId,
      actorUserId: input.actorUserId,
      action: 'staff.leave_request.submitted',
      entityType: 'staff_leave_request',
      entityId: record.id,
      metadata: {
        staffId: input.staff.id,
        category: record.category,
        startDate: record.startDate,
        endDate: record.endDate,
        chargeableLeaveDays: record.chargeableLeaveDays,
        weekendDaysExcluded: calc.weekendDaysExcluded,
        publicHolidaysExcluded: calc.publicHolidaysExcluded,
        isHalfDay: record.isHalfDay,
        hasAttachment: Boolean(record.attachment),
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    return this.toLeaveRequestView(record);
  }

  public reviewLeaveRequest(
    input: LeaveActorMeta & {
      organizationId: string;
      schoolId: string;
      leaveRequestId: string;
      allowedCampusIds: string[] | null;
      reviewerName: string;
      decision: 'APPROVE' | 'REJECT';
      reviewNote?: string;
    }
  ): StaffLeaveRequestView {
    const store = this.requestStore;
    const idx = store.findIndex(
      (r) => r.schoolId === input.schoolId && r.id === input.leaveRequestId
    );
    if (idx === -1) {
      throw new ApiError(404, 'LEAVE_REQUEST_NOT_FOUND', 'Leave request not found.');
    }
    const existing = store[idx];
    if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(existing.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this campus scope.');
    }
    if (existing.status !== 'PENDING') {
      throw new ApiError(
        409,
        'REQUEST_ALREADY_REVIEWED',
        `This leave request has already been ${existing.status.toLowerCase()}.`
      );
    }
    if (existing.userId === input.actorUserId) {
      throw new ApiError(
        403,
        'SELF_APPROVAL_FORBIDDEN',
        'You cannot approve or reject your own leave request.'
      );
    }

    const staff = this.db.tables.staffProfiles.find(
      (s) => s.id === existing.staffId && s.schoolId === input.schoolId
    );
    const reqYear = Number(existing.startDate.slice(0, 4));
    const chargeable = existing.chargeableLeaveDays ?? existing.daysCount;
    const now = new Date().toISOString();

    let paidDaysPortion = 0;
    let halfPayDaysPortion = 0;
    let unpaidDaysPortion = 0;
    let effectiveUnpaidLeaveDays = 0;

    if (input.decision === 'APPROVE') {
      const policy = this.getPolicy(input.organizationId, input.schoolId, existing.category);
      if (existing.category === 'UNPAID' || !policy.isPaid) {
        unpaidDaysPortion = chargeable;
        effectiveUnpaidLeaveDays = chargeable;
      } else if (existing.category === 'SICK') {
        const priorUsedSick = store
          .filter(
            (r) =>
              r.id !== existing.id &&
              r.schoolId === input.schoolId &&
              r.staffId === existing.staffId &&
              r.category === 'SICK' &&
              r.status === 'APPROVED' &&
              r.startDate.startsWith(`${reqYear}-`)
          )
          .reduce((sum, r) => sum + (r.chargeableLeaveDays ?? r.daysCount), 0);
        const split = splitSickLeaveDays(
          chargeable,
          priorUsedSick,
          policy.sickFullPayDays,
          policy.sickHalfPayDays
        );
        paidDaysPortion = split.fullPayDays;
        halfPayDaysPortion = split.halfPayDays;
        unpaidDaysPortion = split.unpaidDays;
        effectiveUnpaidLeaveDays = split.effectiveUnpaidDays;
      } else {
        if (existing.category === 'ANNUAL' && staff) {
          const bal = this.getAvailableBalanceItem(
            input.organizationId,
            input.schoolId,
            staff,
            reqYear,
            'ANNUAL'
          );
          if (chargeable > bal.remainingDays) {
            throw new ApiError(
              400,
              'INSUFFICIENT_LEAVE_BALANCE',
              `Cannot approve: staff has only ${bal.remainingDays} annual leave day(s) remaining.`
            );
          }
        }
        paidDaysPortion = chargeable;
      }
    }

    const nextStatus: StaffLeaveRequestStatus = input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const updated: StaffLeaveRequestRecord = {
      ...existing,
      chargeableLeaveDays: chargeable,
      paidDaysPortion,
      halfPayDaysPortion,
      unpaidDaysPortion,
      effectiveUnpaidLeaveDays,
      status: nextStatus,
      reviewedBy: input.actorUserId,
      reviewedByName: input.reviewerName,
      reviewedAt: now,
      reviewNote: input.reviewNote?.trim() || null,
      updatedAt: now,
    };
    store[idx] = updated;

    if (nextStatus === 'APPROVED' && staff) {
      if (paidDaysPortion > 0) {
        this.appendTransaction({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          staff,
          leaveYear: reqYear,
          leaveType: existing.category,
          transactionType: 'LEAVE_TAKEN_PAID',
          daysDelta: -paidDaysPortion,
          referenceId: updated.id,
          notes: `${existing.category} leave approved (${existing.startDate}..${existing.endDate})`,
          createdBy: input.actorUserId,
        });
      }
      if (halfPayDaysPortion > 0) {
        this.appendTransaction({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          staff,
          leaveYear: reqYear,
          leaveType: existing.category,
          transactionType: 'LEAVE_TAKEN_HALF_PAY',
          daysDelta: -halfPayDaysPortion,
          referenceId: updated.id,
          notes: `Half-pay sick leave approved (${existing.startDate}..${existing.endDate})`,
          createdBy: input.actorUserId,
        });
      }
      if (unpaidDaysPortion > 0) {
        this.appendTransaction({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          staff,
          leaveYear: reqYear,
          leaveType: existing.category,
          transactionType: 'LEAVE_TAKEN_UNPAID',
          daysDelta: -unpaidDaysPortion,
          referenceId: updated.id,
          notes: `Unpaid leave portion approved (${existing.startDate}..${existing.endDate})`,
          createdBy: input.actorUserId,
        });
      }
    }

    this.recomputeBalanceRecord(
      input.organizationId,
      input.schoolId,
      existing.staffId,
      reqYear,
      existing.category
    );
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      actorUserId: input.actorUserId,
      action:
        nextStatus === 'APPROVED'
          ? 'staff.leave_request.approved'
          : 'staff.leave_request.rejected',
      entityType: 'staff_leave_request',
      entityId: updated.id,
      metadata: {
        staffId: existing.staffId,
        category: existing.category,
        chargeableLeaveDays: chargeable,
        paidDaysPortion,
        halfPayDaysPortion,
        unpaidDaysPortion,
        effectiveUnpaidLeaveDays,
        reviewNote: updated.reviewNote,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: nextStatus === 'APPROVED' ? 'hr.leave_approved' : 'hr.leave_rejected',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      payload: {
        leaveRequestId: updated.id,
        staffId: existing.staffId,
        category: existing.category,
        chargeableLeaveDays: chargeable,
        effectiveUnpaidLeaveDays,
      },
    });

    return this.toLeaveRequestView(updated);
  }

  public cancelSelfLeaveRequest(
    actor: LeaveActorMeta,
    organizationId: string,
    schoolId: string,
    requestId: string
  ): StaffLeaveRequestView {
    const idx = this.requestStore.findIndex(
      (r) => r.schoolId === schoolId && r.id === requestId
    );
    if (idx === -1) {
      throw new ApiError(404, 'LEAVE_REQUEST_NOT_FOUND', 'Leave request not found.');
    }
    const existing = this.requestStore[idx];
    if (existing.userId !== actor.actorUserId) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'You can only cancel your own leave requests.');
    }
    if (existing.status !== 'PENDING') {
      throw new ApiError(409, 'REQUEST_ALREADY_REVIEWED', 'Only pending leave requests can be cancelled.');
    }
    const now = new Date().toISOString();
    const updated: StaffLeaveRequestRecord = {
      ...existing,
      status: 'CANCELLED',
      updatedAt: now,
    };
    this.requestStore[idx] = updated;
    const reqYear = Number(existing.startDate.slice(0, 4));
    this.recomputeBalanceRecord(organizationId, schoolId, existing.staffId, reqYear, existing.category);
    this.db.flushStaffState();

    this.audit.record({
      organizationId,
      schoolId,
      campusId: existing.campusId,
      actorUserId: actor.actorUserId,
      action: 'staff.leave_request.cancelled',
      entityType: 'staff_leave_request',
      entityId: updated.id,
      metadata: { staffId: existing.staffId, category: existing.category },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });
    return this.toLeaveRequestView(updated);
  }

  // ---- Monthly Accruals & Adjustments ----
  public runMonthlyAccruals(
    input: LeaveActorMeta & {
      organizationId: string;
      schoolId: string;
      year: number;
      month: number;
    }
  ) {
    const annualPolicy = this.getPolicy(input.organizationId, input.schoolId, 'ANNUAL');
    const activeStaff = this.db.tables.staffProfiles.filter(
      (s) => s.deletedAt === null && s.schoolId === input.schoolId
    );
    const results: Array<{
      staffId: string;
      staffNumber: string;
      fullName: string;
      accruedDays: number;
      status: 'ACCRUED' | 'ALREADY_ACCRUED' | 'SKIPPED';
      reason?: string;
    }> = [];

    let accruedCount = 0;
    let skippedCount = 0;
    let totalDaysAccrued = 0;

    for (const s of activeStaff) {
      const alreadyExists = this.transactionStore.some(
        (t) =>
          t.schoolId === input.schoolId &&
          t.staffId === s.id &&
          t.leaveYear === input.year &&
          t.periodMonth === input.month &&
          t.leaveType === 'ANNUAL' &&
          t.transactionType === 'MONTHLY_ACCRUAL'
      );
      if (alreadyExists) {
        skippedCount += 1;
        results.push({
          staffId: s.id,
          staffNumber: s.staffNumber,
          fullName: s.fullName,
          accruedDays: 0,
          status: 'ALREADY_ACCRUED',
          reason: 'Monthly accrual already posted for this period',
        });
        continue;
      }

      const activeContract = this.getActiveContract(input.schoolId, s.id);
      const leaveScheme = activeContract?.leaveScheme ?? 'ACCRUAL_21_DAYS';
      const exitCase = this.exitCaseStore.find(
        (ex) =>
          ex.schoolId === input.schoolId &&
          ex.staffId === s.id &&
          ex.status !== 'CANCELLED'
      );
      const exitDate = exitCase?.exitDate ?? activeContract?.endDate ?? s.contractEndDate ?? null;

      const calc = calculateMonthlyLeaveAccrual({
        annualEntitlementDays: annualPolicy.annualEntitlementDays,
        accrualMethod: annualPolicy.accrualMethod,
        leaveScheme,
        staffStatus: s.status,
        year: input.year,
        month: input.month,
        hireDate: s.hireDate,
        exitDate,
      });

      if (calc.accruedDays <= 0) {
        skippedCount += 1;
        results.push({
          staffId: s.id,
          staffNumber: s.staffNumber,
          fullName: s.fullName,
          accruedDays: 0,
          status: 'SKIPPED',
          reason: calc.skippedReason ?? 'Zero prorated days',
        });
        continue;
      }

      this.appendTransaction({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        staff: s,
        leaveYear: input.year,
        leaveType: 'ANNUAL',
        transactionType: 'MONTHLY_ACCRUAL',
        daysDelta: calc.accruedDays,
        periodMonth: input.month,
        notes: `Monthly annual leave accrual (${input.year}-${String(input.month).padStart(2, '0')}, ${calc.activeDaysInMonth}/${calc.daysInMonth}d)`,
        createdBy: input.actorUserId,
      });
      accruedCount += 1;
      totalDaysAccrued = roundLeaveDays(totalDaysAccrued + calc.accruedDays);
      results.push({
        staffId: s.id,
        staffNumber: s.staffNumber,
        fullName: s.fullName,
        accruedDays: calc.accruedDays,
        status: 'ACCRUED',
      });
    }

    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: null,
      actorUserId: input.actorUserId,
      action: 'hr.leave_accruals.run',
      entityType: 'staff_leave_transaction',
      entityId: null,
      metadata: {
        year: input.year,
        month: input.month,
        accruedCount,
        skippedCount,
        totalDaysAccrued,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return {
      year: input.year,
      month: input.month,
      accruedCount,
      skippedCount,
      totalDaysAccrued,
      items: results,
    };
  }

  public adjustLeaveBalance(
    input: LeaveActorMeta & {
      organizationId: string;
      schoolId: string;
      staff: StaffProfileRecord;
      leaveYear: number;
      leaveType: StaffLeaveCategory;
      daysDelta: number;
      transactionType: 'OPENING_CARRYOVER' | 'MANUAL_ADJUSTMENT';
      notes: string;
    }
  ) {
    const tx = this.appendTransaction({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      staff: input.staff,
      leaveYear: input.leaveYear,
      leaveType: input.leaveType,
      transactionType: input.transactionType,
      daysDelta: input.daysDelta,
      notes: input.notes.trim(),
      createdBy: input.actorUserId,
    });
    const balance = this.getAvailableBalanceItem(
      input.organizationId,
      input.schoolId,
      input.staff,
      input.leaveYear,
      input.leaveType
    );
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.staff.campusId,
      actorUserId: input.actorUserId,
      action: 'hr.leave_balance.adjusted',
      entityType: 'staff_leave_transaction',
      entityId: tx.id,
      metadata: {
        staffId: input.staff.id,
        leaveYear: input.leaveYear,
        leaveType: input.leaveType,
        daysDelta: input.daysDelta,
        transactionType: input.transactionType,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return { transaction: tx, balance };
  }

  public listLeaveTransactions(
    schoolId: string,
    filters?: { staffId?: string; year?: number; leaveType?: StaffLeaveCategory }
  ): StaffLeaveTransactionRecord[] {
    return this.transactionStore
      .filter((t) => t.schoolId === schoolId)
      .filter((t) => !filters?.staffId || t.staffId === filters.staffId)
      .filter((t) => !filters?.year || t.leaveYear === filters.year)
      .filter((t) => !filters?.leaveType || t.leaveType === filters.leaveType)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // ---- Direct Payroll Integration Hooks ----
  public getPayrollUnpaidLeaveInputs(
    schoolId: string,
    periodYear: number,
    periodMonth: number
  ): Map<string, HrPayrollUnpaidLeaveInput> {
    const school = this.db.tables.schools.find((s) => s.id === schoolId && s.deletedAt === null);
    const organizationId = school?.organizationId ?? '';
    const map = new Map<string, HrPayrollUnpaidLeaveInput>();

    const staffList = this.db.tables.staffProfiles.filter(
      (s) => s.deletedAt === null && s.schoolId === schoolId
    );
    for (const s of staffList) {
      const annualBal = this.getAvailableBalanceItem(
        organizationId || s.organizationId,
        schoolId,
        s,
        periodYear,
        'ANNUAL'
      );
      map.set(s.id, {
        staffId: s.id,
        effectiveUnpaidLeaveDays: 0,
        halfPaySickDays: 0,
        unpaidOnlyDays: 0,
        deductedLeaveRequestIds: [],
        annualLeaveBalanceDays: annualBal.remainingDays,
        breakdown: [],
      });
    }

    const approvedUnpaidRequests = this.requestStore.filter(
      (r) =>
        r.schoolId === schoolId &&
        r.status === 'APPROVED' &&
        !r.payrollDeductedInRunId &&
        (r.effectiveUnpaidLeaveDays ?? (r.category === 'UNPAID' ? r.chargeableLeaveDays ?? r.daysCount : 0)) > 0
    );

    for (const req of approvedUnpaidRequests) {
      const policy = this.getPolicy(req.organizationId, schoolId, req.category);
      const holidays = this.resolveHolidaysForRange(
        req.organizationId,
        schoolId,
        req.startDate,
        req.endDate
      );
      const totalChargeable = req.chargeableLeaveDays ?? req.daysCount;
      const totalEffectiveUnpaid =
        req.effectiveUnpaidLeaveDays ?? (req.category === 'UNPAID' ? totalChargeable : 0);
      const totalHalfPay = req.halfPayDaysPortion ?? 0;

      const overlap = calculateOverlappingLeavePortionForPeriod({
        requestStartDate: req.startDate,
        requestEndDate: req.endDate,
        periodYear,
        periodMonth,
        workingDaysBasis: req.workingDaysBasis ?? this.resolveWorkingDaysBasis(schoolId, req.staffId),
        publicHolidays: holidays,
        isHalfDay: req.isHalfDay,
        excludeWeekendsAndPublicHolidays: policy.excludeWeekendsAndPublicHolidays,
        totalChargeableDays: totalChargeable,
        totalEffectiveUnpaidDays: totalEffectiveUnpaid,
        totalHalfPayDays: totalHalfPay,
      });

      if (!overlap.overlaps || overlap.periodEffectiveUnpaidDays <= 0) continue;

      const current = map.get(req.staffId) ?? {
        staffId: req.staffId,
        effectiveUnpaidLeaveDays: 0,
        halfPaySickDays: 0,
        unpaidOnlyDays: 0,
        deductedLeaveRequestIds: [],
        annualLeaveBalanceDays: null,
        breakdown: [],
      };
      current.effectiveUnpaidLeaveDays = roundLeaveDays(
        current.effectiveUnpaidLeaveDays + overlap.periodEffectiveUnpaidDays
      );
      current.halfPaySickDays = roundLeaveDays(current.halfPaySickDays + overlap.periodHalfPayDays);
      current.unpaidOnlyDays = roundLeaveDays(
        current.effectiveUnpaidLeaveDays - current.halfPaySickDays * 0.5
      );
      current.deductedLeaveRequestIds.push(req.id);
      current.breakdown.push({
        requestId: req.id,
        category: req.category,
        startDate: overlap.periodStartDate,
        endDate: overlap.periodEndDate,
        chargeableDays: overlap.periodChargeableDays,
        effectiveUnpaidDays: overlap.periodEffectiveUnpaidDays,
        halfPayDays: overlap.periodHalfPayDays,
      });
      map.set(req.staffId, current);
    }

    return map;
  }

  public lockLeaveRequestsInPayrollRun(
    schoolId: string,
    leaveRequestIds: ReadonlyArray<string>,
    runId: string
  ): void {
    if (leaveRequestIds.length === 0) return;
    const idSet = new Set(leaveRequestIds);
    let changed = false;
    const now = new Date().toISOString();
    for (let i = 0; i < this.requestStore.length; i += 1) {
      const r = this.requestStore[i];
      if (r.schoolId === schoolId && idSet.has(r.id) && !r.payrollDeductedInRunId) {
        this.requestStore[i] = { ...r, payrollDeductedInRunId: runId, updatedAt: now };
        changed = true;
      }
    }
    if (changed) this.db.flushStaffState();
  }

  public releaseLeaveRequestsForVoidedRun(schoolId: string, runId: string): void {
    let changed = false;
    const now = new Date().toISOString();
    for (let i = 0; i < this.requestStore.length; i += 1) {
      const r = this.requestStore[i];
      if (r.schoolId === schoolId && r.payrollDeductedInRunId === runId) {
        this.requestStore[i] = { ...r, payrollDeductedInRunId: null, updatedAt: now };
        changed = true;
      }
    }
    if (changed) this.db.flushStaffState();
  }
}
