import type { IsolationSuiteReport, IsolationTestResult } from './isolation.types.ts';
import { DarasaDatabase, DbConstraintError } from '../../core/db.ts';
import { DomainEventBus } from '../../core/eventBus.ts';
import { SlidingWindowRateLimiter } from '../../core/rateLimiter.ts';
import { verifyModuleBoundaries } from '../../core/boundaryCheck.ts';
import { computeTotpCode, generateUuid } from '../../core/crypto.ts';
import { ConfigService } from '../../config/config.service.ts';
import { AuditService } from '../audit/index.ts';
import { RbacService } from '../rbac/index.ts';
import { IdentityService } from '../identity/index.ts';
import { OrganizationsService } from '../organizations/index.ts';
import { MembershipService } from '../memberships/index.ts';
import { AuthzService } from '../authz/index.ts';
import { AuthService } from '../auth/index.ts';
import { StudentsService } from '../students/index.ts';
import { AcademicsService } from '../academics/index.ts';
import { StaffService } from '../staff/index.ts';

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
  const config = new ConfigService({ NODE_ENV: 'test', JWT_ACCESS_TTL: '15' });
  const audit = new AuditService(db);
  const rbac = new RbacService(db, audit);
  const identity = new IdentityService(db);
  const organizations = new OrganizationsService(db, audit, events);
  const memberships = new MembershipService(db, organizations, rbac, identity, audit, events);
  const authz = new AuthzService(identity, memberships, rbac, organizations);
  const auth = new AuthService(db, config, identity, organizations, memberships, audit, events);
  const students = new StudentsService(db, organizations, audit, events);
  const academics = new AcademicsService(db, organizations, audit, events);
  const staff = new StaffService(db, organizations, audit, events);

  const testPwd = `Test#${generateUuid().slice(0, 8)}A1`;
  const cid = 'isolation-suite';

  const registerAndVerify = (input: {
    email: string;
    password: string;
    fullName: string;
    organizationName?: string;
  }) => {
    const reg = auth.register({ ...input, requestId: cid });
    if (reg.previewVerificationToken) {
      auth.verifyEmail({
        email: input.email,
        token: reg.previewVerificationToken,
        requestId: cid,
      });
    }
    return auth.login({ email: input.email, password: input.password, requestId: cid });
  };

  // Seed fixtures: 2 organizations, 3 schools (1 standalone, 1 multi-campus w/ 3 campuses, 1 in Organization B)
  const adminA = registerAndVerify({
    email: 'admin.a@test.darasa360.local',
    password: testPwd,
    fullName: 'Organization A Admin',
    organizationName: 'Rift Valley Schools Group',
  });
  const adminB = registerAndVerify({
    email: 'admin.b@test.darasa360.local',
    password: testPwd,
    fullName: 'Organization B Admin',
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

  const organizationA = db.tables.organizations.find((t) => t.name === 'Rift Valley Schools Group')!;
  const organizationB = db.tables.organizations.find((t) => t.name === 'Coastal Education Trust')!;

  const standaloneSchool = organizations.createSchool({
    organizationId: organizationA.id,
    name: 'Mlimani Preparatory',
    code: 'MLM-01',
    operatingModel: 'STANDALONE',
    actorUserId: adminA.user.id,
    requestId: cid,
  });

  const multiCampusSchool = organizations.createSchool({
    organizationId: organizationA.id,
    name: 'Savanna Academy',
    code: 'SAV-01',
    operatingModel: 'MULTI_CAMPUS',
    actorUserId: adminA.user.id,
    requestId: cid,
  });

  const campusWestlands = organizations.createCampus({
    organizationId: organizationA.id,
    schoolId: multiCampusSchool.school.id,
    name: 'Westlands Branch',
    code: 'WST',
    actorUserId: adminA.user.id,
    requestId: cid,
  });

  const campusKaren = organizations.createCampus({
    organizationId: organizationA.id,
    schoolId: multiCampusSchool.school.id,
    name: 'Karen Branch',
    code: 'KRN',
    actorUserId: adminA.user.id,
    requestId: cid,
  });

  const organizationBSchool = organizations.createSchool({
    organizationId: organizationB.id,
    name: 'Diani International School',
    code: 'DNI-01',
    operatingModel: 'STANDALONE',
    actorUserId: adminB.user.id,
    requestId: cid,
  });

  // Assign memberships
  memberships.addSchoolMembership({
    organizationId: organizationA.id,
    schoolId: standaloneSchool.school.id,
    userId: multiSchoolTeacher.user.id,
    scope: 'CAMPUS',
    roleKey: 'teacher',
    actorUserId: adminA.user.id,
    requestId: cid,
  });

  memberships.addSchoolMembership({
    organizationId: organizationB.id,
    schoolId: organizationBSchool.school.id,
    userId: multiSchoolTeacher.user.id,
    scope: 'CAMPUS',
    roleKey: 'teacher',
    actorUserId: adminB.user.id,
    requestId: cid,
  });

  memberships.addSchoolMembership({
    organizationId: organizationA.id,
    schoolId: multiCampusSchool.school.id,
    userId: campusAdminA.user.id,
    scope: 'CAMPUS',
    campusIds: [campusWestlands.id],
    roleKey: 'campus_admin',
    actorUserId: adminA.user.id,
    requestId: cid,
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
          requestId: cid,
        });
        const rotated = auth.refresh({ refreshToken: login.refreshToken, requestId: cid });
        if (rotated.refreshToken === login.refreshToken) {
          throw new Error('Refresh token did not rotate');
        }
        let blocked = false;
        try {
          auth.refresh({ refreshToken: login.refreshToken, requestId: cid });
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
      'Organizations & Scope',
      'Single global user holds memberships across multiple organizations/schools',
      'User resolves authorized contexts in both Organization A and Organization B',
      () => {
        const contexts = memberships.getAuthorizedContextsForUser(multiSchoolTeacher.user.id);
        const organizationIds = new Set(contexts.map((c) => c.organizationId));
        if (organizationIds.size !== 2) {
          throw new Error(`Expected 2 organizations, got ${organizationIds.size}`);
        }
        return `Resolved ${contexts.length} authorized contexts across 2 distinct organizations.`;
      }
    )
  );

  // AC-5: Cross-organization isolation
  results.push(
    runCase(
      'T-05',
      'AC-5',
      'Organizations & Scope',
      'Negative: Organization A admin cannot access Organization B organization or schools',
      'FORBIDDEN_SCOPE (403) raised for cross-organization requests',
      () => {
        const payload = auth.verifyAccessToken(adminA.accessToken);
        const ctxA = authz.resolveContext({
          userId: payload.userId,
          sessionId: payload.sessionId,
          requestedOrganizationId: organizationA.id,
          requestId: cid,
        });
        let organizationDenied = false;
        try {
          authz.assertOrganizationAccess(ctxA, organizationB.id);
        } catch {
          organizationDenied = true;
        }
        let schoolDenied = false;
        try {
          authz.assertSchoolAccess(ctxA, organizationBSchool.school.id);
        } catch {
          schoolDenied = true;
        }
        if (!organizationDenied || !schoolDenied) {
          throw new Error('Cross-organization guard failed to block Organization B access');
        }
        return 'Cross-organization access to Organization B organization and schools denied (403).';
      }
    )
  );

  // AC-6: Cross-school isolation
  results.push(
    runCase(
      'T-06',
      'AC-6',
      'Organizations & Scope',
      'Negative: Campus-scoped user in School 2 cannot read School 1',
      'FORBIDDEN_SCOPE (403) raised for unassigned school',
      () => {
        const payload = auth.verifyAccessToken(campusAdminA.accessToken);
        const ctx = authz.resolveContext({
          userId: payload.userId,
          sessionId: payload.sessionId,
          requestedOrganizationId: organizationA.id,
          requestedSchoolId: multiCampusSchool.school.id,
          requestedCampusId: campusWestlands.id,
          requestId: cid,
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
      'Organizations & Scope',
      'Negative: Westlands campus admin cannot access Karen campus',
      'FORBIDDEN_SCOPE (403) raised for unassigned campus',
      () => {
        const payload = auth.verifyAccessToken(campusAdminA.accessToken);
        const ctx = authz.resolveContext({
          userId: payload.userId,
          sessionId: payload.sessionId,
          requestedOrganizationId: organizationA.id,
          requestedSchoolId: multiCampusSchool.school.id,
          requestedCampusId: campusWestlands.id,
          requestId: cid,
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
      'Organizations & Scope',
      'STANDALONE and MULTI_CAMPUS schools auto-receive exactly 1 default campus',
      '1 default campus each; extra campus blocked on STANDALONE school',
      () => {
        const sCampuses = organizations.listCampusesBySchool(organizationA.id, standaloneSchool.school.id);
        const mCampuses = organizations.listCampusesBySchool(organizationA.id, multiCampusSchool.school.id);
        if (sCampuses.filter((c) => c.isDefault).length !== 1) {
          throw new Error('Standalone school missing unique default campus');
        }
        if (mCampuses.filter((c) => c.isDefault).length !== 1 || mCampuses.length !== 3) {
          throw new Error('Multi-campus school campus counts mismatch');
        }
        let standaloneBlocked = false;
        try {
          organizations.createCampus({
            organizationId: organizationA.id,
            schoolId: standaloneSchool.school.id,
            name: 'Illegal Branch',
            code: 'ILL',
            actorUserId: adminA.user.id,
            requestId: cid,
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
      'Negative: Composite FK blocks cross-organization campus insertion',
      'DbConstraintError (fk_campuses_school_organization) thrown',
      () => {
        let threw = false;
        try {
          db.insertCampus({
            id: generateUuid(),
            organizationId: organizationB.id, // Mismatched organization!
            schoolId: multiCampusSchool.school.id, // Belongs to Organization A!
            name: 'Cross-Organization Spoof Campus',
            code: 'SPF',
            isDefault: false,
            status: 'ACTIVE',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            deletedAt: null,
          });
        } catch (err) {
          threw = err instanceof DbConstraintError && err.constraint === 'fk_campuses_school_organization';
        }
        if (!threw) throw new Error('Composite FK failed to block mismatched (school_id, organization_id)');
        return 'Database rejected cross-organization insert via fk_campuses_school_organization.';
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
            organizationId: organizationA.id,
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
      'Negative: RLS blocks reads without app.current_organization_id session variable',
      '0 rows returned when organization context is unset',
      () => {
        const leakedSchools = db.withRls(
          { currentOrganizationId: null, currentUserId: null, systemBypass: false },
          () => db.selectSchools()
        );
        const leakedLogs = db.withRls(
          { currentOrganizationId: null, currentUserId: null, systemBypass: false },
          () => db.selectAuditLogs()
        );
        if (leakedSchools.length !== 0 || leakedLogs.length !== 0) {
          throw new Error(`RLS leaked ${leakedSchools.length} schools / ${leakedLogs.length} logs`);
        }
        return 'RLS returned 0 schools and 0 audit logs with unset organization variable.';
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
              organizationId: organizationA.id,
              schoolId: null,
              campusId: null,
              actorUserId: adminA.user.id,
              action: 'test.rolled_back',
              entityType: 'test',
              entityId: 'rb-1',
              requestId: cid,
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
          requestId: cid,
        });
        if (!confirmed.user.twoFactorEnabled || confirmed.recoveryCodes.length !== 8) {
          throw new Error('2FA was not enabled or recovery codes were not issued');
        }

        let challengeTriggered = false;
        try {
          auth.login({ email: user2fa.user.email, password: testPwd, requestId: cid });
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
          requestId: cid,
        });

        let replayBlocked = false;
        try {
          auth.login({
            email: user2fa.user.email,
            password: testPwd,
            twoFactorCode: recoveryCode,
            requestId: cid,
          });
        } catch {
          replayBlocked = true;
        }
        if (!replayBlocked) throw new Error('Recovery code worked more than once');

        const disabled = auth.disableTwoFactor({
          userId: user2fa.user.id,
          password: testPwd,
          requestId: cid,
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
      'Organizations & Scope',
      'Student records respect campus scope, composite FK, and soft-delete',
      'Westlands admin cannot read Karen student; cross-organization insert rejected; soft-delete preserves row',
      () => {
        const enrolled = students.enrollStudent({
          organizationId: organizationA.id,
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
          requestId: cid,
        });

        // Westlands campus admin must not see Karen campus student
        const leaked = students.getStudentScoped(
          organizationA.id,
          multiCampusSchool.school.id,
          [campusWestlands.id],
          enrolled.id
        );
        if (leaked) throw new Error('Westlands campus admin read Karen campus student');

        // Cross-organization composite FK insert must fail
        let fkBlocked = false;
        try {
          db.insertStudent({
            id: generateUuid(),
            organizationId: organizationB.id,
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
        if (!fkBlocked) throw new Error('Composite FK failed to reject cross-organization student insert');

        // Soft delete hides from scoped reads while preserving row in DB
        students.archiveStudent({
          organizationId: organizationA.id,
          schoolId: multiCampusSchool.school.id,
          studentId: enrolled.id,
          allowedCampusIds: null,
          actorUserId: adminA.user.id,
          requestId: cid,
        });
        const afterDelete = students.getStudentScoped(
          organizationA.id,
          multiCampusSchool.school.id,
          null,
          enrolled.id
        );
        const preservedRow = db.tables.students.find((s) => s.id === enrolled.id);
        if (afterDelete !== null || !preservedRow || preservedRow.deletedAt === null) {
          throw new Error('Soft-delete did not hide student or failed to preserve record');
        }

        return 'Campus isolation enforced, cross-organization FK rejected, and soft-delete preserved history.';
      }
    )
  );

  // T-16: Custom role organization isolation, per-organization permission overrides & lockout guard
  results.push(
    runCase(
      'T-16',
      'RBAC',
      'Organizations & Scope',
      'Custom roles and permission overrides stay isolated per organization with lockout guard',
      'Organization B cannot see Organization A custom role or permission override; organization_admin core perms locked',
      () => {
        const customRole = rbac.createCustomRole({
          organizationId: organizationA.id,
          name: 'Academic Registrar',
          description: 'Manages enrollment records',
          scopeDefault: 'SCHOOL',
          permissionKeys: ['school.read', 'student.read', 'student.create'],
          actorUserId: adminA.user.id,
          requestId: cid,
        });

        const organizationBRoles = rbac.listRoles(organizationB.id);
        if (organizationBRoles.some((r) => r.id === customRole.id)) {
          throw new Error('Organization B saw Organization A custom role');
        }

        // Cross-organization assignment of Organization A custom role into Organization B must fail
        const teacherInB = db.tables.schoolMemberships.find(
          (m) => m.schoolId === organizationBSchool.school.id && m.userId === multiSchoolTeacher.user.id
        )!;
        let crossAssignBlocked = false;
        try {
          rbac.assignRole({
            schoolMembershipId: teacherInB.id,
            roleId: customRole.id,
            organizationId: organizationB.id,
            schoolId: organizationBSchool.school.id,
            actorUserId: adminB.user.id,
            requestId: cid,
          });
        } catch {
          crossAssignBlocked = true;
        }
        if (!crossAssignBlocked) {
          throw new Error('Cross-organization custom role assignment unexpectedly succeeded');
        }

        // Per-organization system role override only affects Organization A
        const teacherRole = rbac.getRoleByKey('teacher')!;
        rbac.updateRolePermissions({
          organizationId: organizationA.id,
          roleId: teacherRole.id,
          permissionKeys: ['school.read', 'campus.read', 'student.read', 'student.create'],
          actorIsOrganizationScope: true,
          actorUserId: adminA.user.id,
          requestId: cid,
        });
        const teacherPermsA = rbac.getPermissionsForRoleKeys(['teacher'], organizationA.id);
        const teacherPermsB = rbac.getPermissionsForRoleKeys(['teacher'], organizationB.id);
        if (!teacherPermsA.includes('student.create') || teacherPermsB.includes('student.create')) {
          throw new Error('System role permission override leaked across organizations');
        }

        // Lockout guard protects core organization_admin permissions
        const organizationAdminRole = rbac.getRoleByKey('organization_admin')!;
        let lockoutBlocked = false;
        try {
          rbac.updateRolePermissions({
            organizationId: organizationA.id,
            roleId: organizationAdminRole.id,
            permissionKeys: ['school.read'],
            actorIsOrganizationScope: true,
            actorUserId: adminA.user.id,
            requestId: cid,
          });
        } catch {
          lockoutBlocked = true;
        }
        if (!lockoutBlocked) {
          throw new Error('Allowed removal of locked organization_admin governance permissions');
        }

        // Reset restores Organization A teacher role to default
        rbac.resetRolePermissions({
          organizationId: organizationA.id,
          roleId: teacherRole.id,
          actorIsOrganizationScope: true,
          actorUserId: adminA.user.id,
          requestId: cid,
        });
        if (rbac.getPermissionsForRoleKeys(['teacher'], organizationA.id).includes('student.create')) {
          throw new Error('Reset failed to restore default permissions');
        }

        return 'Custom roles, overrides, reset, and organization_admin lockout guard enforced.';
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
      'Only one current year, closed term locked, cross-organization class FK rejected, Westlands cannot see Karen classes',
      () => {
        const y2026 = academics.createAcademicYear({
          organizationId: organizationA.id,
          schoolId: multiCampusSchool.school.id,
          name: '2026 Academic Year',
          startDate: '2026-01-05',
          endDate: '2026-11-27',
          setCurrent: true,
          actorUserId: adminA.user.id,
          requestId: cid,
        });
        const y2027 = academics.createAcademicYear({
          organizationId: organizationA.id,
          schoolId: multiCampusSchool.school.id,
          name: '2027 Academic Year',
          startDate: '2027-01-04',
          endDate: '2027-11-26',
          setCurrent: true,
          actorUserId: adminA.user.id,
          requestId: cid,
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
            organizationId: organizationA.id,
            schoolId: multiCampusSchool.school.id,
            code: 'AY-2028',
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
          organizationId: organizationA.id,
          schoolId: multiCampusSchool.school.id,
          academicYearId: y2026.id,
          name: 'Term 1',
          sequenceOrder: 1,
          startDate: '2026-01-05',
          endDate: '2026-04-03',
          setCurrent: true,
          actorUserId: adminA.user.id,
          requestId: cid,
        });
        academics.updateTermStatus({
          organizationId: organizationA.id,
          schoolId: multiCampusSchool.school.id,
          termId: term1.id,
          status: 'CLOSED',
          actorUserId: adminA.user.id,
          requestId: cid,
        });
        let closedBlocked = false;
        try {
          academics.updateTermStatus({
            organizationId: organizationA.id,
            schoolId: multiCampusSchool.school.id,
            termId: term1.id,
            status: 'ACTIVE',
            setCurrent: true,
            actorUserId: adminA.user.id,
            requestId: cid,
          });
        } catch {
          closedBlocked = true;
        }
        if (!closedBlocked) throw new Error('Closed term was illegally reopened');

        // Grade & cross-campus class isolation
        const grade10 = academics.createGradeLevel({
          organizationId: organizationA.id,
          schoolId: multiCampusSchool.school.id,
          name: 'Year 10',
          code: 'YR10',
          curriculumCode: 'IGCSE',
          sequenceOrder: 10,
          actorUserId: adminA.user.id,
          requestId: cid,
        });
        const karenClass = academics.createClass({
          organizationId: organizationA.id,
          schoolId: multiCampusSchool.school.id,
          campusId: campusKaren.id,
          gradeLevelId: grade10.id,
          name: 'Year 10 Karen A',
          streamName: 'A',
          code: 'Y10-K-A',
          capacity: 25,
          allowedCampusIds: null,
          actorUserId: adminA.user.id,
          requestId: cid,
        });

        const westlandsOverview = academics.getOverview(
          organizationA.id,
          multiCampusSchool.school.id,
          [campusWestlands.id]
        );
        if (westlandsOverview.classes.some((c) => c.id === karenClass.id)) {
          throw new Error('Westlands scope saw Karen campus class');
        }

        // Cross-organization class composite FK insert rejected
        let classFkBlocked = false;
        try {
          db.insertClass({
            id: generateUuid(),
            organizationId: organizationB.id,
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
        if (!classFkBlocked) throw new Error('Composite FK failed to reject cross-organization class insert');

        return 'Single-current year, closed-term lock, class FK, and campus scope enforced.';
      }
    )
  );

  // T-18: Staff directory isolation, unique staffNumber, assignment FK & soft-delete
  results.push(
    runCase(
      'T-18',
      'Phase 3',
      'Organizations & Scope',
      'Staff profiles and teacher assignments enforce campus scope, uniqueness, and soft-delete',
      'Westlands cannot see Karen staff; duplicate staff number rejected; cross-campus assignment blocked; soft-delete preserved',
      () => {
        const karenTeacher = staff.createStaff({
          organizationId: organizationA.id,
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
          requestId: cid,
        });

        const westlandsStaff = staff.listStaff({
          organizationId: organizationA.id,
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
            organizationId: organizationA.id,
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
            requestId: cid,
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
            organizationId: organizationA.id,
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
          organizationId: organizationA.id,
          schoolId: multiCampusSchool.school.id,
          staffId: karenTeacher.id,
          allowedCampusIds: null,
          actorUserId: adminA.user.id,
          requestId: cid,
        });
        const visibleAfter = staff.getStaffScoped(
          organizationA.id,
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
      'Organizations',
      'Organizations & Scope',
      'Organizations cleanly support one school or multiple schools with safe transitions',
      'SINGLE org blocks 2nd school; upgrade to MULTIPLE allows 2nd school; downgrade blocked with >1 schools',
      () => {
        const singleOrg = organizations.createOrganization({
          name: 'Single Academy Trust',
          schoolStructure: 'SINGLE',
          actorUserId: adminA.user.id,
          requestId: cid,
        });
        organizations.createSchool({
          organizationId: singleOrg.id,
          name: 'Only High School',
          code: 'ONLY-1',
          operatingModel: 'STANDALONE',
          actorUserId: adminA.user.id,
          requestId: cid,
        });

        let secondBlocked = false;
        try {
          organizations.createSchool({
            organizationId: singleOrg.id,
            name: 'Extra School',
            code: 'EXT-2',
            operatingModel: 'STANDALONE',
            actorUserId: adminA.user.id,
            requestId: cid,
          });
        } catch {
          secondBlocked = true;
        }
        if (!secondBlocked) {
          throw new Error('SINGLE organization allowed creating a second school');
        }

        // Upgrading to MULTIPLE allows adding additional schools
        organizations.updateOrganization({
          organizationId: singleOrg.id,
          schoolStructure: 'MULTIPLE',
          actorUserId: adminA.user.id,
          requestId: cid,
        });
        organizations.createSchool({
          organizationId: singleOrg.id,
          name: 'Second Branch Academy',
          code: 'SEC-2',
          operatingModel: 'MULTI_CAMPUS',
          actorUserId: adminA.user.id,
          requestId: cid,
        });

        // Downgrading back to SINGLE must be blocked while 2 schools exist
        let downgradeBlocked = false;
        try {
          organizations.updateOrganization({
            organizationId: singleOrg.id,
            schoolStructure: 'SINGLE',
            actorUserId: adminA.user.id,
            requestId: cid,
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
      'Modular monolith boundaries enforce index.ts-only cross-module imports',
      '0 boundary violations across server/src/modules/*',
      () => {
        if (boundaryViolations.length > 0) {
          throw new Error(`Found ${boundaryViolations.length} boundary violation(s)`);
        }
        return 'All server/src/modules/* cross-module imports pass via index.ts contracts only.';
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
