import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import { assertValidMpesaPhone } from '../../common/utils/phone.ts';
import type { AuditService } from '../audit/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';
import type { Gender, GuardianRelationship, StudentRecord } from '../students/index.ts';
import { AdmissionsRepository } from './admissions.repository.ts';
import type {
  ApplicantGuardianRecord,
  ApplicantRecord,
  ApplicantStatus,
  ApplicantSummaryStats,
  ApplicantWithDetails,
  ApplicantWorkflowAction,
  ApplicantWorkflowEvent,
  ApplicationSource,
} from './admissions.types.ts';

export interface ListApplicantsInput {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  search?: string;
  status?: ApplicantStatus;
  campusId?: string;
  source?: ApplicationSource;
  limit: number;
  offset: number;
}

export interface CreateApplicantInput {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  data: {
    campusId?: string;
    alternateCampusId?: string | null;
    firstName: string;
    middleName?: string | null;
    lastName: string;
    dateOfBirth: string;
    gender: Gender;
    targetGradeLevel: string;
    preferredStream?: string | null;
    academicYearId?: string | null;
    previousSchool?: string | null;
    nationalNemisUpi?: string | null;
    medicalNotes?: string | null;
    source?: ApplicationSource;
    notes?: string | null;
    guardian?: {
      fullName: string;
      phone: string;
      email?: string;
      occupation?: string | null;
      relationship: GuardianRelationship;
      isPrimary?: boolean;
      isEmergencyContact?: boolean;
    };
  };
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface UpdateApplicantInput {
  organizationId: string;
  schoolId: string;
  applicantId: string;
  allowedCampusIds: string[] | null;
  patch: {
    firstName?: string;
    middleName?: string | null;
    lastName?: string;
    dateOfBirth?: string;
    gender?: Gender;
    targetGradeLevel?: string;
    preferredStream?: string | null;
    academicYearId?: string | null;
    alternateCampusId?: string | null;
    previousSchool?: string | null;
    nationalNemisUpi?: string | null;
    medicalNotes?: string | null;
  };
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export type TransitionAction =
  | 'START_REVIEW'
  | 'SCHEDULE_INTERVIEW'
  | 'RECOMMEND'
  | 'WAITLIST'
  | 'APPROVE'
  | 'REJECT'
  | 'WITHDRAW'
  | 'REOPEN'
  | 'ADD_NOTE';

export interface TransitionApplicantInput {
  organizationId: string;
  schoolId: string;
  applicantId: string;
  allowedCampusIds: string[] | null;
  action: TransitionAction;
  comment?: string | null;
  interviewDate?: string | null;
  interviewLocation?: string | null;
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface EnrollApplicantInput {
  organizationId: string;
  schoolId: string;
  applicantId: string;
  allowedCampusIds: string[] | null;
  admissionNumber: string;
  campusId?: string;
  gradeLevel: string;
  stream: string;
  admissionDate?: string;
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

const ALLOWED_FROM_STATUS: Record<Exclude<TransitionAction, 'ADD_NOTE'>, ApplicantStatus[]> = {
  START_REVIEW: ['SUBMITTED', 'WAITLISTED'],
  SCHEDULE_INTERVIEW: ['SUBMITTED', 'UNDER_REVIEW', 'WAITLISTED'],
  RECOMMEND: ['UNDER_REVIEW', 'INTERVIEW_SCHEDULED'],
  WAITLIST: ['SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_SCHEDULED'],
  APPROVE: ['SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_SCHEDULED', 'WAITLISTED'],
  REJECT: ['SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_SCHEDULED', 'WAITLISTED', 'APPROVED'],
  WITHDRAW: ['SUBMITTED', 'UNDER_REVIEW', 'INTERVIEW_SCHEDULED', 'WAITLISTED', 'APPROVED'],
  REOPEN: ['REJECTED', 'WITHDRAWN', 'WAITLISTED'],
};

const ACTION_TO_STATUS: Record<Exclude<TransitionAction, 'ADD_NOTE' | 'RECOMMEND'>, ApplicantStatus> = {
  START_REVIEW: 'UNDER_REVIEW',
  SCHEDULE_INTERVIEW: 'INTERVIEW_SCHEDULED',
  WAITLIST: 'WAITLISTED',
  APPROVE: 'APPROVED',
  REJECT: 'REJECTED',
  WITHDRAW: 'WITHDRAWN',
  REOPEN: 'UNDER_REVIEW',
};

const ACTION_TO_WORKFLOW_EVENT: Record<TransitionAction, ApplicantWorkflowAction> = {
  START_REVIEW: 'STARTED_REVIEW',
  SCHEDULE_INTERVIEW: 'SCHEDULED_INTERVIEW',
  RECOMMEND: 'RECOMMENDED',
  WAITLIST: 'WAITLISTED',
  APPROVE: 'APPROVED',
  REJECT: 'REJECTED',
  WITHDRAW: 'WITHDRAWN',
  REOPEN: 'REOPENED',
  ADD_NOTE: 'NOTE_ADDED',
};

export class AdmissionsService {
  private readonly repo: AdmissionsRepository;

  constructor(
    private readonly db: DarasaDatabase,
    private readonly organizations: OrganizationsService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {
    this.repo = new AdmissionsRepository(db);
  }

  private lookupActor(actorUserId: string): { fullName: string | null; email: string | null } {
    const user = this.db.tables.users.find((u) => u.id === actorUserId && u.deletedAt === null);
    return {
      fullName: user?.fullName ?? null,
      email: user?.email ?? null,
    };
  }

  private buildMaps(organizationId: string, schoolId: string) {
    const school = this.organizations.getSchoolScoped(organizationId, schoolId);
    const campuses = this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: null },
      () => this.db.selectCampuses().filter((c) => c.schoolId === schoolId)
    );
    const campusNameById = new Map(campuses.map((c) => [c.id, c.name]));
    const yearNameById = new Map(
      this.db.tables.academicYears
        .filter((y) => y.schoolId === schoolId && y.organizationId === organizationId)
        .map((y) => [y.id, y.name])
    );
    return { school, campusNameById, yearNameById };
  }

  private enrich(
    row: ApplicantRecord,
    maps: ReturnType<AdmissionsService['buildMaps']>
  ): ApplicantWithDetails {
    return {
      ...row,
      schoolName: maps.school?.name,
      operatingModel: maps.school?.operatingModel,
      campusName: maps.campusNameById.get(row.campusId),
      alternateCampusName: row.alternateCampusId
        ? (maps.campusNameById.get(row.alternateCampusId) ?? null)
        : null,
      academicYearName: row.academicYearId
        ? (maps.yearNameById.get(row.academicYearId) ?? null)
        : null,
    };
  }

  private resolveTargetCampus(
    organizationId: string,
    schoolId: string,
    requestedCampusId: string | undefined,
    allowedCampusIds: string[] | null,
    options?: { allowUnrestrictedSchoolTarget?: boolean }
  ): string {
    const school = this.organizations.getSchoolScoped(organizationId, schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in this organization.');
    }
    const campuses = this.organizations.listCampusesBySchool(organizationId, schoolId);
    if (campuses.length === 0) {
      throw new ApiError(409, 'NO_ACTIVE_CAMPUS', 'School has no active campuses.');
    }

    if (school.operatingModel === 'STANDALONE') {
      const defaultCampus = campuses.find((c) => c.isDefault) ?? campuses[0];
      if (requestedCampusId && requestedCampusId !== defaultCampus.id) {
        throw new ApiError(
          400,
          'STANDALONE_SCHOOL',
          'Standalone schools accept applications only under their default campus.'
        );
      }
      if (
        !options?.allowUnrestrictedSchoolTarget &&
        allowedCampusIds !== null &&
        !allowedCampusIds.includes(defaultCampus.id)
      ) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied to this campus.');
      }
      return defaultCampus.id;
    }

    if (requestedCampusId) {
      const target = campuses.find((c) => c.id === requestedCampusId);
      if (!target) {
        throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Selected branch does not belong to this school.');
      }
      if (
        !options?.allowUnrestrictedSchoolTarget &&
        allowedCampusIds !== null &&
        !allowedCampusIds.includes(target.id)
      ) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied to the selected branch.');
      }
      return target.id;
    }

    const candidates =
      allowedCampusIds !== null
        ? campuses.filter((c) => allowedCampusIds.includes(c.id))
        : campuses;
    if (candidates.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'No authorized branch available in your scope.');
    }
    return (candidates.find((c) => c.isDefault) ?? candidates[0]).id;
  }

