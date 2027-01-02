import { generateUuid } from '../../core/crypto.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import {
  maskNationalId,
  maskPhone,
  type VisitorsRepository,
} from './visitors.repository.ts';
import type {
  StudentGateReleaseRecord,
  VisitorPassRecord,
  VisitorPurpose,
  VisitorRetentionPolicy,
} from './visitors.types.ts';

export interface VisitorsActorMeta {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  actorUserId: string;
  requestId: string;
  ip: string | null;
  userAgent: string | null;
}

function generateSixDigitOtp(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

export class VisitorsService {
  constructor(
    private readonly repo: VisitorsRepository,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  private resolveDefaultCampusId(schoolId: string, provided?: string): string {
    if (provided) return provided;
    const campus = this.repo
      .getDb()
      .tables.campuses.find((c) => c.schoolId === schoolId && c.deletedAt === null);
    if (!campus) throw new ApiError(400, 'CAMPUS_REQUIRED', 'A valid campus is required.');
    return campus.id;
  }

  private assertCampus(allowedCampusIds: string[] | null, campusId: string): void {
    if (allowedCampusIds !== null && !allowedCampusIds.includes(campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this campus.');
    }
  }

  private resolveStaffName(staffId: string | null | undefined): string | null {
    if (!staffId) return null;
    return this.repo.getDb().tables.staffProfiles.find((s) => s.id === staffId)?.fullName ?? null;
  }

  public getPolicy(schoolId: string): VisitorRetentionPolicy {
    const existing = this.repo.store.policies.find((p) => p.schoolId === schoolId);
    if (existing) return existing;
    return {
      schoolId,
      retentionDays: 90,
      overstayHoursThreshold: 6,
      updatedAt: new Date().toISOString(),
    };
  }

  public updatePolicy(
    actor: VisitorsActorMeta,
    patch: { retentionDays: number; overstayHoursThreshold: number }
  ): VisitorRetentionPolicy {
    const next: VisitorRetentionPolicy = {
      schoolId: actor.schoolId,
      retentionDays: patch.retentionDays,
      overstayHoursThreshold: patch.overstayHoursThreshold,
      updatedAt: new Date().toISOString(),
    };
    const idx = this.repo.store.policies.findIndex((p) => p.schoolId === actor.schoolId);
    if (idx === -1) this.repo.store.policies.push(next);
    else this.repo.store.policies[idx] = next;
    this.repo.persist();
    return next;
  }

  public listPasses(
    schoolId: string,
    allowedCampusIds: string[] | null,
    filters?: { activeOnly?: boolean; kind?: 'PRE_INVITED' | 'WALK_IN' }
  ): Array<VisitorPassRecord & { isOverstaying: boolean }> {
    const policy = this.getPolicy(schoolId);
    const overstayMs = policy.overstayHoursThreshold * 3_600_000;
    const nowMs = Date.now();
    return this.repo.store.passes
      .filter((p) => {
        if (p.schoolId !== schoolId) return false;
        if (allowedCampusIds !== null && !allowedCampusIds.includes(p.campusId)) return false;
        if (filters?.activeOnly && p.status !== 'CHECKED_IN') return false;
        if (filters?.kind && p.kind !== filters.kind) return false;
        return true;
      })
      .map((p) => ({
        ...p,
        isOverstaying:
          p.status === 'CHECKED_IN' &&
          Boolean(p.checkedInAt) &&
          nowMs - Date.parse(p.checkedInAt as string) > overstayMs,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public preInvite(
    actor: VisitorsActorMeta,
    input: {
      campusId?: string;
      fullName: string;
      phone: string;
      purpose: VisitorPurpose;
      hostStaffId?: string | null;
      expectedAt: string;
      vehicleRegistration?: string | null;
      notes?: string | null;
    }
  ): VisitorPassRecord {
    const campusId = this.resolveDefaultCampusId(actor.schoolId, input.campusId);
    this.assertCampus(actor.allowedCampusIds, campusId);
    const seq = this.repo.store.passes.filter((p) => p.schoolId === actor.schoolId).length + 1;
    const year = new Date().getUTCFullYear();
    const { masked, last4 } = maskPhone(input.phone);
    const now = new Date().toISOString();

    const record: VisitorPassRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      kind: 'PRE_INVITED',
      fullName: input.fullName.trim(),
      phoneMasked: masked,
      phoneLast4: last4,
      idOrPassportMasked: null,
      idAnonymizedAt: null,
      vehicleRegistration: input.vehicleRegistration?.trim().toUpperCase() || null,
      purpose: input.purpose,
      hostStaffId: input.hostStaffId ?? null,
      hostStaffName: this.resolveStaffName(input.hostStaffId),
      expectedAt: input.expectedAt,
      otpCode: generateSixDigitOtp(),
      passCode: `VIS-${year}-${String(seq).padStart(4, '0')}`,
      badgeNumber: null,
      status: 'SCHEDULED',
      checkedInAt: null,
      checkedOutAt: null,
      checkedInByGuardUserId: null,
      checkedOutByGuardUserId: null,
      notes: input.notes?.trim() || null,
      createdByUserId: actor.actorUserId,
      createdAt: now,
      updatedAt: now,
    };

    this.repo.store.passes.push(record);
    this.repo.persist();
    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      actorUserId: actor.actorUserId,
      action: 'visitors.pass.pre_invited',
      entityType: 'visitor_pass',
      entityId: record.id,
      metadata: { passCode: record.passCode, purpose: record.purpose, phoneMasked: record.phoneMasked },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });
    return record;
  }

  public walkInCheckIn(
    actor: VisitorsActorMeta,
    input: {
      campusId?: string;
      fullName: string;
      phone: string;
      idOrPassportNumber: string;
      vehicleRegistration?: string | null;
      purpose: VisitorPurpose;
      hostStaffId?: string | null;
      badgeNumber: string;
      notes?: string | null;
    }
  ): VisitorPassRecord {
    const campusId = this.resolveDefaultCampusId(actor.schoolId, input.campusId);
    this.assertCampus(actor.allowedCampusIds, campusId);
    const seq = this.repo.store.passes.filter((p) => p.schoolId === actor.schoolId).length + 1;
    const year = new Date().getUTCFullYear();
    const { masked, last4 } = maskPhone(input.phone);
    const idMasked = maskNationalId(input.idOrPassportNumber);
    const now = new Date().toISOString();

    const record: VisitorPassRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      kind: 'WALK_IN',
      fullName: input.fullName.trim(),
      phoneMasked: masked,
      phoneLast4: last4,
      idOrPassportMasked: idMasked,
      idAnonymizedAt: null,
      vehicleRegistration: input.vehicleRegistration?.trim().toUpperCase() || null,
      purpose: input.purpose,
      hostStaffId: input.hostStaffId ?? null,
      hostStaffName: this.resolveStaffName(input.hostStaffId),
      expectedAt: null,
      otpCode: null,
      passCode: `VIS-${year}-${String(seq).padStart(4, '0')}`,
      badgeNumber: input.badgeNumber.trim().toUpperCase(),
      status: 'CHECKED_IN',
      checkedInAt: now,
      checkedOutAt: null,
      checkedInByGuardUserId: actor.actorUserId,
      checkedOutByGuardUserId: null,
      notes: input.notes?.trim() || null,
      createdByUserId: actor.actorUserId,
      createdAt: now,
      updatedAt: now,
    };

    this.repo.store.passes.push(record);
    this.repo.persist();

    // Audit stores ONLY masked values (KDPA 2019).
    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      actorUserId: actor.actorUserId,
      action: 'visitors.checked_in',
      entityType: 'visitor_pass',
      entityId: record.id,
      metadata: {
        passCode: record.passCode,
        badgeNumber: record.badgeNumber,
        purpose: record.purpose,
        idMasked: record.idOrPassportMasked,
      },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });

    this.events.emit({
      name: 'visitors.checked_in',
      occurredAt: now,
      requestId: actor.requestId,
      actorUserId: actor.actorUserId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId,
      payload: {
        passId: record.id,
        passCode: record.passCode,
        fullName: record.fullName,
        hostStaffId: record.hostStaffId,
        purpose: record.purpose,
      },
    });
    return record;
  }

  public checkInPreInvited(
    actor: VisitorsActorMeta,
    input: {
      otpOrPassCode: string;
      idOrPassportNumber?: string | null;
      badgeNumber: string;
      vehicleRegistration?: string | null;
    }
  ): VisitorPassRecord {
    const code = input.otpOrPassCode.trim().toUpperCase();
    const idx = this.repo.store.passes.findIndex(
      (p) =>
        p.schoolId === actor.schoolId &&
        p.status === 'SCHEDULED' &&
        (p.passCode.toUpperCase() === code || p.otpCode === code)
    );
    if (idx === -1) {
      throw new ApiError(404, 'VISITOR_PASS_NOT_FOUND', 'No scheduled visitor pass matches that OTP or code.');
    }
    const existing = this.repo.store.passes[idx];
    this.assertCampus(actor.allowedCampusIds, existing.campusId);
    const now = new Date().toISOString();
    const updated: VisitorPassRecord = {
      ...existing,
      idOrPassportMasked: input.idOrPassportNumber
        ? maskNationalId(input.idOrPassportNumber)
        : existing.idOrPassportMasked,
      badgeNumber: input.badgeNumber.trim().toUpperCase(),
      vehicleRegistration:
        input.vehicleRegistration?.trim().toUpperCase() || existing.vehicleRegistration,
      status: 'CHECKED_IN',
      checkedInAt: now,
      checkedInByGuardUserId: actor.actorUserId,
      otpCode: null, // single-use OTP cleared upon check-in
      updatedAt: now,
    };
    this.repo.store.passes[idx] = updated;
    this.repo.persist();

    this.events.emit({
      name: 'visitors.checked_in',
      occurredAt: now,
      requestId: actor.requestId,
      actorUserId: actor.actorUserId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: updated.campusId,
      payload: {
        passId: updated.id,
        passCode: updated.passCode,
        fullName: updated.fullName,
        hostStaffId: updated.hostStaffId,
        purpose: updated.purpose,
      },
    });
    return updated;
  }

  public checkOut(actor: VisitorsActorMeta, passId: string): VisitorPassRecord {
    const idx = this.repo.store.passes.findIndex(
      (p) => p.schoolId === actor.schoolId && p.id === passId
    );
    if (idx === -1) throw new ApiError(404, 'VISITOR_PASS_NOT_FOUND', 'Visitor pass not found.');
    const existing = this.repo.store.passes[idx];
    this.assertCampus(actor.allowedCampusIds, existing.campusId);
    if (existing.status !== 'CHECKED_IN') {
      throw new ApiError(409, 'INVALID_VISITOR_STATE', 'Only checked-in visitors can be checked out.');
    }
    const now = new Date().toISOString();
    const updated: VisitorPassRecord = {
      ...existing,
      status: 'CHECKED_OUT',
      checkedOutAt: now,
      checkedOutByGuardUserId: actor.actorUserId,
      updatedAt: now,
    };
    this.repo.store.passes[idx] = updated;
    this.repo.persist();
    this.events.emit({
      name: 'visitors.checked_out',
      occurredAt: now,
      requestId: actor.requestId,
      actorUserId: actor.actorUserId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: updated.campusId,
      payload: { passId: updated.id, passCode: updated.passCode },
    });
    return updated;
  }

  public anonymizeExpiredIds(actor: VisitorsActorMeta): { anonymizedCount: number; retentionDays: number } {
    const policy = this.getPolicy(actor.schoolId);
    const cutoffMs = Date.now() - policy.retentionDays * 86_400_000;
    const now = new Date().toISOString();
    let anonymizedCount = 0;

    for (let i = 0; i < this.repo.store.passes.length; i += 1) {
      const p = this.repo.store.passes[i];
      if (p.schoolId !== actor.schoolId) continue;
      if (p.kind !== 'WALK_IN' || p.status !== 'CHECKED_OUT' || p.idAnonymizedAt) continue;
      const refMs = Date.parse(p.checkedOutAt ?? p.createdAt);
      if (Number.isFinite(refMs) && refMs < cutoffMs) {
        this.repo.store.passes[i] = {
          ...p,
          idOrPassportMasked: '[PURGED]',
          phoneMasked: '[PURGED]',
          phoneLast4: null,
          idAnonymizedAt: now,
          updatedAt: now,
        };
        anonymizedCount += 1;
      }
    }
    if (anonymizedCount > 0) this.repo.persist();
    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: null,
      actorUserId: actor.actorUserId,
      action: 'visitors.privacy.anonymized',
      entityType: 'visitor_retention_policy',
      entityId: actor.schoolId,
      metadata: { anonymizedCount, retentionDays: policy.retentionDays },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });
    return { anonymizedCount, retentionDays: policy.retentionDays };
  }

  // ---- Student Gate Releases ----
  public listStudentReleases(
    schoolId: string,
    allowedCampusIds: string[] | null
  ): StudentGateReleaseRecord[] {
    return this.repo.store.studentReleases
      .filter((r) => r.schoolId === schoolId && (allowedCampusIds === null || allowedCampusIds.includes(r.campusId)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public issueStudentGatePass(
    actor: VisitorsActorMeta,
    input: {
      studentId: string;
      leaveRequestId?: string | null;
      reason: string;
      validHours?: number;
      generateDelegatedPin?: boolean;
    }
  ): StudentGateReleaseRecord {
    const student = this.repo
      .getDb()
      .tables.students.find((s) => s.schoolId === actor.schoolId && s.id === input.studentId && s.deletedAt === null);
    if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
    this.assertCampus(actor.allowedCampusIds, student.campusId);

    const seq = this.repo.store.studentReleases.filter((r) => r.schoolId === actor.schoolId).length + 1;
    const year = new Date().getUTCFullYear();
    const now = new Date();
    const validUntil = new Date(now.getTime() + (input.validHours ?? 6) * 3_600_000).toISOString();

    const record: StudentGateReleaseRecord = {
      id: generateUuid(),
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: student.campusId,
      studentId: student.id,
      studentName: `${student.firstName} ${student.lastName}`.trim(),
      admissionNumber: student.admissionNumber,
      leaveRequestId: input.leaveRequestId ?? null,
      gatePassCode: `GP-${year}-${String(seq).padStart(4, '0')}`,
      delegatedPin: input.generateDelegatedPin ? generateSixDigitOtp() : null,
      reason: input.reason.trim(),
      validUntil,
      status: 'ISSUED',
      collectedByName: null,
      collectedByRelationship: null,
      collectedByNationalIdMasked: null,
      verificationMethod: null,
      releasedAt: null,
      releasedByGuardUserId: null,
      issuedByUserId: actor.actorUserId,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    this.repo.store.studentReleases.push(record);
    this.repo.persist();
    return record;
  }

  public executeStudentRelease(
    actor: VisitorsActorMeta,
    input: {
      gatePassCode: string;
      collectedByName: string;
      collectedByRelationship?: string | null;
      collectedByNationalId: string;
      delegatedPin?: string | null;
      parentLinkId?: string | null;
    }
  ): StudentGateReleaseRecord {
    const code = input.gatePassCode.trim().toUpperCase();
    const idx = this.repo.store.studentReleases.findIndex(
      (r) => r.schoolId === actor.schoolId && r.gatePassCode.toUpperCase() === code
    );
    if (idx === -1) throw new ApiError(404, 'GATE_PASS_NOT_FOUND', 'Student gate pass code not found.');
    const existing = this.repo.store.studentReleases[idx];
    this.assertCampus(actor.allowedCampusIds, existing.campusId);

    if (existing.status !== 'ISSUED') {
      throw new ApiError(409, 'GATE_PASS_USED', `Gate pass is already ${existing.status.toLowerCase()}.`);
    }
    if (Date.parse(existing.validUntil) < Date.now()) {
      this.repo.store.studentReleases[idx] = { ...existing, status: 'EXPIRED' };
      this.repo.persist();
      throw new ApiError(410, 'GATE_PASS_EXPIRED', 'This student gate pass has expired.');
    }

    const db = this.repo.getDb();
    let verificationMethod: StudentGateReleaseRecord['verificationMethod'] = null;
    if (input.delegatedPin && existing.delegatedPin && input.delegatedPin.trim() === existing.delegatedPin) {
      verificationMethod = 'ONE_TIME_PIN';
    } else if (
      db.tables.parentStudentLinks.some(
        (l) =>
          l.studentId === existing.studentId &&
          l.status === 'active' &&
          l.isAuthorizedPickup &&
          (!input.parentLinkId || l.id === input.parentLinkId)
      )
    ) {
      verificationMethod = 'AUTHORIZED_LINK';
    } else if (
      db.tables.authorizedPickups.some(
        (ap) => ap.studentId === existing.studentId && ap.isActive
      )
    ) {
      verificationMethod = 'DELEGATED_PICKUP';
    } else {
      throw new ApiError(
        403,
        'COLLECTOR_NOT_AUTHORIZED',
        'No active authorized pickup link or valid one-time PIN matched for this student.'
      );
    }

    const now = new Date().toISOString();
    const updated: StudentGateReleaseRecord = {
      ...existing,
      status: 'RELEASED',
      collectedByName: input.collectedByName.trim(),
      collectedByRelationship: input.collectedByRelationship?.trim() || 'Authorized Collector',
      collectedByNationalIdMasked: maskNationalId(input.collectedByNationalId),
      verificationMethod,
      delegatedPin: null, // single-use
      releasedAt: now,
      releasedByGuardUserId: actor.actorUserId,
      updatedAt: now,
    };
    this.repo.store.studentReleases[idx] = updated;
    this.repo.persist();

    this.audit.record({
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: updated.campusId,
      actorUserId: actor.actorUserId,
      action: 'visitors.student_released',
      entityType: 'student_gate_release',
      entityId: updated.id,
      metadata: {
        studentId: updated.studentId,
        gatePassCode: updated.gatePassCode,
        verificationMethod,
        collectorIdMasked: updated.collectedByNationalIdMasked,
      },
      requestId: actor.requestId,
      ip: actor.ip,
      userAgent: actor.userAgent,
    });

    this.events.emit({
      name: 'visitors.student_released',
      occurredAt: now,
      requestId: actor.requestId,
      actorUserId: actor.actorUserId,
      organizationId: actor.organizationId,
      schoolId: actor.schoolId,
      campusId: updated.campusId,
      payload: {
        releaseId: updated.id,
        studentId: updated.studentId,
        gatePassCode: updated.gatePassCode,
        collectedByName: updated.collectedByName,
      },
    });
    return updated;
  }
}
