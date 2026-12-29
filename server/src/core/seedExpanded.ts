import type {
  StudentAssignmentRecord,
  StudentAssignmentStatus,
  StudentAssignmentType,
  AssignmentSubmissionStatus,
} from '../modules/academics/index.ts';
import type {
  AssignmentCategory,
  EvaluationMode,
  RubricLevel,
  SubmissionMode,
  SubmissionStatus,
} from '../modules/assignments/index.ts';
import type { AuditLogRecord } from '../modules/audit/index.ts';
import { buildDefaultFeeLineItems } from '../modules/billing/index.ts';
import type { GuardianRelationship, StudentRecord } from '../modules/students/index.ts';
import type { StaffProfileRecord } from '../modules/staff/index.ts';
import type {
  LeaveRecordStatus,
  LeaveRecordType,
  MedicalHistoryStatus,
  MedicalRecordCategory,
  MedicalRecordSeverity,
} from '../common/types/domain.ts';
import { generateUuid, hashPassword } from './crypto.ts';
import type { DarasaDatabase } from './db.ts';

const DEMO_PASSWORD = 'Password123!';

const DEFAULT_CBC_RUBRIC: RubricLevel[] = [
  { code: 'EE', label: 'Exceeding Expectations', description: 'Demonstrates mastery and creative application.', order: 1 },
  { code: 'ME', label: 'Meeting Expectations', description: 'Accurately completes all required learning tasks.', order: 2 },
  { code: 'AE', label: 'Approaching Expectations', description: 'Shows partial understanding; needs minor support.', order: 3 },
  { code: 'BE', label: 'Below Expectations', description: 'Requires targeted remediation and practice.', order: 4 },
];

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function daysFromNowIso(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

function dateOffsetYmd(daysOffset: number): string {
  return new Date(Date.now() + daysOffset * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Idempotent enrichment seeder covering all Darasa360° modules.
 * Safe to run repeatedly on every non-production server startup:
 * - Never wipes or overwrites existing user-created data.
 * - Checks natural keys before inserting each record so re-runs create zero duplicates.
 */
export function seedExpandedModuleData(db: DarasaDatabase): { insertedCount: number } {
  if (process.env.NODE_ENV === 'production') {
    return { insertedCount: 0 };
  }

  const schools = db.tables.schools.filter((s) => s.deletedAt === null);
  if (schools.length === 0) {
    return { insertedCount: 0 };
  }

  let insertedCount = 0;
  const demoPasswordHash = hashPassword(DEMO_PASSWORD);
  const rolesByKey = new Map(db.tables.roles.map((r) => [r.key, r]));
  const platformAdmin =
    db.tables.users.find((u) => u.isPlatformAdmin && u.deletedAt === null) ?? null;

  const ensureUser = (input: {
    email: string;
    fullName: string;
    daysAgo?: number;
    twoFactorEnabled?: boolean;
  }) => {
    const existing = db.tables.users.find(
      (u) => u.email.toLowerCase() === input.email.toLowerCase() && u.deletedAt === null
    );
    if (existing) return existing;
    const ts = daysAgoIso(input.daysAgo ?? 75);
    insertedCount += 1;
    return db.insertUser({
      id: generateUuid(),
      email: input.email,
      passwordHash: demoPasswordHash,
      fullName: input.fullName,
      status: 'ACTIVE',
      isPlatformAdmin: false,
      emailVerified: true,
      emailVerifiedAt: ts,
      emailVerificationTokenHash: null,
      emailVerificationExpiresAt: null,
      twoFactorEnabled: Boolean(input.twoFactorEnabled),
      twoFactorMethod: input.twoFactorEnabled ? 'EMAIL_OTP' : null,
      twoFactorSecretEncrypted: null,
      twoFactorEmailOtpHash: null,
      twoFactorEmailOtpExpiresAt: null,
      twoFactorRecoveryCodesHash: [],
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
  };

  const ensureSchoolMembership = (input: {
    organizationId: string;
    schoolId: string;
    userId: string;
    scope: 'SCHOOL' | 'CAMPUS';
    campusIds?: string[];
    roleKeys: string[];
    daysAgo?: number;
  }) => {
    const existing = db.tables.schoolMemberships.find(
      (m) =>
        m.schoolId === input.schoolId &&
        m.userId === input.userId &&
        m.deletedAt === null
    );
    const ts = daysAgoIso(input.daysAgo ?? 60);
    const membership =
      existing ??
      (() => {
        insertedCount += 1;
        return db.insertSchoolMembership({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          userId: input.userId,
          scope: input.scope,
          status: 'ACTIVE',
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        });
      })();

    for (const campusId of input.campusIds ?? []) {
      const hasCampus = db.tables.campusMemberships.some(
        (cm) =>
          cm.schoolMembershipId === membership.id &&
          cm.campusId === campusId &&
          cm.deletedAt === null
      );
      if (!hasCampus) {
        insertedCount += 1;
        db.insertCampusMembership({
          id: generateUuid(),
          schoolMembershipId: membership.id,
          campusId,
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          createdAt: ts,
          deletedAt: null,
        });
      }
    }

    for (const rk of input.roleKeys) {
      const role = rolesByKey.get(rk);
      if (!role) continue;
      const hasRole = db.tables.membershipRoles.some(
        (mr) => mr.schoolMembershipId === membership.id && mr.roleId === role.id
      );
      if (!hasRole) {
        insertedCount += 1;
        db.insertMembershipRole({
          id: generateUuid(),
          schoolMembershipId: membership.id,
          roleId: role.id,
          grantedBy: platformAdmin?.id ?? null,
          grantedAt: ts,
        });
      }
    }
    return membership;
  };

  const ensureStaff = (input: {
    organizationId: string;
    schoolId: string;
    campusId: string;
    userId?: string | null;
    staffNumber: string;
    fullName: string;
    email: string;
    phone: string;
    department: string;
    designation: string;
    employmentType: StaffProfileRecord['employmentType'];
    status?: StaffProfileRecord['status'];
    daysAgo?: number;
  }): StaffProfileRecord => {
    const normNo = input.staffNumber.trim().toUpperCase();
    const existing = db.tables.staffProfiles.find(
      (s) => s.schoolId === input.schoolId && s.staffNumber.toUpperCase() === normNo && s.deletedAt === null
    );
    if (existing) {
      if (input.userId && !existing.userId) {
        db.updateStaffProfile(existing.id, input.schoolId, input.organizationId, {
          userId: input.userId,
        });
      }
      return existing;
    }
    const ts = daysAgoIso(input.daysAgo ?? 70);
    insertedCount += 1;
    return db.insertStaffProfile({
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.campusId,
      userId: input.userId ?? null,
      staffNumber: normNo,
      fullName: input.fullName,
      email: input.email,
      phone: input.phone,
      department: input.department,
      designation: input.designation,
      employmentType: input.employmentType,
      status: input.status ?? 'ACTIVE',
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
    });
  };

  const ensureTeacherAssignment = (input: {
    organizationId: string;
    schoolId: string;
    campusId: string;
    staffId: string;
    academicYearId: string;
    classId: string;
    subjectId: string | null;
    roleType: 'CLASS_TEACHER' | 'SUBJECT_TEACHER';
  }) => {
    const exists = db.tables.teacherAssignments.some(
      (a) =>
        a.staffId === input.staffId &&
        a.academicYearId === input.academicYearId &&
        a.classId === input.classId &&
        (a.subjectId ?? null) === (input.subjectId ?? null) &&
        a.roleType === input.roleType &&
        a.deletedAt === null
    );
    if (exists) return;
    insertedCount += 1;
    db.insertTeacherAssignment({
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId,
      campusId: input.campusId,
      staffId: input.staffId,
      academicYearId: input.academicYearId,
      classId: input.classId,
      subjectId: input.subjectId,
      roleType: input.roleType,
      createdAt: daysAgoIso(62),
      deletedAt: null,
    });
  };

  const logAuditIfMissing = (input: {
    markerKey: string;
    organizationId: string | null;
    schoolId?: string | null;
    campusId?: string | null;
    actorUserId?: string | null;
    actorEmail?: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    metadata?: Record<string, unknown>;
    daysAgo: number;
  }) => {
    const exists = db.tables.auditLogs.some(
      (a) => (a.metadata as Record<string, unknown> | undefined)?.seedKey === input.markerKey
    );
    if (exists) return;
    insertedCount += 1;
    const entry: AuditLogRecord = {
      id: generateUuid(),
      organizationId: input.organizationId,
      schoolId: input.schoolId ?? null,
      campusId: input.campusId ?? null,
      actorUserId: input.actorUserId ?? platformAdmin?.id ?? null,
      actorEmail: input.actorEmail ?? platformAdmin?.email ?? 'system@darasa360.local',
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      metadata: { ...(input.metadata ?? {}), seedKey: input.markerKey },
      ip: '127.0.0.1',
      userAgent: 'Darasa360°-ExpandedSeed/1.0',
      requestId: generateUuid(),
      createdAt: daysAgoIso(input.daysAgo),
    };
    db.insertAuditLog(entry);
  };

  db.transaction(() => {
    const orgById = new Map(
      db.tables.organizations.filter((o) => o.deletedAt === null).map((o) => [o.id, o])
    );

    const acacia = schools.find((s) => s.code === 'ARA') ?? schools[0];
    const greenwood = schools.find((s) => s.code === 'GWP') ?? null;
    const flamingo = schools.find((s) => s.code === 'FPH') ?? null;

    // ------------------------------------------------------------------
    // 1. Additional Role-Specific Demo Users & RBAC Overrides
    // ------------------------------------------------------------------
    const roleUsersBySchool: Record<
      string,
      {
        academicHead?: ReturnType<typeof ensureUser>;
        admissions?: ReturnType<typeof ensureUser>;
        nurse?: ReturnType<typeof ensureUser>;
        hr?: ReturnType<typeof ensureUser>;
        teacher2?: ReturnType<typeof ensureUser>;
        teacher3?: ReturnType<typeof ensureUser>;
        bursar?: ReturnType<typeof ensureUser>;
        parent1?: ReturnType<typeof ensureUser>;
        parent2?: ReturnType<typeof ensureUser>;
        student1?: ReturnType<typeof ensureUser>;
      }
    > = {};

    for (const school of schools) {
      const domain =
        school.code === 'ARA'
          ? 'acaciaridge.ac.ke'
          : school.code === 'GWP'
            ? 'greenwoodprep.ac.ke'
            : school.code === 'FPH'
              ? 'flamingopeak.ac.ke'
              : `${school.code.toLowerCase()}.darasa360.local`;
      const activeCampuses = db.tables.campuses.filter(
        (c) => c.schoolId === school.id && c.deletedAt === null && c.status === 'ACTIVE'
      );
      if (activeCampuses.length === 0) continue;
      const defaultCampus = activeCampuses.find((c) => c.isDefault) ?? activeCampuses[0];
      const secondCampus = activeCampuses.find((c) => c.id !== defaultCampus.id) ?? defaultCampus;

      const academicHead = ensureUser({
        email: `academics@${domain}`,
        fullName:
          school.code === 'ARA'
            ? 'Dr. Lydia Wambugu'
            : school.code === 'GWP'
              ? 'Esther Njeri'
              : 'Daniel Rotich',
        daysAgo: 88,
      });
      ensureSchoolMembership({
        organizationId: school.organizationId,
        schoolId: school.id,
        userId: academicHead.id,
        scope: 'SCHOOL',
        roleKeys: ['academic_head'],
        daysAgo: 88,
      });

      const admissions = ensureUser({
        email: `admissions@${domain}`,
        fullName:
          school.code === 'ARA'
            ? 'Sharon Achieng'
            : school.code === 'GWP'
              ? 'Moses Kariuki'
              : 'Janet Chepkoech',
        daysAgo: 82,
      });
      ensureSchoolMembership({
        organizationId: school.organizationId,
        schoolId: school.id,
        userId: admissions.id,
        scope: 'SCHOOL',
        roleKeys: ['admissions_officer'],
        daysAgo: 82,
      });

      const nurse = ensureUser({
        email: `nurse@${domain}`,
        fullName:
          school.code === 'ARA'
            ? 'Nurse Evelyn Moraa'
            : school.code === 'GWP'
              ? 'Nurse Caroline Nduku'
              : 'Nurse Tabitha Kosgei',
        daysAgo: 79,
      });
      ensureSchoolMembership({
        organizationId: school.organizationId,
        schoolId: school.id,
        userId: nurse.id,
        scope: 'SCHOOL',
        roleKeys: ['nurse'],
        daysAgo: 79,
      });

      const hr = ensureUser({
        email: `hr@${domain}`,
        fullName:
          school.code === 'ARA'
            ? 'Stephen Gachagua'
            : school.code === 'GWP'
              ? 'Agnes Mwende'
              : 'Felix Kibet',
        daysAgo: 76,
      });
      ensureSchoolMembership({
        organizationId: school.organizationId,
        schoolId: school.id,
        userId: hr.id,
        scope: 'SCHOOL',
        roleKeys: ['hr_officer'],
        daysAgo: 76,
      });

      const teacher2 = ensureUser({
        email: `languages@${domain}`,
        fullName:
          school.code === 'ARA'
            ? 'Mercy Wambui'
            : school.code === 'GWP'
              ? 'Patrick Onyango'
              : 'Beatrice Akinyi',
        daysAgo: 72,
      });
      ensureSchoolMembership({
        organizationId: school.organizationId,
        schoolId: school.id,
        userId: teacher2.id,
        scope: 'CAMPUS',
        campusIds: [defaultCampus.id],
        roleKeys: ['teacher'],
        daysAgo: 72,
      });

      const teacher3 = ensureUser({
        email: `sciences@${domain}`,
        fullName:
          school.code === 'ARA'
            ? 'Joseph Karanja'
            : school.code === 'GWP'
              ? 'Irene Wairimu'
              : 'Kevin Langat',
        daysAgo: 69,
      });
      ensureSchoolMembership({
        organizationId: school.organizationId,
        schoolId: school.id,
        userId: teacher3.id,
        scope: 'CAMPUS',
        campusIds: [secondCampus.id],
        roleKeys: ['teacher'],
        daysAgo: 69,
      });

      const bursar =
        db.tables.users.find((u) => u.email.toLowerCase() === `bursar@${domain}`) ??
        ensureUser({
          email: `bursar@${domain}`,
          fullName:
            school.code === 'ARA'
              ? 'Grace Nyambura'
              : school.code === 'GWP'
                ? 'Martin Omondi'
                : 'Joyce Mutai',
          daysAgo: 74,
        });
      ensureSchoolMembership({
        organizationId: school.organizationId,
        schoolId: school.id,
        userId: bursar.id,
        scope: 'SCHOOL',
        roleKeys: ['bursar'],
        daysAgo: 74,
      });

      const parent1 = ensureUser({
        email: `parent1@${domain}`,
        fullName:
          school.code === 'ARA'
            ? 'Mary Mwangi'
            : school.code === 'GWP'
              ? 'Hannah Kibe'
              : 'Alice Cherono',
        daysAgo: 50,
      });
      ensureSchoolMembership({
        organizationId: school.organizationId,
        schoolId: school.id,
        userId: parent1.id,
        scope: 'SCHOOL',
        roleKeys: ['parent'],
        daysAgo: 50,
      });

      const parent2 = ensureUser({
        email: `parent2@${domain}`,
        fullName:
          school.code === 'ARA'
            ? 'George Odhiambo'
            : school.code === 'GWP'
              ? 'Charles Maina'
              : 'Hassan Salim',
        daysAgo: 48,
      });
      ensureSchoolMembership({
        organizationId: school.organizationId,
        schoolId: school.id,
        userId: parent2.id,
        scope: 'SCHOOL',
        roleKeys: ['parent'],
        daysAgo: 48,
      });

      const student1 = ensureUser({
        email: `student1@${domain}`,
        fullName:
          school.code === 'ARA'
            ? 'Amani Mwangi'
            : school.code === 'GWP'
              ? 'Imani Kibe'
              : 'Kipchoge Koech',
        daysAgo: 45,
      });
      ensureSchoolMembership({
        organizationId: school.organizationId,
        schoolId: school.id,
        userId: student1.id,
        scope: 'CAMPUS',
        campusIds: [defaultCampus.id],
        roleKeys: ['student'],
        daysAgo: 45,
      });

      roleUsersBySchool[school.id] = {
        academicHead,
        admissions,
        nurse,
        hr,
        teacher2,
        teacher3,
        bursar,
        parent1,
        parent2,
        student1,
      };
    }

    // Organization role permission overrides (if empty)
    if (db.tables.organizationRolePermissionOverrides.length === 0) {
      const auditorRole = rolesByKey.get('auditor');
      const campusAdminRole = rolesByKey.get('campus_admin');
      const validPermKeys = new Set(db.tables.permissions.map((p) => p.key));
      if (acacia && auditorRole) {
        const basePerms = db.tables.rolePermissions
          .filter((rp) => rp.roleId === auditorRole.id)
          .map((rp) => db.tables.permissions.find((p) => p.id === rp.permissionId)?.key)
          .filter((k): k is string => Boolean(k));
        const extra = ['reports.view', 'audit.export', 'students.read'].filter((k) =>
          validPermKeys.has(k)
        );
        if (basePerms.length > 0 || extra.length > 0) {
          db.upsertOrganizationRolePermissionOverride(
            acacia.organizationId,
            auditorRole.id,
            Array.from(new Set([...basePerms, ...extra]))
          );
          insertedCount += 1;
        }
      }
      if (flamingo && campusAdminRole) {
        const basePerms = db.tables.rolePermissions
          .filter((rp) => rp.roleId === campusAdminRole.id)
          .map((rp) => db.tables.permissions.find((p) => p.id === rp.permissionId)?.key)
          .filter((k): k is string => Boolean(k));
        const extra = ['admissions.read', 'staff.read'].filter((k) => validPermKeys.has(k));
        if (basePerms.length > 0 || extra.length > 0) {
          db.upsertOrganizationRolePermissionOverride(
            flamingo.organizationId,
            campusAdminRole.id,
            Array.from(new Set([...basePerms, ...extra]))
          );
          insertedCount += 1;
        }
      }
    }

    // ------------------------------------------------------------------
    // 2. Staff Profiles & Complete Teacher Assignments
    // ------------------------------------------------------------------
    const staffBySchool = new Map<string, StaffProfileRecord[]>();
    for (const school of schools) {
      const activeCampuses = db.tables.campuses.filter(
        (c) => c.schoolId === school.id && c.deletedAt === null && c.status === 'ACTIVE'
      );
      if (activeCampuses.length === 0) continue;
      const defaultCampus = activeCampuses.find((c) => c.isDefault) ?? activeCampuses[0];
      const secondCampus = activeCampuses.find((c) => c.id !== defaultCampus.id) ?? defaultCampus;
      const ru = roleUsersBySchool[school.id] ?? {};
      const prefix = school.code;
      const domain =
        school.code === 'ARA'
          ? 'acaciaridge.ac.ke'
          : school.code === 'GWP'
            ? 'greenwoodprep.ac.ke'
            : school.code === 'FPH'
              ? 'flamingopeak.ac.ke'
              : `${school.code.toLowerCase()}.darasa360.local`;

      // Link existing staff with new user accounts where names match
      ensureStaff({
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: defaultCampus.id,
        userId: ru.academicHead?.id ?? null,
        staffNumber: `${prefix}-STF-101`,
        fullName: ru.academicHead?.fullName ?? 'Academic Head',
        email: ru.academicHead?.email ?? `academics@${domain}`,
        phone: `+254 731 100 ${prefix.charCodeAt(0)}1`,
        department: 'Administration',
        designation: 'Dean of Studies / Academic Head',
        employmentType: 'PERMANENT',
        daysAgo: 88,
      });
      ensureStaff({
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: defaultCampus.id,
        userId: ru.admissions?.id ?? null,
        staffNumber: `${prefix}-STF-102`,
        fullName: ru.admissions?.fullName ?? 'Admissions Officer',
        email: ru.admissions?.email ?? `admissions@${domain}`,
        phone: `+254 731 100 ${prefix.charCodeAt(0)}2`,
        department: 'Admissions',
        designation: 'Senior Admissions Officer',
        employmentType: 'PERMANENT',
        daysAgo: 82,
      });
      ensureStaff({
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: defaultCampus.id,
        userId: ru.nurse?.id ?? null,
        staffNumber: `${prefix}-STF-103`,
        fullName: ru.nurse?.fullName ?? 'School Nurse',
        email: ru.nurse?.email ?? `nurse@${domain}`,
        phone: `+254 731 100 ${prefix.charCodeAt(0)}3`,
        department: 'Health Services',
        designation: 'Registered School Nurse',
        employmentType: 'PERMANENT',
        daysAgo: 79,
      });
      ensureStaff({
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: defaultCampus.id,
        userId: ru.hr?.id ?? null,
        staffNumber: `${prefix}-STF-104`,
        fullName: ru.hr?.fullName ?? 'HR Officer',
        email: ru.hr?.email ?? `hr@${domain}`,
        phone: `+254 731 100 ${prefix.charCodeAt(0)}4`,
        department: 'Human Resources',
        designation: 'HR & Operations Officer',
        employmentType: 'PERMANENT',
        daysAgo: 76,
      });
      ensureStaff({
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: secondCampus.id,
        userId: ru.teacher3?.id ?? null,
        staffNumber: `${prefix}-STF-105`,
        fullName: ru.teacher3?.fullName ?? 'Science Teacher',
        email: ru.teacher3?.email ?? `sciences@${domain}`,
        phone: `+254 731 100 ${prefix.charCodeAt(0)}5`,
        department: 'Sciences',
        designation: 'Science & Lab Coordinator',
        employmentType: 'PERMANENT',
        daysAgo: 70,
      });
      ensureStaff({
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: defaultCampus.id,
        userId: ru.teacher2?.id ?? null,
        staffNumber: `${prefix}-STF-106`,
        fullName: ru.teacher2?.fullName ?? 'Languages Teacher',
        email: ru.teacher2?.email ?? `languages@${domain}`,
        phone: `+254 731 100 ${prefix.charCodeAt(0)}6`,
        department: 'Languages',
        designation: 'Kiswahili & English Teacher',
        employmentType: 'CONTRACT',
        daysAgo: 68,
      });
      ensureStaff({
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: secondCampus.id,
        staffNumber: `${prefix}-STF-107`,
        fullName:
          school.code === 'ARA'
            ? 'Collins Ouma'
            : school.code === 'GWP'
              ? 'Samuel Muriuki'
              : 'Doris Chemutai',
        email: `ict.coach@${domain}`,
        phone: `+254 731 100 ${prefix.charCodeAt(0)}7`,
        department: 'ICT',
        designation: 'Digital Literacy & Robotics Lead',
        employmentType: 'PART_TIME',
        daysAgo: 64,
      });
      ensureStaff({
        organizationId: school.organizationId,
        schoolId: school.id,
        campusId: defaultCampus.id,
        staffNumber: `${prefix}-STF-108`,
        fullName:
          school.code === 'ARA'
            ? 'Caroline Wangari'
            : school.code === 'GWP'
              ? 'David Kamau'
              : 'Pauline Njoki',
        email: `business@${domain}`,
        phone: `+254 731 100 ${prefix.charCodeAt(0)}8`,
        department: 'Humanities',
        designation: 'Business & Social Studies Teacher',
        employmentType: 'PERMANENT',
        daysAgo: 61,
      });

      const schoolStaff = db.tables.staffProfiles.filter(
        (s) => s.schoolId === school.id && s.deletedAt === null
      );
      staffBySchool.set(school.id, schoolStaff);

      // Assign teachers to ALL active classes across subjects
      const year =
        db.tables.academicYears.find(
          (y) => y.schoolId === school.id && y.isCurrent && y.deletedAt === null
        ) ?? null;
      const classes = db.tables.classes.filter(
        (c) => c.schoolId === school.id && c.deletedAt === null && c.status === 'ACTIVE'
      );
      const subjects = db.tables.subjects.filter(
        (s) => s.schoolId === school.id && s.deletedAt === null && s.status === 'ACTIVE'
      );
      const teachingStaff = schoolStaff.filter(
        (s) =>
          ['Mathematics', 'Languages', 'Sciences', 'ICT', 'Humanities', 'Administration'].includes(
            s.department ?? ''
          ) && s.status !== 'INACTIVE'
      );
      if (year && teachingStaff.length > 0 && subjects.length > 0) {
        classes.forEach((cls, cIdx) => {
          const campusTeachers = teachingStaff.filter((t) => t.campusId === cls.campusId);
          const pool = campusTeachers.length > 0 ? campusTeachers : teachingStaff;
          const classTeacher = pool[cIdx % pool.length];
          ensureTeacherAssignment({
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: cls.campusId,
            staffId: classTeacher.id,
            academicYearId: year.id,
            classId: cls.id,
            subjectId: subjects[cIdx % subjects.length].id,
            roleType: 'CLASS_TEACHER',
          });
          // Assign up to 3 subject teachers per class
          subjects.slice(0, 4).forEach((subj, sIdx) => {
            const subjTeacher = pool[(cIdx + sIdx) % pool.length];
            ensureTeacherAssignment({
              organizationId: school.organizationId,
              schoolId: school.id,
              campusId: cls.campusId,
              staffId: subjTeacher.id,
              academicYearId: year.id,
              classId: cls.id,
              subjectId: subj.id,
              roleType: 'SUBJECT_TEACHER',
            });
          });
        });
      }
    }

    // ------------------------------------------------------------------
    // 3. Expanded Students, Secondary Guardians, Siblings & Portal Links
    // ------------------------------------------------------------------
    const ensureStudentWithEnrollment = (input: {
      organizationId: string;
      schoolId: string;
      campusId: string;
      admissionNumber: string;
      firstName: string;
      middleName?: string | null;
      lastName: string;
      dateOfBirth: string;
      gender: StudentRecord['gender'];
      gradeLevel: string;
      stream: string | null;
      status?: StudentRecord['status'];
      nemisUpi?: string | null;
      bloodGroup?: string | null;
      allergies?: string | null;
      medicalNotes?: string | null;
      boardingPreference?: StudentRecord['boardingPreference'];
      transportRequired?: boolean;
      coCurricularInterests?: string | null;
      previousSchool?: string | null;
      guardian: {
        fullName: string;
        phone: string;
        email?: string | null;
        occupation?: string | null;
        relationship: GuardianRelationship;
      };
      secondaryGuardian?: {
        fullName: string;
        phone: string;
        email?: string | null;
        occupation?: string | null;
        relationship: GuardianRelationship;
      };
      daysAgo: number;
    }) => {
      const existing = db.tables.students.find(
        (s) =>
          s.schoolId === input.schoolId &&
          s.admissionNumber.toUpperCase() === input.admissionNumber.toUpperCase() &&
          s.deletedAt === null
      );
      if (existing) return existing;

      const ts = daysAgoIso(input.daysAgo);
      const student = db.insertStudent({
        id: generateUuid(),
        organizationId: input.organizationId,
        schoolId: input.schoolId,
        campusId: input.campusId,
        admissionNumber: input.admissionNumber,
        firstName: input.firstName,
        middleName: input.middleName ?? null,
        lastName: input.lastName,
        dateOfBirth: input.dateOfBirth,
        gender: input.gender,
        gradeLevel: input.gradeLevel,
        stream: input.stream,
        admissionDate: '2026-01-05',
        status: input.status ?? 'ACTIVE',
        nationalNemisUpi: input.nemisUpi ?? null,
        bloodGroup: input.bloodGroup ?? 'O+',
        allergies: input.allergies ?? null,
        medicalNotes: input.medicalNotes ?? null,
        boardingPreference: input.boardingPreference ?? 'DAY',
        mealPlanPreference: input.boardingPreference === 'BOARDING' ? 'SCHOOL_LUNCH' : 'SCHOOL_LUNCH',
        transportRequired: input.transportRequired ?? false,
        coCurricularInterests: input.coCurricularInterests ?? null,
        previousSchool: input.previousSchool ?? null,
        nationality: 'Kenyan',
        county: 'Nairobi',
        enrollmentSource: 'ONLINE',
        intakeYear: '2026',
        intakeTerm: 'TERM_1',
        createdAt: ts,
        updatedAt: ts,
        deletedAt: null,
      });
      insertedCount += 1;

      const linkGuardian = (
        g: {
          fullName: string;
          phone: string;
          email?: string | null;
          occupation?: string | null;
          relationship: GuardianRelationship;
        },
        isPrimary: boolean
      ) => {
        const existingG = db.tables.guardians.find(
          (row) =>
            row.schoolId === input.schoolId &&
            row.deletedAt === null &&
            ((g.email && row.email?.toLowerCase() === g.email.toLowerCase()) ||
              row.fullName.toLowerCase() === g.fullName.toLowerCase())
        );
        const guardian =
          existingG ??
          (() => {
            insertedCount += 1;
            return db.insertGuardian({
              id: generateUuid(),
              organizationId: input.organizationId,
              schoolId: input.schoolId,
              fullName: g.fullName,
              phone: g.phone,
              email: g.email ?? null,
              occupation: g.occupation ?? null,
              createdAt: ts,
              updatedAt: ts,
              deletedAt: null,
            });
          })();
        const hasLink = db.tables.studentGuardians.some(
          (sg) => sg.studentId === student.id && sg.guardianId === guardian.id && sg.deletedAt === null
        );
        if (!hasLink) {
          insertedCount += 1;
          db.insertStudentGuardian({
            id: generateUuid(),
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            studentId: student.id,
            guardianId: guardian.id,
            relationship: g.relationship,
            isPrimary,
            isEmergencyContact: true,
            createdAt: ts,
            deletedAt: null,
          });
        }
      };

      linkGuardian(input.guardian, true);
      if (input.secondaryGuardian) {
        linkGuardian(input.secondaryGuardian, false);
      }

      // Enroll active students in current academic year & term
      const year = db.tables.academicYears.find(
        (y) => y.schoolId === input.schoolId && y.isCurrent && y.deletedAt === null
      );
      const currentTerm = year
        ? db.tables.terms.find(
            (t) => t.schoolId === input.schoolId && t.academicYearId === year.id && t.isCurrent && t.deletedAt === null
          )
        : null;
      const grade = db.tables.gradeLevels.find(
        (g) => g.schoolId === input.schoolId && g.name.toLowerCase() === input.gradeLevel.toLowerCase() && g.deletedAt === null
      );
      const matchedClass =
        db.tables.classes.find(
          (c) =>
            c.schoolId === input.schoolId &&
            c.campusId === input.campusId &&
            c.gradeLevelId === grade?.id &&
            c.deletedAt === null &&
            c.status === 'ACTIVE'
        ) ??
        db.tables.classes.find(
          (c) => c.schoolId === input.schoolId && c.campusId === input.campusId && c.deletedAt === null && c.status === 'ACTIVE'
        );

      if (year && matchedClass && (input.status ?? 'ACTIVE') === 'ACTIVE') {
        db.insertStudentEnrollment({
          id: generateUuid(),
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: input.campusId,
          studentId: student.id,
          academicYearId: year.id,
          classId: matchedClass.id,
          status: 'ENROLLED',
          enrolledAt: '2026-01-05',
          endedAt: null,
          notes: 'Expanded sample enrollment',
          createdAt: ts,
          updatedAt: ts,
        });
        const placementId = generateUuid();
        db.insertPlacement({
          id: placementId,
          organizationId: input.organizationId,
          schoolId: input.schoolId,
          campusId: input.campusId,
          studentId: student.id,
          academicYearId: year.id,
          gradeLevelId: grade?.id ?? matchedClass.gradeLevelId,
          classId: matchedClass.id,
          boardingType: input.boardingPreference === 'BOARDING' ? 'BOARDING' : 'DAY',
          status: 'ASSIGNED',
          effectiveFrom: daysAgoIso(input.daysAgo),
          endedAt: null,
          notes: 'Assigned during term intake',
          createdBy: platformAdmin?.id ?? null,
          createdAt: ts,
          updatedAt: ts,
        });
        if (currentTerm) {
          const termEnrId = generateUuid();
          db.insertTermEnrollment({
            id: termEnrId,
            organizationId: input.organizationId,
            schoolId: input.schoolId,
            campusId: input.campusId,
            studentId: student.id,
            placementId,
            termId: currentTerm.id,
            status: 'ENROLLED',
            enrolledAt: ts,
            droppedAt: null,
            notes: null,
            createdAt: ts,
            updatedAt: ts,
          });
          const coreSubjects = db.tables.subjects
            .filter((s) => s.schoolId === input.schoolId && s.deletedAt === null && s.status === 'ACTIVE')
            .slice(0, 4);
          for (const subj of coreSubjects) {
            db.insertCourseEnrollment({
              id: generateUuid(),
              organizationId: input.organizationId,
              schoolId: input.schoolId,
              studentId: student.id,
              termEnrollmentId: termEnrId,
              subjectId: subj.id,
              status: 'ENROLLED',
              grade: null,
              createdAt: ts,
              updatedAt: ts,
            });
          }
        }
      }

      return student;
    };

    const extraStudentsBySchool: Record<
      string,
      Array<{
        adm: string;
        first: string;
        mid?: string | null;
        last: string;
        dob: string;
        gender: StudentRecord['gender'];
        grade: string;
        stream: string;
        campusIdx: number;
        status?: StudentRecord['status'];
        nemis: string;
        bloodGroup: string;
        allergies?: string | null;
        medicalNotes?: string | null;
        boarding?: StudentRecord['boardingPreference'];
        transport?: boolean;
        interests?: string;
        prevSchool?: string;
        guardian: { fullName: string; phone: string; email?: string; occupation: string; relationship: GuardianRelationship };
        secondaryGuardian?: { fullName: string; phone: string; email?: string; occupation: string; relationship: GuardianRelationship };
        daysAgo: number;
      }>
    > = {
      ARA: [
        {
          adm: 'ARA-2026-008', first: 'Kendi', mid: 'Muthoni', last: 'Mwangi', dob: '2012-08-14',
          gender: 'FEMALE', grade: 'Grade 8', stream: 'East', campusIdx: 0, nemis: 'KNE774218J',
          bloodGroup: 'A+', boarding: 'DAY', transport: true, interests: 'Debate Club, Swimming',
          prevSchool: 'Makini Junior',
          // Sibling of Amani Mwangi (shared guardian Mary Mwangi!)
          guardian: { fullName: 'Mary Mwangi', phone: '+254 722 110 201', email: 'mary.mwangi@example.co.ke', occupation: 'Accountant', relationship: 'MOTHER' },
          secondaryGuardian: { fullName: 'John Mwangi', phone: '+254 722 110 299', email: 'john.mwangi@example.co.ke', occupation: 'Architect', relationship: 'FATHER' },
          daysAgo: 34,
        },
        {
          adm: 'ARA-2026-009', first: 'Jayden', mid: 'Baraka', last: 'Otieno', dob: '2013-03-22',
          gender: 'MALE', grade: 'Grade 7', stream: 'North', campusIdx: 0, nemis: 'KNE774219K',
          bloodGroup: 'O+', allergies: 'Dust mites', medicalNotes: 'Uses preventive inhaler before sports',
          boarding: 'BOARDING', interests: 'Robotics, Football',
          guardian: { fullName: 'George Odhiambo', phone: '+254 720 110 202', email: 'g.odhiambo@example.co.ke', occupation: 'Civil Engineer', relationship: 'FATHER' },
          daysAgo: 33,
        },
        {
          adm: 'ARA-2026-010', first: 'Malaika', mid: 'Sifa', last: 'Njoroge', dob: '2011-01-19',
          gender: 'FEMALE', grade: 'Grade 9', stream: 'West', campusIdx: 0, nemis: 'KNE774220L',
          bloodGroup: 'B+', boarding: 'BOARDING', interests: 'Science Olympiad, Choir',
          guardian: { fullName: 'Esther Njoroge', phone: '+254 721 555 301', email: 'e.njoroge@example.co.ke', occupation: 'Pediatrician', relationship: 'MOTHER' },
          secondaryGuardian: { fullName: 'Samuel Njoroge', phone: '+254 721 555 302', occupation: 'Pilot', relationship: 'FATHER' },
          daysAgo: 31,
        },
        {
          adm: 'ARA-2026-011', first: 'Dylan', mid: 'Kiprotich', last: 'Too', dob: '2013-10-08',
          gender: 'MALE', grade: 'Grade 7', stream: 'North', campusIdx: 1, nemis: 'KNE774221M',
          bloodGroup: 'AB+', boarding: 'DAY', transport: true, interests: 'Athletics, Chess',
          guardian: { fullName: 'Nancy Too', phone: '+254 723 555 303', email: 'nancy.too@example.co.ke', occupation: 'Journalist', relationship: 'MOTHER' },
          daysAgo: 29,
        },
        {
          adm: 'ARA-2026-012', first: 'Hanna', mid: null, last: 'Abdi', dob: '2012-04-03',
          gender: 'FEMALE', grade: 'Grade 8', stream: 'East', campusIdx: 1, nemis: 'KNE774222N',
          bloodGroup: 'O-', boarding: 'BOARDING', interests: 'Creative Writing, Netball',
          guardian: { fullName: 'Mohamed Abdi', phone: '+254 724 555 304', email: 'm.abdi@example.co.ke', occupation: 'Trader', relationship: 'FATHER' },
          daysAgo: 27,
        },
        {
          adm: 'ARA-2026-013', first: 'Trevor', mid: 'Mwendwa', last: 'Mulei', dob: '2011-07-11',
          gender: 'MALE', grade: 'Grade 9', stream: 'West', campusIdx: 1, status: 'SUSPENDED', nemis: 'KNE774223P',
          bloodGroup: 'A-', boarding: 'DAY', medicalNotes: 'Temporary behavioral review follow-up',
          guardian: { fullName: 'Lucy Mulei', phone: '+254 725 555 305', email: 'l.mulei@example.co.ke', occupation: 'HR Consultant', relationship: 'MOTHER' },
          daysAgo: 24,
        },
        {
          adm: 'ARA-2026-014', first: 'Nadia', mid: 'Wanjiku', last: 'Kariuki', dob: '2013-12-29',
          gender: 'FEMALE', grade: 'Grade 7', stream: 'North', campusIdx: 0, nemis: 'KNE774224Q',
          bloodGroup: 'O+', boarding: 'DAY', transport: true, interests: 'Art & Design, Piano',
          guardian: { fullName: 'Michael Kariuki', phone: '+254 726 555 306', email: 'm.kariuki2@example.co.ke', occupation: 'Financial Analyst', relationship: 'FATHER' },
          daysAgo: 21,
        },
      ],
      GWP: [
        {
          adm: 'GWP-2026-005', first: 'Aiden', mid: 'Githinji', last: 'Kibe', dob: '2012-03-17',
          gender: 'MALE', grade: 'Grade 8', stream: 'East', campusIdx: 0, nemis: 'KNE881105E',
          bloodGroup: 'A+', boarding: 'DAY', transport: true, interests: 'Coding, Basketball',
          guardian: { fullName: 'Hannah Kibe', phone: '+254 728 220 101', email: 'hannah.kibe@example.co.ke', occupation: 'Lecturer', relationship: 'MOTHER' },
          daysAgo: 32,
        },
        {
          adm: 'GWP-2026-006', first: 'Chloe', mid: 'Nyambura', last: 'Waweru', dob: '2013-06-05',
          gender: 'FEMALE', grade: 'Grade 7', stream: 'North', campusIdx: 0, nemis: 'KNE881106F',
          bloodGroup: 'B+', allergies: 'Penicillin', boarding: 'BOARDING', interests: 'Drama, Swimming',
          guardian: { fullName: 'Joseph Waweru', phone: '+254 714 220 106', email: 'j.waweru@example.co.ke', occupation: 'Surveyor', relationship: 'FATHER' },
          daysAgo: 28,
        },
        {
          adm: 'GWP-2026-007', first: 'Samuel', mid: null, last: 'Mugo', dob: '2011-09-20',
          gender: 'MALE', grade: 'Grade 9', stream: 'West', campusIdx: 0, nemis: 'KNE881107G',
          bloodGroup: 'O+', boarding: 'BOARDING', interests: 'Agriculture Club, Rugby',
          guardian: { fullName: 'Grace Mugo', phone: '+254 715 220 107', email: 'g.mugo@example.co.ke', occupation: 'Teacher', relationship: 'MOTHER' },
          daysAgo: 25,
        },
        {
          adm: 'GWP-2026-008', first: 'Zuri', mid: 'Akinyi', last: 'Owuor', dob: '2012-11-12',
          gender: 'FEMALE', grade: 'Grade 8', stream: 'East', campusIdx: 0, status: 'PENDING', nemis: 'KNE881108H',
          bloodGroup: 'AB+', boarding: 'DAY', medicalNotes: 'Awaiting transfer clearance letter',
          guardian: { fullName: 'Robert Owuor', phone: '+254 716 220 108', email: 'r.owuor@example.co.ke', occupation: 'Veterinarian', relationship: 'FATHER' },
          daysAgo: 18,
        },
      ],
      FPH: [
        {
          adm: 'FPH-2026-006', first: 'Faith', mid: 'Jepchirchir', last: 'Koech', dob: '2012-05-09',
          gender: 'FEMALE', grade: 'Grade 8', stream: 'East', campusIdx: 0, nemis: 'KNE991006F',
          bloodGroup: 'O+', boarding: 'BOARDING', interests: 'Athletics, Science Club',
          guardian: { fullName: 'Richard Koech', phone: '+254 714 330 101', occupation: 'Farmer', relationship: 'FATHER' },
          daysAgo: 35,
        },
        {
          adm: 'FPH-2026-007', first: 'Emmanuel', mid: 'Barasa', last: 'Wekesa', dob: '2011-02-14',
          gender: 'MALE', grade: 'Grade 9', stream: 'West', campusIdx: 0, nemis: 'KNE991007G',
          bloodGroup: 'A+', boarding: 'BOARDING', interests: 'Debate, Table Tennis',
          guardian: { fullName: 'Beatrice Wekesa', phone: '+254 719 330 107', email: 'b.wekesa@example.co.ke', occupation: 'Nurse', relationship: 'MOTHER' },
          daysAgo: 30,
        },
        {
          adm: 'FPH-2026-008', first: 'Miriam', mid: 'Wairimu', last: 'Ndirangu', dob: '2013-07-28',
          gender: 'FEMALE', grade: 'Grade 7', stream: 'North', campusIdx: 1, nemis: 'KNE991008H',
          bloodGroup: 'B-', allergies: 'Lactose intolerance', boarding: 'DAY', transport: true, interests: 'Music, Scouts',
          guardian: { fullName: 'Peter Ndirangu', phone: '+254 720 330 108', email: 'p.ndirangu@example.co.ke', occupation: 'Geologist', relationship: 'FATHER' },
          daysAgo: 26,
        },
        {
          adm: 'FPH-2026-009', first: 'Isaac', mid: null, last: 'Mutai', dob: '2012-01-31',
          gender: 'MALE', grade: 'Grade 8', stream: 'East', campusIdx: 1, nemis: 'KNE991009J',
          bloodGroup: 'O+', boarding: 'BOARDING', interests: 'Journalism, Volleyball',
          guardian: { fullName: 'Esther Mutai', phone: '+254 721 330 109', email: 'e.mutai@example.co.ke', occupation: 'County Officer', relationship: 'MOTHER' },
          daysAgo: 23,
        },
        {
          adm: 'FPH-2026-010', first: 'Lina', mid: 'Njeri', last: 'Kariuki', dob: '2011-10-16',
          gender: 'FEMALE', grade: 'Grade 9', stream: 'West', campusIdx: 1, status: 'INACTIVE', nemis: 'KNE991010K',
          bloodGroup: 'A+', boarding: 'DAY', medicalNotes: 'On temporary family relocation',
          guardian: { fullName: 'James Kariuki', phone: '+254 722 330 110', occupation: 'Contractor', relationship: 'FATHER' },
          daysAgo: 19,
        },
      ],
    };

    for (const school of schools) {
      const activeCampuses = db.tables.campuses.filter(
        (c) => c.schoolId === school.id && c.deletedAt === null && c.status === 'ACTIVE'
      );
      if (activeCampuses.length === 0) continue;
      const defs = extraStudentsBySchool[school.code] ?? [];
      for (const s of defs) {
        const campus = activeCampuses[s.campusIdx] ?? activeCampuses[0];
        ensureStudentWithEnrollment({
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: campus.id,
          admissionNumber: s.adm,
          firstName: s.first,
          middleName: s.mid ?? null,
          lastName: s.last,
          dateOfBirth: s.dob,
          gender: s.gender,
          gradeLevel: s.grade,
          stream: s.stream,
          status: s.status,
          nemisUpi: s.nemis,
          bloodGroup: s.bloodGroup,
          allergies: s.allergies ?? null,
          medicalNotes: s.medicalNotes ?? null,
          boardingPreference: s.boarding,
          transportRequired: s.transport,
          coCurricularInterests: s.interests,
          previousSchool: s.prevSchool,
          guardian: s.guardian,
          secondaryGuardian: s.secondaryGuardian,
          daysAgo: s.daysAgo,
        });
      }

      // Link portal parent1, parent2, and student1 users to guardians/student
      const ru = roleUsersBySchool[school.id];
      const schoolGuardians = db.tables.guardians.filter(
        (g) => g.schoolId === school.id && g.deletedAt === null
      );
      if (ru?.parent1 && schoolGuardians[0] && !schoolGuardians[0].userId) {
        db.updateGuardian(schoolGuardians[0].id, {
          userId: ru.parent1.id,
        });
      }
      if (ru?.parent2 && schoolGuardians[1] && !schoolGuardians[1].userId) {
        db.updateGuardian(schoolGuardians[1].id, {
          userId: ru.parent2.id,
        });
      }
      const firstActiveStudent = db.tables.students.find(
        (st) => st.schoolId === school.id && st.status === 'ACTIVE' && st.deletedAt === null
      );
      if (ru?.student1 && firstActiveStudent && !firstActiveStudent.userId) {
        db.updateStudent(firstActiveStudent.id, school.id, school.organizationId, {
          userId: ru.student1.id,
        });
      }
    }

    // ------------------------------------------------------------------
    // 4. Expanded Admissions (cover REJECTED, WITHDRAWN, ENROLLED, facilitators)
    // ------------------------------------------------------------------
    const yearNum = new Date().getFullYear();
    for (const school of schools) {
      const activeCampuses = db.tables.campuses.filter(
        (c) => c.schoolId === school.id && c.deletedAt === null && c.status === 'ACTIVE'
      );
      if (activeCampuses.length === 0) continue;
      const defaultCampus = activeCampuses.find((c) => c.isDefault) ?? activeCampuses[0];
      const currentYear =
        db.tables.academicYears.find(
          (y) => y.schoolId === school.id && y.isCurrent && y.deletedAt === null
        ) ?? null;
      const schoolStaff = staffBySchool.get(school.id) ?? [];
      const facilitator = schoolStaff[0] ?? null;
      const firstStudent = db.tables.students.find(
        (s) => s.schoolId === school.id && s.status === 'ACTIVE' && s.deletedAt === null
      );
      const ru = roleUsersBySchool[school.id];
      const reviewerId = ru?.admissions?.id ?? platformAdmin?.id ?? null;
      const reviewerName = ru?.admissions?.fullName ?? platformAdmin?.fullName ?? 'Admissions Desk';

      const extraApplicants = [
        {
          seq: '0006', first: 'Kelvin', last: 'Odhiambo', dob: '2013-02-19', gender: 'MALE' as const,
          grade: 'Grade 7', stream: 'North', source: 'ONLINE' as const, status: 'ENROLLED' as const,
          previousSchool: 'Brookside Prep', daysAgo: 22,
          comment: 'Offer accepted, fees cleared, and converted to active student record.',
          guardian: { fullName: 'Pauline Odhiambo', phone: '+254712110206', email: 'p.odhiambo@example.co.ke', occupation: 'Architect', relationship: 'MOTHER' as const },
        },
        {
          seq: '0007', first: 'Mercy', last: 'Naliaka', dob: '2012-08-25', gender: 'FEMALE' as const,
          grade: 'Grade 8', stream: 'East', source: 'TRANSFER' as const, status: 'REJECTED' as const,
          previousSchool: 'Greenhill Junior', daysAgo: 18,
          comment: 'Insufficient seat availability for mid-year transfer cohort; advised to reapply next term.',
          guardian: { fullName: 'David Wanyonyi', phone: '+254712110207', email: 'd.wanyonyi@example.co.ke', occupation: 'Pharmacist', relationship: 'FATHER' as const },
        },
        {
          seq: '0008', first: 'Ryan', last: 'Kipkoech', dob: '2014-05-03', gender: 'MALE' as const,
          grade: 'Grade 6', stream: 'West', source: 'WALK_IN' as const, status: 'WITHDRAWN' as const,
          previousSchool: 'Summit Academy', daysAgo: 14,
          comment: 'Family relocated outside the county before interview completion.',
          guardian: { fullName: 'Rose Kipkoech', phone: '+254712110208', email: 'r.kipkoech@example.co.ke', occupation: 'Banker', relationship: 'MOTHER' as const },
        },
        {
          seq: '0009', first: 'Talia', last: 'Moraa', dob: '2013-11-11', gender: 'FEMALE' as const,
          grade: 'Grade 7', stream: 'North', source: 'ONLINE' as const, status: 'INTERVIEW_SCHEDULED' as const,
          previousSchool: 'Kilimani Junior', daysAgo: 4,
          comment: 'Interview assigned to Academic Head with diagnostic numeracy check.',
          guardian: { fullName: 'Vincent Nyabuto', phone: '+254712110209', email: 'v.nyabuto@example.co.ke', occupation: 'IT Manager', relationship: 'FATHER' as const },
        },
      ];

      for (const a of extraApplicants) {
        const appNum = `APP-${yearNum}-${a.seq}`;
        const exists = db.tables.applicants.some(
          (row) => row.schoolId === school.id && row.applicationNumber === appNum && row.deletedAt === null
        );
        if (exists) continue;
        const createdAt = daysAgoIso(a.daysAgo);
        const id = generateUuid();
        insertedCount += 1;
        db.insertApplicant({
          id,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: defaultCampus.id,
          alternateCampusId: activeCampuses[1]?.id ?? null,
          applicationNumber: appNum,
          firstName: a.first,
          middleName: null,
          lastName: a.last,
          dateOfBirth: a.dob,
          gender: a.gender,
          targetGradeLevel: a.grade,
          preferredStream: a.stream,
          academicYearId: currentYear?.id ?? null,
          intakeYear: '2026',
          intakeTerm: 'TERM_2',
          boardingPreference: 'DAY',
          previousSchool: a.previousSchool,
          transportRequired: true,
          mealPlanPreference: 'SCHOOL_LUNCH',
          nationalNemisUpi: null,
          medicalNotes: null,
          source: a.source,
          status: a.status,
          interviewDate:
            a.status === 'INTERVIEW_SCHEDULED' ? dateOffsetYmd(3) : a.status === 'ENROLLED' ? dateOffsetYmd(-16) : null,
          interviewLocation:
            a.status === 'INTERVIEW_SCHEDULED' || a.status === 'ENROLLED' ? 'Conference Room B, Admin Block' : null,
          interviewFacilitatorId: facilitator?.id ?? null,
          interviewFacilitatorName: facilitator?.fullName ?? null,
          interviewFacilitatorRole: facilitator?.designation ?? null,
          interviewFacilitators: facilitator
            ? [{ id: facilitator.id, fullName: facilitator.fullName, roleLabel: facilitator.designation }]
            : [],
          recommendedByUserId: reviewerId,
          recommendedByName: reviewerName,
          recommendedAt: daysAgoIso(Math.max(1, a.daysAgo - 2)),
          reviewedByUserId: reviewerId,
          reviewedByName: reviewerName,
          decisionReason: a.status === 'REJECTED' || a.status === 'WITHDRAWN' || a.status === 'ENROLLED' ? a.comment : null,
          decidedAt:
            a.status === 'REJECTED' || a.status === 'WITHDRAWN' || a.status === 'ENROLLED'
              ? daysAgoIso(Math.max(1, a.daysAgo - 4))
              : null,
          convertedStudentId: a.status === 'ENROLLED' ? (firstStudent?.id ?? null) : null,
          convertedAdmissionNumber: a.status === 'ENROLLED' ? (firstStudent?.admissionNumber ?? null) : null,
          enrolledAt: a.status === 'ENROLLED' ? daysAgoIso(Math.max(1, a.daysAgo - 5)) : null,
          guardians: [
            {
              id: generateUuid(),
              fullName: a.guardian.fullName,
              phone: a.guardian.phone,
              email: a.guardian.email,
              occupation: a.guardian.occupation,
              relationship: a.guardian.relationship,
              isPrimary: true,
              isEmergencyContact: true,
            },
          ],
          createdByUserId: reviewerId,
          createdAt,
          updatedAt: createdAt,
          deletedAt: null,
        });

        db.insertApplicantWorkflowEvent({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: defaultCampus.id,
          applicantId: id,
          action: 'SUBMITTED',
          fromStatus: null,
          toStatus: 'SUBMITTED',
          comment: 'Application received through admissions portal.',
          actorUserId: reviewerId,
          actorName: reviewerName,
          actorEmail: ru?.admissions?.email ?? null,
          createdAt,
        });
        db.insertApplicantWorkflowEvent({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: defaultCampus.id,
          applicantId: id,
          action:
            a.status === 'ENROLLED'
              ? 'ENROLLED'
              : a.status === 'REJECTED'
                ? 'REJECTED'
                : a.status === 'WITHDRAWN'
                  ? 'WITHDRAWN'
                  : 'SCHEDULED_INTERVIEW',
          fromStatus: 'SUBMITTED',
          toStatus: a.status,
          comment: a.comment,
          actorUserId: reviewerId,
          actorName: reviewerName,
          actorEmail: ru?.admissions?.email ?? null,
          createdAt: daysAgoIso(Math.max(1, a.daysAgo - 2)),
        });
      }
    }

    // ------------------------------------------------------------------
    // 5. Medical History & Leave Records (STUDENT & STAFF)
    // ------------------------------------------------------------------
    if (db.tables.medicalHistoryEntries.length === 0) {
      const historyDefs: Array<{
        category: MedicalRecordCategory;
        title: string;
        severity: MedicalRecordSeverity;
        status: MedicalHistoryStatus;
        provider: string;
        details: string;
        daysAgo: number;
      }> = [
        { category: 'ALLERGY', title: 'Peanut & tree nut allergy', severity: 'HIGH', status: 'ACTIVE', provider: 'Aga Khan University Hospital', details: 'Strict nut-free meal plan required. EpiPen stored in school sickbay.', daysAgo: 90 },
        { category: 'CHRONIC_CONDITION', title: 'Mild exercise-induced asthma', severity: 'MODERATE', status: 'MONITORING', provider: 'Nairobi Hospital Clinic', details: 'Carries salbutamol inhaler during PE and inter-school sports.', daysAgo: 72 },
        { category: 'VACCINATION', title: 'Tetanus & Hepatitis B booster', severity: 'LOW', status: 'RESOLVED', provider: 'Campus Health Unit', details: 'Immunisation card updated and verified for 2026 school trips.', daysAgo: 55 },
        { category: 'CLINIC_VISIT', title: 'Acute seasonal flu check-up', severity: 'LOW', status: 'RESOLVED', provider: 'School Sickbay', details: 'Hydration advice, temperature normal after 24 hours rest.', daysAgo: 18 },
        { category: 'INJURY', title: 'Left ankle sprain (football)', severity: 'MODERATE', status: 'MONITORING', provider: 'Gertrude’s Children’s Hospital', details: 'Light activities only for 10 days; follow-up physiotherapy check booked.', daysAgo: 9 },
        { category: 'MEDICATION', title: 'Daily antihistamine course', severity: 'LOW', status: 'ACTIVE', provider: 'MP Shah Pharmacy', details: 'One dose before morning assembly during pollen season.', daysAgo: 12 },
      ];

      for (const school of schools) {
        const ru = roleUsersBySchool[school.id];
        const students = db.tables.students.filter(
          (s) => s.schoolId === school.id && s.deletedAt === null
        );
        const staff = staffBySchool.get(school.id) ?? [];

        students.slice(0, 5).forEach((stu, idx) => {
          const def = historyDefs[idx % historyDefs.length];
          const ts = daysAgoIso(def.daysAgo);
          insertedCount += 1;
          db.insertMedicalHistory({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: stu.campusId,
            subjectType: 'STUDENT',
            subjectId: stu.id,
            category: def.category,
            title: def.title,
            recordedDate: dateOffsetYmd(-def.daysAgo),
            severity: def.severity,
            status: def.status,
            providerName: def.provider,
            details: def.details,
            recordedByUserId: ru?.nurse?.id ?? platformAdmin?.id ?? null,
            recordedByName: ru?.nurse?.fullName ?? 'School Nurse',
            createdAt: ts,
            updatedAt: ts,
            deletedAt: null,
          });
        });

        staff.slice(0, 2).forEach((stf, idx) => {
          const def = idx === 0
            ? { category: 'VACCINATION' as const, title: 'Annual influenza vaccine', severity: 'LOW' as const, status: 'RESOLVED' as const, provider: 'Staff Wellness Clinic', details: 'Routine occupational health vaccination.', daysAgo: 42 }
            : { category: 'CLINIC_VISIT' as const, title: 'Annual medical fitness review', severity: 'LOW' as const, status: 'RESOLVED' as const, provider: 'Matter Hospital', details: 'Cleared for full teaching & lab supervision duties.', daysAgo: 28 };
          const ts = daysAgoIso(def.daysAgo);
          insertedCount += 1;
          db.insertMedicalHistory({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: stf.campusId,
            subjectType: 'STAFF',
            subjectId: stf.id,
            category: def.category,
            title: def.title,
            recordedDate: dateOffsetYmd(-def.daysAgo),
            severity: def.severity,
            status: def.status,
            providerName: def.provider,
            details: def.details,
            recordedByUserId: ru?.hr?.id ?? platformAdmin?.id ?? null,
            recordedByName: ru?.hr?.fullName ?? 'HR Officer',
            createdAt: ts,
            updatedAt: ts,
            deletedAt: null,
          });
        });
      }
    }

    if (db.tables.medicalLeaveRecords.length === 0) {
      for (const school of schools) {
        const ru = roleUsersBySchool[school.id];
        const students = db.tables.students.filter(
          (s) => s.schoolId === school.id && s.deletedAt === null
        );
        const staff = staffBySchool.get(school.id) ?? [];

        const studentLeaves: Array<{
          type: LeaveRecordType;
          startOffset: number;
          endOffset: number;
          status: LeaveRecordStatus;
          reason: string;
          facility: string;
        }> = [
          { type: 'SICK_OFF', startOffset: -14, endOffset: -11, status: 'COMPLETED', reason: 'Recovered from mild viral fever; doctor note submitted.', facility: 'Gertrude’s Clinic' },
          { type: 'INJURY_RECOVERY', startOffset: -2, endOffset: 3, status: 'ACTIVE', reason: 'Ankle sprain recovery rest advised by physiotherapist.', facility: 'Aga Khan Hospital' },
          { type: 'COMPASSIONATE', startOffset: 2, endOffset: 4, status: 'APPROVED', reason: 'Family bereavement travel approved by principal.', facility: 'Parent Request' },
        ];

        studentLeaves.forEach((lv, idx) => {
          const stu = students[idx];
          if (!stu) return;
          const ts = daysAgoIso(Math.max(1, -lv.startOffset + 2));
          insertedCount += 1;
          db.insertMedicalLeave({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: stu.campusId,
            subjectType: 'STUDENT',
            subjectId: stu.id,
            leaveType: lv.type,
            startDate: dateOffsetYmd(lv.startOffset),
            endDate: dateOffsetYmd(lv.endOffset),
            daysCount: lv.endOffset - lv.startOffset + 1,
            status: lv.status,
            reason: lv.reason,
            facilityOrDoctor: lv.facility,
            referenceNumber: `LV-${school.code}-S${101 + idx}`,
            notes: 'Attendance register updated accordingly.',
            approvedByName: ru?.nurse?.fullName ?? 'School Nurse',
            recordedByUserId: ru?.nurse?.id ?? platformAdmin?.id ?? null,
            recordedByName: ru?.nurse?.fullName ?? 'School Nurse',
            createdAt: ts,
            updatedAt: ts,
            deletedAt: null,
          });
        });

        const onLeaveStaff = staff.find((s) => s.status === 'ON_LEAVE') ?? staff[1] ?? staff[0];
        if (onLeaveStaff) {
          insertedCount += 1;
          db.insertMedicalLeave({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: onLeaveStaff.campusId,
            subjectType: 'STAFF',
            subjectId: onLeaveStaff.id,
            leaveType: 'MATERNITY_PATERNITY',
            startDate: dateOffsetYmd(-15),
            endDate: dateOffsetYmd(45),
            daysCount: 61,
            status: 'ACTIVE',
            reason: 'Approved statutory leave; teaching cover assigned.',
            facilityOrDoctor: 'HR Leave Board',
            referenceNumber: `LV-${school.code}-T201`,
            notes: 'Substitute coverage verified in timetable.',
            approvedByName: ru?.hr?.fullName ?? 'HR Officer',
            recordedByUserId: ru?.hr?.id ?? platformAdmin?.id ?? null,
            recordedByName: ru?.hr?.fullName ?? 'HR Officer',
            createdAt: daysAgoIso(20),
            updatedAt: daysAgoIso(15),
            deletedAt: null,
          });
        }
        if (staff[2]) {
          insertedCount += 1;
          db.insertMedicalLeave({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: staff[2].campusId,
            subjectType: 'STAFF',
            subjectId: staff[2].id,
            leaveType: 'PERSONAL_LEAVE',
            startDate: dateOffsetYmd(6),
            endDate: dateOffsetYmd(8),
            daysCount: 3,
            status: 'PENDING',
            reason: 'Personal administrative errands.',
            facilityOrDoctor: null,
            referenceNumber: `LV-${school.code}-T202`,
            notes: 'Awaiting principal sign-off.',
            approvedByName: null,
            recordedByUserId: ru?.hr?.id ?? platformAdmin?.id ?? null,
            recordedByName: ru?.hr?.fullName ?? 'HR Officer',
            createdAt: daysAgoIso(2),
            updatedAt: daysAgoIso(2),
            deletedAt: null,
          });
        }
      }
    }

    // ------------------------------------------------------------------
    // 6. Expanded Billing & Finance (Multi-Term, ISSUED/DRAFT/VOID, Credit Notes)
    // ------------------------------------------------------------------
    for (const school of schools) {
      const year = db.tables.academicYears.find(
        (y) => y.schoolId === school.id && y.isCurrent && y.deletedAt === null
      );
      if (!year) continue;
      const terms = db.tables.terms.filter(
        (t) => t.schoolId === school.id && t.academicYearId === year.id && t.deletedAt === null
      );
      const term1 = terms.find((t) => t.sequenceOrder === 1) ?? null;
      const currentTerm = terms.find((t) => t.isCurrent) ?? terms[1] ?? terms[0] ?? null;
      const ru = roleUsersBySchool[school.id];
      const bursarId = ru?.bursar?.id ?? platformAdmin?.id ?? null;

      // Seed Term 1 closed schedule if missing
      if (
        term1 &&
        !db.tables.feeSchedules.some(
          (f) => f.schoolId === school.id && f.termId === term1.id && f.deletedAt === null
        )
      ) {
        const ts = daysAgoIso(110);
        insertedCount += 1;
        db.insertFeeSchedule({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          academicYearId: year.id,
          termId: term1.id,
          gradeLevelId: null,
          boardingType: 'DAY',
          name: `${term1.name} Day Scholar Schedule`,
          lineItems: buildDefaultFeeLineItems('DAY'),
          isDefault: true,
          createdAt: ts,
          updatedAt: ts,
          deletedAt: null,
        });
      }

      if (!currentTerm) continue;

      const schoolPlacements = db.tables.placements.filter(
        (p) => p.schoolId === school.id && p.academicYearId === year.id
      );

      // Ensure every active student placement has an invoice covering diverse statuses
      schoolPlacements.forEach((placement, idx) => {
        const termEnr = db.tables.termEnrollments.find(
          (te) => te.schoolId === school.id && te.placementId === placement.id && te.termId === currentTerm.id
        );
        if (!termEnr) return;
        const alreadyHasInv = db.tables.invoices.some(
          (inv) => inv.schoolId === school.id && inv.termEnrollmentId === termEnr.id
        );
        if (alreadyHasInv) return;

        const lineItems = buildDefaultFeeLineItems(placement.boardingType === 'BOARDING' ? 'BOARDING' : 'DAY');
        const originalAmount = lineItems.reduce((sum, l) => sum + l.amount, 0);
        const invoiceId = generateUuid();
        const invNum = db.generateNextInvoiceNumber(school.id, 'TERM_STANDARD');

        const mode = idx % 5;
        insertedCount += 1;

        if (mode === 0) {
          // ISSUED (unpaid)
          db.insertInvoice({
            id: invoiceId,
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: placement.campusId,
            studentId: placement.studentId,
            termEnrollmentId: termEnr.id,
            termId: currentTerm.id,
            invoiceNumber: invNum,
            invoiceType: 'TERM_STANDARD',
            status: 'ISSUED',
            originalAmount,
            creditedAmount: 0,
            paidAmount: 0,
            netPayable: originalAmount,
            outstandingBalance: originalAmount,
            lineItems,
            idempotencyKey: `inv:exp:${termEnr.id}:issued`,
            notes: `${currentTerm.name} standard fee invoice — awaiting payment`,
            createdAt: daysAgoIso(14),
            updatedAt: daysAgoIso(14),
          });
        } else if (mode === 1) {
          // PARTIALLY_PAID with 2 installments (MPESA + BURSARY credit note!)
          const bursaryAmt = 10000;
          const cashAmt = 15000;
          const cnId = generateUuid();
          const cnNum = db.generateNextCreditNoteNumber(school.id);
          db.insertInvoice({
            id: invoiceId,
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: placement.campusId,
            studentId: placement.studentId,
            termEnrollmentId: termEnr.id,
            termId: currentTerm.id,
            invoiceNumber: invNum,
            invoiceType: 'TERM_STANDARD',
            status: 'PARTIALLY_PAID',
            originalAmount,
            creditedAmount: bursaryAmt,
            paidAmount: cashAmt,
            netPayable: originalAmount - bursaryAmt,
            outstandingBalance: Math.max(0, originalAmount - bursaryAmt - cashAmt),
            lineItems,
            idempotencyKey: `inv:exp:${termEnr.id}:bursary`,
            notes: `${currentTerm.name} fees with partial county bursary adjustment`,
            createdAt: daysAgoIso(20),
            updatedAt: daysAgoIso(6),
          });
          db.insertCreditNote({
            id: cnId,
            organizationId: school.organizationId,
            schoolId: school.id,
            studentId: placement.studentId,
            invoiceId,
            creditNoteNumber: cnNum,
            triggerEvent: 'BURSARY_ADJUSTMENT',
            amount: bursaryAmt,
            lineAdjustments: [{ voteHeadId: lineItems[0].voteHeadId, name: lineItems[0].name, creditAmount: bursaryAmt }],
            reason: 'Approved merit bursary discount applied to tuition vote head.',
            idempotencyKey: `cn:exp:${termEnr.id}:bursary`,
            approvedBy: bursarId,
            createdAt: daysAgoIso(12),
          });
          db.insertInvoicePayment({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: placement.campusId,
            studentId: placement.studentId,
            invoiceId,
            receiptNumber: db.generateNextReceiptNumber(school.id),
            amount: cashAmt,
            method: 'MPESA',
            reference: `UFM9B${300 + idx}KL`,
            paidAt: daysAgoIso(6),
            recordedBy: bursarId,
            notes: 'First installment via M-Pesa Paybill',
            createdAt: daysAgoIso(6),
          });
        } else if (mode === 2) {
          // DRAFT
          db.insertInvoice({
            id: invoiceId,
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: placement.campusId,
            studentId: placement.studentId,
            termEnrollmentId: termEnr.id,
            termId: currentTerm.id,
            invoiceNumber: invNum,
            invoiceType: 'TERM_STANDARD',
            status: 'DRAFT',
            originalAmount,
            creditedAmount: 0,
            paidAmount: 0,
            netPayable: originalAmount,
            outstandingBalance: originalAmount,
            lineItems,
            idempotencyKey: `inv:exp:${termEnr.id}:draft`,
            notes: 'Draft invoice pending bursar verification',
            createdAt: daysAgoIso(3),
            updatedAt: daysAgoIso(3),
          });
        } else {
          // PAID via CASH or BANK_TRANSFER
          db.insertInvoice({
            id: invoiceId,
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: placement.campusId,
            studentId: placement.studentId,
            termEnrollmentId: termEnr.id,
            termId: currentTerm.id,
            invoiceNumber: invNum,
            invoiceType: 'TERM_STANDARD',
            status: 'PAID',
            originalAmount,
            creditedAmount: 0,
            paidAmount: originalAmount,
            netPayable: originalAmount,
            outstandingBalance: 0,
            lineItems,
            idempotencyKey: `inv:exp:${termEnr.id}:paid`,
            notes: `${currentTerm.name} settled in full`,
            createdAt: daysAgoIso(18),
            updatedAt: daysAgoIso(10),
          });
          db.insertInvoicePayment({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: placement.campusId,
            studentId: placement.studentId,
            invoiceId,
            receiptNumber: db.generateNextReceiptNumber(school.id),
            amount: originalAmount,
            method: mode === 3 ? 'CASH' : 'BANK_TRANSFER',
            reference: mode === 3 ? `CSH-2026-${400 + idx}` : `COOP-${7700 + idx}`,
            paidAt: daysAgoIso(10),
            recordedBy: bursarId,
            notes: 'Full term fee payment verified',
            createdAt: daysAgoIso(10),
          });
        }
      });

      // Add a supplemental Day->Boarding transfer invoice + carry-forward credit wallet if missing
      const firstActiveTermEnr = db.tables.termEnrollments.find(
        (te) => te.schoolId === school.id && te.termId === currentTerm.id && te.status === 'ENROLLED'
      );
      if (
        firstActiveTermEnr &&
        !db.tables.invoices.some(
          (i) => i.schoolId === school.id && i.invoiceType === 'SUPPLEMENTAL_TRANSFER'
        )
      ) {
        const supLines = [
          { voteHeadId: 'vh-boarding-upgrade', name: 'Mid-Term Boarding Upgrade Fee', behavior: 'TRACK_SPECIFIC' as const, amount: 18500 },
          { voteHeadId: 'vh-bedding-kit', name: 'Dormitory Linen & Key Deposit', behavior: 'NON_REFUNDABLE' as const, amount: 3500 },
        ];
        const supTotal = 22000;
        const supId = generateUuid();
        insertedCount += 1;
        db.insertInvoice({
          id: supId,
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: firstActiveTermEnr.campusId,
          studentId: firstActiveTermEnr.studentId,
          termEnrollmentId: firstActiveTermEnr.id,
          termId: currentTerm.id,
          invoiceNumber: db.generateNextInvoiceNumber(school.id, 'SUPPLEMENTAL_TRANSFER'),
          invoiceType: 'SUPPLEMENTAL_TRANSFER',
          status: 'PARTIALLY_PAID',
          originalAmount: supTotal,
          creditedAmount: 0,
          paidAmount: 10000,
          netPayable: supTotal,
          outstandingBalance: 12000,
          lineItems: supLines,
          idempotencyKey: `inv:exp:${firstActiveTermEnr.id}:sup_transfer`,
          notes: 'Supplemental invoice for mid-term Day to Boarding transition',
          createdAt: daysAgoIso(9),
          updatedAt: daysAgoIso(4),
        });
        db.insertInvoicePayment({
          id: generateUuid(),
          organizationId: school.organizationId,
          schoolId: school.id,
          campusId: firstActiveTermEnr.campusId,
          studentId: firstActiveTermEnr.studentId,
          invoiceId: supId,
          receiptNumber: db.generateNextReceiptNumber(school.id),
          amount: 10000,
          method: 'MPESA',
          reference: `UGR2T${school.code}99`,
          paidAt: daysAgoIso(4),
          recordedBy: bursarId,
          notes: 'Deposit towards boarding upgrade',
          createdAt: daysAgoIso(4),
        });

        // Add CARRY_FORWARD student credit balance on second enrolled student
        const secondTermEnr = db.tables.termEnrollments.find(
          (te) =>
            te.schoolId === school.id &&
            te.termId === currentTerm.id &&
            te.status === 'ENROLLED' &&
            te.studentId !== firstActiveTermEnr.studentId
        );
        const secondInv = secondTermEnr
          ? db.tables.invoices.find(
              (i) => i.schoolId === school.id && i.termEnrollmentId === secondTermEnr.id
            )
          : null;
        if (secondTermEnr && secondInv) {
          const cnId = generateUuid();
          const cnNum = db.generateNextCreditNoteNumber(school.id);
          db.insertCreditNote({
            id: cnId,
            organizationId: school.organizationId,
            schoolId: school.id,
            studentId: secondTermEnr.studentId,
            invoiceId: secondInv.id,
            creditNoteNumber: cnNum,
            triggerEvent: 'BILLING_CORRECTION',
            amount: 4500,
            lineAdjustments: [{ voteHeadId: 'vh-transport', name: 'Bus Route Adjustment', creditAmount: 4500 }],
            reason: 'Zone B to Zone A transport fee adjustment carried forward.',
            idempotencyKey: `cn:exp:${secondTermEnr.id}:correction`,
            approvedBy: bursarId,
            createdAt: daysAgoIso(7),
          });
          db.insertStudentCreditBalance({
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            studentId: secondTermEnr.studentId,
            sourceCreditNoteId: cnId,
            availableBalance: 4500,
            disposition: 'CARRY_FORWARD',
            notes: `Overpayment carry-forward from ${cnNum} for Term 3`,
            createdAt: daysAgoIso(7),
            updatedAt: daysAgoIso(7),
          });
        }
      }
    }

    // ------------------------------------------------------------------
    // 7. Student Assignments — Legacy UI (`studentAssignments` + submissions)
    // ------------------------------------------------------------------
    if (db.tables.studentAssignments.length === 0) {
      const legacyTemplates: Array<{
        title: string;
        instructions: string;
        type: StudentAssignmentType;
        status: StudentAssignmentStatus;
        dueOffsetDays: number;
        maxPoints: number;
        subjectIdx: number;
        classIdx: number;
      }> = [
        {
          title: 'Linear Equations & Word Problems Worksheet',
          instructions: 'Solve questions 1–15 showing full working steps in your exercise book or upload a clear scan.',
          type: 'HOMEWORK',
          status: 'PUBLISHED',
          dueOffsetDays: 3,
          maxPoints: 30,
          subjectIdx: 0,
          classIdx: 0,
        },
        {
          title: 'Persuasive Essay: Protecting Kenya’s Forests',
          instructions: 'Write a 450-word persuasive essay citing at least two real conservation initiatives.',
          type: 'CLASSWORK',
          status: 'PUBLISHED',
          dueOffsetDays: 6,
          maxPoints: 25,
          subjectIdx: 1,
          classIdx: 0,
        },
        {
          title: 'CBC Practical: Solar Water Filter Prototype',
          instructions: 'Document materials, build steps, and clean-water test observations as a group portfolio.',
          type: 'PROJECT',
          status: 'PUBLISHED',
          dueOffsetDays: -2,
          maxPoints: 50,
          subjectIdx: 3,
          classIdx: 1,
        },
        {
          title: 'Insha ya Maoni: Teknolojia Shuleni',
          instructions: 'Andika insha yenye urefu wa maneno 300–350 ukizingatia sarufi na mpangilio mzuri wa aya.',
          type: 'QUIZ',
          status: 'CLOSED',
          dueOffsetDays: -8,
          maxPoints: 20,
          subjectIdx: 2,
          classIdx: 1,
        },
        {
          title: 'Acid-Base Indicator Lab Report',
          instructions: 'Record pH color observations using hibiscus extract and compare with universal indicator.',
          type: 'LAB',
          status: 'PUBLISHED',
          dueOffsetDays: 2,
          maxPoints: 40,
          subjectIdx: 3,
          classIdx: 2,
        },
        {
          title: 'Term 2 Revision Pack: Algebra & Geometry',
          instructions: 'Structured exam preparation booklet covering angles, volume, and simultaneous equations.',
          type: 'EXAM_PREP',
          status: 'DRAFT',
          dueOffsetDays: 14,
          maxPoints: 60,
          subjectIdx: 0,
          classIdx: 2,
        },
        {
          title: 'Spreadsheet Budget Modelling Task',
          instructions: 'Build a monthly household budget using SUM, AVERAGE, and IF formulas.',
          type: 'PROJECT',
          status: 'ARCHIVED',
          dueOffsetDays: -25,
          maxPoints: 35,
          subjectIdx: 4,
          classIdx: 0,
        },
      ];

      for (const school of schools) {
        const year = db.tables.academicYears.find(
          (y) => y.schoolId === school.id && y.isCurrent && y.deletedAt === null
        );
        const term = year
          ? db.tables.terms.find(
              (t) => t.schoolId === school.id && t.academicYearId === year.id && t.isCurrent && t.deletedAt === null
            )
          : null;
        const classes = db.tables.classes.filter(
          (c) => c.schoolId === school.id && c.deletedAt === null && c.status === 'ACTIVE'
        );
        const subjects = db.tables.subjects.filter(
          (s) => s.schoolId === school.id && s.deletedAt === null && s.status === 'ACTIVE'
        );
        const staff = staffBySchool.get(school.id) ?? [];
        const ru = roleUsersBySchool[school.id];
        if (!year || classes.length === 0 || subjects.length === 0) continue;

        const teacherStaff = staff.find((s) => s.department === 'Mathematics') ?? staff[0] ?? null;
        const teacherUserId = teacherStaff?.userId ?? ru?.academicHead?.id ?? platformAdmin?.id ?? generateUuid();
        const teacherName = teacherStaff?.fullName ?? ru?.academicHead?.fullName ?? 'Class Teacher';

        legacyTemplates.forEach((tpl, idx) => {
          const cls = classes[tpl.classIdx % classes.length];
          const subj = subjects[tpl.subjectIdx % subjects.length];
          const ts = daysAgoIso(12 - Math.min(idx, 8));
          const row: StudentAssignmentRecord = {
            id: generateUuid(),
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: cls.campusId,
            academicYearId: year.id,
            termId: term?.id ?? null,
            gradeLevelId: cls.gradeLevelId,
            classId: cls.id,
            subjectId: subj.id,
            assignedByStaffId: teacherStaff?.id ?? null,
            assignedByUserId: teacherUserId,
            assignedByName: teacherName,
            title: tpl.title,
            instructions: tpl.instructions,
            type: tpl.type,
            status: tpl.status,
            dueDate: dateOffsetYmd(tpl.dueOffsetDays),
            dueTime: '17:00',
            maxPoints: tpl.maxPoints,
            weightPercentage: tpl.type === 'PROJECT' ? 15 : 5,
            allowLateSubmission: tpl.type !== 'QUIZ',
            attachmentNotes: tpl.type === 'LAB' ? 'Include labelled diagram sketch.' : null,
            publishedAt: tpl.status !== 'DRAFT' ? daysAgoIso(10) : null,
            closedAt: tpl.status === 'CLOSED' || tpl.status === 'ARCHIVED' ? daysAgoIso(4) : null,
            createdAt: ts,
            updatedAt: ts,
            deletedAt: null,
          };
          db.insertStudentAssignment(row);
          insertedCount += 1;

          // Seed submissions for active students enrolled in this class
          if (tpl.status === 'DRAFT') return;
          const enrolledStudentIds = db.tables.studentEnrollments
            .filter(
              (e) =>
                e.schoolId === school.id &&
                e.classId === cls.id &&
                e.status === 'ENROLLED'
            )
            .map((e) => e.studentId);
          const targetStudents =
            enrolledStudentIds.length > 0
              ? enrolledStudentIds
              : db.tables.students
                  .filter((s) => s.schoolId === school.id && s.status === 'ACTIVE' && s.deletedAt === null)
                  .slice(0, 4)
                  .map((s) => s.id);

          const statuses: AssignmentSubmissionStatus[] = ['GRADED', 'SUBMITTED', 'LATE', 'NOT_STARTED', 'MISSING', 'EXCUSED'];
          targetStudents.forEach((studentId, sIdx) => {
            const st =
              tpl.status === 'CLOSED' || tpl.status === 'ARCHIVED'
                ? sIdx % 5 === 4
                  ? 'MISSING'
                  : 'GRADED'
                : statuses[(idx + sIdx) % statuses.length];
            const isGraded = st === 'GRADED';
            const isSubmitted = isGraded || st === 'SUBMITTED' || st === 'LATE';
            const score = isGraded ? Math.round(tpl.maxPoints * (0.68 + ((sIdx * 9) % 28) / 100)) : null;

            db.upsertStudentAssignmentSubmission({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              campusId: cls.campusId,
              assignmentId: row.id,
              studentId,
              status: st,
              submissionText: isSubmitted
                ? 'Completed exercise and attached clear photo of worked notebook pages.'
                : null,
              submittedAt: isSubmitted ? daysAgoIso(Math.max(1, 3 - (sIdx % 2))) : null,
              score,
              feedback: isGraded
                ? 'Well-structured reasoning. Check unit conversions on the final step.'
                : st === 'EXCUSED'
                  ? 'Excused due to verified medical leave.'
                  : null,
              gradedByUserId: isGraded ? teacherUserId : null,
              gradedByName: isGraded ? teacherName : null,
              gradedAt: isGraded ? daysAgoIso(1) : null,
              createdAt: ts,
              updatedAt: ts,
            });
            insertedCount += 1;
          });
        });
      }
    }

    // ------------------------------------------------------------------
    // 8. Assignment Module Phases 1–4 (`assignments`, settings, attachments, logs)
    // ------------------------------------------------------------------
    for (const school of schools) {
      const ru = roleUsersBySchool[school.id];
      const hasSettings = db.tables.assignmentSettings.some(
        (s) => s.schoolId === school.id && s.organizationId === school.organizationId
      );
      if (!hasSettings) {
        db.upsertAssignmentSettings({
          schoolId: school.id,
          organizationId: school.organizationId,
          maxDailyAssignmentsPerClass: 3,
          maxUploadSizeMb: 10,
          defaultAllowLate: true,
          reminderHoursBeforeDue: 24,
          notifyParentsOnPublish: true,
          notifyParentsOnOverdue: true,
          quietHoursStart: '21:00',
          quietHoursEnd: '06:30',
          updatedBy: ru?.academicHead?.id ?? platformAdmin?.id ?? null,
          updatedAt: daysAgoIso(30),
        });
        insertedCount += 1;
      }
    }

    if (db.tables.assignments.length === 0) {
      const phaseTemplates: Array<{
        title: string;
        instructions: string;
        category: AssignmentCategory;
        submissionMode: SubmissionMode;
        evaluationMode: EvaluationMode;
        maxScore: number | null;
        rubric: RubricLevel[] | null;
        status: 'draft' | 'published' | 'closed';
        dueOffsetDays: number;
        isCbcPortfolio?: boolean;
        allowLate: boolean;
        subjectIdx: number;
        classIdx: number;
        hasCoverTeacher?: boolean;
      }> = [
        {
          title: 'Fractions & Decimals Practice Set',
          instructions: 'Complete exercises 4A–4C and upload clear photos of your working steps.',
          category: 'homework',
          submissionMode: 'digital',
          evaluationMode: 'scored',
          maxScore: 20,
          rubric: null,
          status: 'published',
          dueOffsetDays: 3,
          allowLate: true,
          subjectIdx: 0,
          classIdx: 0,
        },
        {
          title: 'CBC Kitchen Garden Portfolio Log',
          instructions: 'Record watering schedule, soil pH observations, and weekly growth photos.',
          category: 'cbc_activity',
          submissionMode: 'digital',
          evaluationMode: 'rubric',
          maxScore: null,
          rubric: DEFAULT_CBC_RUBRIC,
          status: 'published',
          dueOffsetDays: 5,
          isCbcPortfolio: true,
          allowLate: true,
          subjectIdx: 3,
          classIdx: 0,
        },
        {
          title: 'Physical Exercise Book Check: Grammar Drills',
          instructions: 'Hand in your red English exercise book at the start of Tuesday lesson 2.',
          category: 'classwork',
          submissionMode: 'physical',
          evaluationMode: 'feedback_only',
          maxScore: null,
          rubric: null,
          status: 'published',
          dueOffsetDays: -1,
          allowLate: false,
          subjectIdx: 1,
          classIdx: 0,
          hasCoverTeacher: true,
        },
        {
          title: 'Evening Reading: Fasihi Chapter 3',
          instructions: 'Read pages 42–58 with a guardian and tap Mark Completed when finished.',
          category: 'homework',
          submissionMode: 'no_submission',
          evaluationMode: 'none',
          maxScore: null,
          rubric: null,
          status: 'published',
          dueOffsetDays: 1,
          allowLate: true,
          subjectIdx: 2,
          classIdx: 1,
        },
        {
          title: 'Mid-Term Holiday Community Service Project',
          instructions: 'Document 4 hours of approved community service with photos and reflection sheet.',
          category: 'holiday_work',
          submissionMode: 'digital',
          evaluationMode: 'rubric',
          maxScore: null,
          rubric: DEFAULT_CBC_RUBRIC,
          status: 'published',
          dueOffsetDays: 10,
          isCbcPortfolio: true,
          allowLate: true,
          subjectIdx: 5,
          classIdx: 1,
        },
        {
          title: 'Digital Safety Poster Design',
          instructions: 'Create a 1-page PDF poster explaining safe password and privacy habits.',
          category: 'project',
          submissionMode: 'digital',
          evaluationMode: 'scored',
          maxScore: 30,
          rubric: null,
          status: 'closed',
          dueOffsetDays: -6,
          allowLate: false,
          subjectIdx: 4,
          classIdx: 2,
        },
        {
          title: 'Upcoming Term 2 Revision Draft',
          instructions: 'Draft revision checklist for Grade 9 Integrated Science practicals.',
          category: 'homework',
          submissionMode: 'digital',
          evaluationMode: 'feedback_only',
          maxScore: null,
          rubric: null,
          status: 'draft',
          dueOffsetDays: 18,
          allowLate: true,
          subjectIdx: 3,
          classIdx: 2,
        },
      ];

      for (const school of schools) {
        const year = db.tables.academicYears.find(
          (y) => y.schoolId === school.id && y.isCurrent && y.deletedAt === null
        );
        const term = year
          ? db.tables.terms.find(
              (t) => t.schoolId === school.id && t.academicYearId === year.id && t.isCurrent && t.deletedAt === null
            )
          : null;
        const classes = db.tables.classes.filter(
          (c) => c.schoolId === school.id && c.deletedAt === null && c.status === 'ACTIVE'
        );
        const subjects = db.tables.subjects.filter(
          (s) => s.schoolId === school.id && s.deletedAt === null && s.status === 'ACTIVE'
        );
        const ru = roleUsersBySchool[school.id];
        if (!term || classes.length === 0 || subjects.length === 0) continue;

        const creatorId = ru?.teacher2?.id ?? ru?.academicHead?.id ?? platformAdmin?.id ?? generateUuid();
        const coverId = ru?.teacher3?.id ?? ru?.academicHead?.id ?? null;
        const parentRecipient = ru?.parent1?.id ?? creatorId;

        phaseTemplates.forEach((tpl, idx) => {
          const cls = classes[tpl.classIdx % classes.length];
          const subj = subjects[tpl.subjectIdx % subjects.length];
          const assignmentId = generateUuid();
          const ts = daysAgoIso(10 - Math.min(idx, 6));
          const publishedAt = tpl.status !== 'draft' ? daysAgoIso(7) : null;

          db.insertAssignment({
            id: assignmentId,
            organizationId: school.organizationId,
            schoolId: school.id,
            campusId: cls.campusId,
            academicTermId: term.id,
            subjectId: subj.id,
            classSectionId: cls.id,
            createdByTeacherId: creatorId,
            coveredByTeacherId: tpl.hasCoverTeacher ? coverId : null,
            isCbcPortfolio: Boolean(tpl.isCbcPortfolio),
            title: tpl.title,
            instructions: tpl.instructions,
            category: tpl.category,
            submissionMode: tpl.submissionMode,
            evaluationMode: tpl.evaluationMode,
            maxScore: tpl.maxScore,
            rubricJson: tpl.rubric,
            dueAt: daysFromNowIso(tpl.dueOffsetDays),
            allowLate: tpl.allowLate,
            status: tpl.status,
            publishedAt,
            createdAt: ts,
            updatedAt: ts,
          });
          insertedCount += 1;

          // Attachment metadata for digital assignments
          if (tpl.submissionMode === 'digital' && tpl.status !== 'draft') {
            db.insertAssignmentAttachment({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              assignmentId,
              fileKey: `schools/${school.id}/assignments/${assignmentId}/prompt-guide.pdf`,
              fileName: `${tpl.category}_instructions.pdf`,
              mimeType: 'application/pdf',
              sizeBytes: 245_760 + idx * 14_000,
              uploadedBy: creatorId,
              createdAt: ts,
            });
            insertedCount += 1;
          }

          // Audit trail entries
          if (tpl.status !== 'draft') {
            db.insertAssignmentAuditLog({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              campusId: cls.campusId,
              assignmentId,
              submissionId: null,
              actorUserId: creatorId,
              actorRole: 'teacher',
              action: 'published',
              changesJson: { status: { old: 'draft', new: 'published' } },
              reason: 'Published to enrolled class roster',
              createdAt: publishedAt ?? ts,
            });
            if (tpl.hasCoverTeacher && coverId) {
              db.insertAssignmentAuditLog({
                id: generateUuid(),
                organizationId: school.organizationId,
                schoolId: school.id,
                campusId: cls.campusId,
                assignmentId,
                submissionId: null,
                actorUserId: ru?.academicHead?.id ?? creatorId,
                actorRole: 'school_admin',
                action: 'reassigned',
                changesJson: { coveredByTeacherId: { old: null, new: coverId } },
                reason: 'Temporary teacher coverage while primary teacher is on duty',
                createdAt: daysAgoIso(3),
              });
            }
            if (tpl.status === 'closed') {
              db.insertAssignmentAuditLog({
                id: generateUuid(),
                organizationId: school.organizationId,
                schoolId: school.id,
                campusId: cls.campusId,
                assignmentId,
                submissionId: null,
                actorUserId: creatorId,
                actorRole: 'teacher',
                action: 'closed',
                changesJson: { status: { old: 'published', new: 'closed' } },
                reason: 'Grading completed and window closed',
                createdAt: daysAgoIso(1),
              });
            }

            // Notification logs
            db.insertAssignmentNotificationLogIfMissing({
              id: generateUuid(),
              organizationId: school.organizationId,
              schoolId: school.id,
              assignmentId,
              recipientUserId: parentRecipient,
              notificationType: 'published',
              channel: 'in_app',
              sentAt: publishedAt ?? ts,
            });
            if (tpl.dueOffsetDays <= 1 && tpl.dueOffsetDays >= -2) {
              db.insertAssignmentNotificationLogIfMissing({
                id: generateUuid(),
                organizationId: school.organizationId,
                schoolId: school.id,
                assignmentId,
                recipientUserId: parentRecipient,
                notificationType: tpl.dueOffsetDays < 0 ? 'overdue' : 'due_reminder',
                channel: 'in_app',
                sentAt: daysAgoIso(0),
              });
            }
          }

          // Submissions across all statuses
          if (tpl.status === 'draft') return;
          const enrolledStudentIds = db.tables.studentEnrollments
            .filter((e) => e.schoolId === school.id && e.classId === cls.id && e.status === 'ENROLLED')
            .map((e) => e.studentId);
          const rosterIds =
            enrolledStudentIds.length > 0
              ? enrolledStudentIds
              : db.tables.students
                  .filter((s) => s.schoolId === school.id && s.status === 'ACTIVE' && s.deletedAt === null)
                  .slice(0, 4)
                  .map((s) => s.id);

          const subStatuses: SubmissionStatus[] = ['reviewed', 'submitted', 'completed', 'returned', 'pending'];
          rosterIds.forEach((studentId, sIdx) => {
            const st: SubmissionStatus =
              tpl.submissionMode === 'no_submission'
                ? sIdx % 2 === 0
                  ? 'completed'
                  : 'pending'
                : tpl.status === 'closed'
                  ? 'reviewed'
                  : subStatuses[(idx + sIdx) % subStatuses.length];
            const submissionId = generateUuid();
            const isSubmitted = st !== 'pending';
            const isReviewed = st === 'reviewed';
            const isLate = isSubmitted && sIdx % 4 === 2;
            const lateWaived = isLate && sIdx === 2;

            db.insertAssignmentSubmissionIfMissing({
              id: submissionId,
              organizationId: school.organizationId,
              schoolId: school.id,
              assignmentId,
              studentId,
              status: st,
              textResponse: isSubmitted
                ? tpl.submissionMode === 'no_submission'
                  ? 'Read assigned chapter with guardian.'
                  : 'Uploaded completed pages and summarised key findings.'
                : null,
              submittedAt: isSubmitted ? daysAgoIso(Math.max(1, 2 - (sIdx % 2))) : null,
              isLate,
              lateWaived,
              teacherFeedback: isReviewed
                ? 'Strong effort and clear presentation. Keep up the great consistency!'
                : st === 'returned'
                  ? 'Please redo question 3 showing full working steps and resubmit.'
                  : null,
              score:
                isReviewed && tpl.evaluationMode === 'scored' && tpl.maxScore
                  ? Math.round(tpl.maxScore * (0.72 + ((sIdx * 7) % 24) / 100))
                  : null,
              rubricRating:
                isReviewed && tpl.evaluationMode === 'rubric'
                  ? (['EE', 'ME', 'AE', 'ME'][sIdx % 4])
                  : null,
              reviewedByTeacherId: isReviewed || st === 'returned' ? creatorId : null,
              reviewedAt: isReviewed || st === 'returned' ? daysAgoIso(1) : null,
              createdAt: ts,
              updatedAt: ts,
            });
            insertedCount += 1;

            if (tpl.submissionMode === 'digital' && isSubmitted && sIdx < 2) {
              db.insertSubmissionAttachment({
                id: generateUuid(),
                organizationId: school.organizationId,
                schoolId: school.id,
                submissionId,
                fileKey: `schools/${school.id}/submissions/${submissionId}/exercise-book-page-1.jpg`,
                fileName: `work_page_${sIdx + 1}.jpg`,
                mimeType: 'image/jpeg',
                sizeBytes: 512_400 + sIdx * 95_000,
                uploadedBy: studentId,
                createdAt: daysAgoIso(1),
              });
              insertedCount += 1;
            }
            if (lateWaived) {
              db.insertAssignmentAuditLog({
                id: generateUuid(),
                organizationId: school.organizationId,
                schoolId: school.id,
                campusId: cls.campusId,
                assignmentId,
                submissionId,
                actorUserId: creatorId,
                actorRole: 'teacher',
                action: 'late_waived',
                changesJson: { lateWaived: { old: false, new: true } },
                reason: 'Student had excused clinic visit on due date',
                createdAt: daysAgoIso(1),
              });
            }
          });
        });
      }
    }

    // ------------------------------------------------------------------
    // 9. Scoped Settings Defaults & Rich Audit Trail
    // ------------------------------------------------------------------
    const settings = db.getSettingsStore();
    if (!settings.platform) {
      settings.platform = {
        platformName: 'Darasa360°',
        supportEmail: 'support@darasa360.local',
        userPrefix: 'USR-',
        allowSelfRegistration: true,
        requireEmailVerification: false,
        requireSchoolEmailVerification: false,
        requireSchoolPhoneVerification: false,
        defaultMaxSchoolsPerOrganization: 15,
        defaultMaxCampusesPerSchool: 10,
        exportTimezone: 'Africa/Nairobi',
        maintenanceMode: false,
        maintenanceMessage: '',
        updatedAt: daysAgoIso(30),
      };
      insertedCount += 1;
    }

    for (const org of orgById.values()) {
      if (!settings.organizations[org.id]) {
        settings.organizations[org.id] = {
          timezone: 'Africa/Nairobi',
          currency: 'KES',
          calendarSystem: 'CBC_3_TERM',
          requireAdminTwoFactor: false,
          sessionTimeoutMinutes: 120,
          defaultExportFormat: 'xlsx',
          includeExportMetadata: true,
          updatedAt: daysAgoIso(25),
        };
        insertedCount += 1;
      }
    }

    for (const school of schools) {
      if (!settings.schools[school.id]) {
        settings.schools[school.id] = {
          admissionPrefix: `${school.code}-2026-`,
          staffPrefix: `${school.code}-STF-`,
          passingScorePercent: 50,
          gradingScale: 'CBC_RUBRICS',
          attendanceCutoffTime: '08:15',
          notifyGuardiansOnAbsence: true,
          notifyGuardiansOnFees: true,
          updatedAt: daysAgoIso(20),
        };
        insertedCount += 1;
      }
      if (!settings.finance[school.id]) {
        settings.finance[school.id] = {
          currency: 'KES',
          receiptPrefix: `RCT-${school.code}-`,
          lateFeeGraceDays: 14,
          mpesaEnabled: true,
          bankTransferEnabled: true,
          cashEnabled: true,
          cardEnabled: false,
          autoSendReceipts: true,
          updatedAt: daysAgoIso(20),
        };
        insertedCount += 1;
      }
      if (!settings.compliance[school.id]) {
        settings.compliance[school.id] = {
          auditRetentionDays: 365,
          watermarkExports: true,
          requireChangeReason: true,
          alertOnSensitiveAction: true,
          updatedAt: daysAgoIso(20),
        };
        insertedCount += 1;
      }
    }

    for (const campus of db.tables.campuses.filter((c) => c.deletedAt === null)) {
      if (!settings.campuses[campus.id]) {
        settings.campuses[campus.id] = {
          openingTime: '07:00',
          closingTime: '17:30',
          defaultClassCapacity: 35,
          gateCheckInEnabled: true,
          lateGraceMinutes: 15,
          deskEmail: campus.email ?? `desk@${campus.code.toLowerCase()}.darasa360.local`,
          deskPhone: campus.phoneNumber ?? '+254 700 100 200',
          updatedAt: daysAgoIso(18),
        };
        insertedCount += 1;
      }
    }

    if (platformAdmin && !settings.userPreferences[platformAdmin.id]) {
      settings.userPreferences[platformAdmin.id] = {
        timezone: 'Africa/Nairobi',
        dateFormat: 'DD/MM/YYYY',
        tableDensity: 'comfortable',
        emailDigest: true,
        securityAlerts: true,
        assignmentAlerts: true,
        updatedAt: daysAgoIso(10),
      };
      insertedCount += 1;
    }

    // Rich audit trail entries across all modules
    for (const school of schools) {
      const ru = roleUsersBySchool[school.id];
      const auditEvents = [
        { key: `${school.code}-aud-1`, action: 'settings.finance.updated', entityType: 'settings', actor: ru?.bursar, daysAgo: 20, meta: { school: school.name, mpesaEnabled: true } },
        { key: `${school.code}-aud-2`, action: 'staff.roster.expanded', entityType: 'staff', actor: ru?.hr, daysAgo: 17, meta: { school: school.name, addedDepartments: ['Health Services', 'Admissions', 'HR'] } },
        { key: `${school.code}-aud-3`, action: 'admissions.interview.scheduled', entityType: 'applicant', actor: ru?.admissions, daysAgo: 14, meta: { school: school.name, cohort: 'Term 2 Intake' } },
        { key: `${school.code}-aud-4`, action: 'billing.credit_note.issued', entityType: 'credit_note', actor: ru?.bursar, daysAgo: 12, meta: { school: school.name, trigger: 'BURSARY_ADJUSTMENT' } },
        { key: `${school.code}-aud-5`, action: 'medical.record.logged', entityType: 'medical_history', actor: ru?.nurse, daysAgo: 9, meta: { school: school.name, category: 'INJURY' } },
        { key: `${school.code}-aud-6`, action: 'assignment.batch_published', entityType: 'assignment', actor: ru?.academicHead, daysAgo: 7, meta: { school: school.name, term: 'Term 2' } },
        { key: `${school.code}-aud-7`, action: 'billing.payment.verified', entityType: 'payment', actor: ru?.bursar, daysAgo: 4, meta: { school: school.name, method: 'MPESA' } },
        { key: `${school.code}-aud-8`, action: 'academics.timetable.assigned', entityType: 'teacher_assignment', actor: ru?.academicHead, daysAgo: 2, meta: { school: school.name, coverage: 'All active classes' } },
      ];
      for (const ev of auditEvents) {
        logAuditIfMissing({
          markerKey: ev.key,
          organizationId: school.organizationId,
          schoolId: school.id,
          actorUserId: ev.actor?.id ?? platformAdmin?.id ?? null,
          actorEmail: ev.actor?.email ?? platformAdmin?.email ?? 'system@darasa360.local',
          action: ev.action,
          entityType: ev.entityType,
          metadata: ev.meta,
          daysAgo: ev.daysAgo,
        });
      }
    }
  });

  return { insertedCount };
}
