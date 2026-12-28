import type {
  Gender,
  GuardianLinkRecord,
  GuardianRelationship,
  StudentDocumentRecord,
  StudentDocumentType,
  StudentRecord,
  StudentStatus,
  StudentSummaryStats,
  StudentWithGuardians,
} from './students.types.ts';
import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';
import { assertValidMpesaPhone } from '../../common/utils/phone.ts';
import { computeInclusiveDays } from '../../common/utils/medical.ts';
import type {
  LeaveRecordStatus,
  LeaveRecordType,
  MedicalHistoryEntry,
  MedicalHistoryStatus,
  MedicalLeaveRecord,
  MedicalRecordCategory,
  MedicalRecordSeverity,
  MedicalSummaryResponse,
} from '../../common/types/domain.ts';

export interface ListStudentsInput {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  search?: string;
  status?: StudentStatus;
  campusId?: string;
  archiveScope?: 'active' | 'archived' | 'all';
  includeArchivedCount?: boolean;
  limit: number;
  offset: number;
}

export interface EnrollStudentInput {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  data: {
    campusId?: string;
    admissionNumber?: string;
    firstName: string;
    middleName?: string | null;
    lastName: string;
    dateOfBirth: string;
    gender: Gender;
    gradeLevel: string;
    stream: string;
    admissionDate?: string;
    nationalNemisUpi?: string | null;
    medicalNotes?: string | null;
  };
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface UpdateStudentInput {
  organizationId: string;
  schoolId: string;
  studentId: string;
  allowedCampusIds: string[] | null;
  patch: {
    campusId?: string;
    firstName?: string;
    middleName?: string | null;
    lastName?: string;
    dateOfBirth?: string;
    gender?: Gender;
    gradeLevel?: string;
    stream?: string;
    status?: StudentStatus;
    reason?: string;
    nationalNemisUpi?: string | null;
    medicalNotes?: string | null;
  };
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface LinkGuardianInput {
  organizationId: string;
  schoolId: string;
  studentId: string;
  allowedCampusIds: string[] | null;
  data: {
    fullName: string;
    phone: string;
    email?: string;
    emailVerifiedAt?: string | null;
    phoneVerifiedAt?: string | null;
    occupation?: string | null;
    relationship: GuardianRelationship;
    isPrimary: boolean;
    isEmergencyContact: boolean;
  };
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface StudentActionMeta {
  organizationId: string;
  schoolId: string;
  studentId: string;
  allowedCampusIds: string[] | null;
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export class StudentsService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly organizations: OrganizationsService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  private enrichStudent(
    student: StudentRecord,
    campusNameById: Map<string, string>,
    guardiansByStudentId: Map<string, GuardianLinkRecord[]>
  ): StudentWithGuardians {
    return {
      ...student,
      campusName: campusNameById.get(student.campusId),
      guardians: guardiansByStudentId.get(student.id) ?? [],
    };
  }

  private buildMaps(organizationId: string, schoolId: string) {
    const campuses = this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: null },
      () => this.db.selectCampuses().filter((c) => c.schoolId === schoolId)
    );
    const campusNameById = new Map(campuses.map((c) => [c.id, c.name]));

    const guardians = this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: null },
      () => this.db.selectGuardians().filter((g) => g.schoolId === schoolId)
    );
    const guardianById = new Map(guardians.map((g) => [g.id, g]));

