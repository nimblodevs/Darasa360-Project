import type {
  CampusAllocation,
  EmploymentType,
  StaffCategory,
  StaffDocumentRecord,
  StaffDocumentType,
  StaffEmployerType,
  StaffGender,
  StaffLeaveAttachmentRecord,
  StaffLeaveBalanceItem,
  StaffLeaveCategory,
  StaffLeaveEntitlementRecord,
  StaffLeaveRequestRecord,
  StaffLeaveRequestStatus,
  StaffLeaveRequestView,
  StaffProfileRecord,
  StaffStatus,
  StaffWithAssignments,
  TeacherAssignmentRecord,
  TeacherAssignmentRole,
} from './staff.types.ts';
import { generateUuid } from '../../core/crypto.ts';
import type { DarasaDatabase } from '../../core/db.ts';
import { ApiError } from '../../core/errors.ts';
import type { DomainEventBus } from '../../core/eventBus.ts';
import type { AuditService } from '../audit/index.ts';
import type { OrganizationsService } from '../organizations/index.ts';
import { assertValidMpesaPhone } from '../../common/utils/phone.ts';
import { normalizePhoneCanonical } from '../../common/utils/uniqueness.ts';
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

export interface StaffActorMeta {
  actorUserId: string;
  requestId: string;
  ip?: string | null;
  userAgent?: string | null;
}

export interface ListStaffInput {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  search?: string;
  status?: StaffStatus;
  campusId?: string;
  archiveScope?: 'active' | 'archived' | 'all';
}

export interface CreateStaffInput extends StaffActorMeta {
  organizationId: string;
  schoolId: string;
  allowedCampusIds: string[] | null;
  data: {
    campusId?: string;
    authorizedCampusIds?: string[];
    campusAllocations?: CampusAllocation[];
    staffNumber?: string;
    fullName: string;
    gender?: StaffGender | null;
    dateOfBirth?: string | null;
    nationalIdNumber?: string | null;
    nationality?: string | null;
    email: string;
    phone?: string | null;
    alternativePhone?: string | null;
    emailVerifiedAt?: string | null;
    phoneVerifiedAt?: string | null;
    staffCategory?: StaffCategory | null;
    staffEmployerType?: StaffEmployerType;
    department?: string | null;
    designation: string;
    employmentType: EmploymentType;
    tscNumber?: string | null;
    kraPin?: string | null;
    highestQualification?: string | null;
    hireDate?: string | null;
    probationEndDate?: string | null;
    contractEndDate?: string | null;
    reportingTo?: string | null;
    county?: string | null;
    subCounty?: string | null;
    homeAddress?: string | null;
    emergencyContactName?: string | null;
    emergencyContactRelationship?: string | null;
    emergencyContactPhone?: string | null;
  };
}

export interface UpdateStaffInput extends StaffActorMeta {
  organizationId: string;
  schoolId: string;
  staffId: string;
  allowedCampusIds: string[] | null;
  patch: {
    campusId?: string;
    authorizedCampusIds?: string[];
    campusAllocations?: CampusAllocation[];
    fullName?: string;
    gender?: StaffGender | null;
    dateOfBirth?: string | null;
    nationalIdNumber?: string | null;
    nationality?: string | null;
    phone?: string | null;
    alternativePhone?: string | null;
    phoneVerifiedAt?: string | null;
    staffCategory?: StaffCategory | null;
    staffEmployerType?: StaffEmployerType;
    department?: string | null;
    designation?: string;
    employmentType?: EmploymentType;
    tscNumber?: string | null;
    kraPin?: string | null;
    highestQualification?: string | null;
    hireDate?: string | null;
    probationEndDate?: string | null;
    contractEndDate?: string | null;
    reportingTo?: string | null;
    county?: string | null;
    subCounty?: string | null;
    homeAddress?: string | null;
    emergencyContactName?: string | null;
    emergencyContactRelationship?: string | null;
    emergencyContactPhone?: string | null;
    status?: StaffStatus;
    medicalNotes?: string | null;
    reason?: string;
  };
}

export interface AssignTeacherInput extends StaffActorMeta {
  organizationId: string;
  schoolId: string;
  staffId: string;
  academicYearId: string;
  classId: string;
  subjectId?: string | null;
  roleType: TeacherAssignmentRole;
  allowedCampusIds: string[] | null;
}

export class StaffService {
  constructor(
    private readonly db: DarasaDatabase,
    private readonly organizations: OrganizationsService,
    private readonly audit: AuditService,
    private readonly events: DomainEventBus
  ) {}

  public getStaffById(staffId: string, includeArchived = false): StaffProfileRecord | null {
    return (
      this.db.tables.staffProfiles.find(
        (s) => s.id === staffId && (includeArchived || s.deletedAt === null)
      ) ?? null
    );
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
    const schoolCampuses = this.organizations
      .listCampusesBySchool(organizationId, schoolId)
      .filter((c) => c.status === 'ACTIVE');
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
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for the requested campus.');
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
    return (candidates.find((c) => c.isDefault) ?? candidates[0]).id;
  }

  private enrichList(
    organizationId: string,
    schoolId: string,
    rows: StaffProfileRecord[]
  ): StaffWithAssignments[] {
    return this.db.withRls({ currentOrganizationId: organizationId, currentUserId: null }, () => {
      const campusMap = new Map(
        this.db.selectCampuses().filter((c) => c.schoolId === schoolId).map((c) => [c.id, c.name])
      );
      const classMap = new Map(
        this.db.selectClasses().filter((c) => c.schoolId === schoolId).map((c) => [c.id, c.name])
      );
      const subjectMap = new Map(
        this.db.selectSubjects().filter((s) => s.schoolId === schoolId).map((s) => [s.id, s.name])
      );
      const yearMap = new Map(
        this.db.selectAcademicYears().filter((y) => y.schoolId === schoolId).map((y) => [y.id, y.name])
      );
      const assignmentsByStaff = new Map<string, TeacherAssignmentRecord[]>();
      for (const a of this.db.selectTeacherAssignments().filter((x) => x.schoolId === schoolId)) {
        const list = assignmentsByStaff.get(a.staffId) ?? [];
        list.push({
          ...a,
          campusName: campusMap.get(a.campusId),
          className: classMap.get(a.classId),
          subjectName: a.subjectId ? subjectMap.get(a.subjectId) ?? null : null,
          academicYearName: yearMap.get(a.academicYearId),
        });
        assignmentsByStaff.set(a.staffId, list);
      }

      return rows.map((s) => ({
        ...s,
        campusName: campusMap.get(s.campusId),
        assignments: assignmentsByStaff.get(s.id) ?? [],
      }));
    });
  }