  public getApplicantById(applicantId: string): ApplicantRecord | null {
    return this.repo.findById(applicantId);
  }

  public getApplicantScoped(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    applicantId: string
  ): ApplicantWithDetails | null {
    const row = this.repo
      .findAllBySchool(organizationId, schoolId)
      .find((a) => a.id === applicantId);
    if (!row) return null;
    if (allowedCampusIds !== null && !allowedCampusIds.includes(row.campusId)) {
      return null;
    }
    return this.enrich(row, this.buildMaps(organizationId, schoolId));
  }

  public listWorkflowEvents(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    applicantId: string
  ): ApplicantWorkflowEvent[] {
    const existing = this.getApplicantScoped(organizationId, schoolId, allowedCampusIds, applicantId);
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    return this.repo.listWorkflowEvents(organizationId, schoolId, applicantId);
  }

  public listApplicants(input: ListApplicantsInput): {
    items: ApplicantWithDetails[];
    total: number;
    stats: ApplicantSummaryStats;
  } {
    const allInSchool = this.repo
      .findAllBySchool(input.organizationId, input.schoolId)
      .filter((a) => input.allowedCampusIds === null || input.allowedCampusIds.includes(a.campusId));

    const stats: ApplicantSummaryStats = {
      total: allInSchool.length,
      submitted: allInSchool.filter((a) => a.status === 'SUBMITTED').length,
      underReview: allInSchool.filter((a) => a.status === 'UNDER_REVIEW').length,
      interviewScheduled: allInSchool.filter((a) => a.status === 'INTERVIEW_SCHEDULED').length,
      waitlisted: allInSchool.filter((a) => a.status === 'WAITLISTED').length,
      approved: allInSchool.filter((a) => a.status === 'APPROVED').length,
      rejected: allInSchool.filter((a) => a.status === 'REJECTED').length,
      withdrawn: allInSchool.filter((a) => a.status === 'WITHDRAWN').length,
      enrolled: allInSchool.filter((a) => a.status === 'ENROLLED').length,
    };

    let filtered = allInSchool;
    if (input.status) {
      filtered = filtered.filter((a) => a.status === input.status);
    }
    if (input.campusId) {
      filtered = filtered.filter((a) => a.campusId === input.campusId);
    }
    if (input.source) {
      filtered = filtered.filter((a) => a.source === input.source);
    }
    if (input.search) {
      const q = input.search.trim().toLowerCase();
      filtered = filtered.filter((a) => {
        const fullName = [a.firstName, a.middleName, a.lastName].filter(Boolean).join(' ').toLowerCase();
        const guardianHit = a.guardians.some(
          (g) => g.fullName.toLowerCase().includes(q) || g.phone.toLowerCase().includes(q)
        );
        return (
          a.applicationNumber.toLowerCase().includes(q) ||
          fullName.includes(q) ||
          a.targetGradeLevel.toLowerCase().includes(q) ||
          (a.previousSchool ?? '').toLowerCase().includes(q) ||
          (a.nationalNemisUpi ?? '').toLowerCase().includes(q) ||
          guardianHit
        );
      });
    }

    filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const maps = this.buildMaps(input.organizationId, input.schoolId);
    const total = filtered.length;
    const items = filtered
      .slice(input.offset, input.offset + input.limit)
      .map((a) => this.enrich(a, maps));

    return { items, total, stats };
  }

