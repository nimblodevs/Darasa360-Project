import type { IsolationSuiteReport, IsolationTestResult } from '../../../../shared/types.ts';
import { DarasaDatabase, DbConstraintError } from '../../core/db.ts';
import { DomainEventBus } from '../../core/eventBus.ts';
import { SlidingWindowRateLimiter } from '../../core/rateLimiter.ts';
import { verifyModuleBoundaries } from '../../core/boundaryCheck.ts';
import { computeTotpCode, generateUuid } from '../../core/crypto.ts';
import { ConfigService } from '../../config/config.service.ts';
import { AuditService } from '../audit/public.ts';
import { RbacService } from '../rbac/public.ts';
import { IdentityService } from '../identity/public.ts';
import { TenancyService } from '../tenancy/public.ts';
import { MembershipService } from '../memberships/public.ts';
import { AuthzService } from '../authz/public.ts';
import { AuthService } from '../auth/public.ts';
import { StudentsService } from '../students/public.ts';
import { AcademicsService } from '../academics/public.ts';
import { StaffService } from '../staff/public.ts';

function runCase(
  id: string,
  criterion: string,
  category: IsolationTestResult['category'],
  name: string,
  expected: string,
  fn: () => string
): IsolationTestResult {
  const start = performance.now();
  try {
    const actual = fn();
    return {
      id,
      criterion,
      category,
      name,
      expected,
      actual,
      status: 'PASSED',
      durationMs: Math.round((performance.now() - start) * 100) / 100,
    };
  } catch (err) {
    return {
      id,
      criterion,
      category,
      name,
      expected,
      actual: err instanceof Error ? err.message : String(err),
      status: 'FAILED',
      durationMs: Math.round((performance.now() - start) * 100) / 100,
    };
  }
}

/**
 * Runs the Phase 1 positive and negative isolation suite against a completely
 * isolated ephemeral DarasaDatabase instance (zero pollution of live data).
 */