    const links = this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: null },
      () => this.db.selectStudentGuardians().filter((sg) => sg.schoolId === schoolId)
    );

    const guardiansByStudentId = new Map<string, GuardianLinkRecord[]>();
    for (const link of links) {
      const g = guardianById.get(link.guardianId);
      if (!g) continue;
      const list = guardiansByStudentId.get(link.studentId) ?? [];
      list.push({
        linkId: link.id,
        guardianId: g.id,
        fullName: g.fullName,
        phone: g.phone,
        email: g.email,
        phoneVerifiedAt: g.phoneVerifiedAt ?? null,
        emailVerifiedAt: g.emailVerifiedAt ?? null,
        occupation: g.occupation,
        relationship: link.relationship,
        isPrimary: link.isPrimary,
        isEmergencyContact: link.isEmergencyContact,
      });
      guardiansByStudentId.set(link.studentId, list);
    }

    // Keep primary guardian listed first for consistent table previews
    for (const list of guardiansByStudentId.values()) {
      list.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
    }

    return { campusNameById, guardiansByStudentId };
  }

  public getStudentById(studentId: string, includeArchived = false): StudentRecord | null {
    return (
      this.db.tables.students.find(
        (s) => s.id === studentId && (includeArchived || s.deletedAt === null)
      ) ?? null
    );
  }

  public getStudentScoped(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    studentId: string,
    includeArchived = false
  ): StudentWithGuardians | null {
    const row = this.db.withRls(
      { currentOrganizationId: organizationId, currentUserId: null },
      () =>
        this.db
          .selectStudents(includeArchived)
          .find((s) => s.id === studentId && s.schoolId === schoolId)
    );
    if (!row) return null;
    if (allowedCampusIds !== null && !allowedCampusIds.includes(row.campusId)) {
      return null;
    }
    const { campusNameById, guardiansByStudentId } = this.buildMaps(organizationId, schoolId);
    return this.enrichStudent(row, campusNameById, guardiansByStudentId);
  }

  public listStudents(input: ListStudentsInput): {
    items: StudentWithGuardians[];
    total: number;
    stats: StudentSummaryStats;
  } {
    const archiveScope = input.archiveScope ?? 'active';
    const allScopedRows = this.db.withRls(
      { currentOrganizationId: input.organizationId, currentUserId: null },
      () =>
        this.db.selectStudents(archiveScope !== 'active' || Boolean(input.includeArchivedCount)).filter((s) => {
          if (s.schoolId !== input.schoolId) return false;
          if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(s.campusId)) {
            return false;
          }
          return true;
        })
    );

    const activeScopedRows = allScopedRows.filter((s) => s.deletedAt === null);
    const archivedCount = allScopedRows.length - activeScopedRows.length;
    const { campusNameById, guardiansByStudentId } = this.buildMaps(input.organizationId, input.schoolId);

    let active = 0;
    let graduated = 0;
    let transferred = 0;
    let withdrawn = 0;
    let inactive = 0;
    let suspended = 0;
    let guardiansLinked = 0;
    for (const s of activeScopedRows) {
      if (s.status === 'ACTIVE') active += 1;
      else if (s.status === 'GRADUATED') graduated += 1;
      else if (s.status === 'TRANSFERRED') transferred += 1;
      else if (s.status === 'WITHDRAWN') withdrawn += 1;
      else if (s.status === 'INACTIVE') inactive += 1;
      else if (s.status === 'SUSPENDED') suspended += 1;
      guardiansLinked += (guardiansByStudentId.get(s.id) ?? []).length;
    }

    const stats: StudentSummaryStats = {
      total: activeScopedRows.length,
      active,
      graduated,
      transferred,
      withdrawn,
      inactive,
      suspended,
      guardiansLinked,
      ...(input.includeArchivedCount ? { archived: archivedCount } : {}),
    };

    let filtered =
      archiveScope === 'archived'
        ? allScopedRows.filter((s) => s.deletedAt !== null)
        : archiveScope === 'all'
          ? allScopedRows
          : activeScopedRows;
    if (input.campusId) {
      if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(input.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied to the requested campus.');
      }
      filtered = filtered.filter((s) => s.campusId === input.campusId);
    }
    if (input.status) {
      filtered = filtered.filter((s) => s.status === input.status);
    }

    let enriched = filtered.map((s) => this.enrichStudent(s, campusNameById, guardiansByStudentId));

    if (input.search) {
      const q = input.search.trim().toLowerCase();
      enriched = enriched.filter((s) => {
        const fullName = [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ').toLowerCase();
        const guardianHit = s.guardians.some(
          (g) => g.fullName.toLowerCase().includes(q) || g.phone.toLowerCase().includes(q)
        );
        return (
          s.admissionNumber.toLowerCase().includes(q) ||
          fullName.includes(q) ||
          s.gradeLevel.toLowerCase().includes(q) ||
          (s.stream ?? '').toLowerCase().includes(q) ||
          (s.nationalNemisUpi ?? '').toLowerCase().includes(q) ||
          guardianHit
        );
      });
    }

    enriched.sort((a, b) => {
      const tDiff = b.createdAt.localeCompare(a.createdAt);
      if (tDiff !== 0) return tDiff;
      return a.admissionNumber.localeCompare(b.admissionNumber);
    });

    const total = enriched.length;
    const items = enriched.slice(input.offset, input.offset + input.limit);
    return { items, total, stats };
  }

  private resolveTargetCampusId(
    organizationId: string,
    schoolId: string,
    requestedCampusId: string | undefined,
    allowedCampusIds: string[] | null
  ): string {
    const school = this.organizations.getSchoolScoped(organizationId, schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found in this organization.');
    }
    const schoolCampuses = this.organizations.listCampusesBySchool(organizationId, schoolId);
    if (schoolCampuses.length === 0) {
      throw new ApiError(409, 'NO_ACTIVE_CAMPUS', 'School has no active campuses.');
    }

    if (school.operatingModel === 'STANDALONE') {
      const defaultCampus = schoolCampuses.find((c) => c.isDefault) ?? schoolCampuses[0];
      if (requestedCampusId && requestedCampusId !== defaultCampus.id) {
        throw new ApiError(
          400,
          'STANDALONE_SCHOOL',
          'Standalone schools operate under their single default campus.'
        );
      }
      if (allowedCampusIds !== null && !allowedCampusIds.includes(defaultCampus.id)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied to this campus.');
      }
      return defaultCampus.id;
    }

    if (requestedCampusId) {
      const target = schoolCampuses.find((c) => c.id === requestedCampusId);
      if (!target) {
        throw new ApiError(404, 'CAMPUS_NOT_FOUND', 'Campus does not belong to this school.');
      }
      if (allowedCampusIds !== null && !allowedCampusIds.includes(target.id)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'You cannot enroll or move students into that campus.');
      }
      return target.id;
    }

    const candidates =
      allowedCampusIds !== null
        ? schoolCampuses.filter((c) => allowedCampusIds.includes(c.id))
        : schoolCampuses;
    if (candidates.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'No authorized campus available for this operation.');
    }
    const preferred = candidates.find((c) => c.isDefault) ?? candidates[0];
    return preferred.id;
  }

  public enrollStudent(input: EnrollStudentInput): StudentWithGuardians {
    const campusId = this.resolveTargetCampusId(
      input.organizationId,
      input.schoolId,
      input.data.campusId,
      input.allowedCampusIds
    );
    const now = new Date().toISOString();
    const today = now.slice(0, 10);

    const stream = input.data.stream?.trim();
    if (!stream) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Stream is required.');
    }

    const record = this.db.transaction(() => {
      const resolvedAdmissionNumber =
        input.data.admissionNumber?.trim().toUpperCase() ||
        this.db.generateNextAdmissionNumber(input.schoolId);
      const created = this.db.insertStudent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        admissionNumber: resolvedAdmissionNumber,
        firstName: input.data.firstName,
        middleName: input.data.middleName?.trim() || null,
        lastName: input.data.lastName,
        dateOfBirth: input.data.dateOfBirth,
        gender: input.data.gender,
        gradeLevel: input.data.gradeLevel,
        stream,
        admissionDate: input.data.admissionDate || today,
        status: 'ACTIVE',
        nationalNemisUpi: input.data.nationalNemisUpi?.trim().toUpperCase() || null,
        medicalNotes: input.data.medicalNotes?.trim() || null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        actorUserId: input.actorUserId,
        action: 'student.enrolled',
        entityType: 'student',
        entityId: created.id,
        metadata: {
          admissionNumber: created.admissionNumber,
          gradeLevel: created.gradeLevel,
          stream: created.stream,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return created;
    });

    this.events.emit({
      name: 'StudentEnrolled',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId,
      payload: { studentId: record.id, admissionNumber: record.admissionNumber },
    });

    const { campusNameById, guardiansByStudentId } = this.buildMaps(input.organizationId, input.schoolId);
    return this.enrichStudent(record, campusNameById, guardiansByStudentId);
  }

  public updateStudent(input: UpdateStudentInput): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }

    let nextCampusId = existing.campusId;
    if (input.patch.campusId && input.patch.campusId !== existing.campusId) {
      nextCampusId = this.resolveTargetCampusId(
        input.organizationId,
        input.schoolId,
        input.patch.campusId,
        input.allowedCampusIds
      );
    }

    const nextStream = input.patch.stream !== undefined ? input.patch.stream.trim() : undefined;
    if (nextStream !== undefined && !nextStream) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'Stream is required.');
    }

    const updatedFields = Object.keys(input.patch).filter(
      (k) => input.patch[k as keyof typeof input.patch] !== undefined
    );

    const updated = this.db.transaction(() => {
      const row = this.db.updateStudent(input.studentId, input.schoolId, input.organizationId, {
        ...(input.patch.campusId !== undefined ? { campusId: nextCampusId } : {}),
        ...(input.patch.firstName !== undefined ? { firstName: input.patch.firstName } : {}),
        ...(input.patch.middleName !== undefined ? { middleName: input.patch.middleName?.trim() || null } : {}),
        ...(input.patch.lastName !== undefined ? { lastName: input.patch.lastName } : {}),
        ...(input.patch.dateOfBirth !== undefined ? { dateOfBirth: input.patch.dateOfBirth } : {}),
        ...(input.patch.gender !== undefined ? { gender: input.patch.gender } : {}),
        ...(input.patch.gradeLevel !== undefined ? { gradeLevel: input.patch.gradeLevel } : {}),
        ...(nextStream !== undefined ? { stream: nextStream } : {}),
        ...(input.patch.status !== undefined ? { status: input.patch.status } : {}),
        ...(input.patch.nationalNemisUpi !== undefined
          ? { nationalNemisUpi: input.patch.nationalNemisUpi?.trim().toUpperCase() || null }
          : {}),
        ...(input.patch.medicalNotes !== undefined
          ? { medicalNotes: input.patch.medicalNotes?.trim() || null }
          : {}),
      });
      if (!row) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found.');
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'student.updated',
        entityType: 'student',
        entityId: row.id,
        metadata: {
          admissionNumber: row.admissionNumber,
          updatedFields,
          status: row.status,
          ...(input.patch.reason ? { reason: input.patch.reason } : {}),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    this.events.emit({
      name: 'StudentUpdated',
      occurredAt: updated.updatedAt,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: updated.campusId,
      payload: { studentId: updated.id, updatedFields },
    });

    const { campusNameById, guardiansByStudentId } = this.buildMaps(input.organizationId, input.schoolId);
    return this.enrichStudent(updated, campusNameById, guardiansByStudentId);
  }

  public archiveStudent(input: StudentActionMeta & { reason?: string }): StudentRecord {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }

    const now = new Date().toISOString();
    const archived = this.db.transaction(() => {
      const row = this.db.updateStudent(input.studentId, input.schoolId, input.organizationId, {
        deletedAt: now,
      });
      if (!row) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found.');
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'student.deleted',
        entityType: 'student',
        entityId: row.id,
        metadata: {
          admissionNumber: row.admissionNumber,
          softDeleted: true,
          ...(input.reason ? { reason: input.reason } : {}),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    this.events.emit({
      name: 'StudentDeleted',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: archived.campusId,
      payload: { studentId: archived.id, admissionNumber: archived.admissionNumber },
    });

    return archived;
  }

  public restoreStudent(input: StudentActionMeta): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId,
      true
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    if (existing.deletedAt === null) {
      throw new ApiError(409, 'STUDENT_ALREADY_ACTIVE', 'This student record is already active.');
    }

    const previousDeletedAt = existing.deletedAt;
    const restored = this.db.transaction(() => {
      const row = this.db.restoreStudent(input.studentId, input.schoolId, input.organizationId);
      if (!row) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Archived student record not found.');
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'student.restored',
        entityType: 'student',
        entityId: row.id,
        metadata: {
          admissionNumber: row.admissionNumber,
          previousDeletedAt,
          status: row.status,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      return row;
    });

    this.events.emit({
      name: 'StudentUpdated',
      occurredAt: restored.updatedAt,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: restored.campusId,
      payload: { studentId: restored.id, updatedFields: ['deletedAt', 'status'] },
    });

    const { campusNameById, guardiansByStudentId } = this.buildMaps(input.organizationId, input.schoolId);
    return this.enrichStudent(restored, campusNameById, guardiansByStudentId);
  }

  public linkGuardian(input: LinkGuardianInput): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }

    const now = new Date().toISOString();
    const guardianId = generateUuid();

    this.db.transaction(() => {
      this.db.insertGuardian({
        id: guardianId,
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        fullName: input.data.fullName,
        phone: assertValidMpesaPhone(input.data.phone, 'Guardian phone number').display,
        email: input.data.email?.trim() || null,
        phoneVerifiedAt: input.data.phoneVerifiedAt ?? null,
        emailVerifiedAt: input.data.email?.trim() ? (input.data.emailVerifiedAt ?? null) : null,
        occupation: input.data.occupation?.trim() || null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      this.db.insertStudentGuardian({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        studentId: existing.id,
        guardianId,
        relationship: input.data.relationship,
        isPrimary: input.data.isPrimary,
        isEmergencyContact: input.data.isEmergencyContact,
        createdAt: now,
        deletedAt: null,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.guardian_linked',
        entityType: 'student',
        entityId: existing.id,
        metadata: {
          guardianId,
          relationship: input.data.relationship,
          isPrimary: input.data.isPrimary,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });

    this.events.emit({
      name: 'GuardianLinked',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      payload: { studentId: existing.id, guardianId, relationship: input.data.relationship },
    });

    return this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      existing.id
    )!;
  }

  public unlinkGuardian(input: StudentActionMeta & { guardianId: string }): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }

    const now = new Date().toISOString();
    this.db.transaction(() => {
      const removed = this.db.softDeleteStudentGuardian(
        existing.id,
        input.guardianId,
        input.schoolId,
        input.organizationId
      );
      if (!removed) {
        throw new ApiError(404, 'GUARDIAN_LINK_NOT_FOUND', 'Guardian link not found for this student.');
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.guardian_unlinked',
        entityType: 'student',
        entityId: existing.id,
        metadata: { guardianId: input.guardianId },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });

    this.events.emit({
      name: 'GuardianUnlinked',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: existing.campusId,
      payload: { studentId: existing.id, guardianId: input.guardianId },
    });

    return this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      existing.id
    )!;
  }

  public seedSampleStudents(input: {
    organizationId: string;
    schoolId: string;
    allowedCampusIds: string[] | null;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { createdCount: number } {
    const school = this.organizations.getSchoolScoped(input.organizationId, input.schoolId);
    if (!school) {
      throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
    }

    const campuses = this.organizations
      .listCampusesBySchool(input.organizationId, input.schoolId, input.allowedCampusIds)
      .filter((c) => c.status === 'ACTIVE');

    if (campuses.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'No active campus available in your scope.');
    }

    const prefix = school.code.replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'SCH';
    const samples: Array<{
      adm: string;
      firstName: string;
      middleName?: string;
      lastName: string;
      dob: string;
      gender: Gender;
      gradeLevel: string;
      stream: string;
      nemis: string;
      status: StudentStatus;
      guardian: {
        fullName: string;
        phone: string;
        email: string;
        occupation: string;
        relationship: GuardianRelationship;
      };
    }> = [
      {
        adm: `${prefix}/2026/001`,
        firstName: 'Amani',
        middleName: 'Njeri',
        lastName: 'Kamau',
        dob: '2016-04-12',
        gender: 'FEMALE',
        gradeLevel: 'Grade 4',
        stream: 'East',
        nemis: 'NEM-482910',
        status: 'ACTIVE',
        guardian: {
          fullName: 'Wanjiku Kamau',
          phone: '+254 712 340 118',
          email: 'w.kamau@example.co.ke',
          occupation: 'Pharmacist',
          relationship: 'MOTHER',
        },
      },
      {
        adm: `${prefix}/2026/002`,
        firstName: 'Brian',
        middleName: 'Odhiambo',
        lastName: 'Otieno',
        dob: '2013-09-25',
        gender: 'MALE',
        gradeLevel: 'Grade 7',
        stream: 'North',
        nemis: 'NEM-593104',
        status: 'ACTIVE',
        guardian: {
          fullName: 'David Otieno',
          phone: '+254 722 819 402',
          email: 'd.otieno@example.co.ke',
          occupation: 'Civil Engineer',
          relationship: 'FATHER',
        },
      },
      {
        adm: `${prefix}/2026/003`,
        firstName: 'Halima',
        lastName: 'Hassan',
        dob: '2011-02-18',
        gender: 'FEMALE',
        gradeLevel: 'Grade 9',
        stream: 'West',
        nemis: 'NEM-614287',
        status: 'ACTIVE',
        guardian: {
          fullName: 'Fatuma Hassan',
          phone: '+254 733 502 911',
          email: 'f.hassan@example.co.ke',
          occupation: 'Business Owner',
          relationship: 'MOTHER',
        },
      },
      {
        adm: `${prefix}/2026/004`,
        firstName: 'Kelvin',
        middleName: 'Kiprono',
        lastName: 'Ruto',
        dob: '2010-11-03',
        gender: 'MALE',
        gradeLevel: 'Form 2',
        stream: 'Blue',
        nemis: 'NEM-708415',
        status: 'ACTIVE',
        guardian: {
          fullName: 'Peter Ruto',
          phone: '+254 701 664 230',
          email: 'p.ruto@example.co.ke',
          occupation: 'Agronomist',
          relationship: 'FATHER',
        },
      },
      {
        adm: `${prefix}/2026/005`,
        firstName: 'Faith',
        middleName: 'Mwende',
        lastName: 'Mutua',
        dob: '2009-07-29',
        gender: 'FEMALE',
        gradeLevel: 'Form 3',
        stream: 'Green',
        nemis: 'NEM-820359',
        status: 'TRANSFERRED',
        guardian: {
          fullName: 'Agnes Mutua',
          phone: '+254 720 441 789',
          email: 'a.mutua@example.co.ke',
          occupation: 'Accountant',
          relationship: 'GUARDIAN',
        },
      },
      {
        adm: `${prefix}/2026/006`,
        firstName: 'Liam',
        middleName: 'Kariuki',
        lastName: 'Mwangi',
        dob: '2020-01-14',
        gender: 'MALE',
        gradeLevel: 'PP2',
        stream: 'Sunflower',
        nemis: 'NEM-912044',
        status: 'ACTIVE',
        guardian: {
          fullName: 'Grace Mwangi',
          phone: '+254 711 908 321',
          email: 'g.mwangi@example.co.ke',
          occupation: 'Architect',
          relationship: 'MOTHER',
        },
      },
    ];

    const existingAdms = new Set(
      this.db.tables.students
        .filter((s) => s.schoolId === input.schoolId && s.deletedAt === null)
        .map((s) => s.admissionNumber.toUpperCase())
    );

    let createdCount = 0;
    samples.forEach((sample, idx) => {
      if (existingAdms.has(sample.adm.toUpperCase())) return;
      const campus = campuses[idx % campuses.length];
      const enrolled = this.enrollStudent({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        allowedCampusIds: input.allowedCampusIds,
        data: {
          campusId: campus.id,
          admissionNumber: sample.adm,
          firstName: sample.firstName,
          middleName: sample.middleName ?? null,
          lastName: sample.lastName,
          dateOfBirth: sample.dob,
          gender: sample.gender,
          gradeLevel: sample.gradeLevel,
          stream: sample.stream,
          nationalNemisUpi: sample.nemis,
        },
        actorUserId: input.actorUserId,
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      if (sample.status !== 'ACTIVE') {
        this.updateStudent({
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          studentId: enrolled.id,
          allowedCampusIds: input.allowedCampusIds,
          patch: { status: sample.status },
          actorUserId: input.actorUserId,
          requestId: input.requestId,
          ip: input.ip,
          userAgent: input.userAgent,
        });
      }

      this.linkGuardian({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        studentId: enrolled.id,
        allowedCampusIds: input.allowedCampusIds,
        data: {
          ...sample.guardian,
          isPrimary: true,
          isEmergencyContact: true,
        },
        actorUserId: input.actorUserId,
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });

      createdCount += 1;
    });

    return { createdCount };
  }

  // ---- Student Medical Notes, Medical History & Sick Off / Leave ----
  public getMedicalSummary(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    studentId: string,
    includeArchived = false
  ): MedicalSummaryResponse {
    const existing = this.getStudentScoped(
      organizationId,
      schoolId,
      allowedCampusIds,
      studentId,
      includeArchived
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    return this.db.withRls({ currentOrganizationId: organizationId, currentUserId: null }, () => {
      const history = this.db
        .selectMedicalHistory()
        .filter((e) => e.schoolId === schoolId && e.subjectType === 'STUDENT' && e.subjectId === studentId)
        .sort((a, b) => {
          const d = b.recordedDate.localeCompare(a.recordedDate);
          return d !== 0 ? d : b.createdAt.localeCompare(a.createdAt);
        });
      const leaves = this.db
        .selectMedicalLeaves()
        .filter((l) => l.schoolId === schoolId && l.subjectType === 'STUDENT' && l.subjectId === studentId)
        .sort((a, b) => {
          const d = b.startDate.localeCompare(a.startDate);
          return d !== 0 ? d : b.createdAt.localeCompare(a.createdAt);
        });
      return {
        medicalNotes: existing.medicalNotes ?? null,
        history,
        leaves,
      };
    });
  }

  public updateMedicalNotes(
    input: StudentActionMeta & { medicalNotes: string | null }
  ): { medicalNotes: string | null } {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    const cleaned = input.medicalNotes?.trim() || null;
    this.db.transaction(() => {
      const row = this.db.updateStudent(input.studentId, input.schoolId, input.organizationId, {
        medicalNotes: cleaned,
      });
      if (!row) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'student.medical_notes_updated',
        entityType: 'student',
        entityId: row.id,
        metadata: { admissionNumber: row.admissionNumber, hasNotes: Boolean(cleaned) },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
    return { medicalNotes: cleaned };
  }

  public addMedicalHistory(
    input: StudentActionMeta & {
      actorName: string | null;
      data: {
        category: MedicalRecordCategory;
        title: string;
        recordedDate: string;
        severity: MedicalRecordSeverity;
        status: MedicalHistoryStatus;
        providerName?: string | null;
        details?: string | null;
      };
    }
  ): MedicalHistoryEntry {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    const now = new Date().toISOString();
    return this.db.transaction(() => {
      const entry = this.db.insertMedicalHistory({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        subjectType: 'STUDENT',
        subjectId: existing.id,
        category: input.data.category,
        title: input.data.title.trim(),
        recordedDate: input.data.recordedDate,
        severity: input.data.severity,
        status: input.data.status,
        providerName: input.data.providerName?.trim() || null,
        details: input.data.details?.trim() || null,
        recordedByUserId: input.actorUserId,
        recordedByName: input.actorName,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.medical_history_added',
        entityType: 'student',
        entityId: existing.id,
        metadata: {
          entryId: entry.id,
          category: entry.category,
          title: entry.title,
          severity: entry.severity,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return entry;
    });
  }

  public updateMedicalHistory(
    input: StudentActionMeta & {
      entryId: string;
      patch: {
        category?: MedicalRecordCategory;
        title?: string;
        recordedDate?: string;
        severity?: MedicalRecordSeverity;
        status?: MedicalHistoryStatus;
        providerName?: string | null;
        details?: string | null;
      };
    }
  ): MedicalHistoryEntry {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    return this.db.transaction(() => {
      const updated = this.db.updateMedicalHistory(
        input.entryId,
        input.schoolId,
        input.organizationId,
        'STUDENT',
        existing.id,
        {
          ...(input.patch.category !== undefined ? { category: input.patch.category } : {}),
          ...(input.patch.title !== undefined ? { title: input.patch.title.trim() } : {}),
          ...(input.patch.recordedDate !== undefined ? { recordedDate: input.patch.recordedDate } : {}),
          ...(input.patch.severity !== undefined ? { severity: input.patch.severity } : {}),
          ...(input.patch.status !== undefined ? { status: input.patch.status } : {}),
          ...(input.patch.providerName !== undefined
            ? { providerName: input.patch.providerName?.trim() || null }
            : {}),
          ...(input.patch.details !== undefined
            ? { details: input.patch.details?.trim() || null }
            : {}),
        }
      );
      if (!updated) {
        throw new ApiError(404, 'MEDICAL_ENTRY_NOT_FOUND', 'Medical history entry not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.medical_history_updated',
        entityType: 'student',
        entityId: existing.id,
        metadata: {
          entryId: updated.id,
          title: updated.title,
          status: updated.status,
          severity: updated.severity,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return updated;
    });
  }

  public removeMedicalHistory(input: StudentActionMeta & { entryId: string }): void {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    this.db.transaction(() => {
      const removed = this.db.softDeleteMedicalHistory(
        input.entryId,
        input.schoolId,
        input.organizationId,
        'STUDENT',
        existing.id
      );
      if (!removed) {
        throw new ApiError(404, 'MEDICAL_ENTRY_NOT_FOUND', 'Medical history entry not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.medical_history_removed',
        entityType: 'student',
        entityId: existing.id,
        metadata: { entryId: removed.id, title: removed.title },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
  }

  public addMedicalLeave(
    input: StudentActionMeta & {
      actorName: string | null;
      data: {
        leaveType: LeaveRecordType;
        startDate: string;
        endDate: string;
        status: LeaveRecordStatus;
        reason: string;
        facilityOrDoctor?: string | null;
        referenceNumber?: string | null;
        notes?: string | null;
        approvedByName?: string | null;
      };
    }
  ): MedicalLeaveRecord {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    if (input.data.endDate < input.data.startDate) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'End date cannot be earlier than start date.');
    }
    const now = new Date().toISOString();
    const daysCount = computeInclusiveDays(input.data.startDate, input.data.endDate);
    return this.db.transaction(() => {
      const leave = this.db.insertMedicalLeave({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        subjectType: 'STUDENT',
        subjectId: existing.id,
        leaveType: input.data.leaveType,
        startDate: input.data.startDate,
        endDate: input.data.endDate,
        daysCount,
        status: input.data.status,
        reason: input.data.reason.trim(),
        facilityOrDoctor: input.data.facilityOrDoctor?.trim() || null,
        referenceNumber: input.data.referenceNumber?.trim() || null,
        notes: input.data.notes?.trim() || null,
        approvedByName: input.data.approvedByName?.trim() || null,
        recordedByUserId: input.actorUserId,
        recordedByName: input.actorName,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.leave_recorded',
        entityType: 'student',
        entityId: existing.id,
        metadata: {
          leaveId: leave.id,
          leaveType: leave.leaveType,
          startDate: leave.startDate,
          endDate: leave.endDate,
          daysCount: leave.daysCount,
          status: leave.status,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return leave;
    });
  }

  public updateMedicalLeave(
    input: StudentActionMeta & {
      leaveId: string;
      patch: {
        leaveType?: LeaveRecordType;
        startDate?: string;
        endDate?: string;
        status?: LeaveRecordStatus;
        reason?: string;
        facilityOrDoctor?: string | null;
        referenceNumber?: string | null;
        notes?: string | null;
        approvedByName?: string | null;
      };
    }
  ): MedicalLeaveRecord {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    const current = this.db.tables.medicalLeaveRecords.find(
      (l) =>
        l.id === input.leaveId &&
        l.schoolId === input.schoolId &&
        l.organizationId === input.organizationId &&
        l.subjectType === 'STUDENT' &&
        l.subjectId === existing.id &&
        l.deletedAt === null
    );
    if (!current) {
      throw new ApiError(404, 'LEAVE_RECORD_NOT_FOUND', 'Sick off / leave record not found.');
    }
    const nextStart = input.patch.startDate ?? current.startDate;
    const nextEnd = input.patch.endDate ?? current.endDate;
    if (nextEnd < nextStart) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'End date cannot be earlier than start date.');
    }
    const daysCount = computeInclusiveDays(nextStart, nextEnd);
    return this.db.transaction(() => {
      const updated = this.db.updateMedicalLeave(
        input.leaveId,
        input.schoolId,
        input.organizationId,
        'STUDENT',
        existing.id,
        {
          ...(input.patch.leaveType !== undefined ? { leaveType: input.patch.leaveType } : {}),
          ...(input.patch.startDate !== undefined ? { startDate: input.patch.startDate } : {}),
          ...(input.patch.endDate !== undefined ? { endDate: input.patch.endDate } : {}),
          daysCount,
          ...(input.patch.status !== undefined ? { status: input.patch.status } : {}),
          ...(input.patch.reason !== undefined ? { reason: input.patch.reason.trim() } : {}),
          ...(input.patch.facilityOrDoctor !== undefined
            ? { facilityOrDoctor: input.patch.facilityOrDoctor?.trim() || null }
            : {}),
          ...(input.patch.referenceNumber !== undefined
            ? { referenceNumber: input.patch.referenceNumber?.trim() || null }
            : {}),
          ...(input.patch.notes !== undefined ? { notes: input.patch.notes?.trim() || null } : {}),
          ...(input.patch.approvedByName !== undefined
            ? { approvedByName: input.patch.approvedByName?.trim() || null }
            : {}),
        }
      );
      if (!updated) {
        throw new ApiError(404, 'LEAVE_RECORD_NOT_FOUND', 'Sick off / leave record not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.leave_updated',
        entityType: 'student',
        entityId: existing.id,
        metadata: {
          leaveId: updated.id,
          leaveType: updated.leaveType,
          status: updated.status,
          daysCount: updated.daysCount,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return updated;
    });
  }

  public removeMedicalLeave(input: StudentActionMeta & { leaveId: string }): void {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    this.db.transaction(() => {
      const removed = this.db.softDeleteMedicalLeave(
        input.leaveId,
        input.schoolId,
        input.organizationId,
        'STUDENT',
        existing.id
      );
      if (!removed) {
        throw new ApiError(404, 'LEAVE_RECORD_NOT_FOUND', 'Sick off / leave record not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.leave_removed',
        entityType: 'student',
        entityId: existing.id,
        metadata: { leaveId: removed.id, leaveType: removed.leaveType },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
  }

  public addDocument(
    input: StudentActionMeta & {
      document: {
        type: StudentDocumentType;
        name: string;
        mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
        sizeBytes: number;
        dataUrl: string;
      };
    }
  ): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    const current = existing.documents ?? [];
    if (current.length >= 12) {
      throw new ApiError(
        400,
        'DOCUMENT_LIMIT_REACHED',
        'Maximum of 12 documents allowed per student record.'
      );
    }
    const newDoc: StudentDocumentRecord = {
      id: generateUuid(),
      type: input.document.type,
      name: input.document.name.trim(),
      mimeType: input.document.mimeType,
      sizeBytes: input.document.sizeBytes,
      dataUrl: input.document.dataUrl,
      uploadedAt: new Date().toISOString(),
    };
    this.db.transaction(() => {
      const updated = this.db.updateStudent(
        existing.id,
        input.schoolId,
        input.organizationId,
        { documents: [...current, newDoc] }
      );
      if (!updated) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.document_added',
        entityType: 'student',
        entityId: existing.id,
        metadata: { documentId: newDoc.id, documentType: newDoc.type, name: newDoc.name },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
    return this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      existing.id
    )!;
  }

  public removeDocument(
    input: StudentActionMeta & {
      documentId: string;
    }
  ): StudentWithGuardians {
    const existing = this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.studentId
    );
    if (!existing) {
      throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found in your scope.');
    }
    const current = existing.documents ?? [];
    const target = current.find((d) => d.id === input.documentId);
    if (!target) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    }
    this.db.transaction(() => {
      const updated = this.db.updateStudent(
        existing.id,
        input.schoolId,
        input.organizationId,
        { documents: current.filter((d) => d.id !== input.documentId) }
      );
      if (!updated) {
        throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student record not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'student.document_removed',
        entityType: 'student',
        entityId: existing.id,
        metadata: { documentId: target.id, documentType: target.type, name: target.name },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
    return this.getStudentScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      existing.id
    )!;
  }
}
