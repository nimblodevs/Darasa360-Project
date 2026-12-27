import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  SYSTEM_PERMISSIONS,
  SYSTEM_ROLES,
  type AcademicYearRecord,
  type AuditLogRecord,
  type CampusCurriculumRecord,
  type CampusRecord,
  type CampusSettings,
  type ClassRecord,
  type ComplianceSettings,
  type FinanceSettings,
  type GradeLevelRecord,
  type GuardianRelationship,
  type PermissionRecord,
  type PlatformSettings,
  type RecordStatus,
  type RoleRecord,
  type SchoolCurriculumRecord,
  type SchoolRecord,
  type SchoolSettings,
  type ScopeLevel,
  type StaffProfileRecord,
  type StudentEnrollmentRecord,
  type StudentRecord,
  type SubjectRecord,
  type TeacherAssignmentRecord,
  type TenantRecord,
  type TenantSettings,
  type TermRecord,
  type UserPreferences,
} from '../../../shared/types.ts';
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

export interface DbTenantMembershipRow {
  id: string;
  tenantId: string;
  userId: string;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface DbSchoolMembershipRow {
  id: string;
  tenantId: string;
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
  tenantId: string;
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
  tenants: TenantRecord[];
  schools: SchoolRecord[];
  campuses: CampusRecord[];
  roles: RoleRecord[];
  permissions: PermissionRecord[];
  rolePermissions: DbRolePermissionRow[];
  tenantMemberships: DbTenantMembershipRow[];
  schoolMemberships: DbSchoolMembershipRow[];
  campusMemberships: DbCampusMembershipRow[];
  membershipRoles: DbMembershipRoleRow[];
  auditLogs: AuditLogRecord[];
  students: StudentRecord[];
  guardians: DbGuardianRow[];
  studentGuardians: DbStudentGuardianRow[];
  tenantRolePermissionOverrides: DbTenantRolePermissionOverrideRow[];
  schoolCurricula: SchoolCurriculumRecord[];
  campusCurricula: CampusCurriculumRecord[];
  academicYears: AcademicYearRecord[];
  terms: TermRecord[];
  gradeLevels: GradeLevelRecord[];
  classes: ClassRecord[];
  subjects: SubjectRecord[];
  studentEnrollments: StudentEnrollmentRecord[];
  staffProfiles: StaffProfileRecord[];
  teacherAssignments: TeacherAssignmentRecord[];
  settings?: DbSettingsStore;
}

export interface DbSettingsStore {
  platform?: PlatformSettings;
  userPreferences: Record<string, UserPreferences>;
  tenants: Record<string, TenantSettings>;
  schools: Record<string, SchoolSettings>;
  campuses: Record<string, CampusSettings>;
  finance: Record<string, FinanceSettings>;
  compliance: Record<string, ComplianceSettings>;
}

export interface DbTenantRolePermissionOverrideRow {
  tenantId: string;
  roleId: string;
  permissionKeys: string[];
  updatedAt: string;
}

export interface DbGuardianRow {
  id: string;
  tenantId: string;
  schoolId: string;
  fullName: string;
  phone: string;
  email: string | null;
  emailVerifiedAt?: string | null;
  phoneVerifiedAt?: string | null;
  occupation: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface DbStudentGuardianRow {
  id: string;
  tenantId: string;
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
  currentTenantId: string | null;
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
    tenants: [],
    schools: [],
    campuses: [],
    roles: [],
    permissions: [],
    rolePermissions: [],
    tenantMemberships: [],
    schoolMemberships: [],
    campusMemberships: [],
    membershipRoles: [],
    auditLogs: [],
    students: [],
    guardians: [],
    studentGuardians: [],
    tenantRolePermissionOverrides: [],
    schoolCurricula: [],
    campusCurricula: [],
    academicYears: [],
    terms: [],
    gradeLevels: [],
    classes: [],
    subjects: [],
    studentEnrollments: [],
    staffProfiles: [],
    teacherAssignments: [],
    settings: {
      userPreferences: {},
      tenants: {},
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
 *  - Composite foreign keys (tenant_id, school_id, campus_id)
 *  - Partial unique index (one active default campus per school)
 *  - Unique constraints (email citext, tenant slug, school code per tenant, etc.)
 *  - Row-Level Security (RLS) keyed on app.current_tenant_id / app.current_user_id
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
        base.tenantRolePermissionOverrides = Array.isArray(base.tenantRolePermissionOverrides)
          ? base.tenantRolePermissionOverrides
          : [];
        base.schoolCurricula = Array.isArray(base.schoolCurricula) ? base.schoolCurricula : [];
        base.campusCurricula = Array.isArray(base.campusCurricula) ? base.campusCurricula : [];
        base.academicYears = Array.isArray(base.academicYears) ? base.academicYears : [];
        base.terms = Array.isArray(base.terms) ? base.terms : [];
        base.gradeLevels = Array.isArray(base.gradeLevels) ? base.gradeLevels : [];
        base.classes = Array.isArray(base.classes) ? base.classes : [];
        base.subjects = Array.isArray(base.subjects) ? base.subjects : [];
        base.studentEnrollments = Array.isArray(base.studentEnrollments) ? base.studentEnrollments : [];
        base.staffProfiles = Array.isArray(base.staffProfiles) ? base.staffProfiles : [];
        base.teacherAssignments = Array.isArray(base.teacherAssignments) ? base.teacherAssignments : [];
        const existingSettings = base.settings;
        base.settings = {
          platform: existingSettings?.platform,
          userPreferences: existingSettings?.userPreferences ?? {},
          tenants: existingSettings?.tenants ?? {},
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
      if (!permByKey.has(def.key)) {
        const row: PermissionRecord = {
          id: generateUuid(),
          key: def.key,
          resource: def.resource,
          action: def.action,
          description: def.description,
        };
        this.state.permissions.push(row);
        permByKey.set(row.key, row);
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
      for (const permKey of def.permissionKeys) {
        const perm = permByKey.get(permKey);
        if (!perm) continue;
        const exists = this.state.rolePermissions.some(
          (rp) => rp.roleId === role!.id && rp.permissionId === perm.id
        );
        if (!exists) {
          this.state.rolePermissions.push({ roleId: role.id, permissionId: perm.id });
        }
      }
    }
  }

  private seedPlatformAdmin(): void {
    const adminEmail = (process.env.PLATFORM_ADMIN_EMAIL || 'admin').trim().toLowerCase();
    const adminPassword = process.env.PLATFORM_ADMIN_PASSWORD || 'admin123';
    const existing = this.state.users.find(
      (u) => u.email.toLowerCase() === adminEmail && u.deletedAt === null
    );
    const now = new Date().toISOString();
    if (existing) {
      existing.isPlatformAdmin = true;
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
        currentTenantId: null,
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
        tenants: {},
        schools: {},
        campuses: {},
        finance: {},
        compliance: {},
      };
    }
    return this.state.settings;
  }

  // ---- RLS-filtered reads matching PostgreSQL policies ----
  public selectSchools(): SchoolRecord[] {
    const rls = this.getRlsContext();
    return this.state.schools.filter((s) => {
      if (s.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentTenantId) return false;
      return s.tenantId === rls.currentTenantId;
    });
  }

  public selectCampuses(): CampusRecord[] {
    const rls = this.getRlsContext();
    return this.state.campuses.filter((c) => {
      if (c.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentTenantId) return false;
      return c.tenantId === rls.currentTenantId;
    });
  }

  public selectTenantMemberships(): DbTenantMembershipRow[] {
    const rls = this.getRlsContext();
    return this.state.tenantMemberships.filter((m) => {
      if (m.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentTenantId && !rls.currentUserId) return false;
      return (
        (rls.currentTenantId !== null && m.tenantId === rls.currentTenantId) ||
        (rls.currentUserId !== null && m.userId === rls.currentUserId)
      );
    });
  }

  public selectSchoolMemberships(): DbSchoolMembershipRow[] {
    const rls = this.getRlsContext();
    return this.state.schoolMemberships.filter((m) => {
      if (m.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentTenantId && !rls.currentUserId) return false;
      return (
        (rls.currentTenantId !== null && m.tenantId === rls.currentTenantId) ||
        (rls.currentUserId !== null && m.userId === rls.currentUserId)
      );
    });
  }

  public selectCampusMemberships(): DbCampusMembershipRow[] {
    const rls = this.getRlsContext();
    return this.state.campusMemberships.filter((m) => {
      if (m.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentTenantId) return false;
      return m.tenantId === rls.currentTenantId;
    });
  }

  public selectAuditLogs(): AuditLogRecord[] {
    const rls = this.getRlsContext();
    return this.state.auditLogs.filter((a) => {
      if (rls.systemBypass) return true;
      if (!rls.currentTenantId) return false;
      return a.tenantId !== null && a.tenantId === rls.currentTenantId;
    });
  }

  public selectStudents(includeArchived = false): StudentRecord[] {
    const rls = this.getRlsContext();
    return this.state.students.filter((s) => {
      if (!includeArchived && s.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentTenantId) return false;
      return s.tenantId === rls.currentTenantId;
    });
  }

  public selectGuardians(): DbGuardianRow[] {
    const rls = this.getRlsContext();
    return this.state.guardians.filter((g) => {
      if (g.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentTenantId) return false;
      return g.tenantId === rls.currentTenantId;
    });
  }

  public selectStudentGuardians(): DbStudentGuardianRow[] {
    const rls = this.getRlsContext();
    return this.state.studentGuardians.filter((sg) => {
      if (sg.deletedAt !== null) return false;
      if (rls.systemBypass) return true;
      if (!rls.currentTenantId) return false;
      return sg.tenantId === rls.currentTenantId;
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

  public insertTenant(row: TenantRecord): TenantRecord {
    if (this.state.tenants.some((t) => t.slug === row.slug && t.deletedAt === null)) {
      throw new DbConstraintError('uq_tenants_slug', 'An organization with this slug already exists.');
    }
    const normalizedCode = row.code?.trim().toUpperCase() || null;
    if (
      normalizedCode &&
      this.state.tenants.some(
        (t) => t.deletedAt === null && (t.code?.trim().toUpperCase() || null) === normalizedCode
      )
    ) {
      throw new DbConstraintError('uq_tenants_code', 'An organization with this code already exists.');
    }
    const stored: TenantRecord = normalizedCode ? { ...row, code: normalizedCode } : row;
    this.state.tenants.push(stored);
    this.flushIfNeeded();
    return stored;
  }

  public updateTenant(id: string, patch: Partial<TenantRecord>): TenantRecord | null {
    const idx = this.state.tenants.findIndex((t) => t.id === id && t.deletedAt === null);
    if (idx === -1) return null;
    const normalizedPatch: Partial<TenantRecord> = { ...patch };
    if (patch.code !== undefined) {
      const normalizedCode = patch.code?.trim().toUpperCase() || null;
      if (
        normalizedCode &&
        this.state.tenants.some(
          (t) =>
            t.id !== id &&
            t.deletedAt === null &&
            (t.code?.trim().toUpperCase() || null) === normalizedCode
        )
      ) {
        throw new DbConstraintError('uq_tenants_code', 'An organization with this code already exists.');
      }
      normalizedPatch.code = normalizedCode;
    }
    this.state.tenants[idx] = {
      ...this.state.tenants[idx],
      ...normalizedPatch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.tenants[idx];
  }

  private assertSchoolUniqueInTenant(
    candidate: Partial<SchoolRecord>,
    tenantId: string,
    excludeSchoolId?: string
  ): void {
    const siblings = this.state.schools.filter(
      (s) => s.tenantId === tenantId && s.deletedAt === null && s.id !== excludeSchoolId
    );
    const nameKey = normalizeNameKey(candidate.name);
    if (nameKey && siblings.some((s) => normalizeNameKey(s.name) === nameKey)) {
      throw new DbConstraintError(
        'uq_schools_tenant_name',
        'A school with this name already exists in this organization.'
      );
    }
    const codeKey = normalizeCodeKey(candidate.code);
    if (codeKey && siblings.some((s) => normalizeCodeKey(s.code) === codeKey)) {
      throw new DbConstraintError(
        'uq_schools_tenant_code',
        'School code already exists in this organization.'
      );
    }
    const emailKey = normalizeEmailKey(candidate.email);
    if (emailKey && siblings.some((s) => normalizeEmailKey(s.email) === emailKey)) {
      throw new DbConstraintError(
        'uq_schools_tenant_email',
        'This email address is already used by another school in this organization.'
      );
    }
    const phoneKey = normalizePhoneCanonical(candidate.phoneNumber);
    if (phoneKey && siblings.some((s) => normalizePhoneCanonical(s.phoneNumber) === phoneKey)) {
      throw new DbConstraintError(
        'uq_schools_tenant_phone',
        'This phone number is already used by another school in this organization.'
      );
    }
    const regKey = normalizeRegCodeKey(candidate.registrationNumber);
    if (regKey && siblings.some((s) => normalizeRegCodeKey(s.registrationNumber) === regKey)) {
      throw new DbConstraintError(
        'uq_schools_tenant_reg_number',
        'This registration / MoE number is already used by another school in this organization.'
      );
    }
    const nemisKey = normalizeRegCodeKey(candidate.nemisNumber);
    if (nemisKey && siblings.some((s) => normalizeRegCodeKey(s.nemisNumber) === nemisKey)) {
      throw new DbConstraintError(
        'uq_schools_tenant_nemis',
        'This NEMIS code is already used by another school in this organization.'
      );
    }
    const knecKey = normalizeRegCodeKey(candidate.knecCentreNumber);
    if (knecKey && siblings.some((s) => normalizeRegCodeKey(s.knecCentreNumber) === knecKey)) {
      throw new DbConstraintError(
        'uq_schools_tenant_knec',
        'This KNEC centre code is already used by another school in this organization.'
      );
    }
  }

  public insertSchool(row: SchoolRecord): SchoolRecord {
    if (!this.state.tenants.some((t) => t.id === row.tenantId && t.deletedAt === null)) {
      throw new DbConstraintError('fk_schools_tenant', 'Referenced tenant does not exist.');
    }
    this.assertSchoolUniqueInTenant(row, row.tenantId);
    this.state.schools.push(row);
    this.flushIfNeeded();
    return row;
  }

  public updateSchool(id: string, tenantId: string, patch: Partial<SchoolRecord>): SchoolRecord | null {
    const idx = this.state.schools.findIndex(
      (s) => s.id === id && s.tenantId === tenantId && s.deletedAt === null
    );
    if (idx === -1) return null;
    this.assertSchoolUniqueInTenant(patch, tenantId, id);
    this.state.schools[idx] = {
      ...this.state.schools[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.schools[idx];
  }

  public insertCampus(row: CampusRecord): CampusRecord {
    // Composite FK: (school_id, tenant_id) -> schools(id, tenant_id)
    const schoolMatch = this.state.schools.find(
      (s) => s.id === row.schoolId && s.tenantId === row.tenantId && s.deletedAt === null
    );
    if (!schoolMatch) {
      throw new DbConstraintError(
        'fk_campuses_school_tenant',
        'Composite FK violation: (school_id, tenant_id) does not match any school.'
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

  public updateCampus(id: string, schoolId: string, tenantId: string, patch: Partial<CampusRecord>): CampusRecord | null {
    const idx = this.state.campuses.findIndex(
      (c) => c.id === id && c.schoolId === schoolId && c.tenantId === tenantId && c.deletedAt === null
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

  public insertTenantMembership(row: DbTenantMembershipRow): DbTenantMembershipRow {
    if (!this.state.tenants.some((t) => t.id === row.tenantId && t.deletedAt === null)) {
      throw new DbConstraintError('fk_tenant_memberships_tenant', 'Referenced tenant does not exist.');
    }
    if (!this.state.users.some((u) => u.id === row.userId && u.deletedAt === null)) {
      throw new DbConstraintError('fk_tenant_memberships_user', 'Referenced user does not exist.');
    }
    if (
      this.state.tenantMemberships.some(
        (m) => m.tenantId === row.tenantId && m.userId === row.userId && m.deletedAt === null
      )
    ) {
      throw new DbConstraintError(
        'uq_tenant_memberships_tenant_user',
        'User already holds a membership in this tenant.'
      );
    }
    this.state.tenantMemberships.push(row);
    this.flushIfNeeded();
    return row;
  }

  public insertSchoolMembership(row: DbSchoolMembershipRow): DbSchoolMembershipRow {
    // Composite FK: (school_id, tenant_id) -> schools(id, tenant_id)
    const schoolMatch = this.state.schools.find(
      (s) => s.id === row.schoolId && s.tenantId === row.tenantId && s.deletedAt === null
    );
    if (!schoolMatch) {
      throw new DbConstraintError(
        'fk_school_memberships_school_tenant',
        'Composite FK violation: (school_id, tenant_id) does not match any school.'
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
    // Composite FK 1: (school_membership_id, school_id, tenant_id) -> school_memberships
    const membershipMatch = this.state.schoolMemberships.find(
      (m) =>
        m.id === row.schoolMembershipId &&
        m.schoolId === row.schoolId &&
        m.tenantId === row.tenantId &&
        m.deletedAt === null
    );
    if (!membershipMatch) {
      throw new DbConstraintError(
        'fk_campus_memberships_membership_scope',
        'Composite FK violation: (school_membership_id, school_id, tenant_id) mismatch.'
      );
    }
    // Composite FK 2: (campus_id, school_id, tenant_id) -> campuses
    const campusMatch = this.state.campuses.find(
      (c) =>
        c.id === row.campusId &&
        c.schoolId === row.schoolId &&
        c.tenantId === row.tenantId &&
        c.deletedAt === null
    );
    if (!campusMatch) {
      throw new DbConstraintError(
        'fk_campus_memberships_campus_scope',
        'Composite FK violation: (campus_id, school_id, tenant_id) mismatch.'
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

  public updateTenantMembership(
    id: string,
    patch: Partial<Pick<DbTenantMembershipRow, 'status'>>
  ): DbTenantMembershipRow | null {
    const idx = this.state.tenantMemberships.findIndex(
      (m) => m.id === id && m.deletedAt === null
    );
    if (idx === -1) return null;
    const updated: DbTenantMembershipRow = {
      ...this.state.tenantMemberships[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.state.tenantMemberships[idx] = updated;
    this.flushIfNeeded();
    return updated;
  }

  public softDeleteTenantMembership(id: string): DbTenantMembershipRow | null {
    const idx = this.state.tenantMemberships.findIndex(
      (m) => m.id === id && m.deletedAt === null
    );
    if (idx === -1) return null;
    const now = new Date().toISOString();
    const updated: DbTenantMembershipRow = {
      ...this.state.tenantMemberships[idx],
      status: 'INACTIVE',
      updatedAt: now,
      deletedAt: now,
    };
    this.state.tenantMemberships[idx] = updated;
    this.flushIfNeeded();
    return updated;
  }

  public updateSchoolMembership(
    id: string,
    patch: Partial<Pick<DbSchoolMembershipRow, 'tenantId' | 'schoolId' | 'scope' | 'status'>>
  ): DbSchoolMembershipRow | null {
    const idx = this.state.schoolMemberships.findIndex(
      (m) => m.id === id && m.deletedAt === null
    );
    if (idx === -1) return null;
    const current = this.state.schoolMemberships[idx];
    const nextTenantId = patch.tenantId ?? current.tenantId;
    const nextSchoolId = patch.schoolId ?? current.schoolId;
    const schoolMatch = this.state.schools.find(
      (s) => s.id === nextSchoolId && s.tenantId === nextTenantId && s.deletedAt === null
    );
    if (!schoolMatch) {
      throw new DbConstraintError(
        'fk_school_memberships_school_tenant',
        'Composite FK violation: (school_id, tenant_id) does not match any school.'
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
      tenantId: nextTenantId,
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
    tenantId: string,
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
          c.tenantId === tenantId &&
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
        tenantId,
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
        (r.tenantId == null || (row.tenantId != null && r.tenantId === row.tenantId))
    );
    if (keyDup) {
      throw new DbConstraintError(
        'uq_roles_key_tenant',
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

  public updateRole(id: string, tenantId: string, patch: Partial<Pick<RoleRecord, 'name' | 'description' | 'scopeDefault'>>): RoleRecord | null {
    const idx = this.state.roles.findIndex(
      (r) => r.id === id && !r.isSystem && r.tenantId === tenantId
    );
    if (idx === -1) return null;
    this.state.roles[idx] = { ...this.state.roles[idx], ...patch };
    this.flushIfNeeded();
    return this.state.roles[idx];
  }

  public deleteRole(id: string, tenantId: string): boolean {
    const idx = this.state.roles.findIndex(
      (r) => r.id === id && !r.isSystem && r.tenantId === tenantId
    );
    if (idx === -1) return false;
    this.state.roles.splice(idx, 1);
    this.state.rolePermissions = this.state.rolePermissions.filter((rp) => rp.roleId !== id);
    this.state.membershipRoles = this.state.membershipRoles.filter((mr) => mr.roleId !== id);
    this.state.tenantRolePermissionOverrides = this.state.tenantRolePermissionOverrides.filter(
      (o) => !(o.tenantId === tenantId && o.roleId === id)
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

  public upsertTenantRolePermissionOverride(
    tenantId: string,
    roleId: string,
    permissionKeys: string[]
  ): DbTenantRolePermissionOverrideRow {
    const unique = Array.from(new Set(permissionKeys)).sort();
    const now = new Date().toISOString();
    const idx = this.state.tenantRolePermissionOverrides.findIndex(
      (o) => o.tenantId === tenantId && o.roleId === roleId
    );
    const row: DbTenantRolePermissionOverrideRow = {
      tenantId,
      roleId,
      permissionKeys: unique,
      updatedAt: now,
    };
    if (idx === -1) {
      this.state.tenantRolePermissionOverrides.push(row);
    } else {
      this.state.tenantRolePermissionOverrides[idx] = row;
    }
    this.flushIfNeeded();
    return row;
  }

  public deleteTenantRolePermissionOverride(tenantId: string, roleId: string): boolean {
    const idx = this.state.tenantRolePermissionOverrides.findIndex(
      (o) => o.tenantId === tenantId && o.roleId === roleId
    );
    if (idx === -1) return false;
    this.state.tenantRolePermissionOverrides.splice(idx, 1);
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
        c.tenantId === row.tenantId &&
        c.deletedAt === null
    );
    if (!campusMatch) {
      throw new DbConstraintError(
        'fk_students_campus_scope',
        'Composite FK violation: (campus_id, school_id, tenant_id) does not match any campus.'
      );
    }
    const normalizedAdm = row.admissionNumber.trim().toUpperCase();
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
    tenantId: string,
    patch: Partial<StudentRecord>
  ): StudentRecord | null {
    const idx = this.state.students.findIndex(
      (s) => s.id === id && s.schoolId === schoolId && s.tenantId === tenantId && s.deletedAt === null
    );
    if (idx === -1) return null;
    if (patch.campusId) {
      const campusMatch = this.state.campuses.find(
        (c) =>
          c.id === patch.campusId &&
          c.schoolId === schoolId &&
          c.tenantId === tenantId &&
          c.deletedAt === null
      );
      if (!campusMatch) {
        throw new DbConstraintError(
          'fk_students_campus_scope',
          'Composite FK violation: target campus does not belong to this school and tenant.'
        );
      }
    }
    this.state.students[idx] = {
      ...this.state.students[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.flushIfNeeded();
    return this.state.students[idx];
  }

  public restoreStudent(
    id: string,
    schoolId: string,
    tenantId: string
  ): StudentRecord | null {
    const idx = this.state.students.findIndex(
      (s) => s.id === id && s.schoolId === schoolId && s.tenantId === tenantId && s.deletedAt !== null
    );
    if (idx === -1) return null;
    const target = this.state.students[idx];
    const campusMatch = this.state.campuses.find(
      (c) =>
        c.id === target.campusId &&
        c.schoolId === schoolId &&
        c.tenantId === tenantId &&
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
      (s) => s.id === row.schoolId && s.tenantId === row.tenantId && s.deletedAt === null
    );
    if (!schoolMatch) {
      throw new DbConstraintError(
        'fk_guardians_school_tenant',
        'Composite FK violation: (school_id, tenant_id) does not match any school.'
      );
    }
    this.state.guardians.push(row);
    this.flushIfNeeded();
    return row;
  }

  public insertStudentGuardian(row: DbStudentGuardianRow): DbStudentGuardianRow {
    const studentMatch = this.state.students.find(
      (s) =>
        s.id === row.studentId &&
        s.schoolId === row.schoolId &&
        s.tenantId === row.tenantId &&
        s.deletedAt === null
    );
    if (!studentMatch) {
      throw new DbConstraintError(
        'fk_sg_student_scope',
        'Composite FK violation: (student_id, school_id, tenant_id) mismatch.'
      );
    }
    const guardianMatch = this.state.guardians.find(
      (g) =>
        g.id === row.guardianId &&
        g.schoolId === row.schoolId &&
        g.tenantId === row.tenantId &&
        g.deletedAt === null
    );
    if (!guardianMatch) {
      throw new DbConstraintError(
        'fk_sg_guardian_scope',
        'Composite FK violation: (guardian_id, school_id, tenant_id) mismatch.'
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

  public softDeleteStudentGuardian(studentId: string, guardianId: string, schoolId: string, tenantId: string): boolean {
    const row = this.state.studentGuardians.find(
      (sg) =>
        sg.studentId === studentId &&
        sg.guardianId === guardianId &&
        sg.schoolId === schoolId &&
        sg.tenantId === tenantId &&
        sg.deletedAt === null
    );
    if (!row) return false;
    row.deletedAt = new Date().toISOString();
    this.flushIfNeeded();
    return true;
  }

  // ---- Phase 3: Academic Foundation & Staff RLS Reads ----
  private tenantVisible(tenantId: string): boolean {
    const rls = this.getRlsContext();
    if (rls.systemBypass) return true;
    return rls.currentTenantId !== null && tenantId === rls.currentTenantId;
  }

  public selectSchoolCurricula(): SchoolCurriculumRecord[] {
    return this.state.schoolCurricula.filter((c) => this.tenantVisible(c.tenantId));
  }

  public selectCampusCurricula(): CampusCurriculumRecord[] {
    return this.state.campusCurricula.filter((c) => this.tenantVisible(c.tenantId));
  }

  public selectAcademicYears(): AcademicYearRecord[] {
    return this.state.academicYears.filter((y) => y.deletedAt === null && this.tenantVisible(y.tenantId));
  }

  public selectTerms(): TermRecord[] {
    return this.state.terms.filter((t) => t.deletedAt === null && this.tenantVisible(t.tenantId));
  }

  public selectGradeLevels(): GradeLevelRecord[] {
    return this.state.gradeLevels.filter((g) => g.deletedAt === null && this.tenantVisible(g.tenantId));
  }

  public selectClasses(): ClassRecord[] {
    return this.state.classes.filter((c) => c.deletedAt === null && this.tenantVisible(c.tenantId));
  }

  public selectSubjects(): SubjectRecord[] {
    return this.state.subjects.filter((s) => s.deletedAt === null && this.tenantVisible(s.tenantId));
  }

  public selectStudentEnrollments(): StudentEnrollmentRecord[] {
    return this.state.studentEnrollments.filter((e) => this.tenantVisible(e.tenantId));
  }

  public selectStaffProfiles(includeArchived = false): StaffProfileRecord[] {
    return this.state.staffProfiles.filter(
      (s) => (includeArchived || s.deletedAt === null) && this.tenantVisible(s.tenantId)
    );
  }

  public selectTeacherAssignments(): TeacherAssignmentRecord[] {
    return this.state.teacherAssignments.filter((a) => a.deletedAt === null && this.tenantVisible(a.tenantId));
  }

  // ---- Phase 3: Constraint-Enforced Writes ----
  public upsertSchoolCurriculum(row: SchoolCurriculumRecord): SchoolCurriculumRecord {
    const schoolMatch = this.state.schools.find(
      (s) => s.id === row.schoolId && s.tenantId === row.tenantId && s.deletedAt === null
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
        updatedAt: row.updatedAt,
      };
    }
    this.flushIfNeeded();
    return idx === -1 ? row : this.state.schoolCurricula[idx];
  }

  public upsertCampusCurriculum(row: CampusCurriculumRecord): CampusCurriculumRecord {
    const campusMatch = this.state.campuses.find(
      (c) => c.id === row.campusId && c.schoolId === row.schoolId && c.tenantId === row.tenantId && c.deletedAt === null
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

  public insertAcademicYear(row: AcademicYearRecord): AcademicYearRecord {
    if (!this.state.schools.some((s) => s.id === row.schoolId && s.tenantId === row.tenantId && s.deletedAt === null)) {
      throw new DbConstraintError('fk_academic_years_school', 'Composite FK violation: school mismatch.');
    }
    if (row.endDate <= row.startDate) {
      throw new DbConstraintError('chk_academic_year_dates', 'End date must be after start date.');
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

  public setCurrentAcademicYear(schoolId: string, tenantId: string, yearId: string): AcademicYearRecord | null {
    const target = this.state.academicYears.find(
      (y) => y.id === yearId && y.schoolId === schoolId && y.tenantId === tenantId && y.deletedAt === null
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

  public insertTerm(row: TermRecord): TermRecord {
    const yearMatch = this.state.academicYears.find(
      (y) => y.id === row.academicYearId && y.schoolId === row.schoolId && y.tenantId === row.tenantId && y.deletedAt === null
    );
    if (!yearMatch) {
      throw new DbConstraintError('fk_terms_academic_year', 'Composite FK violation: academic year mismatch.');
    }
    if (row.endDate <= row.startDate) {
      throw new DbConstraintError('chk_term_dates', 'Term end date must be after start date.');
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
    tenantId: string,
    patch: { status?: TermRecord['status']; setCurrent?: boolean }
  ): TermRecord | null {
    const target = this.state.terms.find(
      (t) => t.id === id && t.schoolId === schoolId && t.tenantId === tenantId && t.deletedAt === null
    );
    if (!target) return null;
    const now = new Date().toISOString();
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
    if (!this.state.schools.some((s) => s.id === row.schoolId && s.tenantId === row.tenantId && s.deletedAt === null)) {
      throw new DbConstraintError('fk_grade_levels_school', 'Composite FK violation: school mismatch.');
    }
    const normCode = row.code.trim().toUpperCase();
    if (this.state.gradeLevels.some((g) => g.schoolId === row.schoolId && g.code.toUpperCase() === normCode && g.deletedAt === null)) {
      throw new DbConstraintError('uq_grade_levels_school_code', `Grade code "${normCode}" already exists.`);
    }
    const copy = { ...row, code: normCode };
    this.state.gradeLevels.push(copy);
    this.flushIfNeeded();
    return copy;
  }

  public insertClass(row: ClassRecord): ClassRecord {
    const campusMatch = this.state.campuses.find(
      (c) => c.id === row.campusId && c.schoolId === row.schoolId && c.tenantId === row.tenantId && c.deletedAt === null
    );
    if (!campusMatch) {
      throw new DbConstraintError('fk_classes_campus_scope', 'Composite FK violation: campus mismatch.');
    }
    const gradeMatch = this.state.gradeLevels.find(
      (g) => g.id === row.gradeLevelId && g.schoolId === row.schoolId && g.tenantId === row.tenantId && g.deletedAt === null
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
    if (!this.state.schools.some((s) => s.id === row.schoolId && s.tenantId === row.tenantId && s.deletedAt === null)) {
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

  public insertStudentEnrollment(row: StudentEnrollmentRecord): StudentEnrollmentRecord {
    if (!this.state.campuses.some((c) => c.id === row.campusId && c.schoolId === row.schoolId && c.tenantId === row.tenantId && c.deletedAt === null)) {
      throw new DbConstraintError('fk_enroll_campus_scope', 'Composite FK violation: campus mismatch.');
    }
    if (!this.state.students.some((s) => s.id === row.studentId && s.schoolId === row.schoolId && s.tenantId === row.tenantId && s.deletedAt === null)) {
      throw new DbConstraintError('fk_enroll_student_scope', 'Composite FK violation: student mismatch.');
    }
    if (!this.state.academicYears.some((y) => y.id === row.academicYearId && y.schoolId === row.schoolId && y.tenantId === row.tenantId && y.deletedAt === null)) {
      throw new DbConstraintError('fk_enroll_year_scope', 'Composite FK violation: academic year mismatch.');
    }
    if (!this.state.classes.some((c) => c.id === row.classId && c.schoolId === row.schoolId && c.tenantId === row.tenantId && c.campusId === row.campusId && c.deletedAt === null)) {
      throw new DbConstraintError('fk_enroll_class_scope', 'Composite FK violation: class does not match campus/school/tenant.');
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
    tenantId: string,
    patch: Partial<StudentEnrollmentRecord>
  ): StudentEnrollmentRecord | null {
    const idx = this.state.studentEnrollments.findIndex(
      (e) => e.id === id && e.schoolId === schoolId && e.tenantId === tenantId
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

  public insertStaffProfile(row: StaffProfileRecord): StaffProfileRecord {
    if (!this.state.campuses.some((c) => c.id === row.campusId && c.schoolId === row.schoolId && c.tenantId === row.tenantId && c.deletedAt === null)) {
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
    tenantId: string,
    patch: Partial<StaffProfileRecord>
  ): StaffProfileRecord | null {
    const idx = this.state.staffProfiles.findIndex(
      (s) => s.id === id && s.schoolId === schoolId && s.tenantId === tenantId && s.deletedAt === null
    );
    if (idx === -1) return null;
    if (patch.campusId) {
      if (!this.state.campuses.some((c) => c.id === patch.campusId && c.schoolId === schoolId && c.tenantId === tenantId && c.deletedAt === null)) {
        throw new DbConstraintError('fk_staff_campus_scope', 'Target campus does not belong to this school and tenant.');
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
    tenantId: string
  ): StaffProfileRecord | null {
    const idx = this.state.staffProfiles.findIndex(
      (s) => s.id === id && s.schoolId === schoolId && s.tenantId === tenantId && s.deletedAt !== null
    );
    if (idx === -1) return null;
    const target = this.state.staffProfiles[idx];
    const campusMatch = this.state.campuses.find(
      (c) =>
        c.id === target.campusId &&
        c.schoolId === schoolId &&
        c.tenantId === tenantId &&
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
    if (!this.state.campuses.some((c) => c.id === row.campusId && c.schoolId === row.schoolId && c.tenantId === row.tenantId && c.deletedAt === null)) {
      throw new DbConstraintError('fk_ta_campus_scope', 'Composite FK violation: campus mismatch.');
    }
    if (!this.state.staffProfiles.some((s) => s.id === row.staffId && s.schoolId === row.schoolId && s.tenantId === row.tenantId && s.deletedAt === null)) {
      throw new DbConstraintError('fk_ta_staff_scope', 'Composite FK violation: staff mismatch.');
    }
    if (!this.state.academicYears.some((y) => y.id === row.academicYearId && y.schoolId === row.schoolId && y.tenantId === row.tenantId && y.deletedAt === null)) {
      throw new DbConstraintError('fk_ta_year_scope', 'Composite FK violation: academic year mismatch.');
    }
    if (!this.state.classes.some((c) => c.id === row.classId && c.schoolId === row.schoolId && c.tenantId === row.tenantId && c.campusId === row.campusId && c.deletedAt === null)) {
      throw new DbConstraintError('fk_ta_class_scope', 'Composite FK violation: class mismatch.');
    }
    if (row.subjectId) {
      if (!this.state.subjects.some((s) => s.id === row.subjectId && s.schoolId === row.schoolId && s.tenantId === row.tenantId && s.deletedAt === null)) {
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

  public softDeleteTeacherAssignment(id: string, schoolId: string, tenantId: string): boolean {
    const row = this.state.teacherAssignments.find(
      (a) => a.id === id && a.schoolId === schoolId && a.tenantId === tenantId && a.deletedAt === null
    );
    if (!row) return false;
    row.deletedAt = new Date().toISOString();
    this.flushIfNeeded();
    return true;
  }
}
