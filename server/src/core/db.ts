import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { SYSTEM_PERMISSIONS, SYSTEM_ROLES } from '../modules/rbac/index.ts';
import type {
  PermissionRecord,
  RoleRecord,
} from '../modules/rbac/index.ts';
import type {
  AcademicYearRecord,
  CampusCurriculumRecord,
  ClassRecord,
  CourseEnrollmentRecord,
  GradeLevelRecord,
  GradingScaleBandRecord,
  PlacementRecord,
  SchoolCurriculumRecord,
  StudentAssignmentRecord,
  StudentAssignmentSubmissionRecord,
  StudentEnrollmentRecord,
  SubjectRecord,
  TermEnrollmentRecord,
  TermRecord,
} from '../modules/academics/index.ts';
import type {
  AssignmentAttachmentRecord,
  AssignmentAuditLogRecord,
  AssignmentNotificationLogRecord,
  AssignmentRecord,
  AssignmentSettingsRecord,
  AssignmentSubmissionRecord,
  OrphanedStorageKeyRecord,
  SubmissionAttachmentRecord,
} from '../modules/assignments/index.ts';
import type { AuditLogRecord } from '../modules/audit/index.ts';
import type {
  CampusRecord,
  SchoolRecord,
  OrganizationRecord,
} from '../modules/organizations/index.ts';
import type {
  CampusSettings,
  ComplianceSettings,
  FinanceSettings,
  PlatformSettings,
  SchoolSettings,
  OrganizationSettings,
  UserPreferences,
} from '../modules/settings/index.ts';
import type { GuardianRelationship, StudentRecord } from '../modules/students/index.ts';
import type { StaffProfileRecord, TeacherAssignmentRecord } from '../modules/staff/index.ts';
import type {
  ApplicantRecord,
  ApplicantWorkflowEvent,
} from '../modules/admissions/index.ts';
import type {
  CreditNoteRecord,
  FeeScheduleRecord,
  InvoicePaymentRecord,
  InvoiceRecord,
  InvoiceType,
  StudentCreditBalanceRecord,
} from '../modules/billing/index.ts';
import type {
  AnnouncementAcknowledgmentRecord,
  AnnouncementRecord,
  AuthorizedPickupRecord,
  ParentLeaveRequestRecord,
  ParentNotificationLogRecord,
  ParentProfileRecord,
  ParentStudentLinkRecord,
  ReportCardRecord,
  StudentAttendanceRecord,
} from '../modules/parent/index.ts';
import type {
  AttendanceAuditLogRecord,
  AttendanceRecordItem,
  AttendanceSessionRecord,
  AttendanceSettingsRecord,
  SchoolCalendarExceptionRecord,
} from '../modules/attendance/index.ts';
import type {
  MedicalHistoryEntry,
  MedicalLeaveRecord,
  RecordStatus,
  ScopeLevel,
  StatusAuditLogRecord,
} from '../common/types/domain.ts';
import { generateUuid, hashPassword } from './crypto.ts';
import {
  normalizeCodeKey,
  normalizeEmailKey,
  normalizeNameKey,
  normalizePhoneCanonical,
  normalizeRegCodeKey,
} from '../common/utils/uniqueness.ts';