  public createApplicant(input: CreateApplicantInput): ApplicantWithDetails {
    const school = this.organizations.getSchoolScoped(input.organizationId, input.schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in this organization.');
    }

    const campusId = this.resolveTargetCampus(
      input.organizationId,
      input.schoolId,
      input.data.campusId,
      input.allowedCampusIds
    );

    let alternateCampusId: string | null = null;
    if (school.operatingModel === 'MULTI_CAMPUS' && input.data.alternateCampusId) {
      if (input.data.alternateCampusId === campusId) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Alternate branch must differ from target branch.');
      }
      const altMatch = this.organizations
        .listCampusesBySchool(input.organizationId, input.schoolId)
        .find((c) => c.id === input.data.alternateCampusId);
      if (!altMatch) {
        throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Alternate branch does not belong to this school.');
      }
      alternateCampusId = altMatch.id;
    }

    const guardians: ApplicantGuardianRecord[] = [];
    if (input.data.guardian) {
      const normalizedPhone = assertValidMpesaPhone(input.data.guardian.phone).e164;
      guardians.push({
        id: generateUuid(),
        fullName: input.data.guardian.fullName.trim(),
        phone: normalizedPhone,
        email: input.data.guardian.email?.trim().toLowerCase() || null,
        occupation: input.data.guardian.occupation?.trim() || null,
        relationship: input.data.guardian.relationship,
        isPrimary: input.data.guardian.isPrimary ?? true,
        isEmergencyContact: input.data.guardian.isEmergencyContact ?? true,
      });
    }