  public countArchivedStaff(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null
  ): number {
    return this.db.withRls({ currentOrganizationId: organizationId, currentUserId: null }, () =>
      this.db.selectStaffProfiles(true).filter((s) => {
        if (s.schoolId !== schoolId || s.deletedAt === null) return false;
        if (allowedCampusIds !== null && !allowedCampusIds.includes(s.campusId)) return false;
        return true;
      }).length
    );
  }

  public listStaff(input: ListStaffInput): StaffWithAssignments[] {
    const archiveScope = input.archiveScope ?? 'active';
    const scopedRows = this.db.withRls({ currentOrganizationId: input.organizationId, currentUserId: null }, () =>
      this.db.selectStaffProfiles(archiveScope !== 'active').filter((s) => {
        if (s.schoolId !== input.schoolId) return false;
        if (archiveScope === 'archived' && s.deletedAt === null) return false;
        if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(s.campusId)) {
          return false;
        }
        return true;
      })
    );

    let filtered = scopedRows;
    if (input.campusId) {
      if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(input.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied to the requested campus.');
      }
      filtered = filtered.filter((s) => s.campusId === input.campusId);
    }
    if (input.status) {
      filtered = filtered.filter((s) => s.status === input.status);
    }
    if (input.search) {
      const q = input.search.trim().toLowerCase();
      filtered = filtered.filter(
        (s) =>
          s.fullName.toLowerCase().includes(q) ||
          s.staffNumber.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q) ||
          s.designation.toLowerCase().includes(q) ||
          (s.department ?? '').toLowerCase().includes(q)
      );
    }

    filtered.sort((a, b) => a.fullName.localeCompare(b.fullName));
    return this.enrichList(input.organizationId, input.schoolId, filtered);
  }

  public getStaffScoped(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    staffId: string,
    includeArchived = false
  ): StaffWithAssignments | null {
    const row = this.db.withRls({ currentOrganizationId: organizationId, currentUserId: null }, () =>
      this.db
        .selectStaffProfiles(includeArchived)
        .find((s) => s.id === staffId && s.schoolId === schoolId)
    );
    if (!row) return null;
    if (allowedCampusIds !== null && !allowedCampusIds.includes(row.campusId)) {
      return null;
    }
    return this.enrichList(organizationId, schoolId, [row])[0];
  }

  public previewNextStaffNumber(schoolId: string): string {
    return this.db.generateNextStaffNumber(schoolId);
  }

  public createStaff(input: CreateStaffInput): StaffWithAssignments {
    const campusId = this.resolveTargetCampusId(
      input.organizationId,
      input.schoolId,
      input.data.campusId,
      input.allowedCampusIds
    );
    const now = new Date().toISOString();

    const record = this.db.transaction(() => {
      const resolvedStaffNumber =
        input.data.staffNumber && input.data.staffNumber.trim()
          ? input.data.staffNumber.trim().toUpperCase()
          : this.db.generateNextStaffNumber(input.schoolId);

      const created = this.db.insertStaffProfile({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        userId: null,
        staffNumber: resolvedStaffNumber,
        fullName: input.data.fullName,
        gender: input.data.gender ?? null,
        dateOfBirth: input.data.dateOfBirth || null,
        nationalIdNumber: input.data.nationalIdNumber?.trim() || null,
        nationality: input.data.nationality?.trim() || null,
        email: input.data.email,
        phone: input.data.phone?.trim()
          ? assertValidMpesaPhone(input.data.phone, 'Staff phone number').display
          : null,
        alternativePhone: input.data.alternativePhone?.trim() || null,
        emailVerifiedAt: input.data.emailVerifiedAt ?? null,
        phoneVerifiedAt: input.data.phone?.trim() ? (input.data.phoneVerifiedAt ?? null) : null,
        staffCategory: input.data.staffCategory ?? null,
        staffEmployerType: input.data.staffEmployerType ?? 'BOM',
        authorizedCampusIds: this.normalizeAuthorizedCampusIds(
          input.schoolId,
          campusId,
          input.data.authorizedCampusIds
        ),
        campusAllocations: this.normalizeCampusAllocations(
          input.schoolId,
          campusId,
          input.data.campusAllocations
        ),
        department: input.data.department?.trim() || null,
        designation: input.data.designation,
        employmentType: input.data.employmentType,
        tscNumber: input.data.tscNumber?.trim().toUpperCase() || null,
        kraPin: input.data.kraPin?.trim().toUpperCase() || null,
        highestQualification: input.data.highestQualification?.trim() || null,
        hireDate: input.data.hireDate || now.slice(0, 10),
        probationEndDate: input.data.probationEndDate || null,
        contractEndDate: input.data.contractEndDate || null,
        reportingTo: input.data.reportingTo?.trim() || null,
        county: input.data.county?.trim() || null,
        subCounty: input.data.subCounty?.trim() || null,
        homeAddress: input.data.homeAddress?.trim() || null,
        emergencyContactName: input.data.emergencyContactName?.trim() || null,
        emergencyContactRelationship: input.data.emergencyContactRelationship?.trim() || null,
        emergencyContactPhone: input.data.emergencyContactPhone?.trim() || null,
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        actorUserId: input.actorUserId,
        action: 'staff.created',
        entityType: 'staff_profile',
        entityId: created.id,
        metadata: { staffNumber: created.staffNumber, designation: created.designation },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return created;
    });

    this.events.emit({
      name: 'StaffCreated',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId,
      payload: { staffId: record.id, staffNumber: record.staffNumber },
    });
    return this.enrichList(input.organizationId, input.schoolId, [record])[0];
  }

  public updateStaff(input: UpdateStaffInput): StaffWithAssignments {
    const existing = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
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

    let phonePatch: { phone?: string | null; phoneVerifiedAt?: string | null } = {};
    if (input.patch.phone !== undefined) {
      const nextPhone = input.patch.phone?.trim()
        ? assertValidMpesaPhone(input.patch.phone, 'Staff phone number').display
        : null;
      const phoneChanged =
        normalizePhoneCanonical(existing.phone) !== normalizePhoneCanonical(nextPhone);
      phonePatch = {
        phone: nextPhone,
        ...(!nextPhone
          ? { phoneVerifiedAt: null }
          : phoneChanged
            ? { phoneVerifiedAt: input.patch.phoneVerifiedAt ?? null }
            : input.patch.phoneVerifiedAt !== undefined
              ? { phoneVerifiedAt: input.patch.phoneVerifiedAt }
              : {}),
      };
    } else if (input.patch.phoneVerifiedAt !== undefined && existing.phone) {
      phonePatch = { phoneVerifiedAt: input.patch.phoneVerifiedAt };
    }

    const updated = this.db.transaction(() => {
      const row = this.db.updateStaffProfile(input.staffId, input.schoolId, input.organizationId, {
        ...(input.patch.campusId !== undefined ? { campusId: nextCampusId } : {}),
        ...(input.patch.authorizedCampusIds !== undefined
          ? {
              authorizedCampusIds: this.normalizeAuthorizedCampusIds(
                input.schoolId,
                nextCampusId,
                input.patch.authorizedCampusIds
              ),
            }
          : {}),
        ...(input.patch.campusAllocations !== undefined
          ? {
              campusAllocations: this.normalizeCampusAllocations(
                input.schoolId,
                nextCampusId,
                input.patch.campusAllocations
              ),
            }
          : {}),
        ...(input.patch.fullName !== undefined ? { fullName: input.patch.fullName } : {}),
        ...(input.patch.gender !== undefined ? { gender: input.patch.gender } : {}),
        ...(input.patch.dateOfBirth !== undefined ? { dateOfBirth: input.patch.dateOfBirth } : {}),
        ...(input.patch.nationalIdNumber !== undefined
          ? { nationalIdNumber: input.patch.nationalIdNumber?.trim() || null }
          : {}),
        ...(input.patch.nationality !== undefined
          ? { nationality: input.patch.nationality?.trim() || null }
          : {}),
        ...phonePatch,
        ...(input.patch.alternativePhone !== undefined
          ? { alternativePhone: input.patch.alternativePhone?.trim() || null }
          : {}),
        ...(input.patch.staffCategory !== undefined ? { staffCategory: input.patch.staffCategory } : {}),
        ...(input.patch.staffEmployerType !== undefined
          ? { staffEmployerType: input.patch.staffEmployerType }
          : {}),
        ...(input.patch.department !== undefined ? { department: input.patch.department?.trim() || null } : {}),
        ...(input.patch.designation !== undefined ? { designation: input.patch.designation } : {}),
        ...(input.patch.employmentType !== undefined ? { employmentType: input.patch.employmentType } : {}),
        ...(input.patch.tscNumber !== undefined
          ? { tscNumber: input.patch.tscNumber?.trim().toUpperCase() || null }
          : {}),
        ...(input.patch.kraPin !== undefined
          ? { kraPin: input.patch.kraPin?.trim().toUpperCase() || null }
          : {}),
        ...(input.patch.highestQualification !== undefined
          ? { highestQualification: input.patch.highestQualification?.trim() || null }
          : {}),
        ...(input.patch.hireDate !== undefined ? { hireDate: input.patch.hireDate } : {}),
        ...(input.patch.probationEndDate !== undefined
          ? { probationEndDate: input.patch.probationEndDate }
          : {}),
        ...(input.patch.contractEndDate !== undefined
          ? { contractEndDate: input.patch.contractEndDate }
          : {}),
        ...(input.patch.reportingTo !== undefined
          ? { reportingTo: input.patch.reportingTo?.trim() || null }
          : {}),
        ...(input.patch.county !== undefined ? { county: input.patch.county?.trim() || null } : {}),
        ...(input.patch.subCounty !== undefined
          ? { subCounty: input.patch.subCounty?.trim() || null }
          : {}),
        ...(input.patch.homeAddress !== undefined
          ? { homeAddress: input.patch.homeAddress?.trim() || null }
          : {}),
        ...(input.patch.emergencyContactName !== undefined
          ? { emergencyContactName: input.patch.emergencyContactName?.trim() || null }
          : {}),
        ...(input.patch.emergencyContactRelationship !== undefined
          ? { emergencyContactRelationship: input.patch.emergencyContactRelationship?.trim() || null }
          : {}),
        ...(input.patch.emergencyContactPhone !== undefined
          ? { emergencyContactPhone: input.patch.emergencyContactPhone?.trim() || null }
          : {}),
        ...(input.patch.status !== undefined ? { status: input.patch.status } : {}),
        ...(input.patch.medicalNotes !== undefined
          ? { medicalNotes: input.patch.medicalNotes?.trim() || null }
          : {}),
      });
      if (!row) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'staff.updated',
        entityType: 'staff_profile',
        entityId: row.id,
        metadata: {
          staffNumber: row.staffNumber,
          status: row.status,
          ...(input.patch.reason ? { reason: input.patch.reason } : {}),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return row;
    });

    return this.enrichList(input.organizationId, input.schoolId, [updated])[0];
  }

  public archiveStaff(input: StaffActorMeta & {
    organizationId: string;
    schoolId: string;
    staffId: string;
    allowedCampusIds: string[] | null;
    reason?: string;
  }): StaffProfileRecord {
    const existing = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }

    const now = new Date().toISOString();
    return this.db.transaction(() => {
      const row = this.db.updateStaffProfile(input.staffId, input.schoolId, input.organizationId, {
        deletedAt: now,
        status: 'INACTIVE',
      });
      if (!row) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');

      // Soft-delete active assignments for archived staff
      for (const a of this.db.tables.teacherAssignments) {
        if (a.staffId === row.id && a.deletedAt === null) {
          this.db.softDeleteTeacherAssignment(a.id, input.schoolId, input.organizationId);
        }
      }

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'staff.archived',
        entityType: 'staff_profile',
        entityId: row.id,
        metadata: {
          staffNumber: row.staffNumber,
          softDeleted: true,
          ...(input.reason ? { reason: input.reason } : {}),
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return row;
    });
  }

  public restoreStaff(input: StaffActorMeta & {
    organizationId: string;
    schoolId: string;
    staffId: string;
    allowedCampusIds: string[] | null;
  }): StaffWithAssignments {
    const existing = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId,
      true
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }
    if (existing.deletedAt === null) {
      throw new ApiError(409, 'STAFF_ALREADY_ACTIVE', 'This staff profile is already active.');
    }

    const previousDeletedAt = existing.deletedAt;
    const restored = this.db.transaction(() => {
      const row = this.db.restoreStaffProfile(input.staffId, input.schoolId, input.organizationId);
      if (!row) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Archived staff profile not found.');

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'staff.restored',
        entityType: 'staff_profile',
        entityId: row.id,
        metadata: {
          staffNumber: row.staffNumber,
          previousDeletedAt,
          status: row.status,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return row;
    });

    return this.enrichList(input.organizationId, input.schoolId, [restored])[0];
  }

  public assignTeacher(input: AssignTeacherInput): StaffWithAssignments {
    const staff = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!staff) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }

    const cls = this.db.tables.classes.find(
      (c) =>
        c.id === input.classId &&
        c.schoolId === input.schoolId &&
        c.organizationId === input.organizationId &&
        c.deletedAt === null
    );
    if (!cls) {
      throw new ApiError(404, 'CLASS_NOT_FOUND', 'Class not found in this school.');
    }
    if (input.allowedCampusIds !== null && !input.allowedCampusIds.includes(cls.campusId)) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this class campus scope.');
    }
    if (cls.campusId !== staff.campusId) {
      throw new ApiError(
        400,
        'CAMPUS_MISMATCH',
        'Staff member and assigned class must belong to the same campus.'
      );
    }

    if (input.roleType === 'SUBJECT_TEACHER' && !input.subjectId) {
      throw new ApiError(400, 'SUBJECT_REQUIRED', 'Select a subject when assigning a Subject Teacher.');
    }

    const now = new Date().toISOString();
    const record = this.db.transaction(() => {
      const created = this.db.insertTeacherAssignment({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: cls.campusId,
        staffId: staff.id,
        academicYearId: input.academicYearId,
        classId: cls.id,
        subjectId: input.roleType === 'SUBJECT_TEACHER' ? input.subjectId ?? null : null,
        roleType: input.roleType,
        createdAt: now,
        deletedAt: null,
      });

      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: cls.campusId,
        actorUserId: input.actorUserId,
        action: 'teacher.assigned',
        entityType: 'teacher_assignment',
        entityId: created.id,
        metadata: {
          staffId: staff.id,
          staffNumber: staff.staffNumber,
          classId: cls.id,
          subjectId: created.subjectId,
          roleType: created.roleType,
        },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
      return created;
    });

    this.events.emit({
      name: 'TeacherAssigned',
      occurredAt: now,
      requestId: input.requestId,
      actorUserId: input.actorUserId,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: cls.campusId,
      payload: { assignmentId: record.id, staffId: staff.id, classId: cls.id, roleType: record.roleType },
    });

    return this.getStaffScoped(input.organizationId, input.schoolId, input.allowedCampusIds, staff.id)!;
  }

  public removeAssignment(input: StaffActorMeta & {
    organizationId: string;
    schoolId: string;
    staffId: string;
    assignmentId: string;
    allowedCampusIds: string[] | null;
  }): StaffWithAssignments {
    const staff = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!staff) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }

    const assignment = this.db.tables.teacherAssignments.find(
      (a) =>
        a.id === input.assignmentId &&
        a.staffId === staff.id &&
        a.schoolId === input.schoolId &&
        a.organizationId === input.organizationId &&
        a.deletedAt === null
    );
    if (!assignment) {
      throw new ApiError(404, 'ASSIGNMENT_NOT_FOUND', 'Teacher assignment not found.');
    }

    this.db.transaction(() => {
      this.db.softDeleteTeacherAssignment(assignment.id, input.schoolId, input.organizationId);
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: assignment.campusId,
        actorUserId: input.actorUserId,
        action: 'teacher.assignment_removed',
        entityType: 'teacher_assignment',
        entityId: assignment.id,
        metadata: { staffId: staff.id, classId: assignment.classId },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });

    return this.getStaffScoped(input.organizationId, input.schoolId, input.allowedCampusIds, staff.id)!;
  }

  public seedSampleStaff(input: {
    organizationId: string;
    schoolId: string;
    allowedCampusIds: string[] | null;
    actorUserId: string;
    requestId: string;
    ip?: string | null;
    userAgent?: string | null;
  }): { createdCount: number } {
    const school = this.organizations.getSchoolScoped(input.organizationId, input.schoolId);
    if (!school) throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');

    const campuses = this.organizations
      .listCampusesBySchool(input.organizationId, input.schoolId, input.allowedCampusIds)
      .filter((c) => c.status === 'ACTIVE');
    if (campuses.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_SCOPE', 'No active campus available in your scope.');
    }

    const prefix = school.code.replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'SCH';
    const domain = `${prefix.toLowerCase()}.darasa360.local`;
    const samples: Array<{
      no: string;
      fullName: string;
      email: string;
      phone: string;
      department: string;
      designation: string;
      type: EmploymentType;
    }> = [
      {
        no: `${prefix}-STF-001`,
        fullName: 'Dr. Grace Wambui',
        email: `grace.wambui@${domain}`,
        phone: '+254 722 104 881',
        department: 'Administration',
        designation: 'Headteacher',
        type: 'PERMANENT',
      },
      {
        no: `${prefix}-STF-002`,
        fullName: 'Samuel Ochieng',
        email: `samuel.ochieng@${domain}`,
        phone: '+254 711 239 405',
        department: 'Academics',
        designation: 'Deputy Academic',
        type: 'PERMANENT',
      },
      {
        no: `${prefix}-STF-003`,
        fullName: 'Mercy Chebet',
        email: `mercy.chebet@${domain}`,
        phone: '+254 733 612 094',
        department: 'CBE Languages',
        designation: 'CBE Class Teacher',
        type: 'PERMANENT',
      },
      {
        no: `${prefix}-STF-004`,
        fullName: 'James Kariuki',
        email: `james.kariuki@${domain}`,
        phone: '+254 720 845 312',
        department: 'IGCSE Sciences',
        designation: 'IGCSE Physics Teacher',
        type: 'CONTRACT',
      },
      {
        no: `${prefix}-STF-005`,
        fullName: 'Amina Mohamed',
        email: `amina.mohamed@${domain}`,
        phone: '+254 701 519 770',
        department: 'Finance',
        designation: 'School Bursar',
        type: 'PERMANENT',
      },
    ];

    const existingNos = new Set(
      this.db.tables.staffProfiles
        .filter((s) => s.schoolId === input.schoolId && s.deletedAt === null)
        .map((s) => s.staffNumber.toUpperCase())
    );

    let createdCount = 0;
    samples.forEach((sample, idx) => {
      if (existingNos.has(sample.no.toUpperCase())) return;
      const campus = campuses[idx % campuses.length];
      this.createStaff({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        allowedCampusIds: input.allowedCampusIds,
        data: {
          campusId: campus.id,
          staffNumber: sample.no,
          fullName: sample.fullName,
          email: sample.email,
          phone: sample.phone,
          department: sample.department,
          designation: sample.designation,
          employmentType: sample.type,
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

  // ---- Staff Medical Notes, Medical History & Sick Off / Leave ----
  public getMedicalSummary(
    organizationId: string,
    schoolId: string,
    allowedCampusIds: string[] | null,
    staffId: string,
    includeArchived = false
  ): MedicalSummaryResponse {
    const existing = this.getStaffScoped(
      organizationId,
      schoolId,
      allowedCampusIds,
      staffId,
      includeArchived
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }
    return this.db.withRls({ currentOrganizationId: organizationId, currentUserId: null }, () => {
      const history = this.db
        .selectMedicalHistory()
        .filter((e) => e.schoolId === schoolId && e.subjectType === 'STAFF' && e.subjectId === staffId)
        .sort((a, b) => {
          const d = b.recordedDate.localeCompare(a.recordedDate);
          return d !== 0 ? d : b.createdAt.localeCompare(a.createdAt);
        });
      const leaves = this.db
        .selectMedicalLeaves()
        .filter((l) => l.schoolId === schoolId && l.subjectType === 'STAFF' && l.subjectId === staffId)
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
    input: StaffActorMeta & {
      organizationId: string;
      schoolId: string;
      staffId: string;
      allowedCampusIds: string[] | null;
      medicalNotes: string | null;
    }
  ): { medicalNotes: string | null } {
    const existing = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }
    const cleaned = input.medicalNotes?.trim() || null;
    this.db.transaction(() => {
      const row = this.db.updateStaffProfile(input.staffId, input.schoolId, input.organizationId, {
        medicalNotes: cleaned,
      });
      if (!row) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: row.campusId,
        actorUserId: input.actorUserId,
        action: 'staff.medical_notes_updated',
        entityType: 'staff_profile',
        entityId: row.id,
        metadata: { staffNumber: row.staffNumber, hasNotes: Boolean(cleaned) },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
    return { medicalNotes: cleaned };
  }

  public addMedicalHistory(
    input: StaffActorMeta & {
      organizationId: string;
      schoolId: string;
      staffId: string;
      allowedCampusIds: string[] | null;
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
    const existing = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }
    const now = new Date().toISOString();
    return this.db.transaction(() => {
      const entry = this.db.insertMedicalHistory({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        subjectType: 'STAFF',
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
        action: 'staff.medical_history_added',
        entityType: 'staff_profile',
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
    input: StaffActorMeta & {
      organizationId: string;
      schoolId: string;
      staffId: string;
      entryId: string;
      allowedCampusIds: string[] | null;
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
    const existing = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }
    return this.db.transaction(() => {
      const updated = this.db.updateMedicalHistory(
        input.entryId,
        input.schoolId,
        input.organizationId,
        'STAFF',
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
        action: 'staff.medical_history_updated',
        entityType: 'staff_profile',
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

  public removeMedicalHistory(
    input: StaffActorMeta & {
      organizationId: string;
      schoolId: string;
      staffId: string;
      entryId: string;
      allowedCampusIds: string[] | null;
    }
  ): void {
    const existing = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }
    this.db.transaction(() => {
      const removed = this.db.softDeleteMedicalHistory(
        input.entryId,
        input.schoolId,
        input.organizationId,
        'STAFF',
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
        action: 'staff.medical_history_removed',
        entityType: 'staff_profile',
        entityId: existing.id,
        metadata: { entryId: removed.id, title: removed.title },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
  }

  public addMedicalLeave(
    input: StaffActorMeta & {
      organizationId: string;
      schoolId: string;
      staffId: string;
      allowedCampusIds: string[] | null;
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
    const existing = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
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
        subjectType: 'STAFF',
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
        action: 'staff.leave_recorded',
        entityType: 'staff_profile',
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
    input: StaffActorMeta & {
      organizationId: string;
      schoolId: string;
      staffId: string;
      leaveId: string;
      allowedCampusIds: string[] | null;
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
    const existing = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }
    const current = this.db.tables.medicalLeaveRecords.find(
      (l) =>
        l.id === input.leaveId &&
        l.schoolId === input.schoolId &&
        l.organizationId === input.organizationId &&
        l.subjectType === 'STAFF' &&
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
        'STAFF',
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
        action: 'staff.leave_updated',
        entityType: 'staff_profile',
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

  public removeMedicalLeave(
    input: StaffActorMeta & {
      organizationId: string;
      schoolId: string;
      staffId: string;
      leaveId: string;
      allowedCampusIds: string[] | null;
    }
  ): void {
    const existing = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }
    this.db.transaction(() => {
      const removed = this.db.softDeleteMedicalLeave(
        input.leaveId,
        input.schoolId,
        input.organizationId,
        'STAFF',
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
        action: 'staff.leave_removed',
        entityType: 'staff_profile',
        entityId: existing.id,
        metadata: { leaveId: removed.id, leaveType: removed.leaveType },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
  }

  public addDocument(
    input: StaffActorMeta & {
      organizationId: string;
      schoolId: string;
      staffId: string;
      allowedCampusIds: string[] | null;
      document: {
        type: StaffDocumentType;
        name: string;
        mimeType: 'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp';
        sizeBytes: number;
        dataUrl: string;
        expiresAt?: string | null;
      };
    }
  ): StaffWithAssignments {
    const existing = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }
    const current = existing.documents ?? [];
    if (current.length >= 12) {
      throw new ApiError(
        400,
        'DOCUMENT_LIMIT_REACHED',
        'Maximum of 12 documents allowed per staff profile.'
      );
    }
    const newDoc: StaffDocumentRecord = {
      id: generateUuid(),
      type: input.document.type,
      name: input.document.name.trim(),
      mimeType: input.document.mimeType,
      sizeBytes: input.document.sizeBytes,
      dataUrl: input.document.dataUrl,
      expiresAt: input.document.expiresAt ?? null,
      uploadedAt: new Date().toISOString(),
    };
    this.db.transaction(() => {
      const updated = this.db.updateStaffProfile(
        existing.id,
        input.schoolId,
        input.organizationId,
        { documents: [...current, newDoc] }
      );
      if (!updated) {
        throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'staff.document_added',
        entityType: 'staff_profile',
        entityId: existing.id,
        metadata: { documentId: newDoc.id, documentType: newDoc.type, name: newDoc.name },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
    return this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      existing.id
    )!;
  }

  public removeDocument(
    input: StaffActorMeta & {
      organizationId: string;
      schoolId: string;
      staffId: string;
      documentId: string;
      allowedCampusIds: string[] | null;
    }
  ): StaffWithAssignments {
    const existing = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!existing) {
      throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found in your scope.');
    }
    const current = existing.documents ?? [];
    const target = current.find((d) => d.id === input.documentId);
    if (!target) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    }
    this.db.transaction(() => {
      const updated = this.db.updateStaffProfile(
        existing.id,
        input.schoolId,
        input.organizationId,
        { documents: current.filter((d) => d.id !== input.documentId) }
      );
      if (!updated) {
        throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
      }
      this.audit.record({
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: existing.campusId,
        actorUserId: input.actorUserId,
        action: 'staff.document_removed',
        entityType: 'staff_profile',
        entityId: existing.id,
        metadata: { documentId: target.id, documentType: target.type, name: target.name },
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    });
    return this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      existing.id
    )!;
  }

  // ---- Multi-Campus Helpers ----
  private normalizeAuthorizedCampusIds(
    schoolId: string,
    primaryCampusId: string,
    raw?: string[]
  ): string[] {
    const validCampuses = new Set(
      this.db.tables.campuses
        .filter((c) => c.schoolId === schoolId && c.deletedAt === null)
        .map((c) => c.id)
    );
    const out = new Set<string>([primaryCampusId]);
    for (const cid of raw ?? []) {
      if (!validCampuses.has(cid)) {
        throw new ApiError(400, 'INVALID_CAMPUS_SCOPE', 'One or more assigned campuses do not belong to this school.');
      }
      out.add(cid);
    }
    return Array.from(out);
  }

  private normalizeCampusAllocations(
    schoolId: string,
    primaryCampusId: string,
    raw?: CampusAllocation[]
  ): CampusAllocation[] {
    if (!raw || raw.length === 0) {
      return [{ campusId: primaryCampusId, percentage: 100 }];
    }
    const validCampuses = new Set(
      this.db.tables.campuses
        .filter((c) => c.schoolId === schoolId && c.deletedAt === null)
        .map((c) => c.id)
    );
    let sum = 0;
    const seen = new Set<string>();
    const normalized: CampusAllocation[] = [];
    for (const item of raw) {
      if (!validCampuses.has(item.campusId)) {
        throw new ApiError(400, 'INVALID_CAMPUS_ALLOCATION', 'Allocation campus does not belong to this school.');
      }
      if (seen.has(item.campusId)) {
        throw new ApiError(400, 'INVALID_CAMPUS_ALLOCATION', 'Duplicate campus in allocation split.');
      }
      seen.add(item.campusId);
      const pct = Math.round(item.percentage * 100) / 100;
      sum += pct;
      normalized.push({ campusId: item.campusId, percentage: pct });
    }
    if (Math.abs(sum - 100) > 0.01) {
      throw new ApiError(400, 'INVALID_CAMPUS_ALLOCATION', 'Campus allocation percentages must total 100%.');
    }
    return normalized;
  }

  // ---- Staff Self-Service: Contract Summary & Compliance Documents ----
  private findLinkedStaffProfile(schoolId: string, userId: string): StaffProfileRecord | null {
    return (
      this.db.tables.staffProfiles.find(
        (s) => s.schoolId === schoolId && s.deletedAt === null && s.userId === userId
      ) ?? null
    );
  }

  public getSelfProfile(schoolId: string, userId: string) {
    const staff = this.findLinkedStaffProfile(schoolId, userId);
    if (!staff) {
      return { linked: false, profile: null };
    }
    const campusMap = new Map(
      this.db.tables.campuses
        .filter((c) => c.schoolId === schoolId && c.deletedAt === null)
        .map((c) => [c.id, c.name])
    );
    const school = this.db.tables.schools.find((s) => s.id === schoolId && s.deletedAt === null);
    const todayYmd = new Date().toISOString().slice(0, 10);
    const msPerDay = 86_400_000;
    const calcDaysLeft = (ymd?: string | null) => {
      if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
      return Math.round((Date.parse(`${ymd}T00:00:00.000Z`) - Date.parse(`${todayYmd}T00:00:00.000Z`)) / msPerDay);
    };

    const docs = (staff.documents ?? []).map((d) => {
      const daysRemaining = calcDaysLeft(d.expiresAt);
      const expiryStatus =
        daysRemaining === null
          ? 'NO_EXPIRY'
          : daysRemaining < 0
            ? 'EXPIRED'
            : daysRemaining <= 30
              ? 'EXPIRING_SOON'
              : 'VALID';
      return {
        id: d.id,
        type: d.type,
        name: d.name,
        mimeType: d.mimeType,
        sizeBytes: d.sizeBytes,
        expiresAt: d.expiresAt ?? null,
        daysRemaining,
        expiryStatus,
        uploadedAt: d.uploadedAt,
      };
    });

    const checklistTypes: Array<{ type: StaffDocumentType; label: string; required: boolean }> = [
      { type: 'NATIONAL_ID', label: 'National ID / Passport', required: true },
      { type: 'KRA_PIN', label: 'KRA PIN Certificate', required: true },
      { type: 'EMPLOYMENT_CONTRACT', label: 'Employment Contract', required: true },
      { type: 'GOOD_CONDUCT', label: 'Certificate of Good Conduct', required: true },
      {
        type: 'TSC_CERTIFICATE',
        label: 'TSC Practicing Certificate',
        required: staff.staffCategory === 'TEACHING' || staff.staffEmployerType === 'TSC_SECONDED',
      },
      { type: 'WORK_PERMIT', label: 'Work Permit (Expatriate Staff)', required: false },
    ];

    const complianceChecklist = checklistTypes.map((item) => {
      const matched = docs.find((d) => d.type === item.type) ?? null;
      return {
        type: item.type,
        label: item.label,
        required: item.required,
        uploaded: Boolean(matched),
        documentId: matched?.id ?? null,
        expiresAt: matched?.expiresAt ?? null,
        daysRemaining: matched?.daysRemaining ?? null,
        expiryStatus: matched ? matched.expiryStatus : 'MISSING',
      };
    });

    const rawAllocations =
      staff.campusAllocations && staff.campusAllocations.length > 0
        ? staff.campusAllocations
        : [{ campusId: staff.campusId, percentage: 100 }];

    return {
      linked: true,
      profile: {
        id: staff.id,
        staffNumber: staff.staffNumber,
        fullName: staff.fullName,
        email: staff.email,
        phone: staff.phone,
        schoolName: school?.name ?? 'School',
        campusId: staff.campusId,
        campusName: campusMap.get(staff.campusId) ?? 'Main Campus',
        authorizedCampusIds: staff.authorizedCampusIds ?? [staff.campusId],
        authorizedCampusNames: (staff.authorizedCampusIds ?? [staff.campusId]).map(
          (cid) => campusMap.get(cid) ?? 'Campus'
        ),
        campusAllocations: rawAllocations.map((a) => ({
          campusId: a.campusId,
          campusName: campusMap.get(a.campusId) ?? 'Campus',
          percentage: a.percentage,
        })),
        staffCategory: staff.staffCategory ?? null,
        staffEmployerType: staff.staffEmployerType ?? 'BOM',
        department: staff.department,
        designation: staff.designation,
        employmentType: staff.employmentType,
        tscNumber: staff.tscNumber ?? null,
        kraPin: staff.kraPin ?? null,
        hireDate: staff.hireDate ?? null,
        probationEndDate: staff.probationEndDate ?? null,
        probationDaysRemaining: calcDaysLeft(staff.probationEndDate),
        contractEndDate: staff.contractEndDate ?? null,
        contractDaysRemaining: calcDaysLeft(staff.contractEndDate),
        reportingTo: staff.reportingTo ?? null,
        status: staff.status,
        documents: docs,
        complianceChecklist,
      },
    };
  }

  public getSelfDocument(schoolId: string, userId: string, documentId: string): StaffDocumentRecord {
    const staff = this.findLinkedStaffProfile(schoolId, userId);
    if (!staff) {
      throw new ApiError(404, 'STAFF_PROFILE_NOT_LINKED', 'No staff profile is linked to your account.');
    }
    const doc = (staff.documents ?? []).find((d) => d.id === documentId);
    if (!doc) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'Compliance document not found.');
    }
    return doc;
  }

  // ---- Staff Leave Balances & Self-Service Requests ----
  private get leaveEntitlementStore(): StaffLeaveEntitlementRecord[] {
    const tables = this.db.tables as { staffLeaveEntitlements?: StaffLeaveEntitlementRecord[] };
    if (!Array.isArray(tables.staffLeaveEntitlements)) tables.staffLeaveEntitlements = [];
    return tables.staffLeaveEntitlements;
  }

  private get leaveRequestStore(): StaffLeaveRequestRecord[] {
    const tables = this.db.tables as { staffLeaveRequests?: StaffLeaveRequestRecord[] };
    if (!Array.isArray(tables.staffLeaveRequests)) tables.staffLeaveRequests = [];
    return tables.staffLeaveRequests;
  }

  private toLeaveRequestView(row: StaffLeaveRequestRecord): StaffLeaveRequestView {
    const { attachment, ...rest } = row;
    return {
      ...rest,
      hasAttachment: Boolean(attachment),
      attachmentName: attachment?.name ?? null,
      attachmentMimeType: attachment?.mimeType ?? null,
      attachmentSizeBytes: attachment?.sizeBytes ?? null,
    };
  }

  public getLeaveEntitlement(
    schoolId: string,
    organizationId: string,
    staffId: string,
    year: number
  ): StaffLeaveEntitlementRecord {
    const existing = this.leaveEntitlementStore.find(
      (e) => e.schoolId === schoolId && e.staffId === staffId && e.year === year
    );
    if (existing) return existing;
    return {
      id: `default:${staffId}:${year}`,
      organizationId,
      schoolId,
      staffId,
      year,
      annualDays: 21, // Kenyan Employment Act statutory minimum
      sickDays: 14, // 7 full + 7 half statutory sick leave baseline
      compassionateDays: 3,
      updatedBy: null,
      updatedAt: '',
    };
  }

  public upsertLeaveEntitlement(
    input: StaffActorMeta & {
      organizationId: string;
      schoolId: string;
      staffId: string;
      allowedCampusIds: string[] | null;
      year: number;
      annualDays: number;
      sickDays: number;
      compassionateDays: number;
    }
  ): StaffLeaveEntitlementRecord {
    const staff = this.getStaffScoped(
      input.organizationId,
      input.schoolId,
      input.allowedCampusIds,
      input.staffId
    );
    if (!staff) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');

    const store = this.leaveEntitlementStore;
    const idx = store.findIndex(
      (e) => e.schoolId === input.schoolId && e.staffId === input.staffId && e.year === input.year
    );
    const now = new Date().toISOString();
    const record: StaffLeaveEntitlementRecord = {
      id: idx === -1 ? generateUuid() : store[idx].id,
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      staffId: input.staffId,
      year: input.year,
      annualDays: input.annualDays,
      sickDays: input.sickDays,
      compassionateDays: input.compassionateDays,
      updatedBy: input.actorUserId,
      updatedAt: now,
    };
    if (idx === -1) store.push(record);
    else store[idx] = record;
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: staff.campusId,
      actorUserId: input.actorUserId,
      action: 'staff.leave_entitlement.updated',
      entityType: 'staff_leave_entitlement',
      entityId: record.id,
      metadata: {
        staffId: staff.id,
        year: input.year,
        annualDays: input.annualDays,
        sickDays: input.sickDays,
        compassionateDays: input.compassionateDays,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    return record;
  }

  public getSelfLeaveSummary(schoolId: string, organizationId: string, userId: string, year: number) {
    const staff = this.findLinkedStaffProfile(schoolId, userId);
    if (!staff) {
      return {
        linked: false,
        year,
        balances: [] as StaffLeaveBalanceItem[],
        requests: [] as StaffLeaveRequestView[],
      };
    }

    const entitlement = this.getLeaveEntitlement(schoolId, organizationId, staff.id, year);
    const myRequests = this.leaveRequestStore
      .filter((r) => r.schoolId === schoolId && r.staffId === staff.id && r.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const yearPrefix = `${year}-`;
    const calcBalance = (
      category: 'ANNUAL' | 'SICK' | 'COMPASSIONATE',
      entitledDays: number
    ): StaffLeaveBalanceItem => {
      let usedDays = 0;
      let pendingDays = 0;
      for (const r of myRequests) {
        if (r.category !== category || !r.startDate.startsWith(yearPrefix)) continue;
        if (r.status === 'APPROVED') usedDays += r.daysCount;
        else if (r.status === 'PENDING') pendingDays += r.daysCount;
      }
      return {
        category,
        entitledDays,
        usedDays,
        pendingDays,
        remainingDays: Math.max(0, entitledDays - usedDays),
      };
    };

    return {
      linked: true,
      year,
      balances: [
        calcBalance('ANNUAL', entitlement.annualDays),
        calcBalance('SICK', entitlement.sickDays),
        calcBalance('COMPASSIONATE', entitlement.compassionateDays),
      ],
      requests: myRequests.map((r) => this.toLeaveRequestView(r)),
    };
  }

  public submitSelfLeaveRequest(
    input: StaffActorMeta & {
      organizationId: string;
      schoolId: string;
      category: StaffLeaveCategory;
      startDate: string;
      endDate: string;
      reason: string;
      attachment?: StaffLeaveAttachmentRecord | null;
    }
  ): StaffLeaveRequestView {
    const staff = this.findLinkedStaffProfile(input.schoolId, input.actorUserId);
    if (!staff) {
      throw new ApiError(
        404,
        'STAFF_PROFILE_NOT_LINKED',
        'No active staff profile is linked to your account in this school.'
      );
    }
    const daysCount = computeInclusiveDays(input.startDate, input.endDate);
    if (daysCount <= 0 || daysCount > 180) {
      throw new ApiError(400, 'INVALID_LEAVE_DATES', 'Leave duration must be between 1 and 180 days.');
    }

    const reqYear = Number(input.startDate.slice(0, 4));
    if (input.category === 'ANNUAL' || input.category === 'SICK' || input.category === 'COMPASSIONATE') {
      const summary = this.getSelfLeaveSummary(input.schoolId, input.organizationId, input.actorUserId, reqYear);
      const bal = summary.balances.find((b) => b.category === input.category);
      if (bal && daysCount > bal.remainingDays - bal.pendingDays) {
        throw new ApiError(
          400,
          'INSUFFICIENT_LEAVE_BALANCE',
          `Insufficient ${input.category.toLowerCase()} leave balance (${Math.max(0, bal.remainingDays - bal.pendingDays)} day(s) available after pending requests).`
        );
      }
    }

    const campus = this.db.tables.campuses.find((c) => c.id === staff.campusId);
    const now = new Date().toISOString();
    const record: StaffLeaveRequestRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: staff.campusId,
      campusName: campus?.name ?? 'Campus',
      staffId: staff.id,
      staffNumber: staff.staffNumber,
      staffName: staff.fullName,
      userId: input.actorUserId,
      category: input.category,
      startDate: input.startDate,
      endDate: input.endDate,
      daysCount,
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

    this.leaveRequestStore.push(record);
    this.db.flushStaffState();

    this.audit.record({
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: staff.campusId,
      actorUserId: input.actorUserId,
      action: 'staff.leave_request.submitted',
      entityType: 'staff_leave_request',
      entityId: record.id,
      metadata: {
        staffId: staff.id,
        category: record.category,
        startDate: record.startDate,
        endDate: record.endDate,
        daysCount: record.daysCount,
        hasAttachment: Boolean(record.attachment),
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    return this.toLeaveRequestView(record);
  }

  public listSchoolLeaveRequests(
    schoolId: string,
    allowedCampusIds: string[] | null,
    status?: StaffLeaveRequestStatus
  ): StaffLeaveRequestView[] {
    return this.leaveRequestStore
      .filter((r) => r.schoolId === schoolId)
      .filter((r) => allowedCampusIds === null || allowedCampusIds.includes(r.campusId))
      .filter((r) => !status || r.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => this.toLeaveRequestView(r));
  }

  public reviewLeaveRequest(
    input: StaffActorMeta & {
      organizationId: string;
      schoolId: string;
      leaveRequestId: string;
      allowedCampusIds: string[] | null;
      reviewerName: string;
      decision: 'APPROVE' | 'REJECT';
      reviewNote?: string;
    }
  ): StaffLeaveRequestView {
    const store = this.leaveRequestStore;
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
      throw new ApiError(409, 'REQUEST_ALREADY_REVIEWED', `This leave request has already been ${existing.status.toLowerCase()}.`);
    }
    if (existing.userId === input.actorUserId) {
      throw new ApiError(403, 'SELF_APPROVAL_FORBIDDEN', 'You cannot approve or reject your own leave request.');
    }

    const now = new Date().toISOString();
    const nextStatus: StaffLeaveRequestStatus = input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    const updated: StaffLeaveRequestRecord = {
      ...existing,
      status: nextStatus,
      reviewedBy: input.actorUserId,
      reviewedByName: input.reviewerName,
      reviewedAt: now,
      reviewNote: input.reviewNote?.trim() || null,
      updatedAt: now,
    };
    store[idx] = updated;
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
        daysCount: existing.daysCount,
        reviewNote: updated.reviewNote,
      },
      requestId: input.requestId,
      ip: input.ip,
      userAgent: input.userAgent,
    });
    return this.toLeaveRequestView(updated);
  }

  public getLeaveAttachment(
    schoolId: string,
    requestId: string,
    actorUserId: string,
    canManageStaff: boolean,
    allowedCampusIds: string[] | null
  ): StaffLeaveAttachmentRecord {
    const req = this.leaveRequestStore.find(
      (r) => r.schoolId === schoolId && r.id === requestId
    );
    if (!req || !req.attachment) {
      throw new ApiError(404, 'ATTACHMENT_NOT_FOUND', 'Leave attachment not found.');
    }
    const isOwner = req.userId === actorUserId;
    if (!isOwner) {
      if (!canManageStaff) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'You do not have permission to view this attachment.');
      }
      if (allowedCampusIds !== null && !allowedCampusIds.includes(req.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this campus scope.');
      }
    }
    return req.attachment;
  }
}