export interface DbUserRow {
  id: string;
  userCode?: string | null;
  email: string;
  passwordHash: string;
  fullName: string;
  avatarUrl?: string | null;
  status: RecordStatus;
  roleKey?: string | null;
  isPlatformAdmin?: boolean;
  mustChangePassword?: boolean;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  emailVerificationTokenHash: string | null;
  emailVerificationExpiresAt: string | null;
  twoFactorEnabled: boolean;
  twoFactorMethod?: 'TOTP' | 'EMAIL_OTP' | null;
  twoFactorSecretEncrypted: string | null;
  twoFactorEmailOtpHash?: string | null;
  twoFactorEmailOtpExpiresAt?: string | null;
  twoFactorRecoveryCodesHash: string[];
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface DbSessionRow {
  id: string;
  userId: string;
  refreshTokenHash: string;
  userAgent: string | null;
  ip: string | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface DbRefreshTokenRow {
  id: string;
  sessionId: string;
  tokenHash: string;
  rotatedFrom: string | null;
  expiresAt: string;
  usedAt: string | null;
  createdAt: string;
}

export interface DbOrganizationMembershipRow {
  id: string;
  organizationId: string;
  userId: string;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface DbSchoolMembershipRow {
  id: string;
  organizationId: string;
  schoolId: string;
  userId: string;
  scope: 'SCHOOL' | 'CAMPUS';
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface DbCampusMembershipRow {
  id: string;
  schoolMembershipId: string;
  campusId: string;
  organizationId: string;
  schoolId: string;
  createdAt: string;
  deletedAt: string | null;
}

export interface DbRolePermissionRow {
  roleId: string;
  permissionId: string;
}

export interface DbMembershipRoleRow {
  id: string;
  schoolMembershipId: string;
  roleId: string;
  grantedBy: string | null;
  grantedAt: string;
}

export interface DarasaSchemaState {
  users: DbUserRow[];
  sessions: DbSessionRow[];
  refreshTokens: DbRefreshTokenRow[];
  organizations: OrganizationRecord[];
  schools: SchoolRecord[];
  campuses: CampusRecord[];
  roles: RoleRecord[];
  permissions: PermissionRecord[];
  rolePermissions: DbRolePermissionRow[];
  organizationMemberships: DbOrganizationMembershipRow[];
  schoolMemberships: DbSchoolMembershipRow[];
  campusMemberships: DbCampusMembershipRow[];
  membershipRoles: DbMembershipRoleRow[];
  auditLogs: AuditLogRecord[];
  students: StudentRecord[];
  guardians: DbGuardianRow[];
  studentGuardians: DbStudentGuardianRow[];
  organizationRolePermissionOverrides: DbOrganizationRolePermissionOverrideRow[];
  schoolCurricula: SchoolCurriculumRecord[];
  campusCurricula: CampusCurriculumRecord[];
  gradingScaleBands: GradingScaleBandRecord[];
  academicYears: AcademicYearRecord[];
  terms: TermRecord[];
  gradeLevels: GradeLevelRecord[];
  classes: ClassRecord[];
  subjects: SubjectRecord[];
  studentEnrollments: StudentEnrollmentRecord[];
  placements: PlacementRecord[];
  termEnrollments: TermEnrollmentRecord[];
  courseEnrollments: CourseEnrollmentRecord[];
  statusAuditLogs: StatusAuditLogRecord[];
  studentAssignments: StudentAssignmentRecord[];
  studentAssignmentSubmissions: StudentAssignmentSubmissionRecord[];
  staffProfiles: StaffProfileRecord[];
  teacherAssignments: TeacherAssignmentRecord[];
  medicalHistoryEntries: MedicalHistoryEntry[];
  medicalLeaveRecords: MedicalLeaveRecord[];
  applicants: ApplicantRecord[];
  applicantWorkflowEvents: ApplicantWorkflowEvent[];
  feeSchedules: FeeScheduleRecord[];
  invoices: InvoiceRecord[];
  creditNotes: CreditNoteRecord[];
  studentCreditBalances: StudentCreditBalanceRecord[];
  invoicePayments: InvoicePaymentRecord[];
  assignments: AssignmentRecord[];
  assignmentSubmissions: AssignmentSubmissionRecord[];
  assignmentAttachments: AssignmentAttachmentRecord[];
  submissionAttachments: SubmissionAttachmentRecord[];
  assignmentSettings: AssignmentSettingsRecord[];
  assignmentNotificationLogs: AssignmentNotificationLogRecord[];
  assignmentAuditLogs: AssignmentAuditLogRecord[];
  orphanedStorageKeys: OrphanedStorageKeyRecord[];
  parentProfiles: ParentProfileRecord[];
  parentStudentLinks: ParentStudentLinkRecord[];
  studentAttendance: StudentAttendanceRecord[];
  reportCards: ReportCardRecord[];
  parentLeaveRequests: ParentLeaveRequestRecord[];
  authorizedPickups: AuthorizedPickupRecord[];
  announcements: AnnouncementRecord[];
  announcementAcknowledgments: AnnouncementAcknowledgmentRecord[];
  parentNotificationLogs: ParentNotificationLogRecord[];
  attendanceSettings: AttendanceSettingsRecord[];
  schoolCalendarExceptions: SchoolCalendarExceptionRecord[];
  attendanceSessions: AttendanceSessionRecord[];
  attendanceRecords: AttendanceRecordItem[];
  attendanceAuditLogs: AttendanceAuditLogRecord[];
  finance?: unknown;
  ledger?: unknown;
  payroll?: unknown;
  exams?: unknown;
  signatures?: unknown;
  staffComplianceAlerts?: unknown;
  staffLeaveEntitlements?: unknown;
  staffLeaveRequests?: unknown;
  staffLeavePolicies?: unknown;
  schoolPublicHolidays?: unknown;
  staffLeaveBalances?: unknown;
  staffLeaveTransactions?: unknown;
  staffContracts?: unknown;
  staffExitCases?: unknown;
  settings?: DbSettingsStore;
}

export interface DbSettingsStore {
  platform?: PlatformSettings;
  userPreferences: Record<string, UserPreferences>;
  organizations: Record<string, OrganizationSettings>;
  schools: Record<string, SchoolSettings>;
  campuses: Record<string, CampusSettings>;
  finance: Record<string, FinanceSettings>;
  compliance: Record<string, ComplianceSettings>;
}

export interface DbOrganizationRolePermissionOverrideRow {
  organizationId: string;
  roleId: string;
  permissionKeys: string[];
  updatedAt: string;
}

export interface DbGuardianRow {
  id: string;
  organizationId: string;
  schoolId: string;
  userId?: string | null;
  staffId?: string | null;
  fullName: string;
  phone: string;
  email: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  nationalIdNumber?: string | null;
  occupation: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface DbStudentGuardianRow {
  id: string;
  organizationId: string;
  schoolId: string;
  studentId: string;
  guardianId: string;
  relationship: GuardianRelationship;
  isPrimary: boolean;
  isEmergencyContact: boolean;
  createdAt: string;
  deletedAt: string | null;
}

export interface RlsSessionContext {
  currentOrganizationId: string | null;
  currentUserId: string | null;
  systemBypass?: boolean;
}

export class DbConstraintError extends Error {
  public readonly constraint: string;
  constructor(constraint: string, message: string) {
    super(message);
    this.name = 'DbConstraintError';
    this.constraint = constraint;
  }
}

function createEmptyState(): DarasaSchemaState {
  return {
    users: [],
    sessions: [],
    refreshTokens: [],
    organizations: [],
    schools: [],
    campuses: [],
    roles: [],
    permissions: [],
    rolePermissions: [],
    organizationMemberships: [],
    schoolMemberships: [],
    campusMemberships: [],
    membershipRoles: [],
    auditLogs: [],
    students: [],
    guardians: [],
    studentGuardians: [],
    organizationRolePermissionOverrides: [],
    schoolCurricula: [],
    campusCurricula: [],
    gradingScaleBands: [],
    academicYears: [],
    terms: [],
    gradeLevels: [],
    classes: [],
    subjects: [],
    studentEnrollments: [],
    placements: [],
    termEnrollments: [],
    courseEnrollments: [],
    statusAuditLogs: [],
    studentAssignments: [],
    studentAssignmentSubmissions: [],
    staffProfiles: [],
    teacherAssignments: [],
    medicalHistoryEntries: [],
    medicalLeaveRecords: [],
    applicants: [],
    applicantWorkflowEvents: [],
    feeSchedules: [],
    invoices: [],
    creditNotes: [],
    studentCreditBalances: [],
    invoicePayments: [],
    assignments: [],
    assignmentSubmissions: [],
    assignmentAttachments: [],
    submissionAttachments: [],
    assignmentSettings: [],
    assignmentNotificationLogs: [],
    assignmentAuditLogs: [],
    orphanedStorageKeys: [],
    parentProfiles: [],
    parentStudentLinks: [],
    studentAttendance: [],
    reportCards: [],
    parentLeaveRequests: [],
    authorizedPickups: [],
    announcements: [],
    announcementAcknowledgments: [],
    parentNotificationLogs: [],
    attendanceSettings: [],
    schoolCalendarExceptions: [],
    attendanceSessions: [],
    attendanceRecords: [],
    attendanceAuditLogs: [],
    settings: {
      userPreferences: {},
      organizations: {},
      schools: {},
      campuses: {},
      finance: {},
      compliance: {},
    },
  };
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Transactional relational engine enforcing:
 *  - Composite foreign keys (organization_id, school_id, campus_id)
 *  - Partial unique index (one active default campus per school)
 *  - Unique constraints (email citext, organization slug, school code per organization, etc.)
 *  - Row-Level Security (RLS) keyed on app.current_organization_id / app.current_user_id
 *  - Append-only audit_logs immutability
 *  - Transactional rollback on error
 *  - Atomic file persistence (write temp -> rename) when non-ephemeral
 */
export class DarasaDatabase {
  private state: DarasaSchemaState;
  private readonly persistPath: string | null;
  private readonly rlsStorage = new AsyncLocalStorage<RlsSessionContext>();
  private txDepth = 0;

  constructor(options?: { persistPath?: string | null }) {
    this.persistPath = options?.persistPath ?? null;
    this.state = this.loadInitialState();
    this.seedSystemRbac();
    this.seedPlatformAdmin();
    this.backfillMissingUserCodes();
    this.flushIfNeeded();
  }

  private loadInitialState(): DarasaSchemaState {
    if (!this.persistPath) return createEmptyState();
    try {
      if (fs.existsSync(this.persistPath)) {
        const raw = fs.readFileSync(this.persistPath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<DarasaSchemaState>;
        const base = { ...createEmptyState(), ...parsed };
        base.auditLogs = (Array.isArray(base.auditLogs) ? base.auditLogs : []).map((row) => {
          const { correlationId, ...auditLog } = row as AuditLogRecord & {
            correlationId?: string;
          };
          return {
            ...auditLog,
            requestId: row.requestId ?? correlationId ?? 'unknown',
          };
        });
        base.users = (base.users ?? []).map((u) => ({
          ...u,
          userCode: typeof u.userCode === 'string' && u.userCode.trim() ? u.userCode.trim() : null,
          isPlatformAdmin: Boolean(u.isPlatformAdmin),
          emailVerified: u.emailVerified ?? true,
          emailVerifiedAt: u.emailVerifiedAt ?? null,
          emailVerificationTokenHash: u.emailVerificationTokenHash ?? null,
          emailVerificationExpiresAt: u.emailVerificationExpiresAt ?? null,
          twoFactorEnabled: Boolean(u.twoFactorEnabled),
          twoFactorMethod: u.twoFactorMethod ?? (u.twoFactorEnabled ? 'TOTP' : null),
          twoFactorSecretEncrypted: u.twoFactorSecretEncrypted ?? null,
          twoFactorEmailOtpHash: u.twoFactorEmailOtpHash ?? null,
          twoFactorEmailOtpExpiresAt: u.twoFactorEmailOtpExpiresAt ?? null,
          twoFactorRecoveryCodesHash: Array.isArray(u.twoFactorRecoveryCodesHash)
            ? u.twoFactorRecoveryCodesHash
            : [],
        }));
        base.students = Array.isArray(base.students) ? base.students : [];
        base.guardians = Array.isArray(base.guardians) ? base.guardians : [];
        base.studentGuardians = Array.isArray(base.studentGuardians) ? base.studentGuardians : [];
        base.organizationRolePermissionOverrides = Array.isArray(base.organizationRolePermissionOverrides)
          ? base.organizationRolePermissionOverrides
          : [];
        base.schoolCurricula = Array.isArray(base.schoolCurricula) ? base.schoolCurricula : [];
        base.campusCurricula = Array.isArray(base.campusCurricula) ? base.campusCurricula : [];
        base.gradingScaleBands = Array.isArray(base.gradingScaleBands) ? base.gradingScaleBands : [];
        base.academicYears = Array.isArray(base.academicYears) ? base.academicYears : [];
        base.terms = Array.isArray(base.terms) ? base.terms : [];
        const usedYearCodesBySchool = new Map<string, Set<string>>();
        const yearCodeById = new Map<string, string>();
        for (const y of base.academicYears) {
          const used = usedYearCodesBySchool.get(y.schoolId) ?? new Set<string>();
          let candidate = (typeof y.code === 'string' && y.code.trim())
            ? y.code.trim().toUpperCase()
            : `AY-${(y.startDate ?? '').slice(0, 4) || y.name.match(/\b(20\d{2}|19\d{2})\b/)?.[1] || 'YEAR'}`;
          if (used.has(candidate.toLowerCase())) {
            let suffix = 2;
            while (used.has(`${candidate}-${suffix}`.toLowerCase())) suffix += 1;
            candidate = `${candidate}-${suffix}`;
          }
          y.code = candidate;
          used.add(candidate.toLowerCase());
          usedYearCodesBySchool.set(y.schoolId, used);
          yearCodeById.set(y.id, candidate);
        }
        const usedTermCodesBySchool = new Map<string, Set<string>>();
        for (const t of base.terms) {
          const used = usedTermCodesBySchool.get(t.schoolId) ?? new Set<string>();
          const parentCode = yearCodeById.get(t.academicYearId) ?? 'AY';
          let candidate = (typeof t.code === 'string' && t.code.trim())
            ? t.code.trim().toUpperCase()
            : `${parentCode}-T${t.sequenceOrder}`;
          if (used.has(candidate.toLowerCase())) {
            let suffix = 2;
            while (used.has(`${candidate}-${suffix}`.toLowerCase())) suffix += 1;
            candidate = `${candidate}-${suffix}`;
          }
          t.code = candidate;
          used.add(candidate.toLowerCase());
          usedTermCodesBySchool.set(t.schoolId, used);
        }
        base.gradeLevels = Array.isArray(base.gradeLevels) ? base.gradeLevels : [];
        base.classes = Array.isArray(base.classes) ? base.classes : [];
        base.subjects = Array.isArray(base.subjects) ? base.subjects : [];
        base.studentEnrollments = Array.isArray(base.studentEnrollments) ? base.studentEnrollments : [];
        base.placements = Array.isArray(base.placements) ? base.placements : [];
        base.termEnrollments = Array.isArray(base.termEnrollments) ? base.termEnrollments : [];
        base.courseEnrollments = Array.isArray(base.courseEnrollments) ? base.courseEnrollments : [];
        base.statusAuditLogs = Array.isArray(base.statusAuditLogs) ? base.statusAuditLogs : [];
        base.studentAssignments = Array.isArray(base.studentAssignments) ? base.studentAssignments : [];
        base.studentAssignmentSubmissions = Array.isArray(base.studentAssignmentSubmissions)
          ? base.studentAssignmentSubmissions
          : [];
        base.staffProfiles = Array.isArray(base.staffProfiles) ? base.staffProfiles : [];
        base.teacherAssignments = Array.isArray(base.teacherAssignments) ? base.teacherAssignments : [];
        base.medicalHistoryEntries = Array.isArray(base.medicalHistoryEntries)
          ? base.medicalHistoryEntries
          : [];
        base.medicalLeaveRecords = Array.isArray(base.medicalLeaveRecords)
          ? base.medicalLeaveRecords
          : [];
        base.applicants = Array.isArray(base.applicants) ? base.applicants : [];
        base.applicantWorkflowEvents = Array.isArray(base.applicantWorkflowEvents)
          ? base.applicantWorkflowEvents
          : [];
        base.feeSchedules = Array.isArray(base.feeSchedules) ? base.feeSchedules : [];
        base.invoices = Array.isArray(base.invoices) ? base.invoices : [];
        base.creditNotes = Array.isArray(base.creditNotes) ? base.creditNotes : [];
        base.studentCreditBalances = Array.isArray(base.studentCreditBalances)
          ? base.studentCreditBalances
          : [];
        base.invoicePayments = Array.isArray(base.invoicePayments) ? base.invoicePayments : [];
        base.assignments = Array.isArray(base.assignments) ? base.assignments : [];
        base.assignmentSubmissions = Array.isArray(base.assignmentSubmissions)
          ? base.assignmentSubmissions
          : [];
        base.assignmentAttachments = Array.isArray(base.assignmentAttachments)
          ? base.assignmentAttachments
          : [];
        base.submissionAttachments = Array.isArray(base.submissionAttachments)
          ? base.submissionAttachments
          : [];
        base.assignmentSettings = Array.isArray(base.assignmentSettings)
          ? base.assignmentSettings
          : [];
        base.assignmentNotificationLogs = Array.isArray(base.assignmentNotificationLogs)
          ? base.assignmentNotificationLogs
          : [];
        base.assignmentAuditLogs = Array.isArray(base.assignmentAuditLogs)
          ? base.assignmentAuditLogs
          : [];
        base.orphanedStorageKeys = Array.isArray(base.orphanedStorageKeys)
          ? base.orphanedStorageKeys
          : [];
        base.parentProfiles = Array.isArray(base.parentProfiles) ? base.parentProfiles : [];
        base.parentStudentLinks = Array.isArray(base.parentStudentLinks)
          ? base.parentStudentLinks
          : [];
        base.studentAttendance = Array.isArray(base.studentAttendance)
          ? base.studentAttendance
          : [];
        base.reportCards = Array.isArray(base.reportCards) ? base.reportCards : [];
        base.parentLeaveRequests = Array.isArray(base.parentLeaveRequests)
          ? base.parentLeaveRequests
          : [];
        base.authorizedPickups = Array.isArray(base.authorizedPickups)
          ? base.authorizedPickups
          : [];
        base.announcements = Array.isArray(base.announcements) ? base.announcements : [];
        base.announcementAcknowledgments = Array.isArray(base.announcementAcknowledgments)
          ? base.announcementAcknowledgments
          : [];
        base.parentNotificationLogs = Array.isArray(base.parentNotificationLogs)
          ? base.parentNotificationLogs
          : [];
        base.attendanceSettings = Array.isArray(base.attendanceSettings)
          ? base.attendanceSettings
          : [];
        base.schoolCalendarExceptions = Array.isArray(base.schoolCalendarExceptions)
          ? base.schoolCalendarExceptions
          : [];
        base.attendanceSessions = Array.isArray(base.attendanceSessions)
          ? base.attendanceSessions
          : [];
        base.attendanceRecords = Array.isArray(base.attendanceRecords)
          ? base.attendanceRecords
          : [];
        base.attendanceAuditLogs = Array.isArray(base.attendanceAuditLogs)
          ? base.attendanceAuditLogs
          : [];
        const existingSettings = base.settings;
        base.settings = {
          platform: existingSettings?.platform,
          userPreferences: existingSettings?.userPreferences ?? {},
          organizations: existingSettings?.organizations ?? {},
          schools: existingSettings?.schools ?? {},
          campuses: existingSettings?.campuses ?? {},
          finance: existingSettings?.finance ?? {},
          compliance: existingSettings?.compliance ?? {},
        };
        return base;
      }
    } catch {
      // Fallback to fresh schema state if file is unreadable
    }
    return createEmptyState();
  }

  private flushIfNeeded(): void {
    if (!this.persistPath || this.txDepth > 0) return;
    const dir = path.dirname(this.persistPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${this.persistPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.persistPath);
  }

  private seedSystemRbac(): void {
    const now = new Date().toISOString();
    const permByKey = new Map(this.state.permissions.map((p) => [p.key, p]));

    for (const def of SYSTEM_PERMISSIONS) {
      const existing = permByKey.get(def.key);
      if (!existing) {
        const row: PermissionRecord = {
          id: generateUuid(),
          key: def.key,
          resource: def.resource,
          action: def.action,
          description: def.description,
        };
        this.state.permissions.push(row);
        permByKey.set(row.key, row);
      } else if (existing.description !== def.description) {
        existing.description = def.description;
      }
    }

    const roleByKey = new Map(this.state.roles.map((r) => [r.key, r]));
    for (const def of SYSTEM_ROLES) {
      let role = roleByKey.get(def.key);
      if (!role) {
        role = {
          id: generateUuid(),
          key: def.key,
          name: def.name,
          scopeDefault: def.scopeDefault as ScopeLevel,
          isSystem: true,
          createdAt: now,
        };
        this.state.roles.push(role);
        roleByKey.set(role.key, role);
      } else if (role.isSystem && role.name !== def.name) {
        role.name = def.name;
      }
      const targetPermIds = new Set<string>();
      for (const permKey of def.permissionKeys) {
        const perm = permByKey.get(permKey);
        if (!perm) continue;
        targetPermIds.add(perm.id);
        const exists = this.state.rolePermissions.some(
          (rp) => rp.roleId === role!.id && rp.permissionId === perm.id
        );
        if (!exists) {
          this.state.rolePermissions.push({ roleId: role.id, permissionId: perm.id });
        }
      }
      if (role.isSystem) {
        this.state.rolePermissions = this.state.rolePermissions.filter(
          (rp) => rp.roleId !== role!.id || targetPermIds.has(rp.permissionId)
        );
      }
    }
  }

  private seedPlatformAdmin(): void {
    const isProduction = process.env.NODE_ENV === 'production';
    const adminEmail = (process.env.PLATFORM_ADMIN_EMAIL || (isProduction ? '' : 'admin')).trim().toLowerCase();
    const adminPassword = process.env.PLATFORM_ADMIN_PASSWORD || (isProduction ? '' : 'admin123');
    if (isProduction && (!adminEmail || adminPassword.length < 16)) {
      throw new Error('Production platform administrator credentials are required.');
    }
    const existing = this.state.users.find(
      (u) => u.email.toLowerCase() === adminEmail && u.deletedAt === null
    );
    const now = new Date().toISOString();
    if (existing) {
      existing.isPlatformAdmin = true;
      existing.roleKey = 'platform_admin';
      existing.emailVerified = true;
      existing.emailVerifiedAt = existing.emailVerifiedAt ?? now;
      return;
    }
    this.state.users.push({
      id: generateUuid(),
      email: adminEmail,
      passwordHash: hashPassword(adminPassword),
      fullName: 'Platform Administrator',
      status: 'ACTIVE',
      roleKey: 'platform_admin',
      isPlatformAdmin: true,
      emailVerified: true,
      emailVerifiedAt: now,
      emailVerificationTokenHash: null,
      emailVerificationExpiresAt: null,
      twoFactorEnabled: false,
      twoFactorMethod: null,
      twoFactorSecretEncrypted: null,
      twoFactorEmailOtpHash: null,
      twoFactorEmailOtpExpiresAt: null,
      twoFactorRecoveryCodesHash: [],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
  }

  public withRls<T>(ctx: RlsSessionContext, fn: () => T): T {
    return this.rlsStorage.run(ctx, fn);
  }

  public getRlsContext(): RlsSessionContext {
    return (
      this.rlsStorage.getStore() ?? {
        currentOrganizationId: null,
        currentUserId: null,
        systemBypass: false,
      }
    );
  }

  public transaction<T>(fn: () => T): T {
    const snapshot = deepClone(this.state);
    this.txDepth += 1;
    try {
      const result = fn();
      this.txDepth -= 1;
      this.flushIfNeeded();
      return result;
    } catch (err) {
      this.txDepth -= 1;
      this.state = snapshot;
      throw err;
    }
  }

  // Raw internal table accessor — only used by module repositories/services.
  // Enforces composite FKs on every write helper below.
  public get tables(): Readonly<DarasaSchemaState> {
    return this.state;
  }

  public getSettingsStore(): DbSettingsStore {
    if (!this.state.settings) {
      this.state.settings = {
        userPreferences: {},
        organizations: {},
        schools: {},
        campuses: {},
        finance: {},
        compliance: {},
      };
    }
    return this.state.settings;
  }

  public flushFinanceState(): void {
    this.flushIfNeeded();
  }

  public flushLedgerState(): void {
    this.flushIfNeeded();
  }

  public flushPayrollState(): void {
    this.flushIfNeeded();
  }

  public flushStaffState(): void {
    this.flushIfNeeded();
  }

  public flushTransportState(): void {
    this.flushIfNeeded();
  }

  public flushVisitorsState(): void {
    this.flushIfNeeded();
  }

  public flushLibraryState(): void {
    this.flushIfNeeded();
  }

  public flushInventoryState(): void {
    this.flushIfNeeded();
  }

  public flushProcurementState(): void {
    this.flushIfNeeded();
  }

  public flushPromissoryState(): void {
    this.flushIfNeeded();
  }

  public flushClearanceState(): void {
    this.flushIfNeeded();
  }

  public flushCbaState(): void {
    this.flushIfNeeded();
  }

  // ---- RLS-filtered reads matching PostgreSQL policies ----
  public selectSchools(): SchoolRecord[] {
    const rls = this.getRlsContext();
    return this.state.schools.filter((s) => {
      if (s.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentOrganizationId) return false;
      return s.organizationId === rls.currentOrganizationId;
    });
  }

  public selectCampuses(): CampusRecord[] {
    const rls = this.getRlsContext();
    return this.state.campuses.filter((c) => {
      if (c.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentOrganizationId) return false;
      return c.organizationId === rls.currentOrganizationId;
    });
  }

  public selectOrganizationMemberships(): DbOrganizationMembershipRow[] {
    const rls = this.getRlsContext();
    return this.state.organizationMemberships.filter((m) => {
      if (m.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentOrganizationId && !rls.currentUserId) return false;
      return (
        (rls.currentOrganizationId !== null && m.organizationId === rls.currentOrganizationId) ||
        (rls.currentUserId !== null && m.userId === rls.currentUserId)
      );
    });
  }

  public selectSchoolMemberships(): DbSchoolMembershipRow[] {
    const rls = this.getRlsContext();
    return this.state.schoolMemberships.filter((m) => {
      if (m.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentOrganizationId && !rls.currentUserId) return false;
      return (
        (rls.currentOrganizationId !== null && m.organizationId === rls.currentOrganizationId) ||
        (rls.currentUserId !== null && m.userId === rls.currentUserId)
      );
    });
  }

  public selectCampusMemberships(): DbCampusMembershipRow[] {
    const rls = this.getRlsContext();
    return this.state.campusMemberships.filter((m) => {
      if (m.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentOrganizationId) return false;
      return m.organizationId === rls.currentOrganizationId;
    });
  }

  public selectAuditLogs(): AuditLogRecord[] {
    const rls = this.getRlsContext();
    return this.state.auditLogs.filter((a) => {
      if (rls.systemBypass) return true;
      if (!rls.currentOrganizationId) return false;
      return a.organizationId !== null && a.organizationId === rls.currentOrganizationId;
    });
  }

  public selectStudents(includeArchived = false): StudentRecord[] {
    const rls = this.getRlsContext();
    return this.state.students.filter((s) => {
      if (!includeArchived && s.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentOrganizationId) return false;
      return s.organizationId === rls.currentOrganizationId;
    });
  }

  public selectGuardians(): DbGuardianRow[] {
    const rls = this.getRlsContext();
    return this.state.guardians.filter((g) => {
      if (g.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentOrganizationId) return false;
      return g.organizationId === rls.currentOrganizationId;
    });
  }

  public selectStudentGuardians(): DbStudentGuardianRow[] {
    const rls = this.getRlsContext();
    return this.state.studentGuardians.filter((sg) => {
      if (sg.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentOrganizationId) return false;
      return sg.organizationId === rls.currentOrganizationId;
    });
  }

  // ---- User ID prefix & sequence helpers ----
  public getUserIdPrefix(): string {
    const raw = this.state.settings?.platform?.userPrefix;
    const cleaned = typeof raw === 'string' ? raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') : '';
    return cleaned || 'USR-';
  }

  public generateNextUserCode(prefixOverride?: string): string {
    const rawPrefix = prefixOverride ?? this.getUserIdPrefix();
    const prefix = rawPrefix.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') || 'USR-';
    let maxSeq = 0;

    for (const u of this.state.users) {
      if (!u.userCode) continue;
      const code = u.userCode.trim().toUpperCase();
      if (!code.startsWith(prefix)) continue;
      const suffix = code.slice(prefix.length);
      if (/^\d+$/.test(suffix)) {
        const parsed = Number.parseInt(suffix, 10);
        if (Number.isFinite(parsed) && parsed > maxSeq) {
          maxSeq = parsed;
        }
      }
    }

    let next = maxSeq + 1;
    let candidate = `${prefix}${String(next).padStart(4, '0')}`;
    const existing = new Set(
      this.state.users
        .map((u) => u.userCode?.trim().toUpperCase())
        .filter((v): v is string => Boolean(v))
    );
    while (existing.has(candidate.toUpperCase())) {
      next += 1;
      candidate = `${prefix}${String(next).padStart(4, '0')}`;
    }
    return candidate;
  }

  private backfillMissingUserCodes(): void {
    const missing = this.state.users
      .filter((u) => !u.userCode || !u.userCode.trim())
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    if (missing.length === 0) return;

    const prefix = this.getUserIdPrefix();
    for (const u of missing) {
      u.userCode = this.generateNextUserCode(prefix);
    }
  }

  // ---- School Admission Number prefix & sequence helpers ----
  public getSchoolAdmissionPrefix(schoolId: string): string {
    const raw = this.state.settings?.schools?.[schoolId]?.admissionPrefix;
    const cleaned =
      typeof raw === 'string'
        ? raw
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9/_-]/g, '')
        : '';
    return cleaned || 'ADM-';
  }

  public generateNextAdmissionNumber(schoolId: string, prefixOverride?: string): string {
    const rawPrefix = prefixOverride ?? this.getSchoolAdmissionPrefix(schoolId);
    const prefix =
      rawPrefix
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9/_-]/g, '') || 'ADM-';
    let maxSeq = 0;
    const existing = new Set<string>();

    for (const s of this.state.students) {
      if (s.schoolId !== schoolId) continue;
      const adm = s.admissionNumber?.trim().toUpperCase();
      if (!adm) continue;
      existing.add(adm);
      if (!adm.startsWith(prefix)) continue;
      const suffix = adm.slice(prefix.length);
      if (/^\d+$/.test(suffix)) {
        const parsed = Number.parseInt(suffix, 10);
        if (Number.isFinite(parsed) && parsed > maxSeq) {
          maxSeq = parsed;
        }
      }
    }

    let next = maxSeq + 1;
    let candidate = `${prefix}${String(next).padStart(4, '0')}`;
    while (existing.has(candidate.toUpperCase())) {
      next += 1;
      candidate = `${prefix}${String(next).padStart(4, '0')}`;
    }
    return candidate;
  }

  // ---- Constraint-enforced writes ----
  public insertUser(row: DbUserRow): DbUserRow {
    const normalized = row.email.toLowerCase();
    if (this.state.users.some((u) => u.email.toLowerCase() === normalized && u.deletedAt === null)) {
      throw new DbConstraintError('uq_users_email', 'A user with this email already exists.');
    }
    const resolvedUserCode =
      typeof row.userCode === 'string' && row.userCode.trim()
        ? row.userCode.trim().toUpperCase()
        : this.generateNextUserCode();
    if (
      this.state.users.some(
        (u) => u.userCode && u.userCode.trim().toUpperCase() === resolvedUserCode
      )
    ) {
      throw new DbConstraintError('uq_users_user_code', 'A user with this User ID already exists.');
    }
    const copy = { ...row, email: normalized, userCode: resolvedUserCode };
    this.state.users.push(copy);
    this.flushIfNeeded();
    return copy;
  }

  public updateUser(id: string, patch: Partial<DbUserRow>): DbUserRow | null {
    const idx = this.state.users.findIndex((u) => u.id === id && u.deletedAt === null);
    if (idx === -1) return null;
    this.state.users[idx] = { ...this.state.users[idx], ...patch, updatedAt: new Date().toISOString() };
    this.flushIfNeeded();
    return this.state.users[idx];
  }

  public insertSession(row: DbSessionRow): DbSessionRow {
    if (!this.state.users.some((u) => u.id === row.userId)) {
      throw new DbConstraintError('fk_sessions_user', 'Referenced user does not exist.');
    }
    this.state.sessions.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateSession(id: string, patch: Partial<DbSessionRow>): DbSessionRow | null {
    const idx = this.state.sessions.findIndex((s) => s.id === id);
    if (idx === -1) return null;
    this.state.sessions[idx] = { ...this.state.sessions[idx], ...patch };
    this.flushIfNeeded();
    return this.state.sessions[idx];
  }

  public insertRefreshToken(row: DbRefreshTokenRow): DbRefreshTokenRow {
    if (!this.state.sessions.some((s) => s.id === row.sessionId)) {
      throw new DbConstraintError('fk_refresh_tokens_session', 'Referenced session does not exist.');
    }
    if (this.state.refreshTokens.some((t) => t.tokenHash === row.tokenHash)) {
      throw new DbConstraintError('uq_refresh_tokens_hash', 'Duplicate refresh token hash.');
    }
    this.state.refreshTokens.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateRefreshToken(id: string, patch: Partial<DbRefreshTokenRow>): DbRefreshTokenRow | null {
    const idx = this.state.refreshTokens.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    this.state.refreshTokens[idx] = { ...this.state.refreshTokens[idx], ...patch };
    this.flushIfNeeded();
    return this.state.refreshTokens[idx];
  }

  public insertOrganization(row: OrganizationRecord): OrganizationRecord {
    if (this.state.organizations.some((t) => t.slug === row.slug && t.deletedAt === null)) {
      throw new DbConstraintError('uq_organizations_slug', 'An organization with this slug already exists.');
    }
    const normalizedCode = row.code?.trim().toUpperCase() || null;
    if (
      normalizedCode &&
      this.state.organizations.some(
        (t) => t.deletedAt === null && (t.code?.trim().toUpperCase() || null) === normalizedCode
      )
    ) {
      throw new DbConstraintError('uq_organizations_code', 'An organization with this code already exists.');
    }
    const stored: OrganizationRecord = normalizedCode ? { ...row, code: normalizedCode } : row;
    this.state.organizations.push(stored);
    this.flushIfNeeded();
    return stored;
  }

  public updateOrganization(id: string, patch: Partial<OrganizationRecord>): OrganizationRecord | null {
    const idx = this.state.organizations.findIndex((t) => t.id === id && t.deletedAt === null);
    if (idx === -1) return null;
    const normalizedPatch: Partial<OrganizationRecord> = { ...patch };
    if (patch.code !== undefined) {
      const normalizedCode = patch.code?.trim().toUpperCase() || null;
      if (
        normalizedCode &&
        this.state.organizations.some(
          (t) =>
            t.id !== id &&
            t.deletedAt === null &&
            (t.code?.trim().toUpperCase() || null) === normalizedCode
        )
      ) {
        throw new DbConstraintError('uq_organizations_code', 'An organization with this code already exists.');
      }
      normalizedPatch.code = normalizedCode;
    }
    this.state.organizations[idx] = {
      ...this.state.organizations[idx],
      ...normalizedPatch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.organizations[idx];
  }

  private assertSchoolUniqueInOrganization(
    candidate: Partial<SchoolRecord>,
    organizationId: string,
    excludeSchoolId?: string
  ): void {
    const siblings = this.state.schools.filter(
      (s) => s.organizationId === organizationId && s.deletedAt === null && s.id !== excludeSchoolId
    );
    const nameKey = normalizeNameKey(candidate.name);
    if (nameKey && siblings.some((s) => normalizeNameKey(s.name) === nameKey)) {
      throw new DbConstraintError(
        'uq_schools_organization_name',
        'A school with this name already exists in this organization.'
      );
    }
    const codeKey = normalizeCodeKey(candidate.code);
    if (codeKey && siblings.some((s) => normalizeCodeKey(s.code) === codeKey)) {
      throw new DbConstraintError(
        'uq_schools_organization_code',
        'School code already exists in this organization.'
      );
    }
    const emailKey = normalizeEmailKey(candidate.email);
    if (emailKey && siblings.some((s) => normalizeEmailKey(s.email) === emailKey)) {
      throw new DbConstraintError(
        'uq_schools_organization_email',
        'This email address is already used by another school in this organization.'
      );
    }
    const phoneKey = normalizePhoneCanonical(candidate.phoneNumber);
    if (phoneKey && siblings.some((s) => normalizePhoneCanonical(s.phoneNumber) === phoneKey)) {
      throw new DbConstraintError(
        'uq_schools_organization_phone',
        'This phone number is already used by another school in this organization.'
      );
    }
    const regKey = normalizeRegCodeKey(candidate.registrationNumber);
    if (regKey && siblings.some((s) => normalizeRegCodeKey(s.registrationNumber) === regKey)) {
      throw new DbConstraintError(
        'uq_schools_organization_reg_number',
        'This registration / MoE number is already used by another school in this organization.'
      );
    }
    const nemisKey = normalizeRegCodeKey(candidate.nemisNumber);
    if (nemisKey && siblings.some((s) => normalizeRegCodeKey(s.nemisNumber) === nemisKey)) {
      throw new DbConstraintError(
        'uq_schools_organization_nemis',
        'This NEMIS code is already used by another school in this organization.'
      );
    }
    const knecKey = normalizeRegCodeKey(candidate.knecCentreNumber);
    if (knecKey && siblings.some((s) => normalizeRegCodeKey(s.knecCentreNumber) === knecKey)) {
      throw new DbConstraintError(
        'uq_schools_organization_knec',
        'This KNEC centre code is already used by another school in this organization.'
      );
    }
  }

  public insertSchool(row: SchoolRecord): SchoolRecord {
    if (!this.state.organizations.some((t) => t.id === row.organizationId && t.deletedAt === null)) {
      throw new DbConstraintError('fk_schools_organization', 'Referenced organization does not exist.');
    }
    this.assertSchoolUniqueInOrganization(row, row.organizationId);
    this.state.schools.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateSchool(id: string, organizationId: string, patch: Partial<SchoolRecord>): SchoolRecord | null {
    const idx = this.state.schools.findIndex(
      (s) => s.id === id && s.organizationId === organizationId && s.deletedAt === null
    );
    if (idx === -1) return null;
    this.assertSchoolUniqueInOrganization(patch, organizationId, id);
    this.state.schools[idx] = {
      ...this.state.schools[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.schools[idx];
  }

  public insertCampus(row: CampusRecord): CampusRecord {
    // Composite FK: (school_id, organization_id) -> schools(id, organization_id)
    const schoolMatch = this.state.schools.find(
      (s) => s.id === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null
    );
    if (!schoolMatch) {
      throw new DbConstraintError(
        'fk_campuses_school_organization',
        'Composite FK violation: (school_id, organization_id) does not match any school.'
      );
    }
    if (
      this.state.campuses.some(
        (c) => c.schoolId === row.schoolId && c.code === row.code && c.deletedAt === null
      )
    ) {
      throw new DbConstraintError('uq_campuses_school_code', 'Campus code already exists in this school.');
    }
    // Partial unique index: one active default campus per school
    if (
      row.isDefault &&
      this.state.campuses.some(
        (c) => c.schoolId === row.schoolId && c.isDefault && c.deletedAt === null
      )
    ) {
      throw new DbConstraintError(
        'uq_campuses_one_default_per_school',
        'Partial unique index violation: school already has a default campus.'
      );
    }
    this.state.campuses.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateCampus(id: string, schoolId: string, organizationId: string, patch: Partial<CampusRecord>): CampusRecord | null {
    const idx = this.state.campuses.findIndex(
      (c) => c.id === id && c.schoolId === schoolId && c.organizationId === organizationId && c.deletedAt === null
    );
    if (idx === -1) return null;
    this.state.campuses[idx] = {
      ...this.state.campuses[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.campuses[idx];
  }

  public insertOrganizationMembership(row: DbOrganizationMembershipRow): DbOrganizationMembershipRow {
    if (!this.state.organizations.some((t) => t.id === row.organizationId && t.deletedAt === null)) {
      throw new DbConstraintError('fk_organization_memberships_organization', 'Referenced organization does not exist.');
    }
    if (!this.state.users.some((u) => u.id === row.userId && u.deletedAt === null)) {
      throw new DbConstraintError('fk_organization_memberships_user', 'Referenced user does not exist.');
    }
    if (
      this.state.organizationMemberships.some(
        (m) => m.organizationId === row.organizationId && m.userId === row.userId && m.deletedAt === null
      )
    ) {
      throw new DbConstraintError(
        'uq_organization_memberships_organization_user',
        'User already holds a membership in this organization.'
      );
    }
    this.state.organizationMemberships.push(row);
    this.flushIfNeeded();
    return row;
  }

  public insertSchoolMembership(row: DbSchoolMembershipRow): DbSchoolMembershipRow {
    // Composite FK: (school_id, organization_id) -> schools(id, organization_id)
    const schoolMatch = this.state.schools.find(
      (s) => s.id === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null
    );
    if (!schoolMatch) {
      throw new DbConstraintError(
        'fk_school_memberships_school_organization',
        'Composite FK violation: (school_id, organization_id) does not match any school.'
      );
    }
    if (!this.state.users.some((u) => u.id === row.userId && u.deletedAt === null)) {
      throw new DbConstraintError('fk_school_memberships_user', 'Referenced user does not exist.');
    }
    if (
      this.state.schoolMemberships.some(
        (m) => m.schoolId === row.schoolId && m.userId === row.userId && m.deletedAt === null
      )
    ) {
      throw new DbConstraintError(
        'uq_school_memberships_school_user',
        'User already holds a membership in this school.'
      );
    }
    this.state.schoolMemberships.push(row);
    this.flushIfNeeded();
    return row;
  }

  public insertCampusMembership(row: DbCampusMembershipRow): DbCampusMembershipRow {
    // Composite FK 1: (school_membership_id, school_id, organization_id) -> school_memberships
    const membershipMatch = this.state.schoolMemberships.find(
      (m) =>
        m.id === row.schoolMembershipId &&
        m.schoolId === row.schoolId &&
        m.organizationId === row.organizationId &&
        m.deletedAt === null
    );
    if (!membershipMatch) {
      throw new DbConstraintError(
        'fk_campus_memberships_membership_scope',
        'Composite FK violation: (school_membership_id, school_id, organization_id) mismatch.'
      );
    }
    // Composite FK 2: (campus_id, school_id, organization_id) -> campuses
    const campusMatch = this.state.campuses.find(
      (c) =>
        c.id === row.campusId &&
        c.schoolId === row.schoolId &&
        c.organizationId === row.organizationId &&
        c.deletedAt === null
    );
    if (!campusMatch) {
      throw new DbConstraintError(
        'fk_campus_memberships_campus_scope',
        'Composite FK violation: (campus_id, school_id, organization_id) mismatch.'
      );
    }
    if (
      this.state.campusMemberships.some(
        (cm) =>
          cm.schoolMembershipId === row.schoolMembershipId &&
          cm.campusId === row.campusId &&
          cm.deletedAt === null
      )
    ) {
      throw new DbConstraintError(
        'uq_campus_memberships_pair',
        'Membership is already assigned to this campus.'
      );
    }
    this.state.campusMemberships.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateOrganizationMembership(
    id: string,
    patch: Partial<Pick<DbOrganizationMembershipRow, 'status'>>
  ): DbOrganizationMembershipRow | null {
    const idx = this.state.organizationMemberships.findIndex(
      (m) => m.id === id && m.deletedAt === null
    );
    if (idx === -1) return null;
    const updated: DbOrganizationMembershipRow = {
      ...this.state.organizationMemberships[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.state.organizationMemberships[idx] = updated;
    this.flushIfNeeded();
    return updated;
  }

  public softDeleteOrganizationMembership(id: string): DbOrganizationMembershipRow | null {
    const idx = this.state.organizationMemberships.findIndex(
      (m) => m.id === id && m.deletedAt === null
    );
    if (idx === -1) return null;
    const now = new Date().toISOString();
    const updated: DbOrganizationMembershipRow = {
      ...this.state.organizationMemberships[idx],
      status: 'INACTIVE',
      updatedAt: now,
      deletedAt: now,
    };
    this.state.organizationMemberships[idx] = updated;
    this.flushIfNeeded();
    return updated;
  }

  public updateSchoolMembership(
    id: string,
    patch: Partial<Pick<DbSchoolMembershipRow, 'organizationId' | 'schoolId' | 'scope' | 'status'>>
  ): DbSchoolMembershipRow | null {
    const idx = this.state.schoolMemberships.findIndex(
      (m) => m.id === id && m.deletedAt === null
    );
    if (idx === -1) return null;
    const current = this.state.schoolMemberships[idx];
    const nextOrganizationId = patch.organizationId ?? current.organizationId;
    const nextSchoolId = patch.schoolId ?? current.schoolId;
    const schoolMatch = this.state.schools.find(
      (s) => s.id === nextSchoolId && s.organizationId === nextOrganizationId && s.deletedAt === null
    );
    if (!schoolMatch) {
      throw new DbConstraintError(
        'fk_school_memberships_school_organization',
        'Composite FK violation: (school_id, organization_id) does not match any school.'
      );
    }
    if (
      nextSchoolId !== current.schoolId &&
      this.state.schoolMemberships.some(
        (m) =>
          m.id !== id &&
          m.schoolId === nextSchoolId &&
          m.userId === current.userId &&
          m.deletedAt === null
      )
    ) {
      throw new DbConstraintError(
        'uq_school_memberships_school_user',
        'User already holds a membership in this school.'
      );
    }
    const updated: DbSchoolMembershipRow = {
      ...current,
      ...patch,
      organizationId: nextOrganizationId,
      schoolId: nextSchoolId,
      updatedAt: new Date().toISOString(),
    };
    this.state.schoolMemberships[idx] = updated;
    this.flushIfNeeded();
    return updated;
  }

  public softDeleteSchoolMembership(id: string): DbSchoolMembershipRow | null {
    const idx = this.state.schoolMemberships.findIndex(
      (m) => m.id === id && m.deletedAt === null
    );
    if (idx === -1) return null;
    const now = new Date().toISOString();
    const updated: DbSchoolMembershipRow = {
      ...this.state.schoolMemberships[idx],
      status: 'INACTIVE',
      updatedAt: now,
      deletedAt: now,
    };
    this.state.schoolMemberships[idx] = updated;
    for (let i = 0; i < this.state.campusMemberships.length; i += 1) {
      if (
        this.state.campusMemberships[i].schoolMembershipId === id &&
        this.state.campusMemberships[i].deletedAt === null
      ) {
        this.state.campusMemberships[i] = {
          ...this.state.campusMemberships[i],
          deletedAt: now,
        };
      }
    }
    this.state.membershipRoles = this.state.membershipRoles.filter(
      (mr) => mr.schoolMembershipId !== id
    );
    this.flushIfNeeded();
    return updated;
  }

  public replaceCampusMemberships(
    schoolMembershipId: string,
    organizationId: string,
    schoolId: string,
    campusIds: string[]
  ): void {
    const now = new Date().toISOString();
    const unique = Array.from(new Set(campusIds));
    for (const campusId of unique) {
      const campusMatch = this.state.campuses.find(
        (c) =>
          c.id === campusId &&
          c.schoolId === schoolId &&
          c.organizationId === organizationId &&
          c.deletedAt === null
      );
      if (!campusMatch) {
        throw new DbConstraintError(
          'fk_campus_memberships_campus_scope',
          'One or more selected branches do not belong to the target school.'
        );
      }
    }
    for (let i = 0; i < this.state.campusMemberships.length; i += 1) {
      const cm = this.state.campusMemberships[i];
      if (cm.schoolMembershipId === schoolMembershipId && cm.deletedAt === null) {
        this.state.campusMemberships[i] = { ...cm, deletedAt: now };
      }
    }
    for (const campusId of unique) {
      this.state.campusMemberships.push({
        id: generateUuid(),
        schoolMembershipId,
        campusId,
        organizationId,
        schoolId,
        createdAt: now,
        deletedAt: null,
      });
    }
    this.flushIfNeeded();
  }

  public insertMembershipRole(row: DbMembershipRoleRow): DbMembershipRoleRow {
    if (!this.state.schoolMemberships.some((m) => m.id === row.schoolMembershipId && m.deletedAt === null)) {
      throw new DbConstraintError('fk_membership_roles_membership', 'Membership does not exist.');
    }
    if (!this.state.roles.some((r) => r.id === row.roleId)) {
      throw new DbConstraintError('fk_membership_roles_role', 'Role does not exist.');
    }
    if (
      this.state.membershipRoles.some(
        (mr) => mr.schoolMembershipId === row.schoolMembershipId && mr.roleId === row.roleId
      )
    ) {
      throw new DbConstraintError('uq_membership_role', 'Role is already assigned to this membership.');
    }
    this.state.membershipRoles.push(row);
    this.flushIfNeeded();
    return row;
  }

  public deleteMembershipRole(schoolMembershipId: string, roleId: string): boolean {
    const idx = this.state.membershipRoles.findIndex(
      (mr) => mr.schoolMembershipId === schoolMembershipId && mr.roleId === roleId
    );
    if (idx === -1) return false;
    this.state.membershipRoles.splice(idx, 1);
    this.flushIfNeeded();
    return true;
  }

  public insertRole(row: RoleRecord, permissionIds: string[]): RoleRecord {
    const keyDup = this.state.roles.some(
      (r) =>
        r.key === row.key &&
        (r.organizationId == null || (row.organizationId != null && r.organizationId === row.organizationId))
    );
    if (keyDup) {
      throw new DbConstraintError(
        'uq_roles_key_organization',
        `A role with key "${row.key}" already exists.`
      );
    }
    this.state.roles.push(row);
    for (const permissionId of permissionIds) {
      this.state.rolePermissions.push({ roleId: row.id, permissionId });
    }
    this.flushIfNeeded();
    return row;
  }

  public updateRole(id: string, organizationId: string, patch: Partial<Pick<RoleRecord, 'name' | 'description' | 'scopeDefault'>>): RoleRecord | null {
    const idx = this.state.roles.findIndex(
      (r) => r.id === id && !r.isSystem && r.organizationId === organizationId
    );
    if (idx === -1) return null;
    this.state.roles[idx] = { ...this.state.roles[idx], ...patch };
    this.flushIfNeeded();
    return this.state.roles[idx];
  }

  public deleteRole(id: string, organizationId: string): boolean {
    const idx = this.state.roles.findIndex(
      (r) => r.id === id && !r.isSystem && r.organizationId === organizationId
    );
    if (idx === -1) return false;
    this.state.roles.splice(idx, 1);
    this.state.rolePermissions = this.state.rolePermissions.filter((rp) => rp.roleId !== id);
    this.state.membershipRoles = this.state.membershipRoles.filter((mr) => mr.roleId !== id);
    this.state.organizationRolePermissionOverrides = this.state.organizationRolePermissionOverrides.filter(
      (o) => !(o.organizationId === organizationId && o.roleId === id)
    );
    this.flushIfNeeded();
    return true;
  }

  public setRolePermissionsDirect(roleId: string, permissionIds: string[]): void {
    this.state.rolePermissions = this.state.rolePermissions.filter((rp) => rp.roleId !== roleId);
    for (const permissionId of Array.from(new Set(permissionIds))) {
      this.state.rolePermissions.push({ roleId, permissionId });
    }
    this.flushIfNeeded();
  }

  public upsertOrganizationRolePermissionOverride(
    organizationId: string,
    roleId: string,
    permissionKeys: string[]
  ): DbOrganizationRolePermissionOverrideRow {
    const unique = Array.from(new Set(permissionKeys)).sort();
    const now = new Date().toISOString();
    const idx = this.state.organizationRolePermissionOverrides.findIndex(
      (o) => o.organizationId === organizationId && o.roleId === roleId
    );
    const row: DbOrganizationRolePermissionOverrideRow = {
      organizationId,
      roleId,
      permissionKeys: unique,
      updatedAt: now,
    };
    if (idx === -1) {
      this.state.organizationRolePermissionOverrides.push(row);
    } else {
      this.state.organizationRolePermissionOverrides[idx] = row;
    }
    this.flushIfNeeded();
    return row;
  }

  public deleteOrganizationRolePermissionOverride(organizationId: string, roleId: string): boolean {
    const idx = this.state.organizationRolePermissionOverrides.findIndex(
      (o) => o.organizationId === organizationId && o.roleId === roleId
    );
    if (idx === -1) return false;
    this.state.organizationRolePermissionOverrides.splice(idx, 1);
    this.flushIfNeeded();
    return true;
  }

  // Append-only audit logs (ADR-009): no update/delete allowed.
  public insertAuditLog(row: AuditLogRecord): AuditLogRecord {
    this.state.auditLogs.push(Object.freeze({ ...row }) as AuditLogRecord);
    this.flushIfNeeded();
    return row;
  }

  public updateAuditLog(): never {
    throw new DbConstraintError('audit_logs_append_only', 'audit_logs is append-only; UPDATE is forbidden.');
  }

  public deleteAuditLog(): never {
    throw new DbConstraintError('audit_logs_append_only', 'audit_logs is append-only; DELETE is forbidden.');
  }

  // ---- Student Information constraint-enforced writes ----
  public insertStudent(row: StudentRecord): StudentRecord {
    const campusMatch = this.state.campuses.find(
      (c) =>
        c.id === row.campusId &&
        c.schoolId === row.schoolId &&
        c.organizationId === row.organizationId &&
        c.deletedAt === null
    );
    if (!campusMatch) {
      throw new DbConstraintError(
        'fk_students_campus_scope',
        'Composite FK violation: (campus_id, school_id, organization_id) does not match any campus.'
      );
    }
    const normalizedAdm = row.admissionNumber?.trim()
      ? row.admissionNumber.trim().toUpperCase()
      : this.generateNextAdmissionNumber(row.schoolId);
    const dup = this.state.students.some(
      (s) =>
        s.schoolId === row.schoolId &&
        s.admissionNumber.toUpperCase() === normalizedAdm &&
        s.deletedAt === null
    );
    if (dup) {
      throw new DbConstraintError(
        'uq_students_school_admission',
        `Admission number "${normalizedAdm}" already exists in this school.`
      );
    }
    const copy: StudentRecord = { ...row, admissionNumber: normalizedAdm };
    this.state.students.push(copy);
    this.flushIfNeeded();
    return copy;
  }

  public updateStudent(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<StudentRecord>
  ): StudentRecord | null {
    const idx = this.state.students.findIndex(
      (s) => s.id === id && s.schoolId === schoolId && s.organizationId === organizationId && s.deletedAt === null
    );
    if (idx === -1) return null;
    if (patch.campusId) {
      const campusMatch = this.state.campuses.find(
        (c) =>
          c.id === patch.campusId &&
          c.schoolId === schoolId &&
          c.organizationId === organizationId &&
          c.deletedAt === null
      );
      if (!campusMatch) {
        throw new DbConstraintError(
          'fk_students_campus_scope',
          'Composite FK violation: target campus does not belong to this school and organization.'
        );
      }
    }
    this.state.students[idx] = {
      ...this.state.students[idx],
      ...patch,
      admissionDate: this.state.students[idx].admissionDate,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.students[idx];
  }

  public restoreStudent(
    id: string,
    schoolId: string,
    organizationId: string
  ): StudentRecord | null {
    const idx = this.state.students.findIndex(
      (s) => s.id === id && s.schoolId === schoolId && s.organizationId === organizationId && s.deletedAt !== null
    );
    if (idx === -1) return null;
    const target = this.state.students[idx];
    const campusMatch = this.state.campuses.find(
      (c) =>
        c.id === target.campusId &&
        c.schoolId === schoolId &&
        c.organizationId === organizationId &&
        c.deletedAt === null
    );
    if (!campusMatch) {
      throw new DbConstraintError(
        'fk_students_campus_scope',
        'Cannot reactivate student because their assigned campus is archived or unavailable.'
      );
    }
    const normalizedAdm = target.admissionNumber.trim().toUpperCase();
    const dup = this.state.students.some(
      (s) =>
        s.id !== target.id &&
        s.schoolId === schoolId &&
        s.admissionNumber.toUpperCase() === normalizedAdm &&
        s.deletedAt === null
    );
    if (dup) {
      throw new DbConstraintError(
        'uq_students_school_admission',
        `Cannot reactivate student: admission number "${normalizedAdm}" is already assigned to an active student in this school.`
      );
    }
    this.state.students[idx] = {
      ...target,
      deletedAt: null,
      status: 'ACTIVE',
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.students[idx];
  }

  public insertGuardian(row: DbGuardianRow): DbGuardianRow {
    const schoolMatch = this.state.schools.find(
      (s) => s.id === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null
    );
    if (!schoolMatch) {
      throw new DbConstraintError(
        'fk_guardians_school_organization',
        'Composite FK violation: (school_id, organization_id) does not match any school.'
      );
    }
    this.state.guardians.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateGuardian(
    id: string,
    patch: Partial<
      Pick<
        DbGuardianRow,
        | 'fullName'
        | 'phone'
        | 'email'
        | 'nationalIdNumber'
        | 'occupation'
        | 'userId'
        | 'staffId'
        | 'phoneVerifiedAt'
        | 'emailVerifiedAt'
      >
    >
  ): DbGuardianRow | null {
    const idx = this.state.guardians.findIndex((g) => g.id === id && g.deletedAt === null);
    if (idx === -1) return null;
    this.state.guardians[idx] = {
      ...this.state.guardians[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.guardians[idx];
  }

  public insertStudentGuardian(row: DbStudentGuardianRow): DbStudentGuardianRow {
    const studentMatch = this.state.students.find(
      (s) =>
        s.id === row.studentId &&
        s.schoolId === row.schoolId &&
        s.organizationId === row.organizationId &&
        s.deletedAt === null
    );
    if (!studentMatch) {
      throw new DbConstraintError(
        'fk_sg_student_scope',
        'Composite FK violation: (student_id, school_id, organization_id) mismatch.'
      );
    }
    const guardianMatch = this.state.guardians.find(
      (g) =>
        g.id === row.guardianId &&
        g.schoolId === row.schoolId &&
        g.organizationId === row.organizationId &&
        g.deletedAt === null
    );
    if (!guardianMatch) {
      throw new DbConstraintError(
        'fk_sg_guardian_scope',
        'Composite FK violation: (guardian_id, school_id, organization_id) mismatch.'
      );
    }
    if (
      this.state.studentGuardians.some(
        (sg) => sg.studentId === row.studentId && sg.guardianId === row.guardianId && sg.deletedAt === null
      )
    ) {
      throw new DbConstraintError(
        'uq_student_guardian_pair',
        'This guardian is already linked to the student.'
      );
    }
    if (row.isPrimary) {
      for (const existing of this.state.studentGuardians) {
        if (existing.studentId === row.studentId && existing.deletedAt === null) {
          existing.isPrimary = false;
        }
      }
    }
    this.state.studentGuardians.push(row);
    this.flushIfNeeded();
    return row;
  }

  public softDeleteStudentGuardian(studentId: string, guardianId: string, schoolId: string, organizationId: string): boolean {
    const row = this.state.studentGuardians.find(
      (sg) =>
        sg.studentId === studentId &&
        sg.guardianId === guardianId &&
        sg.schoolId === schoolId &&
        sg.organizationId === organizationId &&
        sg.deletedAt === null
    );
    if (!row) return false;
    row.deletedAt = new Date().toISOString();
    this.flushIfNeeded();
    return true;
  }

  // ---- Phase 3: Academic Foundation & Staff RLS Reads ----
  private organizationVisible(organizationId: string): boolean {
    const rls = this.getRlsContext();
    if (rls.systemBypass) return true;
    return rls.currentOrganizationId !== null && organizationId === rls.currentOrganizationId;
  }

  public selectSchoolCurricula(): SchoolCurriculumRecord[] {
    return this.state.schoolCurricula.filter((c) => this.organizationVisible(c.organizationId));
  }

  public selectCampusCurricula(): CampusCurriculumRecord[] {
    return this.state.campusCurricula.filter((c) => this.organizationVisible(c.organizationId));
  }

  public selectGradingScaleBands(): GradingScaleBandRecord[] {
    return this.state.gradingScaleBands.filter(
      (b) => b.deletedAt === null && this.organizationVisible(b.organizationId)
    );
  }

  public selectAcademicYears(): AcademicYearRecord[] {
    return this.state.academicYears.filter((y) => y.deletedAt === null && this.organizationVisible(y.organizationId));
  }

  public selectTerms(): TermRecord[] {
    return this.state.terms.filter((t) => t.deletedAt === null && this.organizationVisible(t.organizationId));
  }

  public selectGradeLevels(): GradeLevelRecord[] {
    return this.state.gradeLevels
      .filter((g) => g.deletedAt === null && this.organizationVisible(g.organizationId))
      .map((g) => ({
        ...g,
        status: (g.status as string) === 'ARCHIVED' ? 'INACTIVE' : (g.status ?? 'ACTIVE'),
      }));
  }

  public selectClasses(): ClassRecord[] {
    return this.state.classes
      .filter((c) => c.deletedAt === null && this.organizationVisible(c.organizationId))
      .map((c) => ({
        ...c,
        status: (c.status as string) === 'ARCHIVED' ? 'INACTIVE' : (c.status ?? 'ACTIVE'),
      }));
  }

  public selectSubjects(): SubjectRecord[] {
    return this.state.subjects
      .filter((s) => s.deletedAt === null && this.organizationVisible(s.organizationId))
      .map((s) => ({
        ...s,
        status: (s.status as string) === 'ARCHIVED' ? 'INACTIVE' : (s.status ?? 'ACTIVE'),
      }));
  }

  public selectStudentEnrollments(): StudentEnrollmentRecord[] {
    return this.state.studentEnrollments.filter((e) => this.organizationVisible(e.organizationId));
  }

  public selectPlacements(): PlacementRecord[] {
    return this.state.placements.filter((p) => this.organizationVisible(p.organizationId));
  }

  public selectTermEnrollments(): TermEnrollmentRecord[] {
    return this.state.termEnrollments.filter((t) => this.organizationVisible(t.organizationId));
  }

  public selectCourseEnrollments(): CourseEnrollmentRecord[] {
    return this.state.courseEnrollments.filter((c) => this.organizationVisible(c.organizationId));
  }

  public selectStatusAuditLogs(): StatusAuditLogRecord[] {
    return this.state.statusAuditLogs.filter((l) => this.organizationVisible(l.organizationId));
  }

  public selectStaffProfiles(includeArchived = false): StaffProfileRecord[] {
    return this.state.staffProfiles.filter(
      (s) => (includeArchived || s.deletedAt === null) && this.organizationVisible(s.organizationId)
    );
  }

  public selectTeacherAssignments(): TeacherAssignmentRecord[] {
    return this.state.teacherAssignments.filter((a) => a.deletedAt === null && this.organizationVisible(a.organizationId));
  }

  // ---- Phase 3: Constraint-Enforced Writes ----
  public upsertSchoolCurriculum(row: SchoolCurriculumRecord): SchoolCurriculumRecord {
    const schoolMatch = this.state.schools.find(
      (s) => s.id === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null
    );
    if (!schoolMatch) {
      throw new DbConstraintError('fk_school_curricula_school', 'Composite FK violation: school mismatch.');
    }
    const idx = this.state.schoolCurricula.findIndex(
      (c) => c.schoolId === row.schoolId && c.curriculumCode === row.curriculumCode
    );
    if (idx === -1) {
      this.state.schoolCurricula.push(row);
    } else {
      this.state.schoolCurricula[idx] = {
        ...this.state.schoolCurricula[idx],
        isEnabled: row.isEnabled,
        ...(row.name !== undefined ? { name: row.name } : {}),
        ...(row.description !== undefined ? { description: row.description } : {}),
        updatedAt: row.updatedAt,
      };
    }
    this.flushIfNeeded();
    return idx === -1 ? row : this.state.schoolCurricula[idx];
  }

  public upsertCampusCurriculum(row: CampusCurriculumRecord): CampusCurriculumRecord {
    const campusMatch = this.state.campuses.find(
      (c) => c.id === row.campusId && c.schoolId === row.schoolId && c.organizationId === row.organizationId && c.deletedAt === null
    );
    if (!campusMatch) {
      throw new DbConstraintError('fk_campus_curricula_campus', 'Composite FK violation: campus mismatch.');
    }
    const idx = this.state.campusCurricula.findIndex(
      (c) => c.campusId === row.campusId && c.curriculumCode === row.curriculumCode
    );
    if (idx === -1) {
      this.state.campusCurricula.push(row);
    } else {
      this.state.campusCurricula[idx] = {
        ...this.state.campusCurricula[idx],
        isEnabled: row.isEnabled,
        updatedAt: row.updatedAt,
      };
    }
    this.flushIfNeeded();
    return idx === -1 ? row : this.state.campusCurricula[idx];
  }

  public insertGradingScaleBand(row: GradingScaleBandRecord): GradingScaleBandRecord {
    const schoolMatch = this.state.schools.find(
      (s) => s.id === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null
    );
    if (!schoolMatch) {
      throw new DbConstraintError('fk_grading_scale_bands_school', 'Composite FK violation: school mismatch.');
    }
    if (row.maxPercentage < row.minPercentage) {
      throw new DbConstraintError('chk_grading_scale_range', 'Maximum percentage must be greater than or equal to minimum percentage.');
    }
    const currKey = row.curriculumCode.trim().toUpperCase();
    const gradeKey = row.grade.trim().toUpperCase();
    if (
      this.state.gradingScaleBands.some(
        (b) =>
          b.deletedAt === null &&
          b.schoolId === row.schoolId &&
          b.curriculumCode.trim().toUpperCase() === currKey &&
          b.grade.trim().toUpperCase() === gradeKey
      )
    ) {
      throw new DbConstraintError(
        'uq_grading_scale_band_grade',
        `Grade "${row.grade}" already exists for ${currKey}.`
      );
    }
    this.state.gradingScaleBands.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateGradingScaleBand(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<
      Pick<
        GradingScaleBandRecord,
        'grade' | 'label' | 'minPercentage' | 'maxPercentage' | 'points' | 'remark' | 'sequenceOrder'
      >
    >
  ): GradingScaleBandRecord | null {
    const idx = this.state.gradingScaleBands.findIndex(
      (b) =>
        b.id === id &&
        b.schoolId === schoolId &&
        b.organizationId === organizationId &&
        b.deletedAt === null
    );
    if (idx === -1) return null;
    const current = this.state.gradingScaleBands[idx];
    const nextMin = patch.minPercentage ?? current.minPercentage;
    const nextMax = patch.maxPercentage ?? current.maxPercentage;
    if (nextMax < nextMin) {
      throw new DbConstraintError(
        'chk_grading_scale_range',
        'Maximum percentage must be greater than or equal to minimum percentage.'
      );
    }
    const nextGrade = patch.grade !== undefined ? patch.grade.trim() : current.grade;
    if (nextGrade.toUpperCase() !== current.grade.toUpperCase()) {
      const currKey = current.curriculumCode.trim().toUpperCase();
      if (
        this.state.gradingScaleBands.some(
          (b) =>
            b.id !== id &&
            b.deletedAt === null &&
            b.schoolId === schoolId &&
            b.curriculumCode.trim().toUpperCase() === currKey &&
            b.grade.trim().toUpperCase() === nextGrade.toUpperCase()
        )
      ) {
        throw new DbConstraintError(
          'uq_grading_scale_band_grade',
          `Grade "${nextGrade}" already exists for ${currKey}.`
        );
      }
    }
    this.state.gradingScaleBands[idx] = {
      ...current,
      ...patch,
      grade: nextGrade,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.gradingScaleBands[idx];
  }

  public softDeleteGradingScaleBand(
    id: string,
    schoolId: string,
    organizationId: string
  ): GradingScaleBandRecord | null {
    const idx = this.state.gradingScaleBands.findIndex(
      (b) =>
        b.id === id &&
        b.schoolId === schoolId &&
        b.organizationId === organizationId &&
        b.deletedAt === null
    );
    if (idx === -1) return null;
    const now = new Date().toISOString();
    this.state.gradingScaleBands[idx] = {
      ...this.state.gradingScaleBands[idx],
      updatedAt: now,
      deletedAt: now,
    };
    this.flushIfNeeded();
    return this.state.gradingScaleBands[idx];
  }

  public insertAcademicYear(row: AcademicYearRecord): AcademicYearRecord {
    if (!this.state.schools.some((s) => s.id === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null)) {
      throw new DbConstraintError('fk_academic_years_school', 'Composite FK violation: school mismatch.');
    }
    if (row.endDate <= row.startDate) {
      throw new DbConstraintError('chk_academic_year_dates', 'End date must be after start date.');
    }
    if (
      this.state.academicYears.some(
        (y) => y.schoolId === row.schoolId && y.code.toLowerCase() === row.code.toLowerCase() && y.deletedAt === null
      )
    ) {
      throw new DbConstraintError('uq_academic_years_school_code', `Academic year code "${row.code}" already exists.`);
    }
    if (
      this.state.academicYears.some(
        (y) => y.schoolId === row.schoolId && y.name.toLowerCase() === row.name.toLowerCase() && y.deletedAt === null
      )
    ) {
      throw new DbConstraintError('uq_academic_years_school_name', `Academic year "${row.name}" already exists.`);
    }
    if (
      row.isCurrent &&
      this.state.academicYears.some((y) => y.schoolId === row.schoolId && y.isCurrent && y.deletedAt === null)
    ) {
      throw new DbConstraintError(
        'uq_academic_years_one_current',
        'Partial unique index violation: school already has a current academic year.'
      );
    }
    this.state.academicYears.push(row);
    this.flushIfNeeded();
    return row;
  }

  public setCurrentAcademicYear(schoolId: string, organizationId: string, yearId: string): AcademicYearRecord | null {
    const target = this.state.academicYears.find(
      (y) => y.id === yearId && y.schoolId === schoolId && y.organizationId === organizationId && y.deletedAt === null
    );
    if (!target) return null;
    const now = new Date().toISOString();
    for (const y of this.state.academicYears) {
      if (y.schoolId === schoolId && y.deletedAt === null) {
        if (y.id === yearId) {
          y.isCurrent = true;
          y.status = 'ACTIVE';
          y.updatedAt = now;
        } else if (y.isCurrent) {
          y.isCurrent = false;
          y.updatedAt = now;
        }
      }
    }
    this.flushIfNeeded();
    return target;
  }

  public updateAcademicYear(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: {
      code?: string;
      name?: string;
      startDate?: string;
      endDate?: string;
      status?: AcademicYearRecord['status'];
    }
  ): AcademicYearRecord | null {
    const target = this.state.academicYears.find(
      (y) => y.id === id && y.schoolId === schoolId && y.organizationId === organizationId && y.deletedAt === null
    );
    if (!target) return null;
    const nextCode = patch.code !== undefined ? patch.code.trim().toUpperCase() : target.code;
    const nextName = patch.name !== undefined ? patch.name.trim() : target.name;
    const nextStart = patch.startDate ?? target.startDate;
    const nextEnd = patch.endDate ?? target.endDate;
    if (nextEnd <= nextStart) {
      throw new DbConstraintError('chk_academic_year_dates', 'End date must be after start date.');
    }
    if (
      this.state.academicYears.some(
        (y) =>
          y.id !== id &&
          y.schoolId === schoolId &&
          y.code.toLowerCase() === nextCode.toLowerCase() &&
          y.deletedAt === null
      )
    ) {
      throw new DbConstraintError('uq_academic_years_school_code', `Academic year code "${nextCode}" already exists.`);
    }
    if (
      this.state.academicYears.some(
        (y) =>
          y.id !== id &&
          y.schoolId === schoolId &&
          y.name.toLowerCase() === nextName.toLowerCase() &&
          y.deletedAt === null
      )
    ) {
      throw new DbConstraintError('uq_academic_years_school_name', `Academic year "${nextName}" already exists.`);
    }
    target.code = nextCode;
    target.name = nextName;
    target.startDate = nextStart;
    target.endDate = nextEnd;
    if (patch.status !== undefined) {
      target.status = patch.status;
      if (patch.status === 'CLOSED') target.isCurrent = false;
    }
    target.updatedAt = new Date().toISOString();
    this.flushIfNeeded();
    return target;
  }

  public insertTerm(row: TermRecord): TermRecord {
    const yearMatch = this.state.academicYears.find(
      (y) => y.id === row.academicYearId && y.schoolId === row.schoolId && y.organizationId === row.organizationId && y.deletedAt === null
    );
    if (!yearMatch) {
      throw new DbConstraintError('fk_terms_academic_year', 'Composite FK violation: academic year mismatch.');
    }
    if (row.endDate <= row.startDate) {
      throw new DbConstraintError('chk_term_dates', 'Term end date must be after start date.');
    }
    if (
      this.state.terms.some(
        (t) => t.schoolId === row.schoolId && t.code.toLowerCase() === row.code.toLowerCase() && t.deletedAt === null
      )
    ) {
      throw new DbConstraintError('uq_terms_school_code', `Term code "${row.code}" already exists.`);
    }
    if (
      row.isCurrent &&
      this.state.terms.some((t) => t.academicYearId === row.academicYearId && t.isCurrent && t.deletedAt === null)
    ) {
      throw new DbConstraintError(
        'uq_terms_one_current_per_year',
        'Partial unique index violation: academic year already has an active term.'
      );
    }
    this.state.terms.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateTerm(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: {
      code?: string;
      name?: string;
      sequenceOrder?: number;
      startDate?: string;
      endDate?: string;
      status?: TermRecord['status'];
      setCurrent?: boolean;
    }
  ): TermRecord | null {
    const target = this.state.terms.find(
      (t) => t.id === id && t.schoolId === schoolId && t.organizationId === organizationId && t.deletedAt === null
    );
    if (!target) return null;
    const nextCode = patch.code !== undefined ? patch.code.trim().toUpperCase() : target.code;
    const nextStart = patch.startDate ?? target.startDate;
    const nextEnd = patch.endDate ?? target.endDate;
    if (nextEnd <= nextStart) {
      throw new DbConstraintError('chk_term_dates', 'Term end date must be after start date.');
    }
    if (
      this.state.terms.some(
        (t) =>
          t.id !== id &&
          t.schoolId === schoolId &&
          t.code.toLowerCase() === nextCode.toLowerCase() &&
          t.deletedAt === null
      )
    ) {
      throw new DbConstraintError('uq_terms_school_code', `Term code "${nextCode}" already exists.`);
    }
    const now = new Date().toISOString();
    target.code = nextCode;
    if (patch.name !== undefined) target.name = patch.name.trim();
    if (patch.sequenceOrder !== undefined) target.sequenceOrder = patch.sequenceOrder;
    target.startDate = nextStart;
    target.endDate = nextEnd;
    if (patch.setCurrent) {
      for (const t of this.state.terms) {
        if (t.academicYearId === target.academicYearId && t.deletedAt === null && t.id !== target.id && t.isCurrent) {
          t.isCurrent = false;
          t.updatedAt = now;
        }
      }
      target.isCurrent = true;
    }
    if (patch.status) {
      target.status = patch.status;
      if (patch.status === 'CLOSED') target.isCurrent = false;
    }
    target.updatedAt = now;
    this.flushIfNeeded();
    return target;
  }

  public insertGradeLevel(row: GradeLevelRecord): GradeLevelRecord {
    if (!this.state.schools.some((s) => s.id === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null)) {
      throw new DbConstraintError('fk_grade_levels_school', 'Composite FK violation: school mismatch.');
    }
    const normCode = row.code.trim().toUpperCase();
    if (this.state.gradeLevels.some((g) => g.schoolId === row.schoolId && g.code.toUpperCase() === normCode && g.deletedAt === null)) {
      throw new DbConstraintError('uq_grade_levels_school_code', `Grade code "${normCode}" already exists.`);
    }
    const copy: GradeLevelRecord = { ...row, code: normCode, status: row.status ?? 'ACTIVE' };
    this.state.gradeLevels.push(copy);
    this.flushIfNeeded();
    return copy;
  }

  public insertClass(row: ClassRecord): ClassRecord {
    const campusMatch = this.state.campuses.find(
      (c) => c.id === row.campusId && c.schoolId === row.schoolId && c.organizationId === row.organizationId && c.deletedAt === null
    );
    if (!campusMatch) {
      throw new DbConstraintError('fk_classes_campus_scope', 'Composite FK violation: campus mismatch.');
    }
    const gradeMatch = this.state.gradeLevels.find(
      (g) => g.id === row.gradeLevelId && g.schoolId === row.schoolId && g.organizationId === row.organizationId && g.deletedAt === null
    );
    if (!gradeMatch) {
      throw new DbConstraintError('fk_classes_grade_scope', 'Composite FK violation: grade level mismatch.');
    }
    const normCode = row.code.trim().toUpperCase();
    if (this.state.classes.some((c) => c.campusId === row.campusId && c.code.toUpperCase() === normCode && c.deletedAt === null)) {
      throw new DbConstraintError('uq_classes_campus_code', `Class code "${normCode}" already exists on this campus.`);
    }
    const copy = { ...row, code: normCode };
    this.state.classes.push(copy);
    this.flushIfNeeded();
    return copy;
  }

  public insertSubject(row: SubjectRecord): SubjectRecord {
    if (!this.state.schools.some((s) => s.id === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null)) {
      throw new DbConstraintError('fk_subjects_school', 'Composite FK violation: school mismatch.');
    }
    const normCode = row.code.trim().toUpperCase();
    if (this.state.subjects.some((s) => s.schoolId === row.schoolId && s.code.toUpperCase() === normCode && s.deletedAt === null)) {
      throw new DbConstraintError('uq_subjects_school_code', `Subject code "${normCode}" already exists.`);
    }
    const copy = { ...row, code: normCode };
    this.state.subjects.push(copy);
    this.flushIfNeeded();
    return copy;
  }

  public updateGradeLevel(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: {
      name?: string;
      code?: string;
      curriculumCode?: GradeLevelRecord['curriculumCode'];
      sequenceOrder?: number;
      status?: GradeLevelRecord['status'];
    }
  ): GradeLevelRecord | null {
    const target = this.state.gradeLevels.find(
      (g) => g.id === id && g.schoolId === schoolId && g.organizationId === organizationId && g.deletedAt === null
    );
    if (!target) return null;
    const nextCode = patch.code !== undefined ? patch.code.trim().toUpperCase() : target.code;
    if (
      this.state.gradeLevels.some(
        (g) => g.id !== id && g.schoolId === schoolId && g.code.toUpperCase() === nextCode && g.deletedAt === null
      )
    ) {
      throw new DbConstraintError('uq_grade_levels_school_code', `Grade code "${nextCode}" already exists.`);
    }
    target.code = nextCode;
    if (patch.name !== undefined) target.name = patch.name.trim();
    if (patch.curriculumCode !== undefined) target.curriculumCode = patch.curriculumCode;
    if (patch.sequenceOrder !== undefined) target.sequenceOrder = patch.sequenceOrder;
    if (patch.status !== undefined) {
      target.status = patch.status;
    } else if (!target.status) {
      target.status = 'ACTIVE';
    }
    this.flushIfNeeded();
    return target;
  }

  public updateClass(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: {
      campusId?: string;
      gradeLevelId?: string;
      name?: string;
      streamName?: string | null;
      code?: string;
      capacity?: number | null;
      status?: ClassRecord['status'];
    }
  ): ClassRecord | null {
    const target = this.state.classes.find(
      (c) => c.id === id && c.schoolId === schoolId && c.organizationId === organizationId && c.deletedAt === null
    );
    if (!target) return null;
    const nextCampusId = patch.campusId ?? target.campusId;
    const nextGradeId = patch.gradeLevelId ?? target.gradeLevelId;
    const nextCode = patch.code !== undefined ? patch.code.trim().toUpperCase() : target.code;

    if (
      !this.state.campuses.some(
        (c) => c.id === nextCampusId && c.schoolId === schoolId && c.organizationId === organizationId && c.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_classes_campus_scope', 'Composite FK violation: campus mismatch.');
    }
    if (
      !this.state.gradeLevels.some(
        (g) => g.id === nextGradeId && g.schoolId === schoolId && g.organizationId === organizationId && g.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_classes_grade_scope', 'Composite FK violation: grade level mismatch.');
    }
    if (
      this.state.classes.some(
        (c) =>
          c.id !== id &&
          c.campusId === nextCampusId &&
          c.code.toUpperCase() === nextCode &&
          c.deletedAt === null
      )
    ) {
      throw new DbConstraintError('uq_classes_campus_code', `Class code "${nextCode}" already exists on this campus.`);
    }
    target.campusId = nextCampusId;
    target.gradeLevelId = nextGradeId;
    target.code = nextCode;
    if (patch.name !== undefined) target.name = patch.name.trim();
    if (patch.streamName !== undefined) target.streamName = patch.streamName?.trim() || null;
    if (patch.capacity !== undefined) target.capacity = patch.capacity;
    if (patch.status !== undefined) target.status = patch.status;
    target.updatedAt = new Date().toISOString();
    this.flushIfNeeded();
    return target;
  }

  public updateSubject(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: {
      name?: string;
      code?: string;
      curriculumCode?: SubjectRecord['curriculumCode'];
      syllabusRef?: string | null;
      isElective?: boolean;
      status?: SubjectRecord['status'];
    }
  ): SubjectRecord | null {
    const target = this.state.subjects.find(
      (s) => s.id === id && s.schoolId === schoolId && s.organizationId === organizationId && s.deletedAt === null
    );
    if (!target) return null;
    const nextCode = patch.code !== undefined ? patch.code.trim().toUpperCase() : target.code;
    if (
      this.state.subjects.some(
        (s) => s.id !== id && s.schoolId === schoolId && s.code.toUpperCase() === nextCode && s.deletedAt === null
      )
    ) {
      throw new DbConstraintError('uq_subjects_school_code', `Subject code "${nextCode}" already exists.`);
    }
    target.code = nextCode;
    if (patch.name !== undefined) target.name = patch.name.trim();
    if (patch.curriculumCode !== undefined) target.curriculumCode = patch.curriculumCode;
    if (patch.syllabusRef !== undefined) target.syllabusRef = patch.syllabusRef?.trim() || null;
    if (patch.isElective !== undefined) target.isElective = patch.isElective;
    if (patch.status !== undefined) target.status = patch.status;
    target.updatedAt = new Date().toISOString();
    this.flushIfNeeded();
    return target;
  }

  public updateEnrollmentNotes(
    id: string,
    schoolId: string,
    organizationId: string,
    notes: string | null
  ): StudentEnrollmentRecord | null {
    const target = this.state.studentEnrollments.find(
      (e) => e.id === id && e.schoolId === schoolId && e.organizationId === organizationId
    );
    if (!target) return null;
    target.notes = notes?.trim() || null;
    target.updatedAt = new Date().toISOString();
    this.flushIfNeeded();
    return target;
  }

  public insertStudentEnrollment(row: StudentEnrollmentRecord): StudentEnrollmentRecord {
    if (!this.state.campuses.some((c) => c.id === row.campusId && c.schoolId === row.schoolId && c.organizationId === row.organizationId && c.deletedAt === null)) {
      throw new DbConstraintError('fk_enroll_campus_scope', 'Composite FK violation: campus mismatch.');
    }
    if (!this.state.students.some((s) => s.id === row.studentId && s.schoolId === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null)) {
      throw new DbConstraintError('fk_enroll_student_scope', 'Composite FK violation: student mismatch.');
    }
    if (!this.state.academicYears.some((y) => y.id === row.academicYearId && y.schoolId === row.schoolId && y.organizationId === row.organizationId && y.deletedAt === null)) {
      throw new DbConstraintError('fk_enroll_year_scope', 'Composite FK violation: academic year mismatch.');
    }
    if (!this.state.classes.some((c) => c.id === row.classId && c.schoolId === row.schoolId && c.organizationId === row.organizationId && c.campusId === row.campusId && c.deletedAt === null)) {
      throw new DbConstraintError('fk_enroll_class_scope', 'Composite FK violation: class does not match campus/school/organization.');
    }
    if (
      row.status === 'ENROLLED' &&
      this.state.studentEnrollments.some(
        (e) => e.studentId === row.studentId && e.academicYearId === row.academicYearId && e.status === 'ENROLLED' && e.endedAt === null
      )
    ) {
      throw new DbConstraintError(
        'uq_student_active_enrollment_per_year',
        'Student already has an active enrollment in this academic year.'
      );
    }
    this.state.studentEnrollments.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateStudentEnrollment(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<StudentEnrollmentRecord>
  ): StudentEnrollmentRecord | null {
    const idx = this.state.studentEnrollments.findIndex(
      (e) => e.id === id && e.schoolId === schoolId && e.organizationId === organizationId
    );
    if (idx === -1) return null;
    this.state.studentEnrollments[idx] = {
      ...this.state.studentEnrollments[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.studentEnrollments[idx];
  }

  // ---- Decoupled Placement, Term Enrollment, Course Enrollment & Status Audit Writes ----
  public insertPlacement(row: PlacementRecord): PlacementRecord {
    if (
      !this.state.campuses.some(
        (c) =>
          c.id === row.campusId &&
          c.schoolId === row.schoolId &&
          c.organizationId === row.organizationId &&
          c.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_placements_campus_scope', 'Composite FK violation: campus mismatch.');
    }
    if (
      !this.state.students.some(
        (s) =>
          s.id === row.studentId &&
          s.schoolId === row.schoolId &&
          s.organizationId === row.organizationId &&
          s.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_placements_student_scope', 'Composite FK violation: student mismatch.');
    }
    if (
      !this.state.academicYears.some(
        (y) =>
          y.id === row.academicYearId &&
          y.schoolId === row.schoolId &&
          y.organizationId === row.organizationId &&
          y.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_placements_year_scope', 'Composite FK violation: academic year mismatch.');
    }
    if (
      row.gradeLevelId &&
      !this.state.gradeLevels.some(
        (g) =>
          g.id === row.gradeLevelId &&
          g.schoolId === row.schoolId &&
          g.organizationId === row.organizationId &&
          g.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_placements_grade_scope', 'Composite FK violation: grade level mismatch.');
    }
    if (
      row.classId &&
      !this.state.classes.some(
        (c) =>
          c.id === row.classId &&
          c.schoolId === row.schoolId &&
          c.organizationId === row.organizationId &&
          c.campusId === row.campusId &&
          c.deletedAt === null
      )
    ) {
      throw new DbConstraintError(
        'fk_placements_class_scope',
        'Composite FK violation: class does not match campus/school/organization.'
      );
    }
    if (
      row.status === 'ASSIGNED' &&
      row.endedAt === null &&
      this.state.placements.some(
        (p) =>
          p.schoolId === row.schoolId &&
          p.studentId === row.studentId &&
          p.academicYearId === row.academicYearId &&
          p.status === 'ASSIGNED' &&
          p.endedAt === null
      )
    ) {
      throw new DbConstraintError(
        'uq_placements_one_assigned_per_year',
        'Student already has an active ASSIGNED placement in this academic year.'
      );
    }
    this.state.placements.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updatePlacement(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<PlacementRecord>
  ): PlacementRecord | null {
    const idx = this.state.placements.findIndex(
      (p) => p.id === id && p.schoolId === schoolId && p.organizationId === organizationId
    );
    if (idx === -1) return null;
    const current = this.state.placements[idx];
    const nextStatus = patch.status ?? current.status;
    const nextEndedAt = patch.endedAt !== undefined ? patch.endedAt : current.endedAt;
    if (
      nextStatus === 'ASSIGNED' &&
      nextEndedAt === null &&
      this.state.placements.some(
        (p) =>
          p.id !== id &&
          p.schoolId === schoolId &&
          p.studentId === current.studentId &&
          p.academicYearId === current.academicYearId &&
          p.status === 'ASSIGNED' &&
          p.endedAt === null
      )
    ) {
      throw new DbConstraintError(
        'uq_placements_one_assigned_per_year',
        'Student already has an active ASSIGNED placement in this academic year.'
      );
    }
    this.state.placements[idx] = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.placements[idx];
  }

  public insertTermEnrollment(row: TermEnrollmentRecord): TermEnrollmentRecord {
    if (
      !this.state.campuses.some(
        (c) =>
          c.id === row.campusId &&
          c.schoolId === row.schoolId &&
          c.organizationId === row.organizationId &&
          c.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_term_enroll_campus_scope', 'Composite FK violation: campus mismatch.');
    }
    if (
      !this.state.students.some(
        (s) =>
          s.id === row.studentId &&
          s.schoolId === row.schoolId &&
          s.organizationId === row.organizationId &&
          s.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_term_enroll_student_scope', 'Composite FK violation: student mismatch.');
    }
    if (
      !this.state.placements.some(
        (p) =>
          p.id === row.placementId &&
          p.schoolId === row.schoolId &&
          p.organizationId === row.organizationId &&
          p.studentId === row.studentId
      )
    ) {
      throw new DbConstraintError('fk_term_enroll_placement_scope', 'Composite FK violation: placement mismatch.');
    }
    if (
      !this.state.terms.some(
        (t) =>
          t.id === row.termId &&
          t.schoolId === row.schoolId &&
          t.organizationId === row.organizationId &&
          t.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_term_enroll_term_scope', 'Composite FK violation: term mismatch.');
    }
    if (
      this.state.termEnrollments.some(
        (t) =>
          t.schoolId === row.schoolId &&
          t.studentId === row.studentId &&
          t.termId === row.termId
      )
    ) {
      throw new DbConstraintError(
        'uq_term_enrollments_student_term',
        'Student already has an enrollment record for this term.'
      );
    }
    this.state.termEnrollments.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateTermEnrollment(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<TermEnrollmentRecord>
  ): TermEnrollmentRecord | null {
    const idx = this.state.termEnrollments.findIndex(
      (t) => t.id === id && t.schoolId === schoolId && t.organizationId === organizationId
    );
    if (idx === -1) return null;
    this.state.termEnrollments[idx] = {
      ...this.state.termEnrollments[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.termEnrollments[idx];
  }

  public insertCourseEnrollment(row: CourseEnrollmentRecord): CourseEnrollmentRecord {
    if (
      !this.state.students.some(
        (s) =>
          s.id === row.studentId &&
          s.schoolId === row.schoolId &&
          s.organizationId === row.organizationId &&
          s.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_course_enroll_student_scope', 'Composite FK violation: student mismatch.');
    }
    if (
      !this.state.termEnrollments.some(
        (t) =>
          t.id === row.termEnrollmentId &&
          t.schoolId === row.schoolId &&
          t.organizationId === row.organizationId &&
          t.studentId === row.studentId
      )
    ) {
      throw new DbConstraintError('fk_course_enroll_term_scope', 'Composite FK violation: term enrollment mismatch.');
    }
    if (
      !this.state.subjects.some(
        (sub) =>
          sub.id === row.subjectId &&
          sub.schoolId === row.schoolId &&
          sub.organizationId === row.organizationId &&
          sub.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_course_enroll_subject_scope', 'Composite FK violation: subject mismatch.');
    }
    if (
      this.state.courseEnrollments.some(
        (c) =>
          c.schoolId === row.schoolId &&
          c.termEnrollmentId === row.termEnrollmentId &&
          c.subjectId === row.subjectId
      )
    ) {
      throw new DbConstraintError(
        'uq_course_enrollments_term_subject',
        'Student is already enrolled in this subject for the selected term.'
      );
    }
    this.state.courseEnrollments.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateCourseEnrollment(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<CourseEnrollmentRecord>
  ): CourseEnrollmentRecord | null {
    const idx = this.state.courseEnrollments.findIndex(
      (c) => c.id === id && c.schoolId === schoolId && c.organizationId === organizationId
    );
    if (idx === -1) return null;
    this.state.courseEnrollments[idx] = {
      ...this.state.courseEnrollments[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.courseEnrollments[idx];
  }

  public insertStatusAuditLog(row: StatusAuditLogRecord): StatusAuditLogRecord {
    const frozen = Object.freeze({ ...row }) as StatusAuditLogRecord;
    this.state.statusAuditLogs.push(frozen);
    this.flushIfNeeded();
    return row;
  }

  public insertStudentAssignment(row: StudentAssignmentRecord): StudentAssignmentRecord {
    if (
      !this.state.campuses.some(
        (c) =>
          c.id === row.campusId &&
          c.schoolId === row.schoolId &&
          c.organizationId === row.organizationId &&
          c.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_assignment_campus_scope', 'Composite FK violation: campus mismatch.');
    }
    if (
      !this.state.academicYears.some(
        (y) =>
          y.id === row.academicYearId &&
          y.schoolId === row.schoolId &&
          y.organizationId === row.organizationId &&
          y.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_assignment_year_scope', 'Composite FK violation: academic year mismatch.');
    }
    if (
      !this.state.gradeLevels.some(
        (g) =>
          g.id === row.gradeLevelId &&
          g.schoolId === row.schoolId &&
          g.organizationId === row.organizationId &&
          g.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_assignment_grade_scope', 'Composite FK violation: grade level mismatch.');
    }
    if (
      row.classId &&
      !this.state.classes.some(
        (c) =>
          c.id === row.classId &&
          c.schoolId === row.schoolId &&
          c.organizationId === row.organizationId &&
          c.campusId === row.campusId &&
          c.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_assignment_class_scope', 'Composite FK violation: class mismatch.');
    }
    this.state.studentAssignments.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateStudentAssignment(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<StudentAssignmentRecord>
  ): StudentAssignmentRecord | null {
    const idx = this.state.studentAssignments.findIndex(
      (a) => a.id === id && a.schoolId === schoolId && a.organizationId === organizationId && a.deletedAt === null
    );
    if (idx === -1) return null;
    this.state.studentAssignments[idx] = {
      ...this.state.studentAssignments[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.studentAssignments[idx];
  }

  public upsertStudentAssignmentSubmission(
    row: StudentAssignmentSubmissionRecord
  ): StudentAssignmentSubmissionRecord {
    const idx = this.state.studentAssignmentSubmissions.findIndex(
      (s) =>
        s.assignmentId === row.assignmentId &&
        s.studentId === row.studentId &&
        s.schoolId === row.schoolId &&
        s.organizationId === row.organizationId
    );
    if (idx === -1) {
      this.state.studentAssignmentSubmissions.push(row);
      this.flushIfNeeded();
      return row;
    }
    this.state.studentAssignmentSubmissions[idx] = {
      ...this.state.studentAssignmentSubmissions[idx],
      ...row,
      id: this.state.studentAssignmentSubmissions[idx].id,
      createdAt: this.state.studentAssignmentSubmissions[idx].createdAt,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.studentAssignmentSubmissions[idx];
  }

  public generateNextStaffNumber(schoolId: string): string {
    const school = this.state.schools.find((s) => s.id === schoolId && s.deletedAt === null);
    const codePrefix =
      school?.code
        ?.trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 6) || 'SCH';
    const prefix = `${codePrefix}-STF-`;
    let maxSeq = 0;
    const existing = new Set<string>();

    for (const s of this.state.staffProfiles) {
      if (s.schoolId !== schoolId) continue;
      const num = s.staffNumber?.trim().toUpperCase();
      if (!num) continue;
      existing.add(num);
      const match = num.match(/-(\d+)$/);
      if (match) {
        const parsed = Number.parseInt(match[1], 10);
        if (Number.isFinite(parsed) && parsed > maxSeq) {
          maxSeq = parsed;
        }
      }
    }

    let next = maxSeq + 1;
    let candidate = `${prefix}${String(next).padStart(3, '0')}`;
    while (existing.has(candidate.toUpperCase())) {
      next += 1;
      candidate = `${prefix}${String(next).padStart(3, '0')}`;
    }
    return candidate;
  }

  public insertStaffProfile(row: StaffProfileRecord): StaffProfileRecord {
    if (!this.state.campuses.some((c) => c.id === row.campusId && c.schoolId === row.schoolId && c.organizationId === row.organizationId && c.deletedAt === null)) {
      throw new DbConstraintError('fk_staff_campus_scope', 'Composite FK violation: campus mismatch.');
    }
    const normNo = row.staffNumber.trim().toUpperCase();
    if (this.state.staffProfiles.some((s) => s.schoolId === row.schoolId && s.staffNumber.toUpperCase() === normNo && s.deletedAt === null)) {
      throw new DbConstraintError('uq_staff_school_number', `Staff number "${normNo}" already exists in this school.`);
    }
    const copy = { ...row, staffNumber: normNo };
    this.state.staffProfiles.push(copy);
    this.flushIfNeeded();
    return copy;
  }

  public updateStaffProfile(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<StaffProfileRecord>
  ): StaffProfileRecord | null {
    const idx = this.state.staffProfiles.findIndex(
      (s) => s.id === id && s.schoolId === schoolId && s.organizationId === organizationId && s.deletedAt === null
    );
    if (idx === -1) return null;
    if (patch.campusId) {
      if (!this.state.campuses.some((c) => c.id === patch.campusId && c.schoolId === schoolId && c.organizationId === organizationId && c.deletedAt === null)) {
        throw new DbConstraintError('fk_staff_campus_scope', 'Target campus does not belong to this school and organization.');
      }
    }
    this.state.staffProfiles[idx] = {
      ...this.state.staffProfiles[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.staffProfiles[idx];
  }

  public restoreStaffProfile(
    id: string,
    schoolId: string,
    organizationId: string
  ): StaffProfileRecord | null {
    const idx = this.state.staffProfiles.findIndex(
      (s) => s.id === id && s.schoolId === schoolId && s.organizationId === organizationId && s.deletedAt !== null
    );
    if (idx === -1) return null;
    const target = this.state.staffProfiles[idx];
    const campusMatch = this.state.campuses.find(
      (c) =>
        c.id === target.campusId &&
        c.schoolId === schoolId &&
        c.organizationId === organizationId &&
        c.deletedAt === null
    );
    if (!campusMatch) {
      throw new DbConstraintError(
        'fk_staff_campus_scope',
        'Cannot reactivate staff profile because their assigned campus is archived or unavailable.'
      );
    }
    const normNo = target.staffNumber.trim().toUpperCase();
    const dup = this.state.staffProfiles.some(
      (s) =>
        s.id !== target.id &&
        s.schoolId === schoolId &&
        s.staffNumber.toUpperCase() === normNo &&
        s.deletedAt === null
    );
    if (dup) {
      throw new DbConstraintError(
        'uq_staff_school_number',
        `Cannot reactivate staff profile: staff number "${normNo}" is already assigned to an active staff member in this school.`
      );
    }
    this.state.staffProfiles[idx] = {
      ...target,
      deletedAt: null,
      status: 'ACTIVE',
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.staffProfiles[idx];
  }

  public insertTeacherAssignment(row: TeacherAssignmentRecord): TeacherAssignmentRecord {
    if (!this.state.campuses.some((c) => c.id === row.campusId && c.schoolId === row.schoolId && c.organizationId === row.organizationId && c.deletedAt === null)) {
      throw new DbConstraintError('fk_ta_campus_scope', 'Composite FK violation: campus mismatch.');
    }
    if (!this.state.staffProfiles.some((s) => s.id === row.staffId && s.schoolId === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null)) {
      throw new DbConstraintError('fk_ta_staff_scope', 'Composite FK violation: staff mismatch.');
    }
    if (!this.state.academicYears.some((y) => y.id === row.academicYearId && y.schoolId === row.schoolId && y.organizationId === row.organizationId && y.deletedAt === null)) {
      throw new DbConstraintError('fk_ta_year_scope', 'Composite FK violation: academic year mismatch.');
    }
    if (!this.state.classes.some((c) => c.id === row.classId && c.schoolId === row.schoolId && c.organizationId === row.organizationId && c.campusId === row.campusId && c.deletedAt === null)) {
      throw new DbConstraintError('fk_ta_class_scope', 'Composite FK violation: class mismatch.');
    }
    if (row.subjectId) {
      if (!this.state.subjects.some((s) => s.id === row.subjectId && s.schoolId === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null)) {
        throw new DbConstraintError('fk_ta_subject_scope', 'Composite FK violation: subject mismatch.');
      }
    }
    const dup = this.state.teacherAssignments.some(
      (a) =>
        a.staffId === row.staffId &&
        a.academicYearId === row.academicYearId &&
        a.classId === row.classId &&
        (a.subjectId ?? null) === (row.subjectId ?? null) &&
        a.roleType === row.roleType &&
        a.deletedAt === null
    );
    if (dup) {
      throw new DbConstraintError('uq_teacher_assignment', 'This teacher assignment already exists.');
    }
    this.state.teacherAssignments.push(row);
    this.flushIfNeeded();
    return row;
  }

  public softDeleteTeacherAssignment(id: string, schoolId: string, organizationId: string): boolean {
    const row = this.state.teacherAssignments.find(
      (a) => a.id === id && a.schoolId === schoolId && a.organizationId === organizationId && a.deletedAt === null
    );
    if (!row) return false;
    row.deletedAt = new Date().toISOString();
    this.flushIfNeeded();
    return true;
  }

  // ---- Medical History & Sick Off / Leave RLS Reads & Constraint-Enforced Writes ----
  public selectMedicalHistory(): MedicalHistoryEntry[] {
    return this.state.medicalHistoryEntries.filter(
      (e) => e.deletedAt === null && this.organizationVisible(e.organizationId)
    );
  }

  public insertMedicalHistory(row: MedicalHistoryEntry): MedicalHistoryEntry {
    if (
      !this.state.campuses.some(
        (c) =>
          c.id === row.campusId &&
          c.schoolId === row.schoolId &&
          c.organizationId === row.organizationId &&
          c.deletedAt === null
      )
    ) {
      throw new DbConstraintError(
        'fk_medical_history_campus_scope',
        'Composite FK violation: campus mismatch.'
      );
    }
    this.state.medicalHistoryEntries.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateMedicalHistory(
    id: string,
    schoolId: string,
    organizationId: string,
    subjectType: 'STUDENT' | 'STAFF',
    subjectId: string,
    patch: Partial<
      Pick<
        MedicalHistoryEntry,
        'category' | 'title' | 'recordedDate' | 'severity' | 'status' | 'providerName' | 'details'
      >
    >
  ): MedicalHistoryEntry | null {
    const idx = this.state.medicalHistoryEntries.findIndex(
      (e) =>
        e.id === id &&
        e.schoolId === schoolId &&
        e.organizationId === organizationId &&
        e.subjectType === subjectType &&
        e.subjectId === subjectId &&
        e.deletedAt === null
    );
    if (idx === -1) return null;
    this.state.medicalHistoryEntries[idx] = {
      ...this.state.medicalHistoryEntries[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.medicalHistoryEntries[idx];
  }

  public softDeleteMedicalHistory(
    id: string,
    schoolId: string,
    organizationId: string,
    subjectType: 'STUDENT' | 'STAFF',
    subjectId: string
  ): MedicalHistoryEntry | null {
    const idx = this.state.medicalHistoryEntries.findIndex(
      (e) =>
        e.id === id &&
        e.schoolId === schoolId &&
        e.organizationId === organizationId &&
        e.subjectType === subjectType &&
        e.subjectId === subjectId &&
        e.deletedAt === null
    );
    if (idx === -1) return null;
    const now = new Date().toISOString();
    this.state.medicalHistoryEntries[idx] = {
      ...this.state.medicalHistoryEntries[idx],
      deletedAt: now,
      updatedAt: now,
    };
    this.flushIfNeeded();
    return this.state.medicalHistoryEntries[idx];
  }

  public selectMedicalLeaves(): MedicalLeaveRecord[] {
    return this.state.medicalLeaveRecords.filter(
      (l) => l.deletedAt === null && this.organizationVisible(l.organizationId)
    );
  }

  public insertMedicalLeave(row: MedicalLeaveRecord): MedicalLeaveRecord {
    if (
      !this.state.campuses.some(
        (c) =>
          c.id === row.campusId &&
          c.schoolId === row.schoolId &&
          c.organizationId === row.organizationId &&
          c.deletedAt === null
      )
    ) {
      throw new DbConstraintError(
        'fk_medical_leave_campus_scope',
        'Composite FK violation: campus mismatch.'
      );
    }
    if (row.endDate < row.startDate) {
      throw new DbConstraintError(
        'chk_medical_leave_dates',
        'Leave end date cannot be before start date.'
      );
    }
    this.state.medicalLeaveRecords.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateMedicalLeave(
    id: string,
    schoolId: string,
    organizationId: string,
    subjectType: 'STUDENT' | 'STAFF',
    subjectId: string,
    patch: Partial<
      Pick<
        MedicalLeaveRecord,
        | 'leaveType'
        | 'startDate'
        | 'endDate'
        | 'daysCount'
        | 'status'
        | 'reason'
        | 'facilityOrDoctor'
        | 'referenceNumber'
        | 'notes'
        | 'approvedByName'
      >
    >
  ): MedicalLeaveRecord | null {
    const idx = this.state.medicalLeaveRecords.findIndex(
      (l) =>
        l.id === id &&
        l.schoolId === schoolId &&
        l.organizationId === organizationId &&
        l.subjectType === subjectType &&
        l.subjectId === subjectId &&
        l.deletedAt === null
    );
    if (idx === -1) return null;
    const nextStart = patch.startDate ?? this.state.medicalLeaveRecords[idx].startDate;
    const nextEnd = patch.endDate ?? this.state.medicalLeaveRecords[idx].endDate;
    if (nextEnd < nextStart) {
      throw new DbConstraintError(
        'chk_medical_leave_dates',
        'Leave end date cannot be before start date.'
      );
    }
    this.state.medicalLeaveRecords[idx] = {
      ...this.state.medicalLeaveRecords[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.medicalLeaveRecords[idx];
  }

  public softDeleteMedicalLeave(
    id: string,
    schoolId: string,
    organizationId: string,
    subjectType: 'STUDENT' | 'STAFF',
    subjectId: string
  ): MedicalLeaveRecord | null {
    const idx = this.state.medicalLeaveRecords.findIndex(
      (l) =>
        l.id === id &&
        l.schoolId === schoolId &&
        l.organizationId === organizationId &&
        l.subjectType === subjectType &&
        l.subjectId === subjectId &&
        l.deletedAt === null
    );
    if (idx === -1) return null;
    const now = new Date().toISOString();
    this.state.medicalLeaveRecords[idx] = {
      ...this.state.medicalLeaveRecords[idx],
      deletedAt: now,
      updatedAt: now,
    };
    this.flushIfNeeded();
    return this.state.medicalLeaveRecords[idx];
  }

  // ---- Admissions / Applicants constraint-enforced writes ----
  public selectApplicants(includeArchived = false): ApplicantRecord[] {
    return this.state.applicants.filter(
      (a) =>
        (includeArchived || a.deletedAt === null) &&
        this.organizationVisible(a.organizationId)
    );
  }

  public insertApplicant(row: ApplicantRecord): ApplicantRecord {
    const campusMatch = this.state.campuses.find(
      (c) =>
        c.id === row.campusId &&
        c.schoolId === row.schoolId &&
        c.organizationId === row.organizationId &&
        c.deletedAt === null
    );
    if (!campusMatch) {
      throw new DbConstraintError(
        'fk_applicants_campus_scope',
        'Composite FK violation: target branch does not belong to this school.'
      );
    }
    if (
      this.state.applicants.some(
        (a) =>
          a.schoolId === row.schoolId &&
          a.applicationNumber.toUpperCase() === row.applicationNumber.toUpperCase() &&
          a.deletedAt === null
      )
    ) {
      throw new DbConstraintError(
        'uq_applicants_school_number',
        'Application number already exists in this school.'
      );
    }
    this.state.applicants.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateApplicant(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<ApplicantRecord>
  ): ApplicantRecord | null {
    const idx = this.state.applicants.findIndex(
      (a) =>
        a.id === id &&
        a.schoolId === schoolId &&
        a.organizationId === organizationId &&
        a.deletedAt === null
    );
    if (idx === -1) return null;
    if (patch.campusId && patch.campusId !== this.state.applicants[idx].campusId) {
      const campusMatch = this.state.campuses.find(
        (c) =>
          c.id === patch.campusId &&
          c.schoolId === schoolId &&
          c.organizationId === organizationId &&
          c.deletedAt === null
      );
      if (!campusMatch) {
        throw new DbConstraintError(
          'fk_applicants_campus_scope',
          'Composite FK violation: target branch does not belong to this school.'
        );
      }
    }
    this.state.applicants[idx] = {
      ...this.state.applicants[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.applicants[idx];
  }

  public selectApplicantWorkflowEvents(): ApplicantWorkflowEvent[] {
    return this.state.applicantWorkflowEvents.filter((e) =>
      this.organizationVisible(e.organizationId)
    );
  }

  public insertApplicantWorkflowEvent(row: ApplicantWorkflowEvent): ApplicantWorkflowEvent {
    const applicantExists = this.state.applicants.some(
      (a) =>
        a.id === row.applicantId &&
        a.schoolId === row.schoolId &&
        a.organizationId === row.organizationId
    );
    if (!applicantExists) {
      throw new DbConstraintError(
        'fk_applicant_workflow_applicant',
        'Referenced applicant does not exist in this school.'
      );
    }
    this.state.applicantWorkflowEvents.push(Object.freeze({ ...row }) as ApplicantWorkflowEvent);
    this.flushIfNeeded();
    return row;
  }

  // ---- Billing RLS Reads, Sequences & Constraint-Enforced Writes ----
  public selectFeeSchedules(): FeeScheduleRecord[] {
    return this.state.feeSchedules.filter(
      (f) => f.deletedAt === null && this.organizationVisible(f.organizationId)
    );
  }

  public insertFeeSchedule(row: FeeScheduleRecord): FeeScheduleRecord {
    if (
      !this.state.academicYears.some(
        (y) =>
          y.id === row.academicYearId &&
          y.schoolId === row.schoolId &&
          y.organizationId === row.organizationId &&
          y.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_fee_schedule_year_scope', 'Academic year mismatch.');
    }
    this.state.feeSchedules.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateFeeSchedule(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<FeeScheduleRecord>
  ): FeeScheduleRecord | null {
    const idx = this.state.feeSchedules.findIndex(
      (f) =>
        f.id === id &&
        f.schoolId === schoolId &&
        f.organizationId === organizationId &&
        f.deletedAt === null
    );
    if (idx === -1) return null;
    this.state.feeSchedules[idx] = {
      ...this.state.feeSchedules[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.feeSchedules[idx];
  }

  public softDeleteFeeSchedule(id: string, schoolId: string, organizationId: string): boolean {
    const row = this.state.feeSchedules.find(
      (f) =>
        f.id === id &&
        f.schoolId === schoolId &&
        f.organizationId === organizationId &&
        f.deletedAt === null
    );
    if (!row) return false;
    const now = new Date().toISOString();
    row.deletedAt = now;
    row.updatedAt = now;
    this.flushIfNeeded();
    return true;
  }

  public generateNextInvoiceNumber(schoolId: string, invoiceType: InvoiceType): string {
    const year = new Date().getFullYear();
    const prefix = invoiceType === 'SUPPLEMENTAL_TRANSFER' ? `INV-SUP-${year}-` : `INV-${year}-`;
    let maxSeq = 0;
    const existing = new Set<string>();
    for (const inv of this.state.invoices) {
      if (inv.schoolId !== schoolId) continue;
      const num = inv.invoiceNumber.toUpperCase();
      existing.add(num);
      if (!num.startsWith(prefix)) continue;
      const parsed = Number.parseInt(num.slice(prefix.length), 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
    }
    let next = maxSeq + 1;
    let candidate = `${prefix}${String(next).padStart(4, '0')}`;
    while (existing.has(candidate)) {
      next += 1;
      candidate = `${prefix}${String(next).padStart(4, '0')}`;
    }
    return candidate;
  }

  public generateNextCreditNoteNumber(schoolId: string): string {
    const year = new Date().getFullYear();
    const prefix = `CN-${year}-`;
    let maxSeq = 0;
    const existing = new Set<string>();
    for (const cn of this.state.creditNotes) {
      if (cn.schoolId !== schoolId) continue;
      const num = cn.creditNoteNumber.toUpperCase();
      existing.add(num);
      if (!num.startsWith(prefix)) continue;
      const parsed = Number.parseInt(num.slice(prefix.length), 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
    }
    let next = maxSeq + 1;
    let candidate = `${prefix}${String(next).padStart(4, '0')}`;
    while (existing.has(candidate)) {
      next += 1;
      candidate = `${prefix}${String(next).padStart(4, '0')}`;
    }
    return candidate;
  }

  public generateNextReceiptNumber(schoolId: string): string {
    const year = new Date().getFullYear();
    const prefix = `RCT-${year}-`;
    let maxSeq = 0;
    const existing = new Set<string>();
    for (const p of this.state.invoicePayments) {
      if (p.schoolId !== schoolId) continue;
      const num = p.receiptNumber.toUpperCase();
      existing.add(num);
      if (!num.startsWith(prefix)) continue;
      const parsed = Number.parseInt(num.slice(prefix.length), 10);
      if (Number.isFinite(parsed) && parsed > maxSeq) maxSeq = parsed;
    }
    let next = maxSeq + 1;
    let candidate = `${prefix}${String(next).padStart(4, '0')}`;
    while (existing.has(candidate)) {
      next += 1;
      candidate = `${prefix}${String(next).padStart(4, '0')}`;
    }
    return candidate;
  }

  public selectInvoices(): InvoiceRecord[] {
    return this.state.invoices.filter((i) => this.organizationVisible(i.organizationId));
  }

  public insertInvoice(row: InvoiceRecord): InvoiceRecord {
    if (
      !this.state.termEnrollments.some(
        (te) =>
          te.id === row.termEnrollmentId &&
          te.schoolId === row.schoolId &&
          te.organizationId === row.organizationId
      )
    ) {
      throw new DbConstraintError('fk_invoice_term_enrollment', 'Term enrollment mismatch.');
    }
    if (
      this.state.invoices.some(
        (i) =>
          i.schoolId === row.schoolId &&
          i.invoiceNumber.toUpperCase() === row.invoiceNumber.toUpperCase()
      )
    ) {
      throw new DbConstraintError('uq_invoices_school_number', 'Invoice number already exists.');
    }
    if (
      this.state.invoices.some(
        (i) => i.schoolId === row.schoolId && i.idempotencyKey === row.idempotencyKey
      )
    ) {
      throw new DbConstraintError('uq_invoices_idempotency', 'Duplicate invoice idempotency key.');
    }
    this.state.invoices.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateInvoice(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<InvoiceRecord>
  ): InvoiceRecord | null {
    const idx = this.state.invoices.findIndex(
      (i) => i.id === id && i.schoolId === schoolId && i.organizationId === organizationId
    );
    if (idx === -1) return null;
    this.state.invoices[idx] = {
      ...this.state.invoices[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.invoices[idx];
  }

  public selectCreditNotes(): CreditNoteRecord[] {
    return this.state.creditNotes.filter((c) => this.organizationVisible(c.organizationId));
  }

  public insertCreditNote(row: CreditNoteRecord): CreditNoteRecord {
    if (
      !this.state.invoices.some(
        (i) =>
          i.id === row.invoiceId &&
          i.schoolId === row.schoolId &&
          i.organizationId === row.organizationId
      )
    ) {
      throw new DbConstraintError('fk_credit_note_invoice', 'Referenced invoice mismatch.');
    }
    if (
      this.state.creditNotes.some(
        (c) =>
          c.schoolId === row.schoolId &&
          c.creditNoteNumber.toUpperCase() === row.creditNoteNumber.toUpperCase()
      )
    ) {
      throw new DbConstraintError('uq_credit_notes_school_number', 'Credit note number already exists.');
    }
    if (
      this.state.creditNotes.some(
        (c) => c.schoolId === row.schoolId && c.idempotencyKey === row.idempotencyKey
      )
    ) {
      throw new DbConstraintError('uq_credit_notes_idempotency', 'Duplicate credit note idempotency key.');
    }
    const frozen = Object.freeze({ ...row }) as CreditNoteRecord;
    this.state.creditNotes.push(frozen);
    this.flushIfNeeded();
    return row;
  }

  public selectStudentCreditBalances(): StudentCreditBalanceRecord[] {
    return this.state.studentCreditBalances.filter((b) =>
      this.organizationVisible(b.organizationId)
    );
  }

  public insertStudentCreditBalance(row: StudentCreditBalanceRecord): StudentCreditBalanceRecord {
    this.state.studentCreditBalances.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateStudentCreditBalance(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<StudentCreditBalanceRecord>
  ): StudentCreditBalanceRecord | null {
    const idx = this.state.studentCreditBalances.findIndex(
      (b) => b.id === id && b.schoolId === schoolId && b.organizationId === organizationId
    );
    if (idx === -1) return null;
    this.state.studentCreditBalances[idx] = {
      ...this.state.studentCreditBalances[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.studentCreditBalances[idx];
  }

  public selectInvoicePayments(): InvoicePaymentRecord[] {
    return this.state.invoicePayments.filter((p) => this.organizationVisible(p.organizationId));
  }

  public insertInvoicePayment(row: InvoicePaymentRecord): InvoicePaymentRecord {
    if (
      !this.state.invoices.some(
        (i) =>
          i.id === row.invoiceId &&
          i.schoolId === row.schoolId &&
          i.organizationId === row.organizationId
      )
    ) {
      throw new DbConstraintError('fk_payment_invoice', 'Referenced invoice mismatch.');
    }
    if (
      this.state.invoicePayments.some(
        (p) =>
          p.schoolId === row.schoolId &&
          p.receiptNumber.toUpperCase() === row.receiptNumber.toUpperCase()
      )
    ) {
      throw new DbConstraintError('uq_invoice_payments_receipt', 'Receipt number already exists.');
    }
    const frozen = Object.freeze({ ...row }) as InvoicePaymentRecord;
    this.state.invoicePayments.push(frozen);
    this.flushIfNeeded();
    return row;
  }

  // ---- Phase 1 Assignment Module Constraint-Enforced Writes ----
  public insertAssignment(row: AssignmentRecord): AssignmentRecord {
    if (
      !this.state.schools.some(
        (s) => s.id === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_assignments_school_scope', 'Composite FK violation: school mismatch.');
    }
    if (
      row.campusId &&
      !this.state.campuses.some(
        (c) =>
          c.id === row.campusId &&
          c.schoolId === row.schoolId &&
          c.organizationId === row.organizationId &&
          c.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_assignments_campus_scope', 'Composite FK violation: campus mismatch.');
    }
    if (
      !this.state.terms.some(
        (t) =>
          t.id === row.academicTermId &&
          t.schoolId === row.schoolId &&
          t.organizationId === row.organizationId &&
          t.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_assignments_term_scope', 'Composite FK violation: academic term mismatch.');
    }
    if (
      !this.state.subjects.some(
        (s) =>
          s.id === row.subjectId &&
          s.schoolId === row.schoolId &&
          s.organizationId === row.organizationId &&
          s.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_assignments_subject_scope', 'Composite FK violation: subject mismatch.');
    }
    if (
      !this.state.classes.some(
        (c) =>
          c.id === row.classSectionId &&
          c.schoolId === row.schoolId &&
          c.organizationId === row.organizationId &&
          c.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_assignments_class_scope', 'Composite FK violation: class section mismatch.');
    }
    this.state.assignments.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateAssignment(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<AssignmentRecord>
  ): AssignmentRecord | null {
    const idx = this.state.assignments.findIndex(
      (a) => a.id === id && a.schoolId === schoolId && a.organizationId === organizationId
    );
    if (idx === -1) return null;
    this.state.assignments[idx] = {
      ...this.state.assignments[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.assignments[idx];
  }

  /**
   * Inserts a submission row with ON CONFLICT DO NOTHING semantics on
   * UNIQUE (school_id, assignment_id, student_id). Returns true if inserted.
   */
  public insertAssignmentSubmissionIfMissing(row: AssignmentSubmissionRecord): boolean {
    if (
      !this.state.assignments.some(
        (a) =>
          a.id === row.assignmentId &&
          a.schoolId === row.schoolId &&
          a.organizationId === row.organizationId
      )
    ) {
      throw new DbConstraintError(
        'fk_assignment_submissions_assignment',
        'Composite FK violation: assignment mismatch.'
      );
    }
    if (
      !this.state.students.some(
        (s) =>
          s.id === row.studentId &&
          s.schoolId === row.schoolId &&
          s.organizationId === row.organizationId &&
          s.deletedAt === null
      )
    ) {
      throw new DbConstraintError(
        'fk_assignment_submissions_student_scope',
        'Composite FK violation: student mismatch.'
      );
    }
    const exists = this.state.assignmentSubmissions.some(
      (s) =>
        s.schoolId === row.schoolId &&
        s.assignmentId === row.assignmentId &&
        s.studentId === row.studentId
    );
    if (exists) return false;
    this.state.assignmentSubmissions.push(row);
    this.flushIfNeeded();
    return true;
  }

  public updateAssignmentSubmission(
    id: string,
    schoolId: string,
    organizationId: string,
    patch: Partial<AssignmentSubmissionRecord>
  ): AssignmentSubmissionRecord | null {
    const idx = this.state.assignmentSubmissions.findIndex(
      (s) => s.id === id && s.schoolId === schoolId && s.organizationId === organizationId
    );
    if (idx === -1) return null;
    this.state.assignmentSubmissions[idx] = {
      ...this.state.assignmentSubmissions[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.assignmentSubmissions[idx];
  }

  public insertAssignmentAttachment(row: AssignmentAttachmentRecord): AssignmentAttachmentRecord {
    if (
      !this.state.assignments.some(
        (a) =>
          a.id === row.assignmentId &&
          a.schoolId === row.schoolId &&
          a.organizationId === row.organizationId
      )
    ) {
      throw new DbConstraintError(
        'fk_assignment_attachments_assignment',
        'Composite FK violation: assignment mismatch.'
      );
    }
    this.state.assignmentAttachments.push(row);
    this.flushIfNeeded();
    return row;
  }

  public insertSubmissionAttachment(row: SubmissionAttachmentRecord): SubmissionAttachmentRecord {
    if (
      !this.state.assignmentSubmissions.some(
        (s) =>
          s.id === row.submissionId &&
          s.schoolId === row.schoolId &&
          s.organizationId === row.organizationId
      )
    ) {
      throw new DbConstraintError(
        'fk_submission_attachments_submission',
        'Composite FK violation: submission mismatch.'
      );
    }
    this.state.submissionAttachments.push(row);
    this.flushIfNeeded();
    return row;
  }

  public removeSubmissionAttachments(
    submissionId: string,
    schoolId: string,
    organizationId: string
  ): SubmissionAttachmentRecord[] {
    const removed: SubmissionAttachmentRecord[] = [];
    this.state.submissionAttachments = this.state.submissionAttachments.filter((att) => {
      if (
        att.submissionId === submissionId &&
        att.schoolId === schoolId &&
        att.organizationId === organizationId
      ) {
        removed.push(att);
        return false;
      }
      return true;
    });
    if (removed.length > 0) this.flushIfNeeded();
    return removed;
  }

  public deletePendingSubmissionsForStudentInClass(input: {
    schoolId: string;
    organizationId: string;
    studentId: string;
    classSectionId: string;
    academicTermId?: string;
  }): number {
    const targetAssignmentIds = new Set(
      this.state.assignments
        .filter(
          (a) =>
            a.schoolId === input.schoolId &&
            a.organizationId === input.organizationId &&
            a.classSectionId === input.classSectionId &&
            (!input.academicTermId || a.academicTermId === input.academicTermId)
        )
        .map((a) => a.id)
    );
    const before = this.state.assignmentSubmissions.length;
    this.state.assignmentSubmissions = this.state.assignmentSubmissions.filter(
      (s) =>
        !(
          s.schoolId === input.schoolId &&
          s.organizationId === input.organizationId &&
          s.studentId === input.studentId &&
          s.status === 'pending' &&
          targetAssignmentIds.has(s.assignmentId)
        )
    );
    const removed = before - this.state.assignmentSubmissions.length;
    if (removed > 0) this.flushIfNeeded();
    return removed;
  }

  public upsertAssignmentSettings(row: AssignmentSettingsRecord): AssignmentSettingsRecord {
    const idx = this.state.assignmentSettings.findIndex(
      (s) => s.schoolId === row.schoolId && s.organizationId === row.organizationId
    );
    if (idx === -1) {
      this.state.assignmentSettings.push(row);
    } else {
      this.state.assignmentSettings[idx] = { ...row };
    }
    this.flushIfNeeded();
    return row;
  }

  /**
   * Idempotent notification log insert matching
   * UNIQUE (school_id, assignment_id, recipient_user_id, notification_type, channel).
   */
  public insertAssignmentNotificationLogIfMissing(
    row: AssignmentNotificationLogRecord
  ): boolean {
    const exists = this.state.assignmentNotificationLogs.some(
      (n) =>
        n.schoolId === row.schoolId &&
        n.assignmentId === row.assignmentId &&
        n.recipientUserId === row.recipientUserId &&
        n.notificationType === row.notificationType &&
        n.channel === row.channel
    );
    if (exists) return false;
    this.state.assignmentNotificationLogs.push(row);
    this.flushIfNeeded();
    return true;
  }

  /** Append-only immutable assignment audit log entry. */
  public insertAssignmentAuditLog(row: AssignmentAuditLogRecord): AssignmentAuditLogRecord {
    const frozen = Object.freeze({ ...row }) as AssignmentAuditLogRecord;
    this.state.assignmentAuditLogs.push(frozen);
    this.flushIfNeeded();
    return frozen;
  }

  public queueOrphanedStorageKey(row: OrphanedStorageKeyRecord): void {
    if (
      this.state.orphanedStorageKeys.some(
        (k) => k.schoolId === row.schoolId && k.fileKey === row.fileKey && k.deletedAt === null
      )
    ) {
      return;
    }
    this.state.orphanedStorageKeys.push(row);
    this.flushIfNeeded();
  }

  public markOrphanedStorageKeysDeleted(schoolId: string | null, deletedAtIso: string): number {
    let count = 0;
    for (const item of this.state.orphanedStorageKeys) {
      if (item.deletedAt !== null) continue;
      if (schoolId !== null && item.schoolId !== schoolId) continue;
      item.deletedAt = deletedAtIso;
      count += 1;
    }
    if (count > 0) this.flushIfNeeded();
    return count;
  }

  // ---- Parent Module (Phases 1 - 4) Constraint-Enforced Writes ----

  public upsertParentProfile(row: ParentProfileRecord): ParentProfileRecord {
    const idx = this.state.parentProfiles.findIndex(
      (p) => p.userId === row.userId && p.schoolId === row.schoolId
    );
    if (idx === -1) {
      this.state.parentProfiles.push(row);
    } else {
      this.state.parentProfiles[idx] = { ...row };
    }
    this.flushIfNeeded();
    return row;
  }

  public insertParentStudentLink(row: ParentStudentLinkRecord): ParentStudentLinkRecord {
    if (
      !this.state.students.some(
        (s) =>
          s.id === row.studentId &&
          s.schoolId === row.schoolId &&
          s.organizationId === row.organizationId &&
          s.deletedAt === null
      )
    ) {
      throw new DbConstraintError('fk_parent_links_student', 'Student not found in school.');
    }
    if (
      this.state.parentStudentLinks.some(
        (l) =>
          l.schoolId === row.schoolId &&
          l.parentUserId === row.parentUserId &&
          l.studentId === row.studentId
      )
    ) {
      throw new DbConstraintError(
        'uq_parent_student_link',
        'A parent-student link already exists for this pair.'
      );
    }
    this.state.parentStudentLinks.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateParentStudentLink(
    id: string,
    schoolId: string,
    patch: Partial<ParentStudentLinkRecord>
  ): ParentStudentLinkRecord | null {
    const idx = this.state.parentStudentLinks.findIndex(
      (l) => l.id === id && l.schoolId === schoolId
    );
    if (idx === -1) return null;
    this.state.parentStudentLinks[idx] = {
      ...this.state.parentStudentLinks[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.parentStudentLinks[idx];
  }

  public upsertStudentAttendance(row: StudentAttendanceRecord): StudentAttendanceRecord {
    const idx = this.state.studentAttendance.findIndex(
      (a) =>
        a.schoolId === row.schoolId &&
        a.studentId === row.studentId &&
        a.attendanceDate === row.attendanceDate
    );
    if (idx === -1) {
      this.state.studentAttendance.push(row);
      this.flushIfNeeded();
      return row;
    }
    this.state.studentAttendance[idx] = {
      ...this.state.studentAttendance[idx],
      ...row,
      id: this.state.studentAttendance[idx].id,
      createdAt: this.state.studentAttendance[idx].createdAt,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.studentAttendance[idx];
  }

  public upsertReportCard(row: ReportCardRecord): ReportCardRecord {
    const rowCycleKey = row.examCycleId?.trim() || row.academicTermId;
    const idx = this.state.reportCards.findIndex(
      (r) =>
        r.schoolId === row.schoolId &&
        r.studentId === row.studentId &&
        (r.examCycleId?.trim() || r.academicTermId) === rowCycleKey
    );
    if (idx === -1) {
      this.state.reportCards.push(row);
      this.flushIfNeeded();
      return row;
    }
    this.state.reportCards[idx] = {
      ...this.state.reportCards[idx],
      ...row,
      id: this.state.reportCards[idx].id,
      createdAt: this.state.reportCards[idx].createdAt,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.reportCards[idx];
  }

  public insertParentLeaveRequest(row: ParentLeaveRequestRecord): ParentLeaveRequestRecord {
    this.state.parentLeaveRequests.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateParentLeaveRequest(
    id: string,
    schoolId: string,
    patch: Partial<ParentLeaveRequestRecord>
  ): ParentLeaveRequestRecord | null {
    const idx = this.state.parentLeaveRequests.findIndex(
      (l) => l.id === id && l.schoolId === schoolId
    );
    if (idx === -1) return null;
    this.state.parentLeaveRequests[idx] = {
      ...this.state.parentLeaveRequests[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.parentLeaveRequests[idx];
  }

  public insertAuthorizedPickup(row: AuthorizedPickupRecord): AuthorizedPickupRecord {
    this.state.authorizedPickups.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateAuthorizedPickup(
    id: string,
    schoolId: string,
    patch: Partial<AuthorizedPickupRecord>
  ): AuthorizedPickupRecord | null {
    const idx = this.state.authorizedPickups.findIndex(
      (p) => p.id === id && p.schoolId === schoolId
    );
    if (idx === -1) return null;
    this.state.authorizedPickups[idx] = {
      ...this.state.authorizedPickups[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.authorizedPickups[idx];
  }

  public insertAnnouncement(row: AnnouncementRecord): AnnouncementRecord {
    this.state.announcements.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateAnnouncement(
    id: string,
    schoolId: string,
    patch: Partial<AnnouncementRecord>
  ): AnnouncementRecord | null {
    const idx = this.state.announcements.findIndex(
      (a) => a.id === id && a.schoolId === schoolId
    );
    if (idx === -1) return null;
    this.state.announcements[idx] = {
      ...this.state.announcements[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.announcements[idx];
  }

  public upsertAnnouncementAcknowledgment(
    row: AnnouncementAcknowledgmentRecord
  ): AnnouncementAcknowledgmentRecord {
    const idx = this.state.announcementAcknowledgments.findIndex(
      (ack) =>
        ack.schoolId === row.schoolId &&
        ack.announcementId === row.announcementId &&
        ack.parentUserId === row.parentUserId &&
        ack.studentId === row.studentId
    );
    if (idx === -1) {
      this.state.announcementAcknowledgments.push(row);
      this.flushIfNeeded();
      return row;
    }
    this.state.announcementAcknowledgments[idx] = {
      ...this.state.announcementAcknowledgments[idx],
      ...row,
      id: this.state.announcementAcknowledgments[idx].id,
    };
    this.flushIfNeeded();
    return this.state.announcementAcknowledgments[idx];
  }

  public insertParentNotificationLog(
    row: ParentNotificationLogRecord
  ): ParentNotificationLogRecord {
    if (
      row.dedupeKey &&
      this.state.parentNotificationLogs.some(
        (n) => n.schoolId === row.schoolId && n.dedupeKey === row.dedupeKey
      )
    ) {
      return (
        this.state.parentNotificationLogs.find(
          (n) => n.schoolId === row.schoolId && n.dedupeKey === row.dedupeKey
        ) ?? row
      );
    }
    this.state.parentNotificationLogs.push(row);
    this.flushIfNeeded();
    return row;
  }

  // ---- Attendance Module (Phases 1 - 4) Constraint-Enforced Writes ----

  public upsertAttendanceSettings(row: AttendanceSettingsRecord): AttendanceSettingsRecord {
    const schoolMatch = this.state.schools.find(
      (s) => s.id === row.schoolId && s.organizationId === row.organizationId && s.deletedAt === null
    );
    if (!schoolMatch) {
      throw new DbConstraintError('fk_attendance_settings_school', 'Referenced school does not exist.');
    }
    const idx = this.state.attendanceSettings.findIndex((s) => s.schoolId === row.schoolId);
    if (idx === -1) {
      this.state.attendanceSettings.push(row);
    } else {
      this.state.attendanceSettings[idx] = { ...row };
    }
    this.flushIfNeeded();
    return row;
  }

  public insertCalendarException(
    row: SchoolCalendarExceptionRecord
  ): SchoolCalendarExceptionRecord {
    const campusKey = row.campusId ?? '00000000-0000-0000-0000-000000000000';
    const existingIdx = this.state.schoolCalendarExceptions.findIndex(
      (e) =>
        e.schoolId === row.schoolId &&
        (e.campusId ?? '00000000-0000-0000-0000-000000000000') === campusKey &&
        e.exceptionDate === row.exceptionDate
    );
    if (existingIdx !== -1) {
      const updated: SchoolCalendarExceptionRecord = {
        ...this.state.schoolCalendarExceptions[existingIdx],
        title: row.title,
        isInstructionalDay: row.isInstructionalDay,
        createdBy: row.createdBy,
      };
      this.state.schoolCalendarExceptions[existingIdx] = updated;
      this.flushIfNeeded();
      return updated;
    }
    this.state.schoolCalendarExceptions.push(row);
    this.flushIfNeeded();
    return row;
  }

  public deleteCalendarException(id: string, schoolId: string): boolean {
    const idx = this.state.schoolCalendarExceptions.findIndex(
      (e) => e.id === id && e.schoolId === schoolId
    );
    if (idx === -1) return false;
    this.state.schoolCalendarExceptions.splice(idx, 1);
    this.flushIfNeeded();
    return true;
  }

  public upsertAttendanceSession(row: AttendanceSessionRecord): AttendanceSessionRecord {
    const idx = this.state.attendanceSessions.findIndex(
      (s) =>
        s.schoolId === row.schoolId &&
        s.classSectionId === row.classSectionId &&
        s.sessionDate === row.sessionDate &&
        s.sessionType === row.sessionType &&
        s.periodNumber === row.periodNumber
    );
    if (idx === -1) {
      this.state.attendanceSessions.push(row);
      this.flushIfNeeded();
      return row;
    }
    const existing = this.state.attendanceSessions[idx];
    const updated: AttendanceSessionRecord = {
      ...existing,
      ...row,
      id: existing.id,
      createdAt: existing.createdAt,
    };
    this.state.attendanceSessions[idx] = updated;
    this.flushIfNeeded();
    return updated;
  }

  public updateAttendanceSession(
    id: string,
    schoolId: string,
    patch: Partial<AttendanceSessionRecord>
  ): AttendanceSessionRecord | null {
    const idx = this.state.attendanceSessions.findIndex(
      (s) => s.id === id && s.schoolId === schoolId
    );
    if (idx === -1) return null;
    this.state.attendanceSessions[idx] = {
      ...this.state.attendanceSessions[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.attendanceSessions[idx];
  }

  public upsertAttendanceRecord(row: AttendanceRecordItem): AttendanceRecordItem {
    const sessionMatch = this.state.attendanceSessions.find(
      (s) => s.id === row.sessionId && s.schoolId === row.schoolId
    );
    if (!sessionMatch) {
      throw new DbConstraintError(
        'fk_attendance_records_session',
        'Referenced attendance session does not exist.'
      );
    }
    const idx = this.state.attendanceRecords.findIndex(
      (r) =>
        r.schoolId === row.schoolId &&
        r.sessionId === row.sessionId &&
        r.studentId === row.studentId
    );
    if (idx === -1) {
      this.state.attendanceRecords.push(row);
      this.flushIfNeeded();
      return row;
    }
    const existing = this.state.attendanceRecords[idx];
    const updated: AttendanceRecordItem = {
      ...existing,
      ...row,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: row.updatedAt ?? new Date().toISOString(),
    };
    this.state.attendanceRecords[idx] = updated;
    this.flushIfNeeded();
    return updated;
  }

  public insertAttendanceAuditLog(row: AttendanceAuditLogRecord): AttendanceAuditLogRecord {
    const frozen = Object.freeze({ ...row }) as AttendanceAuditLogRecord;
    this.state.attendanceAuditLogs.push(frozen);
    this.flushIfNeeded();
    return frozen;
  }
}

