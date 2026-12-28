import type {
  EmploymentType,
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
    staffNumber: string;
    fullName: string;
    email: string;
    phone?: string | null;
    emailVerifiedAt?: string | null;
    phoneVerifiedAt?: string | null;
    department?: string | null;
    designation: string;
    employmentType: EmploymentType;
  };
}

export interface UpdateStaffInput extends StaffActorMeta {
  organizationId: string;
  schoolId: string;
  staffId: string;
  allowedCampusIds: string[] | null;
  patch: {
    campusId?: string;
    fullName?: string;
    phone?: string | null;
    phoneVerifiedAt?: string | null;
    department?: string | null;
    designation?: string;
    employmentType?: EmploymentType;
    status?: StaffStatus;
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

  public createStaff(input: CreateStaffInput): StaffWithAssignments {
    const campusId = this.resolveTargetCampusId(
      input.organizationId,
      input.schoolId,
      input.data.campusId,
      input.allowedCampusIds
    );
    const now = new Date().toISOString();

    const record = this.db.transaction(() => {
      const created = this.db.insertStaffProfile({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId,
        userId: null,
        staffNumber: input.data.staffNumber,
        fullName: input.data.fullName,
        email: input.data.email,
        phone: input.data.phone?.trim()
          ? assertValidMpesaPhone(input.data.phone, 'Staff phone number').display
          : null,
        emailVerifiedAt: input.data.emailVerifiedAt ?? null,
        phoneVerifiedAt: input.data.phone?.trim() ? (input.data.phoneVerifiedAt ?? null) : null,
        department: input.data.department?.trim() || null,
        designation: input.data.designation,
        employmentType: input.data.employmentType,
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
        ...(input.patch.fullName !== undefined ? { fullName: input.patch.fullName } : {}),
        ...phonePatch,
        ...(input.patch.department !== undefined ? { department: input.patch.department?.trim() || null } : {}),
        ...(input.patch.designation !== undefined ? { designation: input.patch.designation } : {}),
        ...(input.patch.employmentType !== undefined ? { employmentType: input.patch.employmentType } : {}),
        ...(input.patch.status !== undefined ? { status: input.patch.status } : {}),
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
}