export function runIsolationSuite(): IsolationSuiteReport {
  const results: IsolationTestResult[] = [];
  const db = new DarasaDatabase({ persistPath: null });
  const events = new DomainEventBus();
  const config = new ConfigService({ NODE_ENV: 'test', JWT_ACCESS_TTL: '900' });
  const audit = new AuditService(db);
  const rbac = new RbacService(db, audit);
  const identity = new IdentityService(db);
  const tenancy = new TenancyService(db, audit, events);
  const memberships = new MembershipService(db, tenancy, rbac, identity, audit, events);
  const authz = new AuthzService(identity, memberships, rbac, tenancy);
  const auth = new AuthService(db, config, identity, tenancy, memberships, audit, events);
  const students = new StudentsService(db, tenancy, audit, events);
  const academics = new AcademicsService(db, tenancy, audit, events);
  const staff = new StaffService(db, tenancy, audit, events);

  const testPwd = `Test#${generateUuid().slice(0, 8)}A1`;
  const cid = 'isolation-suite';

  const registerAndVerify = (input: {
    email: string;
    password: string;
    fullName: string;
    organizationName?: string;
  }) => {
    const reg = auth.register({ ...input, correlationId: cid });
    if (reg.previewVerificationToken) {
      auth.verifyEmail({
        email: input.email,
        token: reg.previewVerificationToken,
        correlationId: cid,
      });
    }
    return auth.login({ email: input.email, password: input.password, correlationId: cid });
  };

  // Seed fixtures: 2 tenants, 3 schools (1 standalone, 1 multi-campus w/ 3 campuses, 1 in Tenant B)
  const adminA = registerAndVerify({
    email: 'admin.a@test.darasa360.local',
    password: testPwd,
    fullName: 'Tenant A Admin',
    organizationName: 'Rift Valley Schools Group',
  });
  const adminB = registerAndVerify({
    email: 'admin.b@test.darasa360.local',
    password: testPwd,
    fullName: 'Tenant B Admin',
    organizationName: 'Coastal Education Trust',
  });
  const multiSchoolTeacher = registerAndVerify({
    email: 'teacher.multi@test.darasa360.local',
    password: testPwd,
    fullName: 'Grace Wanjiku',
  });
  const campusAdminA = registerAndVerify({
    email: 'campus.a@test.darasa360.local',
    password: testPwd,
    fullName: 'Samuel Ochieng',
  });

  const tenantA = db.tables.tenants.find((t) => t.name === 'Rift Valley Schools Group')!;
  const tenantB = db.tables.tenants.find((t) => t.name === 'Coastal Education Trust')!;

  const standaloneSchool = tenancy.createSchool({
    tenantId: tenantA.id,
    name: 'Mlimani Preparatory',
    code: 'MLM-01',
    operatingModel: 'STANDALONE',
    actorUserId: adminA.user.id,
    correlationId: cid,
  });

  const multiCampusSchool = tenancy.createSchool({
    tenantId: tenantA.id,
    name: 'Savanna Academy',
    code: 'SAV-01',
    operatingModel: 'MULTI_CAMPUS',
    actorUserId: adminA.user.id,
    correlationId: cid,
  });

  const campusWestlands = tenancy.createCampus({
    tenantId: tenantA.id,
    schoolId: multiCampusSchool.school.id,
    name: 'Westlands Branch',
    code: 'WST',
    actorUserId: adminA.user.id,
    correlationId: cid,
  });

  const campusKaren = tenancy.createCampus({
    tenantId: tenantA.id,
    schoolId: multiCampusSchool.school.id,
    name: 'Karen Branch',
    code: 'KRN',
    actorUserId: adminA.user.id,
    correlationId: cid,
  });

  const tenantBSchool = tenancy.createSchool({
    tenantId: tenantB.id,
    name: 'Diani International School',
    code: 'DNI-01',
    operatingModel: 'STANDALONE',
    actorUserId: adminB.user.id,
    correlationId: cid,
  });

  // Assign memberships
  memberships.addSchoolMembership({
    tenantId: tenantA.id,
    schoolId: standaloneSchool.school.id,
    userId: multiSchoolTeacher.user.id,
    scope: 'CAMPUS',
    roleKey: 'teacher',
    actorUserId: adminA.user.id,
    correlationId: cid,
  });

  memberships.addSchoolMembership({
    tenantId: tenantB.id,
    schoolId: tenantBSchool.school.id,
    userId: multiSchoolTeacher.user.id,
    scope: 'CAMPUS',
    roleKey: 'teacher',
    actorUserId: adminB.user.id,
    correlationId: cid,
  });

  memberships.addSchoolMembership({
    tenantId: tenantA.id,
    schoolId: multiCampusSchool.school.id,
    userId: campusAdminA.user.id,
    scope: 'CAMPUS',
    campusIds: [campusWestlands.id],
    roleKey: 'campus_admin',
    actorUserId: adminA.user.id,
    correlationId: cid,
  });

  // AC-1 & AC-2: Register, login, hashed refresh rotation & reuse detection
  results.push(
    runCase(
      'T-01',
      'AC-1 / AC-2',
      'Auth & 2FA',
      'Access token verification & refresh token stored hashed',
      'JWT valid; stored refresh token differs from plaintext token',
      () => {
        const verified = auth.verifyAccessToken(adminA.accessToken);
        const storedTokens = db.tables.refreshTokens;
        const leakedPlaintext = storedTokens.some((t) => t.tokenHash === adminA.refreshToken);
        if (verified.userId !== adminA.user.id) throw new Error('JWT sub mismatch');
        if (leakedPlaintext) throw new Error('Plaintext refresh token found in DB');
        return 'JWT verified and refresh token stored exclusively as HMAC-SHA256 hash.';
      }
    )
  );

  results.push(
    runCase(
      'T-02',
      'AC-2',
      'Auth & 2FA',
      'Refresh token rotation revokes session on reuse',
      'Replaying rotated token throws REFRESH_TOKEN_REUSED and revokes session',
      () => {
        const login = auth.login({
          email: adminA.user.email,
          password: testPwd,
          correlationId: cid,
        });
        const rotated = auth.refresh({ refreshToken: login.refreshToken, correlationId: cid });
        if (rotated.refreshToken === login.refreshToken) {
          throw new Error('Refresh token did not rotate');
        }
        let blocked = false;
        try {
          auth.refresh({ refreshToken: login.refreshToken, correlationId: cid });
        } catch (e) {
          blocked = e instanceof Error && 'code' in e && (e as { code: string }).code === 'REFRESH_TOKEN_REUSED';
        }
        if (!blocked) throw new Error('Reused refresh token was not rejected');

        let sessionInvalid = false;
        try {
          auth.verifyAccessToken(rotated.accessToken);
        } catch {
          sessionInvalid = true;
        }
        if (!sessionInvalid) throw new Error('Session remained active after token reuse');
        return 'Rotated token replay rejected (REFRESH_TOKEN_REUSED) and session revoked.';
      }
    )
  );

  results.push(
    runCase(
      'T-03',
      'AC-14',
      'Auth & 2FA',
      'Sliding-window rate limiter enforces 429 threshold',
      '6th login attempt within window denied with retryAfterSeconds > 0',
      () => {
        const limiter = new SlidingWindowRateLimiter(60_000, 5);
        for (let i = 0; i < 5; i++) {
          const ok = limiter.check('ip:10.0.0.1');
          if (!ok.allowed) throw new Error(`Attempt ${i + 1} unexpectedly blocked`);
        }
        const sixth = limiter.check('ip:10.0.0.1');
        if (sixth.allowed || sixth.retryAfterSeconds <= 0) {
          throw new Error('6th request was not rate-limited');
        }
        return `Attempts 1–5 allowed; attempt 6 blocked (Retry-After: ${sixth.retryAfterSeconds}s).`;
      }
    )
  );

  // AC-3 & AC-4: Multi-school identity & context switching
  results.push(
    runCase(
      'T-04',
      'AC-3 / AC-4',
      'Tenancy & Scope',
      'Single global user holds memberships across multiple tenants/schools',
      'User resolves authorized contexts in both Tenant A and Tenant B',
      () => {
        const contexts = memberships.getAuthorizedContextsForUser(multiSchoolTeacher.user.id);
        const tenantIds = new Set(contexts.map((c) => c.tenantId));
        if (tenantIds.size !== 2) {
          throw new Error(`Expected 2 tenants, got ${tenantIds.size}`);
        }
        return `Resolved ${contexts.length} authorized contexts across 2 distinct tenants.`;
      }
    )
  );

  // AC-5: Cross-tenant isolation
  results.push(
    runCase(
      'T-05',
      'AC-5',
      'Tenancy & Scope',
      'Negative: Tenant A admin cannot access Tenant B tenant or schools',
      'FORBIDDEN_SCOPE (403) raised for cross-tenant requests',
      () => {
        const payload = auth.verifyAccessToken(adminA.accessToken);
        const ctxA = authz.resolveContext({
          userId: payload.userId,
          sessionId: payload.sessionId,
          requestedTenantId: tenantA.id,
          correlationId: cid,
        });
        let tenantDenied = false;
        try {
          authz.assertTenantAccess(ctxA, tenantB.id);
        } catch {
          tenantDenied = true;
        }
        let schoolDenied = false;
        try {
          authz.assertSchoolAccess(ctxA, tenantBSchool.school.id);
        } catch {
          schoolDenied = true;
        }
        if (!tenantDenied || !schoolDenied) {
          throw new Error('Cross-tenant guard failed to block Tenant B access');
        }
        return 'Cross-tenant access to Tenant B organization and schools denied (403).';
      }
    )
  );

  // AC-6: Cross-school isolation
  results.push(
    runCase(
      'T-06',
      'AC-6',
      'Tenancy & Scope',
      'Negative: Campus-scoped user in School 2 cannot read School 1',
      'FORBIDDEN_SCOPE (403) raised for unassigned school',
      () => {
        const payload = auth.verifyAccessToken(campusAdminA.accessToken);
        const ctx = authz.resolveContext({
          userId: payload.userId,
          sessionId: payload.sessionId,
          requestedTenantId: tenantA.id,
          requestedSchoolId: multiCampusSchool.school.id,
          requestedCampusId: campusWestlands.id,
          correlationId: cid,
        });
        let blocked = false;
        try {
          authz.assertSchoolAccess(ctx, standaloneSchool.school.id);
        } catch {
          blocked = true;
        }
        if (!blocked) throw new Error('Cross-school access unexpectedly allowed');
        return 'Access to unassigned sibling school denied (403).';
      }
    )
  );

  // AC-7: Cross-campus isolation
  results.push(
    runCase(
      'T-07',
      'AC-7',
      'Tenancy & Scope',
      'Negative: Westlands campus admin cannot access Karen campus',
      'FORBIDDEN_SCOPE (403) raised for unassigned campus',
      () => {
        const payload = auth.verifyAccessToken(campusAdminA.accessToken);
        const ctx = authz.resolveContext({
          userId: payload.userId,
          sessionId: payload.sessionId,
          requestedTenantId: tenantA.id,
          requestedSchoolId: multiCampusSchool.school.id,
          requestedCampusId: campusWestlands.id,
          correlationId: cid,
        });
        let blocked = false;
        try {
          authz.assertCampusAccess(ctx, campusKaren.id);
        } catch {
          blocked = true;
        }
        if (!blocked) throw new Error('Cross-campus access unexpectedly allowed');
        return 'Westlands campus admin denied access to Karen campus (403).';
      }
    )
  );

  // AC-10 & AC-11: Default campus & operating models
  results.push(
    runCase(
      'T-08',
      'AC-10 / AC-11',
      'Tenancy & Scope',
      'STANDALONE and MULTI_CAMPUS schools auto-receive exactly 1 default campus',
      '1 default campus each; extra campus blocked on STANDALONE school',
      () => {
        const sCampuses = tenancy.listCampusesBySchool(tenantA.id, standaloneSchool.school.id);
        const mCampuses = tenancy.listCampusesBySchool(tenantA.id, multiCampusSchool.school.id);
        if (sCampuses.filter((c) => c.isDefault).length !== 1) {
          throw new Error('Standalone school missing unique default campus');
        }
        if (mCampuses.filter((c) => c.isDefault).length !== 1 || mCampuses.length !== 3) {
          throw new Error('Multi-campus school campus counts mismatch');
        }
        let standaloneBlocked = false;
        try {
          tenancy.createCampus({
            tenantId: tenantA.id,
            schoolId: standaloneSchool.school.id,
            name: 'Illegal Branch',
            code: 'ILL',
            actorUserId: adminA.user.id,
            correlationId: cid,
          });
        } catch {
          standaloneBlocked = true;
        }
        if (!standaloneBlocked) throw new Error('Standalone school allowed a second campus');
        return 'Default campus verified on both models; extra campus blocked on STANDALONE.';
      }
    )
  );

  // AC-8: Composite FK enforcement
  results.push(
    runCase(
      'T-09',
      'AC-8',
      'DB Constraints & RLS',
      'Negative: Composite FK blocks cross-tenant campus insertion',
      'DbConstraintError (fk_campuses_school_tenant) thrown',
      () => {
        let threw = false;
        try {
          db.insertCampus({
            id: generateUuid(),
            tenantId: tenantB.id, // Mismatched tenant!
            schoolId: multiCampusSchool.school.id, // Belongs to Tenant A!
            name: 'Cross-Tenant Spoof Campus',
            code: 'SPF',
            isDefault: false,
            status: 'ACTIVE',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            deletedAt: null,
          });
        } catch (err) {
          threw = err instanceof DbConstraintError && err.constraint === 'fk_campuses_school_tenant';
        }
        if (!threw) throw new Error('Composite FK failed to block mismatched (school_id, tenant_id)');
        return 'Database rejected cross-tenant insert via fk_campuses_school_tenant.';
      }
    )
  );

  // AC-8b: Partial unique index for default campus
  results.push(
    runCase(
      'T-10',
      'AC-8',
      'DB Constraints & RLS',
      'Negative: Partial unique index blocks duplicate default campus per school',
      'DbConstraintError (uq_campuses_one_default_per_school) thrown',
      () => {
        let threw = false;
        try {
          db.insertCampus({
            id: generateUuid(),
            tenantId: tenantA.id,
            schoolId: multiCampusSchool.school.id,
            name: 'Duplicate Default',
            code: 'DEF2',
            isDefault: true,
            status: 'ACTIVE',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            deletedAt: null,
          });
        } catch (err) {
          threw =
            err instanceof DbConstraintError &&
            err.constraint === 'uq_campuses_one_default_per_school';
        }
        if (!threw) throw new Error('Partial unique index failed to block second default campus');
        return 'Database enforced single active default campus per school.';
      }
    )
  );

  // AC-9: RLS bypass check
  results.push(
    runCase(
      'T-11',
      'AC-9',
      'DB Constraints & RLS',
      'Negative: RLS blocks reads without app.current_tenant_id session variable',
      '0 rows returned when tenant context is unset',
      () => {
        const leakedSchools = db.withRls(
          { currentTenantId: null, currentUserId: null, systemBypass: false },
          () => db.selectSchools()
        );
        const leakedLogs = db.withRls(
          { currentTenantId: null, currentUserId: null, systemBypass: false },
          () => db.selectAuditLogs()
        );
        if (leakedSchools.length !== 0 || leakedLogs.length !== 0) {
          throw new Error(`RLS leaked ${leakedSchools.length} schools / ${leakedLogs.length} logs`);
        }
        return 'RLS returned 0 schools and 0 audit logs with unset tenant variable.';
      }
    )
  );

  // AC-12: Transactional append-only audit logs
  results.push(
    runCase(
      'T-12',
      'AC-12',
      'Audit & Boundaries',
      'Audit logs written transactionally and block UPDATE/DELETE',
      'Rollback drops audit entry on tx failure; deleteAuditLog throws',
      () => {
        const beforeCount = db.tables.auditLogs.length;
        try {
          db.transaction(() => {
            audit.record({
              tenantId: tenantA.id,
              schoolId: null,
              campusId: null,
              actorUserId: adminA.user.id,
              action: 'test.rolled_back',
              entityType: 'test',
              entityId: 'rb-1',
              correlationId: cid,
            });
            throw new Error('Simulated tx failure');
          });
        } catch {
          // expected rollback
        }
        if (db.tables.auditLogs.length !== beforeCount) {
          throw new Error('Audit entry survived transaction rollback');
        }
        let deleteBlocked = false;
        try {
          db.deleteAuditLog();
        } catch (err) {
          deleteBlocked =
            err instanceof DbConstraintError && err.constraint === 'audit_logs_append_only';
        }
        if (!deleteBlocked) throw new Error('Append-only guard did not block DELETE');
        return 'Rollback removed uncommitted audit row and DELETE threw audit_logs_append_only.';
      }
    )
  );

  // T-14: Optional 2FA lifecycle (enroll -> verify -> challenge -> recovery code single-use -> disable)
  results.push(
    runCase(
      'T-14',
      '2FA',
      'Auth & 2FA',
      'Optional 2FA enrollment, login challenge, recovery code single-use, and disable',
      'Login requires 2FA once enabled; recovery code works once; disable clears 2FA',
      () => {
        const user2fa = registerAndVerify({
          email: 'twofa.user@test.darasa360.local',
          password: testPwd,
          fullName: 'Two Factor User',
        });
        const enrolled = auth.beginTwoFactorEnroll(user2fa.user.id);
        const code = computeTotpCode(enrolled.secret);
        const confirmed = auth.confirmTwoFactorEnroll({
          userId: user2fa.user.id,
          code,
          correlationId: cid,
        });
        if (!confirmed.user.twoFactorEnabled || confirmed.recoveryCodes.length !== 8) {
          throw new Error('2FA was not enabled or recovery codes were not issued');
        }

        let challengeTriggered = false;
        try {
          auth.login({ email: user2fa.user.email, password: testPwd, correlationId: cid });
        } catch (err) {
          challengeTriggered =
            err instanceof Error && 'code' in err && (err as { code: string }).code === 'TWO_FACTOR_REQUIRED';
        }
        if (!challengeTriggered) throw new Error('Login did not require 2FA code after enabling');

        const recoveryCode = confirmed.recoveryCodes[0];
        auth.login({
          email: user2fa.user.email,
          password: testPwd,
          twoFactorCode: recoveryCode,
          correlationId: cid,
        });

        let replayBlocked = false;
        try {
          auth.login({
            email: user2fa.user.email,
            password: testPwd,
            twoFactorCode: recoveryCode,
            correlationId: cid,
          });
        } catch {
          replayBlocked = true;
        }
        if (!replayBlocked) throw new Error('Recovery code worked more than once');

        const disabled = auth.disableTwoFactor({
          userId: user2fa.user.id,
          password: testPwd,
          correlationId: cid,
        });
        if (disabled.twoFactorEnabled) throw new Error('2FA stayed enabled after disable');

        return '2FA enroll, login challenge, single-use recovery code, and disable verified.';
      }
    )
  );

  // T-15: Student Information isolation, composite FK & soft-delete preservation
  results.push(
    runCase(
      'T-15',
      'AC-5 / AC-7 / AC-8',
      'Tenancy & Scope',
      'Student records respect campus scope, composite FK, and soft-delete',
      'Westlands admin cannot read Karen student; cross-tenant insert rejected; soft-delete preserves row',
      () => {
        const enrolled = students.enrollStudent({
          tenantId: tenantA.id,
          schoolId: multiCampusSchool.school.id,
          allowedCampusIds: null,
          data: {
            campusId: campusKaren.id,
            admissionNumber: 'SAV/2026/901',
            firstName: 'Zuri',
            lastName: 'Njoroge',
            dateOfBirth: '2015-05-10',
            gender: 'FEMALE',
            gradeLevel: 'Grade 5',
            stream: 'East',
          },
          actorUserId: adminA.user.id,
          correlationId: cid,
        });

        // Westlands campus admin must not see Karen campus student
        const leaked = students.getStudentScoped(
          tenantA.id,
          multiCampusSchool.school.id,
          [campusWestlands.id],
          enrolled.id
        );
        if (leaked) throw new Error('Westlands campus admin read Karen campus student');

        // Cross-tenant composite FK insert must fail
        let fkBlocked = false;
        try {
          db.insertStudent({
            id: generateUuid(),
            tenantId: tenantB.id,
            schoolId: multiCampusSchool.school.id,
            campusId: campusKaren.id,
            admissionNumber: 'SPOOF/001',
            firstName: 'Bad',
            middleName: null,
            lastName: 'Insert',
            dateOfBirth: '2015-01-01',
            gender: 'OTHER',
            gradeLevel: 'Grade 1',
            stream: null,
            admissionDate: '2026-01-10',
            status: 'ACTIVE',
            nationalNemisUpi: null,
            medicalNotes: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            deletedAt: null,
          });
        } catch (err) {
          fkBlocked = err instanceof DbConstraintError && err.constraint === 'fk_students_campus_scope';
        }
        if (!fkBlocked) throw new Error('Composite FK failed to reject cross-tenant student insert');

        // Soft delete hides from scoped reads while preserving row in DB
        students.archiveStudent({
          tenantId: tenantA.id,
          schoolId: multiCampusSchool.school.id,
          studentId: enrolled.id,
          allowedCampusIds: null,
          actorUserId: adminA.user.id,
          correlationId: cid,
        });
        const afterDelete = students.getStudentScoped(
          tenantA.id,
          multiCampusSchool.school.id,
          null,
          enrolled.id
        );
        const preservedRow = db.tables.students.find((s) => s.id === enrolled.id);
        if (afterDelete !== null || !preservedRow || preservedRow.deletedAt === null) {
          throw new Error('Soft-delete did not hide student or failed to preserve record');
        }

        return 'Campus isolation enforced, cross-tenant FK rejected, and soft-delete preserved history.';
      }
    )
  );

  // T-16: Custom role tenant isolation, per-tenant permission overrides & lockout guard
  results.push(
    runCase(
      'T-16',
      'RBAC',
      'Tenancy & Scope',
      'Custom roles and permission overrides stay isolated per tenant with lockout guard',
      'Tenant B cannot see Tenant A custom role or permission override; tenant_admin core perms locked',
      () => {
        const customRole = rbac.createCustomRole({
          tenantId: tenantA.id,
          name: 'Academic Registrar',
          description: 'Manages enrollment records',
          scopeDefault: 'SCHOOL',
          permissionKeys: ['school.read', 'student.read', 'student.create'],
          actorUserId: adminA.user.id,
          correlationId: cid,
        });

        const tenantBRoles = rbac.listRoles(tenantB.id);
        if (tenantBRoles.some((r) => r.id === customRole.id)) {
          throw new Error('Tenant B saw Tenant A custom role');
        }

        // Cross-tenant assignment of Tenant A custom role into Tenant B must fail
        const teacherInB = db.tables.schoolMemberships.find(
          (m) => m.schoolId === tenantBSchool.school.id && m.userId === multiSchoolTeacher.user.id
        )!;
        let crossAssignBlocked = false;
        try {
          rbac.assignRole({
            schoolMembershipId: teacherInB.id,
            roleId: customRole.id,
            tenantId: tenantB.id,
            schoolId: tenantBSchool.school.id,
            actorUserId: adminB.user.id,
            correlationId: cid,
          });
        } catch {
          crossAssignBlocked = true;
        }
        if (!crossAssignBlocked) {
          throw new Error('Cross-tenant custom role assignment unexpectedly succeeded');
        }

        // Per-tenant system role override only affects Tenant A
        const teacherRole = rbac.getRoleByKey('teacher')!;
        rbac.updateRolePermissions({
          tenantId: tenantA.id,
          roleId: teacherRole.id,
          permissionKeys: ['school.read', 'campus.read', 'student.read', 'student.create'],
          actorIsTenantScope: true,
          actorUserId: adminA.user.id,
          correlationId: cid,
        });
        const teacherPermsA = rbac.getPermissionsForRoleKeys(['teacher'], tenantA.id);
        const teacherPermsB = rbac.getPermissionsForRoleKeys(['teacher'], tenantB.id);
        if (!teacherPermsA.includes('student.create') || teacherPermsB.includes('student.create')) {
          throw new Error('System role permission override leaked across tenants');
        }

        // Lockout guard protects core tenant_admin permissions
        const tenantAdminRole = rbac.getRoleByKey('tenant_admin')!;
        let lockoutBlocked = false;
        try {
          rbac.updateRolePermissions({
            tenantId: tenantA.id,
            roleId: tenantAdminRole.id,
            permissionKeys: ['school.read'],
            actorIsTenantScope: true,
            actorUserId: adminA.user.id,
            correlationId: cid,
          });
        } catch {
          lockoutBlocked = true;
        }
        if (!lockoutBlocked) {
          throw new Error('Allowed removal of locked tenant_admin governance permissions');
        }

        // Reset restores Tenant A teacher role to default
        rbac.resetRolePermissions({
          tenantId: tenantA.id,
          roleId: teacherRole.id,
          actorIsTenantScope: true,
          actorUserId: adminA.user.id,
          correlationId: cid,
        });
        if (rbac.getPermissionsForRoleKeys(['teacher'], tenantA.id).includes('student.create')) {
          throw new Error('Reset failed to restore default permissions');
        }

        return 'Custom roles, overrides, reset, and tenant_admin lockout guard enforced.';
      }
    )
  );

  // T-17: Academic Foundation constraints, closed-term guard & cross-campus isolation
  results.push(
    runCase(
      'T-17',
      'Phase 3',
      'DB Constraints & RLS',
      'Academics enforce single-current year, closed-term lock, composite FK, and campus scope',
      'Only one current year, closed term locked, cross-tenant class FK rejected, Westlands cannot see Karen classes',
      () => {
        const y2026 = academics.createAcademicYear({
          tenantId: tenantA.id,
          schoolId: multiCampusSchool.school.id,
          name: '2026 Academic Year',
          startDate: '2026-01-05',
          endDate: '2026-11-27',
          setCurrent: true,
          actorUserId: adminA.user.id,
          correlationId: cid,
        });
        const y2027 = academics.createAcademicYear({
          tenantId: tenantA.id,
          schoolId: multiCampusSchool.school.id,
          name: '2027 Academic Year',
          startDate: '2027-01-04',
          endDate: '2027-11-26',
          setCurrent: true,
          actorUserId: adminA.user.id,
          correlationId: cid,
        });
        const currentYears = db.tables.academicYears.filter(
          (y) => y.schoolId === multiCampusSchool.school.id && y.isCurrent && y.deletedAt === null
        );
        if (currentYears.length !== 1 || currentYears[0].id !== y2027.id) {
          throw new Error('Expected exactly one current academic year (2027)');
        }

        // Duplicate current insert directly at DB layer must throw partial unique index error
        let uqBlocked = false;
        try {
          db.insertAcademicYear({
            id: generateUuid(),
            tenantId: tenantA.id,
            schoolId: multiCampusSchool.school.id,
            name: '2028 Academic Year',
            startDate: '2028-01-05',
            endDate: '2028-11-25',
            status: 'ACTIVE',
            isCurrent: true,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            deletedAt: null,
          });
        } catch (err) {
          uqBlocked = err instanceof DbConstraintError && err.constraint === 'uq_academic_years_one_current';
        }
        if (!uqBlocked) throw new Error('Partial unique index allowed two current academic years');

        // Closed term immutability
        const term1 = academics.createTerm({
          tenantId: tenantA.id,
          schoolId: multiCampusSchool.school.id,
          academicYearId: y2026.id,
          name: 'Term 1',
          sequenceOrder: 1,
          startDate: '2026-01-05',
          endDate: '2026-04-03',
          setCurrent: true,
          actorUserId: adminA.user.id,
          correlationId: cid,
        });
        academics.updateTermStatus({
          tenantId: tenantA.id,
          schoolId: multiCampusSchool.school.id,
          termId: term1.id,
          status: 'CLOSED',
          actorUserId: adminA.user.id,
          correlationId: cid,
        });
        let closedBlocked = false;
        try {
          academics.updateTermStatus({
            tenantId: tenantA.id,
            schoolId: multiCampusSchool.school.id,
            termId: term1.id,
            status: 'ACTIVE',
            setCurrent: true,
            actorUserId: adminA.user.id,
            correlationId: cid,
          });
        } catch {
          closedBlocked = true;
        }
        if (!closedBlocked) throw new Error('Closed term was illegally reopened');

        // Grade & cross-campus class isolation
        const grade10 = academics.createGradeLevel({
          tenantId: tenantA.id,
          schoolId: multiCampusSchool.school.id,
          name: 'Year 10',
          code: 'YR10',
          curriculumCode: 'IGCSE',
          sequenceOrder: 10,
          actorUserId: adminA.user.id,
          correlationId: cid,
        });
        const karenClass = academics.createClass({
          tenantId: tenantA.id,
          schoolId: multiCampusSchool.school.id,
          campusId: campusKaren.id,
          gradeLevelId: grade10.id,
          name: 'Year 10 Karen A',
          streamName: 'A',
          code: 'Y10-K-A',
          capacity: 25,
          allowedCampusIds: null,
          actorUserId: adminA.user.id,
          correlationId: cid,
        });

        const westlandsOverview = academics.getOverview(
          tenantA.id,
          multiCampusSchool.school.id,
          [campusWestlands.id]
        );
        if (westlandsOverview.classes.some((c) => c.id === karenClass.id)) {
          throw new Error('Westlands scope saw Karen campus class');
        }

        // Cross-tenant class composite FK insert rejected
        let classFkBlocked = false;
        try {
          db.insertClass({
            id: generateUuid(),
            tenantId: tenantB.id,
            schoolId: multiCampusSchool.school.id,
            campusId: campusKaren.id,
            gradeLevelId: grade10.id,
            name: 'Spoof Class',
            streamName: null,
            code: 'SPOOF',
            capacity: 20,
            status: 'ACTIVE',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            deletedAt: null,
          });
        } catch (err) {
          classFkBlocked = err instanceof DbConstraintError && err.constraint === 'fk_classes_campus_scope';
        }
        if (!classFkBlocked) throw new Error('Composite FK failed to reject cross-tenant class insert');

        return 'Single-current year, closed-term lock, class FK, and campus scope enforced.';
      }
    )
  );

  // T-18: Staff directory isolation, unique staffNumber, assignment FK & soft-delete
  results.push(
    runCase(
      'T-18',
      'Phase 3',
      'Tenancy & Scope',
      'Staff profiles and teacher assignments enforce campus scope, uniqueness, and soft-delete',
      'Westlands cannot see Karen staff; duplicate staff number rejected; cross-campus assignment blocked; soft-delete preserved',
      () => {
        const karenTeacher = staff.createStaff({
          tenantId: tenantA.id,
          schoolId: multiCampusSchool.school.id,
          allowedCampusIds: null,
          data: {
            campusId: campusKaren.id,
            staffNumber: 'SAV-STF-901',
            fullName: 'Beatrice Mwai',
            email: 'b.mwai@savanna.test',
            phone: '+254712000901',
            department: 'IGCSE Sciences',
            designation: 'Physics Teacher',
            employmentType: 'PERMANENT',
          },
          actorUserId: adminA.user.id,
          correlationId: cid,
        });

        const westlandsStaff = staff.listStaff({
          tenantId: tenantA.id,
          schoolId: multiCampusSchool.school.id,
          allowedCampusIds: [campusWestlands.id],
        });
        if (westlandsStaff.some((s) => s.id === karenTeacher.id)) {
          throw new Error('Westlands scope saw Karen staff profile');
        }

        // Duplicate staffNumber in same school blocked
        let dupBlocked = false;
        try {
          staff.createStaff({
            tenantId: tenantA.id,
            schoolId: multiCampusSchool.school.id,
            allowedCampusIds: null,
            data: {
              campusId: campusWestlands.id,
              staffNumber: 'sav-stf-901',
              fullName: 'Duplicate Person',
              email: 'dup@savanna.test',
              designation: 'Teacher',
              employmentType: 'CONTRACT',
            },
            actorUserId: adminA.user.id,
            correlationId: cid,
          });
        } catch (err) {
          dupBlocked = err instanceof DbConstraintError && err.constraint === 'uq_staff_school_number';
        }
        if (!dupBlocked) throw new Error('Duplicate staff number in same school was allowed');

        // Cross-campus teacher assignment composite FK blocked
        const karenClass = db.tables.classes.find(
          (c) => c.schoolId === multiCampusSchool.school.id && c.campusId === campusKaren.id
        )!;
        const yearRow = db.tables.academicYears.find(
          (y) => y.schoolId === multiCampusSchool.school.id && y.isCurrent
        )!;
        let assignFkBlocked = false;
        try {
          db.insertTeacherAssignment({
            id: generateUuid(),
            tenantId: tenantA.id,
            schoolId: multiCampusSchool.school.id,
            campusId: campusWestlands.id,
            staffId: karenTeacher.id,
            academicYearId: yearRow.id,
            classId: karenClass.id,
            subjectId: null,
            roleType: 'CLASS_TEACHER',
            createdAt: new Date().toISOString(),
            deletedAt: null,
          });
        } catch (err) {
          assignFkBlocked = err instanceof DbConstraintError && err.constraint === 'fk_ta_class_scope';
        }
        if (!assignFkBlocked) throw new Error('Composite FK failed to block cross-campus teacher assignment');

        // Soft delete hides staff while keeping row in DB
        staff.archiveStaff({
          tenantId: tenantA.id,
          schoolId: multiCampusSchool.school.id,
          staffId: karenTeacher.id,
          allowedCampusIds: null,
          actorUserId: adminA.user.id,
          correlationId: cid,
        });
        const visibleAfter = staff.getStaffScoped(
          tenantA.id,
          multiCampusSchool.school.id,
          null,
          karenTeacher.id
        );
        const preserved = db.tables.staffProfiles.find((s) => s.id === karenTeacher.id);
        if (visibleAfter !== null || !preserved || preserved.deletedAt === null) {
          throw new Error('Staff archive failed to hide record or preserve row');
        }

        return 'Staff scope, unique staff number, assignment FK, and soft-delete verified.';
      }
    )
  );

  // T-19: Single-school vs multi-school organization structure rules
  results.push(
    runCase(
      'T-19',
      'Tenancy',
      'Tenancy & Scope',
      'Organizations cleanly support one school or multiple schools with safe transitions',
      'SINGLE org blocks 2nd school; upgrade to MULTIPLE allows 2nd school; downgrade blocked with >1 schools',
      () => {
        const singleOrg = tenancy.createTenant({
          name: 'Single Academy Trust',
          schoolStructure: 'SINGLE',
          actorUserId: adminA.user.id,
          correlationId: cid,
        });
        tenancy.createSchool({
          tenantId: singleOrg.id,
          name: 'Only High School',
          code: 'ONLY-1',
          operatingModel: 'STANDALONE',
          actorUserId: adminA.user.id,
          correlationId: cid,
        });

        let secondBlocked = false;
        try {
          tenancy.createSchool({
            tenantId: singleOrg.id,
            name: 'Extra School',
            code: 'EXT-2',
            operatingModel: 'STANDALONE',
            actorUserId: adminA.user.id,
            correlationId: cid,
          });
        } catch {
          secondBlocked = true;
        }
        if (!secondBlocked) {
          throw new Error('SINGLE organization allowed creating a second school');
        }

        // Upgrading to MULTIPLE allows adding additional schools
        tenancy.updateTenant({
          tenantId: singleOrg.id,
          schoolStructure: 'MULTIPLE',
          actorUserId: adminA.user.id,
          correlationId: cid,
        });
        tenancy.createSchool({
          tenantId: singleOrg.id,
          name: 'Second Branch Academy',
          code: 'SEC-2',
          operatingModel: 'MULTI_CAMPUS',
          actorUserId: adminA.user.id,
          correlationId: cid,
        });

        // Downgrading back to SINGLE must be blocked while 2 schools exist
        let downgradeBlocked = false;
        try {
          tenancy.updateTenant({
            tenantId: singleOrg.id,
            schoolStructure: 'SINGLE',
            actorUserId: adminA.user.id,
            correlationId: cid,
          });
        } catch {
          downgradeBlocked = true;
        }
        if (!downgradeBlocked) {
          throw new Error('Allowed downgrading organization to SINGLE while 2 schools exist');
        }

        return 'Single-school cap, upgrade to multiple schools, and downgrade guard enforced.';
      }
    )
  );

  // AC-18: Static module boundary enforcement
  const boundaryViolations = verifyModuleBoundaries();
  results.push(
    runCase(
      'T-13',
      'AC-18',
      'Audit & Boundaries',
      'Modular monolith boundaries enforce public.ts-only cross-module imports',
      '0 boundary violations across server/src/modules/*',
      () => {
        if (boundaryViolations.length > 0) {
          throw new Error(`Found ${boundaryViolations.length} boundary violation(s)`);
        }
        return 'All server/src/modules/* cross-module imports pass via public.ts contracts only.';
      }
    )
  );

  const passed = results.filter((r) => r.status === 'PASSED').length;
  const failed = results.length - passed;

  return {
    runAt: new Date().toISOString(),
    total: results.length,
    passed,
    failed,
    results,
    boundaryViolations,
  };
}
