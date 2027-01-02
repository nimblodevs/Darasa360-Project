import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import type { LifecycleActorMeta } from './hr-lifecycle.service.ts';
import type {
  StaffAppraisalCompetency,
  StaffAppraisalRecord,
  StaffAppraisalStatus,
  StaffAppraisalType,
  StaffDisciplinaryCaseRecord,
  StaffDisciplinaryCategory,
  StaffDisciplinaryOutcome,
  StaffDisciplinarySelfView,
  StaffDisciplinarySeverity,
  StaffDisciplinaryStatus,
  StaffProfileRecord,
} from './staff.types.ts';

function roundRating(val: number): number {
  return Math.max(1, Math.min(5, Math.round(val * 10) / 10));
}

function toSelfServiceDisciplinaryView(
  c: StaffDisciplinaryCaseRecord
): StaffDisciplinarySelfView {
  const { investigationNotes: _hidden, reportedByUserId: _hiddenId, ...rest } = c;
  return rest;
}

export class HrPerformanceService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  private get appraisalStore(): StaffAppraisalRecord[] {
    const tables = this.db.tables as { staffAppraisals?: StaffAppraisalRecord[] };
    if (!Array.isArray(tables.staffAppraisals)) tables.staffAppraisals = [];
    return tables.staffAppraisals;
  }

  private get disciplinaryStore(): StaffDisciplinaryCaseRecord[] {
    const tables = this.db.tables as { staffDisciplinaryCases?: StaffDisciplinaryCaseRecord[] };
    if (!Array.isArray(tables.staffDisciplinaryCases)) tables.staffDisciplinaryCases = [];
    return tables.staffDisciplinaryCases;
  }

  private resolveUserName(userId: string | null | undefined): string | null {
    if (!userId) return null;
    const u = this.db.tables.users.find((x) => x.id === userId);
    return u ? u.fullName : null;
  }

  // ---- Appraisals ----
  public listAppraisals(
    schoolId: string,
    allowedCampusIds: string[] | null,
    filters?: { staffId?: string; cycleYear?: number; status?: StaffAppraisalStatus }
  ): StaffAppraisalRecord[] {
    return this.appraisalStore
      .filter((a) => {
        if (a.schoolId !== schoolId) return false;
        if (allowedCampusIds !== null && !allowedCampusIds.includes(a.campusId)) return false;
        if (filters?.staffId && a.staffId !== filters.staffId) return false;
        if (filters?.cycleYear && a.cycleYear !== filters.cycleYear) return false;
        if (filters?.status && a.status !== filters.status) return false;
        return true;
      })
      .sort((a, b) => b.cycleYear - a.cycleYear || b.updatedAt.localeCompare(a.updatedAt));
  }

  public createAppraisal(
    input: LifecycleActorMeta & {
      organizationId: string;
      schoolId: string;
      staff: StaffProfileRecord;
      periodLabel: string;
      cycleYear: number;
      appraisalType: StaffAppraisalType;
      overallRating: number;
      competencies?: StaffAppraisalCompetency[];
      strengths?: string | null;
      developmentGoals?: string | null;
      shareImmediately?: boolean;
    }
  ): StaffAppraisalRecord {
    const now = new Date().toISOString();
    const competencies = (input.competencies ?? []).map((c) => ({
      area: c.area.trim(),
      rating: roundRating(c.rating),
      comment: c.comment?.trim() || null,
    }));
    const computedOverall =
      competencies.length > 0 && !Number.isFinite(input.overallRating)
        ? competencies.reduce((sum, c) => sum + c.rating, 0) / competencies.length
        : input.overallRating;

    const status: StaffAppraisalStatus = input.shareImmediately ? 'SHARED' : 'DRAFT';
    const record: StaffAppraisalRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.staff.campusId,
      staffId: input.staff.id,
      staffNumber: input.staff.staffNumber,
      staffName: input.staff.fullName,
      designation: input.staff.designation,
      periodLabel: input.periodLabel.trim(),
      cycleYear: input.cycleYear,
      appraisalType: input.appraisalType,
      overallRating: roundRating(computedOverall),
      competencies,
      strengths: input.strengths?.trim() || null,
      developmentGoals: input.developmentGoals?.trim() || null,
      employeeComments: null,
      reviewerUserId: input.actorUserId,
      reviewerName: this.resolveUserName(input.actorUserId),
      status,
      sharedAt: status === 'SHARED' ? now : null,
      acknowledgedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    this.appraisalStore.push(record);
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.staff.campusId,
      actorUserId: input.actorUserId,
      action: 'hr.appraisal.created',
      entityType: 'staff_appraisal',
      entityId: record.id,
      metadata: {
        staffId: input.staff.id,
        cycleYear: record.cycleYear,
        appraisalType: record.appraisalType,
        overallRating: record.overallRating,
        status: record.status,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    if (record.status === 'SHARED') {
      this.events.emit({
        name: 'hr.appraisal_shared',
        occurredAt: now,
        requestId: input.requestId,
        actorUserId: input.actorUserId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: input.staff.campusId,
        payload: {
          appraisalId: record.id,
          staffId: input.staff.id,
          periodLabel: record.periodLabel,
        },
      });
    }

    return record;
  }

  public updateAppraisal(
    input: LifecycleActorMeta & {
      organizationId: string;
      schoolId: string;
      appraisalId: string;
      allowedCampusIds: string[] | null;
      patch: {
        periodLabel?: string;
        cycleYear?: number;
        appraisalType?: StaffAppraisalType;
        overallRating?: number;
        competencies?: StaffAppraisalCompetency[];
        strengths?: string | null;
        developmentGoals?: string | null;
        status?: StaffAppraisalStatus;
      };
    }
  ): StaffAppraisalRecord {
    const idx = this.appraisalStore.findIndex(
      (a) => a.schoolId === input.schoolId && a.id === input.appraisalId
    );
    if (idx === -1) {
      throw new ApiError(404, 'APPRAISAL_NOT_FOUND', 'Appraisal record not found.');
    }
    const existing = this.appraisalStore[idx];
    if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(existing.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this campus scope.');
    }

    const now = new Date().toISOString();
    const nextStatus = input.patch.status ?? existing.status;
    const next: StaffAppraisalRecord = {
      ...existing,
      periodLabel: input.patch.periodLabel?.trim() ?? existing.periodLabel,
      cycleYear: input.patch.cycleYear ?? existing.cycleYear,
      appraisalType: input.patch.appraisalType ?? existing.appraisalType,
      overallRating:
        input.patch.overallRating !== undefined
          ? roundRating(input.patch.overallRating)
          : existing.overallRating,
      competencies: input.patch.competencies
        ? input.patch.competencies.map((c) => ({
            area: c.area.trim(),
            rating: roundRating(c.rating),
            comment: c.comment?.trim() || null,
          }))
        : existing.competencies,
      strengths:
        input.patch.strengths !== undefined ? input.patch.strengths?.trim() || null : existing.strengths,
      developmentGoals:
        input.patch.developmentGoals !== undefined
          ? input.patch.developmentGoals?.trim() || null
          : existing.developmentGoals,
      status: nextStatus,
      sharedAt:
        nextStatus === 'SHARED' || nextStatus === 'ACKNOWLEDGED'
          ? (existing.sharedAt ?? now)
          : null,
      acknowledgedAt: nextStatus === 'ACKNOWLEDGED' ? (existing.acknowledgedAt ?? now) : existing.acknowledgedAt,
      updatedAt: now,
    };

    this.appraisalStore[idx] = next;
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      actorUserId: input.actorUserId,
      action: 'hr.appraisal.updated',
      entityType: 'staff_appraisal',
      entityId: next.id,
      metadata: { staffId: existing.staffId, status: next.status, overallRating: next.overallRating },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return next;
  }

  public acknowledgeMyAppraisal(
    input: LifecycleActorMeta & {
      organizationId: string;
      schoolId: string;
      staff: StaffProfileRecord;
      appraisalId: string;
      employeeComments?: string | null;
    }
  ): StaffAppraisalRecord {
    const idx = this.appraisalStore.findIndex(
      (a) =>
        a.schoolId === input.schoolId &&
        a.id === input.appraisalId &&
        a.staffId === input.staff.id
    );
    if (idx === -1) {
      throw new ApiError(404, 'APPRAISAL_NOT_FOUND', 'Appraisal record not found.');
    }
    const existing = this.appraisalStore[idx];
    if (existing.status === 'DRAFT') {
      throw new ApiError(403, 'APPRAISAL_NOT_SHARED', 'This appraisal has not been shared yet.');
    }
    const now = new Date().toISOString();
    const updated: StaffAppraisalRecord = {
      ...existing,
      status: 'ACKNOWLEDGED',
      employeeComments: input.employeeComments?.trim() || existing.employeeComments || null,
      acknowledgedAt: existing.acknowledgedAt ?? now,
      updatedAt: now,
    };
    this.appraisalStore[idx] = updated;
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      actorUserId: input.actorUserId,
      action: 'hr.appraisal.acknowledged',
      entityType: 'staff_appraisal',
      entityId: updated.id,
      metadata: { staffId: input.staff.id },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return updated;
  }

  // ---- Disciplinary Cases ----
  public listDisciplinaryCases(
    schoolId: string,
    allowedCampusIds: string[] | null,
    filters?: {
      staffId?: string;
      status?: StaffDisciplinaryStatus;
      severity?: StaffDisciplinarySeverity;
    }
  ): StaffDisciplinaryCaseRecord[] {
    return this.disciplinaryStore
      .filter((c) => {
        if (c.schoolId !== schoolId) return false;
        if (allowedCampusIds !== null && !allowedCampusIds.includes(c.campusId)) return false;
        if (filters?.staffId && c.staffId !== filters.staffId) return false;
        if (filters?.status && c.status !== filters.status) return false;
        if (filters?.severity && c.severity !== filters.severity) return false;
        return true;
      })
      .sort((a, b) => b.incidentDate.localeCompare(a.incidentDate) || b.createdAt.localeCompare(a.createdAt));
  }

  public createDisciplinaryCase(
    input: LifecycleActorMeta & {
      organizationId: string;
      schoolId: string;
      staff: StaffProfileRecord;
      category: StaffDisciplinaryCategory;
      severity: StaffDisciplinarySeverity;
      incidentDate: string;
      summary: string;
      investigationNotes?: string | null;
      showCauseDeadline?: string | null;
      outcomeAction?: StaffDisciplinaryOutcome | null;
      resolutionNotes?: string | null;
    }
  ): StaffDisciplinaryCaseRecord {
    const now = new Date().toISOString();
    const seq = this.disciplinaryStore.filter((c) => c.schoolId === input.schoolId).length + 1;
    const caseNumber = `DSC-${input.incidentDate.slice(0, 4)}-${String(seq).padStart(4, '0')}`;

    const record: StaffDisciplinaryCaseRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.staff.campusId,
      staffId: input.staff.id,
      staffNumber: input.staff.staffNumber,
      staffName: input.staff.fullName,
      designation: input.staff.designation,
      caseNumber,
      category: input.category,
      severity: input.severity,
      incidentDate: input.incidentDate,
      summary: input.summary.trim(),
      investigationNotes: input.investigationNotes?.trim() || null,
      outcomeAction: input.outcomeAction ?? null,
      resolutionNotes: input.resolutionNotes?.trim() || null,
      showCauseDeadline: input.showCauseDeadline || null,
      status: input.outcomeAction ? 'RESOLVED' : input.showCauseDeadline ? 'AWAITING_RESPONSE' : 'OPEN',
      resolvedAt: input.outcomeAction ? now : null,
      reportedByUserId: input.actorUserId,
      reportedByName: this.resolveUserName(input.actorUserId),
      createdAt: now,
      updatedAt: now,
    };

    this.disciplinaryStore.push(record);
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.staff.campusId,
      actorUserId: input.actorUserId,
      action: 'hr.disciplinary.created',
      entityType: 'staff_disciplinary_case',
      entityId: record.id,
      metadata: {
        staffId: input.staff.id,
        caseNumber: record.caseNumber,
        category: record.category,
        severity: record.severity,
        status: record.status,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return record;
  }

  public updateDisciplinaryCase(
    input: LifecycleActorMeta & {
      organizationId: string;
      schoolId: string;
      caseId: string;
      allowedCampusIds: string[] | null;
      patch: {
        severity?: StaffDisciplinarySeverity;
        summary?: string;
        investigationNotes?: string | null;
        showCauseDeadline?: string | null;
        outcomeAction?: StaffDisciplinaryOutcome | null;
        resolutionNotes?: string | null;
        status?: StaffDisciplinaryStatus;
      };
    }
  ): StaffDisciplinaryCaseRecord {
    const idx = this.disciplinaryStore.findIndex(
      (c) => c.schoolId === input.schoolId && c.id === input.caseId
    );
    if (idx === -1) {
      throw new ApiError(404, 'DISCIPLINARY_CASE_NOT_FOUND', 'Disciplinary case not found.');
    }
    const existing = this.disciplinaryStore[idx];
    if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(existing.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this campus scope.');
    }

    const now = new Date().toISOString();
    const nextStatus = input.patch.status ?? existing.status;
    const isResolved = nextStatus === 'RESOLVED' || nextStatus === 'CLOSED';

    const updated: StaffDisciplinaryCaseRecord = {
      ...existing,
      severity: input.patch.severity ?? existing.severity,
      summary: input.patch.summary?.trim() ?? existing.summary,
      investigationNotes:
        input.patch.investigationNotes !== undefined
          ? input.patch.investigationNotes?.trim() || null
          : existing.investigationNotes,
      showCauseDeadline:
        input.patch.showCauseDeadline !== undefined
          ? input.patch.showCauseDeadline || null
          : existing.showCauseDeadline,
      outcomeAction:
        input.patch.outcomeAction !== undefined ? input.patch.outcomeAction : existing.outcomeAction,
      resolutionNotes:
        input.patch.resolutionNotes !== undefined
          ? input.patch.resolutionNotes?.trim() || null
          : existing.resolutionNotes,
      status: nextStatus,
      resolvedAt: isResolved ? (existing.resolvedAt ?? now) : null,
      updatedAt: now,
    };

    this.disciplinaryStore[idx] = updated;
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      actorUserId: input.actorUserId,
      action: 'hr.disciplinary.updated',
      entityType: 'staff_disciplinary_case',
      entityId: updated.id,
      metadata: {
        staffId: existing.staffId,
        caseNumber: updated.caseNumber,
        status: updated.status,
        outcomeAction: updated.outcomeAction,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });

    return updated;
  }

  // ---- Self-Service Combined Performance View (strictly redacted) ----
  public getSelfServicePerformance(schoolId: string, staffId: string): {
    appraisals: StaffAppraisalRecord[];
    disciplinaryNotices: StaffDisciplinarySelfView[];
  } {
    const appraisals = this.appraisalStore
      .filter((a) => a.schoolId === schoolId && a.staffId === staffId && a.status !== 'DRAFT')
      .sort((a, b) => b.cycleYear - a.cycleYear || b.updatedAt.localeCompare(a.updatedAt));

    const disciplinaryNotices = this.disciplinaryStore
      .filter((c) => c.schoolId === schoolId && c.staffId === staffId)
      .map(toSelfServiceDisciplinaryView)
      .sort((a, b) => b.incidentDate.localeCompare(a.incidentDate));

    return { appraisals, disciplinaryNotices };
  }
}
