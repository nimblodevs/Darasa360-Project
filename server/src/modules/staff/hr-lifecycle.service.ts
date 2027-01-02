import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import { computeLeaveEncashmentCents, roundLeaveDays } from './engines/leave-calculator.engine.ts';
import type { LeaveManagementService } from './leave-management.service.ts';
import type {
  ExitCaseStatus,
  ExitClearanceItem,
  ExitType,
  HrPayrollExitSettlementInput,
  StaffContractLeaveScheme,
  StaffContractRecord,
  StaffContractStatus,
  StaffContractType,
  StaffExitCaseRecord,
  StaffProfileRecord,
  WorkingDaysBasis,
} from './staff.types.ts';

export interface LifecycleActorMeta {
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

const DEFAULT_CLEARANCE_ITEMS: Array<{ key: string; label: string }> = [
  { key: 'LAPTOP_DEVICES', label: 'Return school laptop, tablet, keys & ID badge' },
  { key: 'TEACHING_RECORDS', label: 'Handover lesson plans, markbooks & lab/library items' },
  { key: 'FINANCE_IMPREST', label: 'Clear staff imprest, salary advances & Sacco obligations' },
  { key: 'IT_REVOCATION', label: 'Confirm IT & portal access revocation date scheduled' },
];

export class HrLifecycleService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus,
    private readonly leaveManager: LeaveManagementService
  ) {}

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

  public listContracts(schoolId: string, staffId: string): StaffContractRecord[] {
    return this.contractStore
      .filter((c) => c.schoolId === schoolId && c.staffId === staffId)
      .sort((a, b) => b.startDate.localeCompare(a.startDate));
  }

  public createAndActivateContract(
    input: LifecycleActorMeta & {
      organizationId: string;
      schoolId: string;
      staff: StaffProfileRecord;
      contractType: StaffContractType;
      workingDaysBasis: WorkingDaysBasis;
      leaveScheme: StaffContractLeaveScheme;
      jobTitle: string;
      department?: string | null;
      reportingToStaffId?: string | null;
      basicSalaryCents?: number | null;
      startDate: string;
      endDate?: string | null;
      probationEndDate?: string | null;
      noticePeriodDays: number;
      notes?: string | null;
    }
  ): StaffContractRecord {
    const now = new Date().toISOString();

    // Mark any prior ACTIVE contract as SUPERSEDED
    for (let i = 0; i < this.contractStore.length; i += 1) {
      const c = this.contractStore[i];
      if (c.schoolId === input.schoolId && c.staffId === input.staff.id && c.status === 'ACTIVE') {
        this.contractStore[i] = { ...c, status: 'SUPERSEDED', updatedAt: now };
      }
    }

    const supervisor = input.reportingToStaffId
      ? this.db.tables.staffProfiles.find((s) => s.id === input.reportingToStaffId && s.deletedAt === null)
      : null;

    const existingCount = this.contractStore.filter((c) => c.schoolId === input.schoolId).length + 1;
    const contractNumber = `CTR-${input.startDate.slice(0, 4)}-${String(existingCount).padStart(4, '0')}`;

    const record: StaffContractRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      staffId: input.staff.id,
      contractNumber,
      contractType: input.contractType,
      workingDaysBasis: input.workingDaysBasis,
      leaveScheme: input.leaveScheme,
      jobTitle: input.jobTitle.trim(),
      department: input.department?.trim() || null,
      reportingToStaffId: supervisor?.id ?? input.reportingToStaffId ?? null,
      reportingToName: supervisor?.fullName ?? null,
      basicSalaryCents: input.basicSalaryCents ?? null,
      startDate: input.startDate,
      endDate: input.endDate ?? null,
      probationEndDate: input.probationEndDate ?? null,
      noticePeriodDays: input.noticePeriodDays,
      status: 'ACTIVE',
      notes: input.notes?.trim() || null,
      createdBy: input.actorUserId,
      createdAt: now,
      updatedAt: now,
    };

    this.contractStore.push(record);

    // Sync headline employment dates & designation onto StaffProfileRecord cleanly
    const staffIdx = this.db.tables.staffProfiles.findIndex((s) => s.id === input.staff.id);
    if (staffIdx !== -1) {
      const current = this.db.tables.staffProfiles[staffIdx];
      this.db.tables.staffProfiles[staffIdx] = {
        ...current,
        designation: record.jobTitle,
        department: record.department ?? current.department,
        hireDate: current.hireDate ?? record.startDate,
        contractEndDate: record.endDate ?? current.contractEndDate,
        probationEndDate: record.probationEndDate ?? current.probationEndDate,
        reportingTo: record.reportingToName ?? current.reportingTo,
        updatedAt: now,
      };
    }

    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.staff.campusId,
      actorUserId: input.actorUserId,
      action: 'hr.contract.activated',
      entityType: 'staff_contract',
      entityId: record.id,
      metadata: {
        staffId: input.staff.id,
        contractNumber,
        contractType: record.contractType,
        workingDaysBasis: record.workingDaysBasis,
        leaveScheme: record.leaveScheme,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'hr.contract_activated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.staff.campusId,
      payload: {
        contractId: record.id,
        staffId: input.staff.id,
        contractType: record.contractType,
        workingDaysBasis: record.workingDaysBasis,
        leaveScheme: record.leaveScheme,
      },
    });

    return record;
  }

  public terminateActiveContract(schoolId: string, staffId: string, status: StaffContractStatus = 'TERMINATED'): void {
    const now = new Date().toISOString();
    let changed = false;
    for (let i = 0; i < this.contractStore.length; i += 1) {
      const c = this.contractStore[i];
      if (c.schoolId === schoolId && c.staffId === staffId && c.status === 'ACTIVE') {
        this.contractStore[i] = { ...c, status, updatedAt: now };
        changed = true;
      }
    }
    if (changed) this.db.flushStaffState();
  }

  // ---- Offboarding & Exit Cases ----
  public listExitCases(
    schoolId: string,
    allowedCampusIds: string[] | null,
    staffId?: string
  ): StaffExitCaseRecord[] {
    return this.exitCaseStore
      .filter((ex) => ex.schoolId === schoolId)
      .filter((ex) => allowedCampusIds === null || allowedCampusIds.includes(ex.campusId))
      .filter((ex) => !staffId || ex.staffId === staffId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  private resolveStaffMonthlyBasicSalaryCents(schoolId: string, staffId: string): number {
    const activeContract = this.contractStore.find(
      (c) => c.schoolId === schoolId && c.staffId === staffId && c.status === 'ACTIVE'
    );
    if (activeContract?.basicSalaryCents && activeContract.basicSalaryCents > 0) {
      return activeContract.basicSalaryCents;
    }
    const payrollState = this.db.tables.payroll as
      | { configs?: Array<{ schoolId: string; staffId: string; basicSalaryCents: number; deletedAt?: string | null }> }
      | undefined;
    const cfg = payrollState?.configs?.find(
      (p) => p.schoolId === schoolId && p.staffId === staffId && !p.deletedAt
    );
    return cfg?.basicSalaryCents ?? 0;
  }

  public initiateExitCase(
    input: LifecycleActorMeta & {
      organizationId: string;
      schoolId: string;
      staff: StaffProfileRecord;
      exitType: ExitType;
      exitDate: string;
      noticePeriodDays: number;
      noticeWaived: boolean;
      reason?: string | null;
    }
  ): StaffExitCaseRecord {
    const existingActive = this.exitCaseStore.find(
      (ex) =>
        ex.schoolId === input.schoolId &&
        ex.staffId === input.staff.id &&
        ex.status !== 'CANCELLED'
    );
    if (existingActive) {
      throw new ApiError(
        409,
        'EXIT_CASE_ALREADY_EXISTS',
        `An active offboarding case (${existingActive.status}) already exists for ${input.staff.fullName}.`
      );
    }

    const exitYear = Number(input.exitDate.slice(0, 4));
    const exitMonth = Number(input.exitDate.slice(5, 7));
    const daysInExitMonth = new Date(Date.UTC(exitYear, exitMonth, 0)).getUTCDate();
    const annualBalance = this.leaveManager.getAvailableBalanceItem(
      input.organizationId,
      input.schoolId,
      input.staff,
      exitYear,
      'ANNUAL'
    );
    const unusedAnnualLeaveDays = Math.max(0, roundLeaveDays(annualBalance.remainingDays));
    const basicSalaryCents = this.resolveStaffMonthlyBasicSalaryCents(input.schoolId, input.staff.id);
    const estimatedLeaveEncashmentCents = computeLeaveEncashmentCents({
      basicSalaryCents,
      totalPeriodDays: daysInExitMonth,
      unusedAnnualLeaveDays,
    });

    const now = new Date().toISOString();
    const record: StaffExitCaseRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.staff.campusId,
      staffId: input.staff.id,
      staffNumber: input.staff.staffNumber,
      staffName: input.staff.fullName,
      exitType: input.exitType,
      exitDate: input.exitDate,
      noticePeriodDays: input.noticePeriodDays,
      noticeWaived: input.noticeWaived,
      reason: input.reason?.trim() || null,
      clearanceItems: DEFAULT_CLEARANCE_ITEMS.map((item) => ({
        key: item.key,
        label: item.label,
        completed: false,
        completedAt: null,
        completedBy: null,
        notes: null,
      })),
      unusedAnnualLeaveDays,
      basicSalaryCents: basicSalaryCents > 0 ? basicSalaryCents : null,
      estimatedLeaveEncashmentCents,
      status: 'INITIATED',
      settledPayrollRunId: null,
      settledAt: null,
      createdBy: input.actorUserId,
      createdAt: now,
      updatedAt: now,
    };

    this.exitCaseStore.push(record);

    // Sync contractEndDate so payroll proration picks up exit date
    const staffIdx = this.db.tables.staffProfiles.findIndex((s) => s.id === input.staff.id);
    if (staffIdx !== -1) {
      this.db.tables.staffProfiles[staffIdx] = {
        ...this.db.tables.staffProfiles[staffIdx],
        contractEndDate: input.exitDate,
        updatedAt: now,
      };
    }

    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.staff.campusId,
      actorUserId: input.actorUserId,
      action: 'hr.offboarding.initiated',
      entityType: 'staff_exit_case',
      entityId: record.id,
      metadata: {
        staffId: input.staff.id,
        exitType: record.exitType,
        exitDate: record.exitDate,
        unusedAnnualLeaveDays,
        estimatedLeaveEncashmentCents,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'hr.staff_offboarded',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.staff.campusId,
      payload: {
        exitCaseId: record.id,
        staffId: input.staff.id,
        exitType: record.exitType,
        exitDate: record.exitDate,
        unusedAnnualLeaveDays,
        estimatedLeaveEncashmentCents,
      },
    });

    return record;
  }

  public updateExitClearance(
    input: LifecycleActorMeta & {
      organizationId: string;
      schoolId: string;
      exitCaseId: string;
      allowedCampusIds: string[] | null;
      clearanceItems?: Array<{ key: string; label: string; completed: boolean; notes?: string | null }>;
      status?: 'INITIATED' | 'CLEARED' | 'CANCELLED';
    }
  ): StaffExitCaseRecord {
    const idx = this.exitCaseStore.findIndex(
      (ex) => ex.schoolId === input.schoolId && ex.id === input.exitCaseId
    );
    if (idx === -1) {
      throw new ApiError(404, 'EXIT_CASE_NOT_FOUND', 'Offboarding exit case not found.');
    }
    const existing = this.exitCaseStore[idx];
    if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(existing.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this campus scope.');
    }
    if (existing.status === 'SETTLED_IN_PAYROLL') {
      throw new ApiError(409, 'EXIT_ALREADY_SETTLED', 'Exit settlement has already been paid in payroll.');
    }
    if (existing.status === 'FINALIZED') {
      throw new ApiError(409, 'EXIT_ALREADY_FINALIZED', 'Exit case has already been finalized.');
    }

    const now = new Date().toISOString();
    const prevByKey = new Map(existing.clearanceItems.map((c) => [c.key, c]));
    const nextClearance: ExitClearanceItem[] = input.clearanceItems
      ? input.clearanceItems.map((item) => {
          const prev = prevByKey.get(item.key);
          return {
            key: item.key,
            label: item.label,
            completed: item.completed,
            completedAt: item.completed ? (prev?.completed ? prev.completedAt ?? now : now) : null,
            completedBy: item.completed ? (prev?.completed ? prev.completedBy ?? input.actorUserId : input.actorUserId) : null,
            notes: item.notes ?? prev?.notes ?? null,
          };
        })
      : existing.clearanceItems;

    const allCompleted = nextClearance.length > 0 && nextClearance.every((c) => c.completed);
    const nextStatus: ExitCaseStatus =
      input.status ?? (allCompleted ? 'CLEARED' : 'INITIATED');

    const updated: StaffExitCaseRecord = {
      ...existing,
      clearanceItems: nextClearance,
      status: nextStatus,
      updatedAt: now,
    };
    this.exitCaseStore[idx] = updated;
    if (nextStatus === 'CLEARED') {
      this.terminateActiveContract(input.schoolId, existing.staffId, 'TERMINATED');
    }
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      actorUserId: input.actorUserId,
      action: 'hr.offboarding.updated',
      entityType: 'staff_exit_case',
      entityId: updated.id,
      metadata: { staffId: existing.staffId, status: updated.status },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return updated;
  }

  public finalizeExitCase(
    input: LifecycleActorMeta & {
      organizationId: string;
      schoolId: string;
      exitCaseId: string;
      allowedCampusIds: string[] | null;
      finalizationNotes?: string | null;
      overrideIncompleteClearance?: boolean;
    }
  ): StaffExitCaseRecord {
    const idx = this.exitCaseStore.findIndex(
      (ex) => ex.schoolId === input.schoolId && ex.id === input.exitCaseId
    );
    if (idx === -1) {
      throw new ApiError(404, 'EXIT_CASE_NOT_FOUND', 'Offboarding exit case not found.');
    }
    const existing = this.exitCaseStore[idx];
    if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(existing.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this campus scope.');
    }
    if (existing.status === 'CANCELLED') {
      throw new ApiError(409, 'EXIT_CANCELLED', 'Cancelled exit cases cannot be finalized.');
    }
    if (existing.status === 'FINALIZED') {
      throw new ApiError(409, 'EXIT_ALREADY_FINALIZED', 'Exit case has already been finalized.');
    }
    const pendingItems = existing.clearanceItems.filter((c) => !c.completed);
    if (pendingItems.length > 0 && !input.overrideIncompleteClearance) {
      throw new ApiError(
        409,
        'CLEARANCE_INCOMPLETE',
        `Complete all ${pendingItems.length} remaining clearance ${pendingItems.length === 1 ? 'item' : 'items'} before finalizing.`
      );
    }

    const now = new Date().toISOString();
    // 1. Terminate active contract
    this.terminateActiveContract(input.schoolId, existing.staffId, 'TERMINATED');

    // 2. Mark staff profile inactive & sync contract end date
    let revokedSessionCount = 0;
    const staffIdx = this.db.tables.staffProfiles.findIndex((s) => s.id === existing.staffId);
    if (staffIdx !== -1) {
      const staff = this.db.tables.staffProfiles[staffIdx];
      this.db.tables.staffProfiles[staffIdx] = {
        ...staff,
        status: 'INACTIVE',
        contractEndDate: existing.exitDate,
        updatedAt: now,
      };
      // 3. Revoke active portal login sessions for linked user
      if (staff.userId) {
        for (let s = 0; s < this.db.tables.sessions.length; s += 1) {
          const sess = this.db.tables.sessions[s];
          if (sess.userId === staff.userId && !sess.revokedAt) {
            this.db.tables.sessions[s] = { ...sess, revokedAt: now };
            revokedSessionCount += 1;
          }
        }
      }
    }

    const updated: StaffExitCaseRecord = {
      ...existing,
      status: 'FINALIZED',
      finalizedAt: now,
      finalizedBy: input.actorUserId,
      finalizationNotes: input.finalizationNotes?.trim() || null,
      revokedSessionCount,
      updatedAt: now,
    };
    this.exitCaseStore[idx] = updated;
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      actorUserId: input.actorUserId,
      action: 'hr.offboarding.finalized',
      entityType: 'staff_exit_case',
      entityId: updated.id,
      metadata: {
        staffId: existing.staffId,
        revokedSessionCount,
        overrideIncompleteClearance: Boolean(input.overrideIncompleteClearance && pendingItems.length > 0),
        finalizationNotes: updated.finalizationNotes,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    this.events.emit({
      name: 'hr.exit_finalized',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      payload: {
        exitCaseId: updated.id,
        staffId: existing.staffId,
        exitType: updated.exitType,
        exitDate: updated.exitDate,
        revokedSessionCount,
      },
    });

    return updated;
  }

  // ---- Payroll Integration Hooks for Exit Settlement / Encashment ----
  public getPayrollExitSettlementInputs(
    schoolId: string,
    periodYear: number,
    periodMonth: number
  ): Map<string, HrPayrollExitSettlementInput> {
    const daysInMonth = new Date(Date.UTC(periodYear, periodMonth, 0)).getUTCDate();
    const monthStart = `${periodYear}-${String(periodMonth).padStart(2, '0')}-01`;
    const monthEnd = `${periodYear}-${String(periodMonth).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;

    const map = new Map<string, HrPayrollExitSettlementInput>();
    for (const ex of this.exitCaseStore) {
      if (ex.schoolId !== schoolId) continue;
      if (ex.status === 'CANCELLED' || ex.status === 'SETTLED_IN_PAYROLL') continue;
      if (ex.exitDate > monthEnd) continue;
      if (ex.exitDate < monthStart && ex.settledPayrollRunId) continue;

      map.set(ex.staffId, {
        exitCaseId: ex.id,
        staffId: ex.staffId,
        exitType: ex.exitType,
        exitDate: ex.exitDate,
        unusedAnnualLeaveDays: ex.unusedAnnualLeaveDays,
        estimatedLeaveEncashmentCents: ex.estimatedLeaveEncashmentCents,
      });
    }
    return map;
  }

  public markExitCasesSettledInPayroll(
    schoolId: string,
    staffIds: ReadonlyArray<string>,
    runId: string,
    actorUserId: string
  ): void {
    if (staffIds.length === 0) return;
    const staffSet = new Set(staffIds);
    const now = new Date().toISOString();
    let changed = false;
    for (let i = 0; i < this.exitCaseStore.length; i += 1) {
      const ex = this.exitCaseStore[i];
      if (
        ex.schoolId === schoolId &&
        staffSet.has(ex.staffId) &&
        (ex.status === 'INITIATED' || ex.status === 'CLEARED') &&
        !ex.settledPayrollRunId
      ) {
        this.exitCaseStore[i] = {
          ...ex,
          status: 'SETTLED_IN_PAYROLL',
          settledPayrollRunId: runId,
          settledAt: now,
          updatedAt: now,
        };
        if (ex.unusedAnnualLeaveDays > 0) {
          const staff = this.db.tables.staffProfiles.find((s) => s.id === ex.staffId);
          if (staff) {
            this.leaveManager.appendTransaction({
              organizationId: ex.organizationId,
              schoolId: ex.schoolId,
              staff,
              leaveYear: Number(ex.exitDate.slice(0, 4)),
              leaveType: 'ANNUAL',
              transactionType: 'ENCASHMENT_DEBIT',
              daysDelta: -ex.unusedAnnualLeaveDays,
              referenceId: runId,
              notes: `Leave encashment settled in payroll run ${runId}`,
              createdBy: actorUserId,
            });
          }
        }
        changed = true;
      }
    }
    if (changed) this.db.flushStaffState();
  }

  public releaseExitCasesForVoidedRun(schoolId: string, runId: string): void {
    let changed = false;
    const now = new Date().toISOString();
    for (let i = 0; i < this.exitCaseStore.length; i += 1) {
      const ex = this.exitCaseStore[i];
      if (ex.schoolId === schoolId && ex.settledPayrollRunId === runId) {
        this.exitCaseStore[i] = {
          ...ex,
          status: ex.clearanceItems.every((c) => c.completed) ? 'CLEARED' : 'INITIATED',
          settledPayrollRunId: null,
          settledAt: null,
          updatedAt: now,
        };
        if (ex.unusedAnnualLeaveDays > 0) {
          const staff = this.db.tables.staffProfiles.find((s) => s.id === ex.staffId);
          if (staff) {
            this.leaveManager.appendTransaction({
              organizationId: ex.organizationId,
              schoolId: ex.schoolId,
              staff,
              leaveYear: Number(ex.exitDate.slice(0, 4)),
              leaveType: 'ANNUAL',
              transactionType: 'MANUAL_ADJUSTMENT',
              daysDelta: ex.unusedAnnualLeaveDays,
              referenceId: runId,
              notes: `Reversed leave encashment debit after voiding payroll run ${runId}`,
              createdBy: null,
            });
          }
        }
        changed = true;
      }
    }
    if (changed) this.db.flushStaffState();
  }
}