    const now = new Date().toISOString();
    const year = new Date().getFullYear();
    const actor = this.lookupActor(input.actorUserId);

    const created = this.db.transaction(() => {
      const applicationNumber = this.repo.nextApplicationNumber(input.schoolId, year);
      const row = this.repo.insert({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        alternateCampusId,
        applicationNumber,
        firstName: input.data.firstName.trim(),
        middleName: input.data.middleName?.trim() || null,
        lastName: input.data.lastName.trim(),
        dateOfBirth: input.data.dateOfBirth,
        gender: input.data.gender,
        targetGradeLevel: input.data.targetGradeLevel.trim(),
        preferredStream: input.data.preferredStream?.trim() || null,
        academicYearId: input.data.academicYearId ?? null,
        previousSchool: input.data.previousSchool?.trim() || null,
        nationalNemisUpi: input.data.nationalNemisUpi?.trim().toUpperCase() || null,
        medicalNotes: input.data.medicalNotes?.trim() || null,
        source: input.data.source ?? 'WALK_IN',
        status: 'SUBMITTED',
        interviewDate: null,
        interviewLocation: null,
        recommendedByUserId: null,
        recommendedByName: null,
        recommendedAt: null,
        reviewedByUserId: null,
        reviewedByName: null,
        decisionReason: null,
        decidedAt: null,
        convertedStudentId: null,
        convertedAdmissionNumber: null,
        enrolledAt: null,
        guardians,
        createdByUserId: input.actorUserId,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      this.repo.insertWorkflowEvent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        applicantId: row.id,
        action: 'SUBMITTED',
        fromStatus: null,
        toStatus: 'SUBMITTED',
        comment: input.data.notes?.trim() || null,
        metadata: { source: row.source, targetGradeLevel: row.targetGradeLevel },
        actorUserId: input.actorUserId,
        actorName: actor.fullName,
        actorEmail: actor.email,
        createdAt: now,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        actorUserId: input.actorUserId,
        action: 'applicant.created',
        entityType: 'applicant',
        entityId: row.id,
        metadata: {
          applicationNumber: row.applicationNumber,
          targetGradeLevel: row.targetGradeLevel,
          source: row.source,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    this.events.emit({
      name: 'ApplicantCreated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId,
      payload: { applicantId: created.id, applicationNumber: created.applicationNumber },
    });

    return this.enrich(created, this.buildMaps(input.organizationId, input.schoolId));
  }

  public updateApplicant(input: UpdateApplicantInput): ApplicantWithDetails {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    if (existing.status === 'ENROLLED') {
      throw new ApiError(409, 'APPLICANT_LOCKED', 'Enrolled applications can no longer be edited.');
    }

    if (input.patch.alternateCampusId) {
      const school = this.organizations.getSchoolScoped(input.organizationId, input.schoolId);
      if (school?.operatingModel === 'STANDALONE') {
        throw new ApiError(400, 'STANDALONE_SCHOOL', 'Standalone schools do not have alternate branches.');
      }
      if (input.patch.alternateCampusId === existing.campusId) {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Alternate branch must differ from target branch.');
      }
      const validAlt = this.organizations
        .listCampusesBySchool(input.organizationId, input.schoolId)
        .some((c) => c.id === input.patch.alternateCampusId);
      if (!validAlt) {
        throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Alternate branch does not belong to this school.');
      }
    }

    const updated = this.db.transaction(() => {
      const row = this.repo.update(existing.id, input.schoolId, input.organizationId, {
        ...(input.patch.firstName !== undefined ? { firstName: input.patch.firstName.trim() } : {}),
        ...(input.patch.middleName !== undefined
          ? { middleName: input.patch.middleName?.trim() || null }
          : {}),
        ...(input.patch.lastName !== undefined ? { lastName: input.patch.lastName.trim() } : {}),
        ...(input.patch.dateOfBirth !== undefined ? { dateOfBirth: input.patch.dateOfBirth } : {}),
        ...(input.patch.gender !== undefined ? { gender: input.patch.gender } : {}),
        ...(input.patch.targetGradeLevel !== undefined
          ? { targetGradeLevel: input.patch.targetGradeLevel.trim() }
          : {}),
        ...(input.patch.preferredStream !== undefined
          ? { preferredStream: input.patch.preferredStream?.trim() || null }
          : {}),
        ...(input.patch.academicYearId !== undefined
          ? { academicYearId: input.patch.academicYearId ?? null }
          : {}),
        ...(input.patch.alternateCampusId !== undefined
          ? { alternateCampusId: input.patch.alternateCampusId ?? null }
          : {}),
        ...(input.patch.previousSchool !== undefined
          ? { previousSchool: input.patch.previousSchool?.trim() || null }
          : {}),
        ...(input.patch.nationalNemisUpi !== undefined
          ? { nationalNemisUpi: input.patch.nationalNemisUpi?.trim().toUpperCase() || null }
          : {}),
        ...(input.patch.medicalNotes !== undefined
          ? { medicalNotes: input.patch.medicalNotes?.trim() || null }
          : {}),
      });
      if (!row) {
        throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'applicant.updated',
        entityType: 'applicant',
        entityId: row.id,
        metadata: { updatedFields: Object.keys(input.patch) },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return row;
    });

    return this.enrich(updated, this.buildMaps(input.organizationId, input.schoolId));
  }

  public addGuardian(input: {
    organizationId: string;
    schoolId: string;
    applicantId: string;
    allowedCampusIds: string[] | null;
    guardian: {
      fullName: string;
      phone: string;
      email?: string;
      occupation?: string | null;
      relationship: GuardianRelationship;
      isPrimary?: boolean;
      isEmergencyContact?: boolean;
    };
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): ApplicantWithDetails {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    if (existing.status === 'ENROLLED') {
      throw new ApiError(409, 'APPLICANT_LOCKED', 'Manage guardians directly on the enrolled student profile.');
    }

    const normalizedPhone = assertValidMpesaPhone(input.guardian.phone).e164;
    const newGuardian: ApplicantGuardianRecord = {
      id: generateUuid(),
      fullName: input.guardian.fullName.trim(),
      phone: normalizedPhone,
      email: input.guardian.email?.trim().toLowerCase() || null,
      occupation: input.guardian.occupation?.trim() || null,
      relationship: input.guardian.relationship,
      isPrimary: Boolean(input.guardian.isPrimary),
      isEmergencyContact: input.guardian.isEmergencyContact ?? true,
    };

    const nextGuardians = [
      ...existing.guardians.map((g) => (newGuardian.isPrimary ? { ...g, isPrimary: false } : g)),
      newGuardian,
    ];

    const updated = this.db.transaction(() => {
      const row = this.repo.update(existing.id, input.schoolId, input.organizationId, {
        guardians: nextGuardians,
      })!;
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'applicant.guardian_added',
        entityType: 'applicant',
        entityId: row.id,
        metadata: { guardianName: newGuardian.fullName, relationship: newGuardian.relationship },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return row;
    });

    return this.enrich(updated, this.buildMaps(input.organizationId, input.schoolId));
  }

  public removeGuardian(input: {
    organizationId: string;
    schoolId: string;
    applicantId: string;
    guardianId: string;
    allowedCampusIds: string[] | null;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): ApplicantWithDetails {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    if (existing.status === 'ENROLLED') {
      throw new ApiError(409, 'APPLICANT_LOCKED', 'Manage guardians directly on the enrolled student profile.');
    }
    const target = existing.guardians.find((g) => g.id === input.guardianId);
    if (!target) {
      throw new ApiError(404, 'GUARDIAN_NOT_FOUND', 'Guardian contact not found on this application.');
    }
    const nextGuardians = existing.guardians.filter((g) => g.id !== input.guardianId);

    const updated = this.db.transaction(() => {
      const row = this.repo.update(existing.id, input.schoolId, input.organizationId, {
        guardians: nextGuardians,
      })!;
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'applicant.guardian_removed',
        entityType: 'applicant',
        entityId: row.id,
        metadata: { guardianName: target.fullName },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return row;
    });

    return this.enrich(updated, this.buildMaps(input.organizationId, input.schoolId));
  }

  public transitionApplicant(input: TransitionApplicantInput): ApplicantWithDetails {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }

    if (input.action !== 'ADD_NOTE') {
      if (existing.status === 'ENROLLED') {
        throw new ApiError(409, 'APPLICANT_LOCKED', 'Enrolled applications cannot change workflow status.');
      }
      const allowed = ALLOWED_FROM_STATUS[input.action];
      if (!allowed.includes(existing.status)) {
        throw new ApiError(
          409,
          'INVALID_STATE_TRANSITION',
          `Cannot perform "${input.action}" when application status is "${existing.status}".`
        );
      }
    }

    if ((input.action === 'REJECT' || input.action === 'WITHDRAW') && !(input.comment && input.comment.trim().length >= 2)) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Please provide a brief reason for this decision.');
    }

    const actor = this.lookupActor(input.actorUserId);
    const now = new Date().toISOString();
    const toStatus: ApplicantStatus =
      input.action === 'ADD_NOTE' || input.action === 'RECOMMEND'
        ? existing.status
        : ACTION_TO_STATUS[input.action];

    const patch: Partial<ApplicantRecord> = {
      status: toStatus,
    };
    if (input.action === 'SCHEDULE_INTERVIEW') {
      patch.interviewDate = input.interviewDate?.trim() || null;
      patch.interviewLocation = input.interviewLocation?.trim() || null;
    }
    if (input.action === 'RECOMMEND') {
      patch.recommendedByUserId = input.actorUserId;
      patch.recommendedByName = actor.fullName ?? actor.email ?? 'Reviewer';
      patch.recommendedAt = now;
    }
    if (input.action === 'APPROVE' || input.action === 'REJECT' || input.action === 'WITHDRAW') {
      patch.reviewedByUserId = input.actorUserId;
      patch.reviewedByName = actor.fullName ?? actor.email ?? 'Approver';
      patch.decisionReason = input.comment?.trim() || null;
      patch.decidedAt = now;
    }
    if (input.action === 'WAITLIST') {
      patch.decisionReason = input.comment?.trim() || null;
    }
    if (input.action === 'REOPEN') {
      patch.decisionReason = null;
      patch.decidedAt = null;
    }

    const workflowAction = ACTION_TO_WORKFLOW_EVENT[input.action];

    const updated = this.db.transaction(() => {
      const row = this.repo.update(existing.id, input.schoolId, input.organizationId, patch)!;

      this.repo.insertWorkflowEvent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        applicantId: row.id,
        action: workflowAction,
        fromStatus: existing.status,
        toStatus,
        comment: input.comment?.trim() || null,
        metadata:
          input.action === 'SCHEDULE_INTERVIEW'
            ? {
                interviewDate: patch.interviewDate ?? null,
                interviewLocation: patch.interviewLocation ?? null,
              }
            : undefined,
        actorUserId: input.actorUserId,
        actorName: actor.fullName,
        actorEmail: actor.email,
        createdAt: now,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: `applicant.${workflowAction.toLowerCase()}`,
        entityType: 'applicant',
        entityId: row.id,
        metadata: {
          applicationNumber: row.applicationNumber,
          fromStatus: existing.status,
          toStatus,
          ...(input.comment?.trim() ? { comment: input.comment.trim() } : {}),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    return this.enrich(updated, this.buildMaps(input.organizationId, input.schoolId));
  }

  public reassignBranch(input: {
    organizationId: string;
    schoolId: string;
    applicantId: string;
    campusId: string;
    reason: string;
    allowedCampusIds: string[] | null;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): ApplicantWithDetails {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    if (existing.status === 'ENROLLED') {
      throw new ApiError(409, 'APPLICANT_LOCKED', 'Enrolled applications cannot be reassigned.');
    }
    const school = this.organizations.getSchoolScoped(input.organizationId, input.schoolId);
    if (school?.operatingModel === 'STANDALONE') {
      throw new ApiError(400, 'STANDALONE_SCHOOL', 'Standalone schools do not support branch reassignment.');
    }
    if (input.campusId === existing.campusId) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Choose a different target branch.');
    }

    const nextCampusId = this.resolveTargetCampus(
      input.organizationId,
      input.schoolId,
      input.campusId,
      input.allowedCampusIds,
      { allowUnrestrictedSchoolTarget: input.allowedCampusIds === null }
    );

    const maps = this.buildMaps(input.organizationId, input.schoolId);
    const fromName = maps.campusNameById.get(existing.campusId) ?? 'Previous branch';
    const toName = maps.campusNameById.get(nextCampusId) ?? 'New branch';
    const actor = this.lookupActor(input.actorUserId);
    const now = new Date().toISOString();

    const updated = this.db.transaction(() => {
      const row = this.repo.update(existing.id, input.schoolId, input.organizationId, {
        campusId: nextCampusId,
        alternateCampusId:
          existing.alternateCampusId === nextCampusId ? null : existing.alternateCampusId,
      })!;

      this.repo.insertWorkflowEvent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: nextCampusId,
        applicantId: row.id,
        action: 'REASSIGNED_BRANCH',
        fromStatus: existing.status,
        toStatus: existing.status,
        comment: input.reason.trim(),
        metadata: { fromCampusName: fromName, toCampusName: toName },
        actorUserId: input.actorUserId,
        actorName: actor.fullName,
        actorEmail: actor.email,
        createdAt: now,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: nextCampusId,
        actorUserId: input.actorUserId,
        action: 'applicant.branch_reassigned',
        entityType: 'applicant',
        entityId: row.id,
        metadata: {
          applicationNumber: row.applicationNumber,
          fromCampusName: fromName,
          toCampusName: toName,
          reason: input.reason.trim(),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    return this.enrich(updated, maps);
  }

  public enrollApplicant(input: EnrollApplicantInput): {
    applicant: ApplicantWithDetails;
    student: StudentRecord;
  } {
    const existing = this.getApplicantScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.applicantId
    );
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }
    if (existing.convertedStudentId || existing.status === 'ENROLLED') {
      throw new ApiError(409, 'ALREADY_ENROLLED', 'This applicant has already been enrolled as a student.');
    }
    if (existing.status !== 'APPROVED') {
      throw new ApiError(
        409,
        'NOT_APPROVED',
        'Only approved applications can be enrolled. Approve the slot first.'
      );
    }

    const campusId = this.resolveTargetCampus(
      input.organizationId,
      input.schoolId,
      input.campusId ?? existing.campusId,
      input.allowedCampusIds
    );
    const stream = input.stream.trim();
    if (!stream) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Stream is required to enroll the student.');
    }

    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const actor = this.lookupActor(input.actorUserId);

    const result = this.db.transaction(() => {
      const student = this.db.insertStudent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        admissionNumber: input.admissionNumber,
        firstName: existing.firstName,
        middleName: existing.middleName,
        lastName: existing.lastName,
        dateOfBirth: existing.dateOfBirth,
        gender: existing.gender,
        gradeLevel: input.gradeLevel.trim(),
        stream,
        admissionDate: input.admissionDate || today,
        status: 'ACTIVE',
        nationalNemisUpi: existing.nationalNemisUpi,
        medicalNotes: existing.medicalNotes,
        sourceApplicationId: existing.id,
        sourceApplicationNumber: existing.applicationNumber,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      // Carry forward all applicant guardian contacts onto the enrolled student record.
      for (const g of existing.guardians) {
        const existingGuardian = this.db.tables.guardians.find(
          (row) =>
            row.organizationId === input.organizationId &&
            row.schoolId === input.schoolId &&
            row.phone === g.phone &&
            row.deletedAt === null
        );
        const guardianId = existingGuardian
          ? existingGuardian.id
          : this.db.insertGuardian({
              id: generateUuid(),
              organizationId: input.organizationId,
              schoolId: input.schoolId,
              fullName: g.fullName,
              phone: g.phone,
              email: g.email,
              occupation: g.occupation,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
            }).id;

        this.db.insertStudentGuardian({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          studentId: student.id,
          guardianId,
          relationship: g.relationship,
          isPrimary: g.isPrimary,
          isEmergencyContact: g.isEmergencyContact,
          createdAt: now,
          deletedAt: null,
        });
      }

      const applicantRow = this.repo.update(existing.id, input.schoolId, input.organizationId, {
        campusId,
        status: 'ENROLLED',
        convertedStudentId: student.id,
        convertedAdmissionNumber: student.admissionNumber,
        enrolledAt: now,
      })!;

      this.repo.insertWorkflowEvent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        applicantId: existing.id,
        action: 'ENROLLED',
        fromStatus: 'APPROVED',
        toStatus: 'ENROLLED',
        comment: `Enrolled as ${student.admissionNumber} (${student.gradeLevel} ${student.stream ?? ''}).`,
        metadata: {
          studentId: student.id,
          admissionNumber: student.admissionNumber,
          gradeLevel: student.gradeLevel,
          stream: student.stream,
        },
        actorUserId: input.actorUserId,
        actorName: actor.fullName,
        actorEmail: actor.email,
        createdAt: now,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        actorUserId: input.actorUserId,
        action: 'applicant.enrolled',
        entityType: 'applicant',
        entityId: existing.id,
        metadata: {
          applicationNumber: existing.applicationNumber,
          studentId: student.id,
          admissionNumber: student.admissionNumber,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        actorUserId: input.actorUserId,
        action: 'student.enrolled',
        entityType: 'student',
        entityId: student.id,
        metadata: {
          admissionNumber: student.admissionNumber,
          gradeLevel: student.gradeLevel,
          stream: student.stream,
          sourceApplicationNumber: existing.applicationNumber,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return { applicantRow, student };
    });

    this.events.emit({
      name: 'StudentEnrolled',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId,
      payload: {
        studentId: result.student.id,
        admissionNumber: result.student.admissionNumber,
        sourceApplicationId: existing.id,
      },
    });

    return {
      applicant: this.enrich(result.applicantRow, this.buildMaps(input.organizationId, input.schoolId)),
      student: result.student,
    };
  }

  public getApplicantActivity(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    applicantId: string
  ) {
    const existing = this.getApplicantScoped(organizationId, schoolId, allowedCampusIds, applicantId);
    if (!existing) {
      throw new ApiError(404, 'APPLICANT_NOT_FOUND', 'Applicant record not found in your scope.');
    }

    const userMap = new Map(this.db.tables.users.map((u) => [u.id, u]));
    return this.db
      .withRls({ currentOrganizationId: organizationId, currentUserId: null }, () =>
        this.db
          .selectAuditLogs()
          .filter(
            (l) =>
              l.schoolId === schoolId &&
              l.entityType === 'applicant' &&
              l.entityId === applicantId
          )
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 100)
      .map((l) => {
        const actor = l.actorUserId ? userMap.get(l.actorUserId) : undefined;
        return {
          id: l.id,
          action: l.action,
          entityType: l.entityType,
          entityId: l.entityId,
          actorName: actor?.fullName ?? null,
          actorEmail: actor?.email ?? null,
          metadata: l.metadata,
          requestId: l.requestId,
          createdAt: l.createdAt,
        };
      });
  }
}
