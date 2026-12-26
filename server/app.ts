import path from 'node:path';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  assignRoleSchema,
  auditQuerySchema,
  createAcademicYearSchema,
  createCampusSchema,
  createClassSchema,
  createGradeLevelSchema,
  createMembershipSchema,
  createRoleSchema,
  createSchoolSchema,
  createStaffSchema,
  createStudentSchema,
  createSubjectSchema,
  createTeacherAssignmentSchema,
  createTenantSchema,
  createTermSchema,
  linkGuardianSchema,
  loginSchema,
  placeStudentSchema,
  refreshSchema,
  registerSchema,
  setCurriculumSchema,
  studentQuerySchema,
  switchContextSchema,
  transitionEnrollmentSchema,
  twoFactorDisableSchema,
  twoFactorVerifySchema,
  updateCampusSchema,
  updateProfileSchema,
  updateRolePermissionsSchema,
  updateRoleSchema,
  updateSchoolSchema,
  updateStaffSchema,
  updateStudentSchema,
  updateTenantSchema,
  updateTermStatusSchema,
} from '../shared/schemas.ts';
import type { RequestAuthContext } from '../shared/types.ts';
import { generateUuid } from './core/crypto.ts';
import { DarasaDatabase, DbConstraintError } from './core/db.ts';
import { ApiError, formatErrorEnvelope } from './core/errors.ts';
import { DomainEventBus } from './core/eventBus.ts';
import { SlidingWindowRateLimiter } from './core/rateLimiter.ts';
import { ConfigService } from './modules/config/public.ts';
import { AuditService } from './modules/audit/public.ts';
import { RbacService, LOCKED_TENANT_ADMIN_PERMISSIONS } from './modules/rbac/public.ts';
import { IdentityService } from './modules/identity/public.ts';
import { TenancyService } from './modules/tenancy/public.ts';
import { MembershipService } from './modules/memberships/public.ts';
import { AuthzService } from './modules/authz/public.ts';
import { AuthService } from './modules/auth/public.ts';
import { StudentsService } from './modules/students/public.ts';
import { AcademicsService } from './modules/academics/public.ts';
import { StaffService } from './modules/staff/public.ts';
import { getHealthStatus } from './modules/health/public.ts';
import { buildOpenApiSpec } from './modules/openapi/spec.ts';
import { runIsolationSuite } from './modules/isolation/runner.ts';

declare global {
  namespace Express {
    interface Request {
      correlationId: string;
      authContext?: RequestAuthContext;
    }
  }
}

export function createDarasaApp() {
  const config = new ConfigService();
  const cfg = config.get();
  const persistPath = path.resolve(process.cwd(), cfg.dataDir, 'darasa360-store.json');

  const db = new DarasaDatabase({ persistPath });
  const events = new DomainEventBus();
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

  const authIpLimiter = new SlidingWindowRateLimiter(60_000, 30);
  const loginAccountLimiter = new SlidingWindowRateLimiter(60_000, 12);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Correlation ID + security headers (iframe-safe: no X-Frame-Options)
  app.use((req, res, next) => {
    const incoming = req.header('x-correlation-id');
    req.correlationId = incoming && incoming.length <= 64 ? incoming : generateUuid();
    res.setHeader('x-correlation-id', req.correlationId);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    // Allowlist CORS only (never wildcard on authenticated routes)
    const origin = req.header('origin');
    if (origin && cfg.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, x-darasa-context, x-correlation-id');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  function getClientIp(req: Request): string {
    return req.ip || req.socket.remoteAddress || 'unknown';
  }

  function applyRateLimit(limiter: SlidingWindowRateLimiter, key: string, res: Response): void {
    const decision = limiter.check(key);
    res.setHeader('X-RateLimit-Limit', String(decision.limit));
    res.setHeader('X-RateLimit-Remaining', String(decision.remaining));
    if (!decision.allowed) {
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      throw new ApiError(
        429,
        'RATE_LIMITED',
        `Too many requests. Please wait ${decision.retryAfterSeconds} seconds and try again.`
      );
    }
  }

  function parseContextHeader(req: Request): {
    tenantId: string | null;
    schoolId: string | null;
    campusId: string | null;
  } {
    const raw = req.header('x-darasa-context');
    if (!raw) return { tenantId: null, schoolId: null, campusId: null };
    const [tenantId, schoolId, campusId] = raw.split('|').map((v) => v.trim() || null);
    return { tenantId: tenantId || null, schoolId: schoolId || null, campusId: campusId || null };
  }

  const requireAuth = (req: Request, _res: Response, next: NextFunction) => {
    const header = req.header('authorization');
    if (!header || !header.startsWith('Bearer ')) {
      next(new ApiError(401, 'UNAUTHORIZED', 'Authentication required.'));
      return;
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      next(new ApiError(401, 'UNAUTHORIZED', 'Missing bearer token.'));
      return;
    }

    try {
      const verified = auth.verifyAccessToken(token);
      const requested = parseContextHeader(req);
      req.authContext = authz.resolveContext({
        userId: verified.userId,
        sessionId: verified.sessionId,
        requestedTenantId: requested.tenantId,
        requestedSchoolId: requested.schoolId,
        requestedCampusId: requested.campusId,
        correlationId: req.correlationId,
        ip: getClientIp(req),
        userAgent: req.header('user-agent') ?? null,
      });
      next();
    } catch (err) {
      next(err);
    }
  };

  const api = express.Router();

  // ---- Health & OpenAPI ----
  api.get('/health', (_req, res) => {
    res.json(getHealthStatus(config));
  });

  api.get('/openapi.json', (_req, res) => {
    res.json(buildOpenApiSpec());
  });

  api.get('/migrations/0001_foundation.sql', (_req, res, next) => {
    try {
      const sqlPath = path.resolve(process.cwd(), 'docs', '0001_foundation.sql');
      if (!fs.existsSync(sqlPath)) {
        throw new ApiError(404, 'MIGRATION_NOT_FOUND', 'Migration file not found.');
      }
      const sql = fs.readFileSync(sqlPath, 'utf8');
      res.type('text/plain; charset=utf-8').send(sql);
    } catch (err) {
      next(err);
    }
  });

  api.get('/migrations/0002_students.sql', (_req, res, next) => {
    try {
      const sqlPath = path.resolve(process.cwd(), 'docs', '0002_students.sql');
      if (!fs.existsSync(sqlPath)) {
        throw new ApiError(404, 'MIGRATION_NOT_FOUND', 'Migration file not found.');
      }
      const sql = fs.readFileSync(sqlPath, 'utf8');
      res.type('text/plain; charset=utf-8').send(sql);
    } catch (err) {
      next(err);
    }
  });

  api.get('/migrations/0003_academics.sql', (_req, res, next) => {
    try {
      const sqlPath = path.resolve(process.cwd(), 'docs', '0003_academics.sql');
      if (!fs.existsSync(sqlPath)) {
        throw new ApiError(404, 'MIGRATION_NOT_FOUND', 'Migration file not found.');
      }
      const sql = fs.readFileSync(sqlPath, 'utf8');
      res.type('text/plain; charset=utf-8').send(sql);
    } catch (err) {
      next(err);
    }
  });

  // ---- Auth ----
  api.post('/auth/register', (req, res, next) => {
    try {
      applyRateLimit(authIpLimiter, `reg:${getClientIp(req)}`, res);
      const body = registerSchema.parse(req.body);
      const result = auth.register({
        ...body,
        correlationId: req.correlationId,
        ip: getClientIp(req),
        userAgent: req.header('user-agent') ?? null,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  api.post('/auth/login', (req, res, next) => {
    try {
      applyRateLimit(authIpLimiter, `login-ip:${getClientIp(req)}`, res);
      const body = loginSchema.parse(req.body);
      applyRateLimit(loginAccountLimiter, `login-acct:${body.email}`, res);
      const result = auth.login({
        ...body,
        correlationId: req.correlationId,
        ip: getClientIp(req),
        userAgent: req.header('user-agent') ?? null,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  api.post('/auth/refresh', (req, res, next) => {
    try {
      applyRateLimit(authIpLimiter, `refresh:${getClientIp(req)}`, res);
      const body = refreshSchema.parse(req.body);
      const result = auth.refresh({
        refreshToken: body.refreshToken,
        correlationId: req.correlationId,
        ip: getClientIp(req),
        userAgent: req.header('user-agent') ?? null,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  api.post('/auth/logout', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      auth.logout({
        sessionId: ctx.sessionId,
        userId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ---- Optional User-Controlled 2FA ----
  api.post('/auth/2fa/enroll', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const data = auth.beginTwoFactorEnroll(ctx.userId);
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  api.post('/auth/2fa/verify', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const body = twoFactorVerifySchema.parse(req.body);
      const data = auth.confirmTwoFactorEnroll({
        userId: ctx.userId,
        code: body.code,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  api.post('/auth/2fa/disable', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const body = twoFactorDisableSchema.parse(req.body);
      const user = auth.disableTwoFactor({
        userId: ctx.userId,
        password: body.password,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  // ---- Users ----
  api.get('/users/me', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const user = identity.getSafeUser(ctx.userId);
      res.json({ user, activeContext: ctx });
    } catch (err) {
      next(err);
    }
  });

  api.patch('/users/me', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const body = updateProfileSchema.parse(req.body);
      const user = db.transaction(() => {
        const updated = identity.updateProfile(ctx.userId, body.fullName);
        audit.record({
          tenantId: ctx.tenantId,
          schoolId: ctx.schoolId,
          campusId: ctx.campusId,
          actorUserId: ctx.userId,
          action: 'user.profile.updated',
          entityType: 'user',
          entityId: ctx.userId,
          metadata: { fullName: updated.fullName },
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
        return updated;
      });
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  api.get('/users/me/sessions', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      res.json({ sessions: identity.listSessionsForUser(ctx.userId, ctx.sessionId) });
    } catch (err) {
      next(err);
    }
  });

  api.post('/users/me/sessions/:sessionId/revoke', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const target = identity.getSessionById(req.params.sessionId);
      if (!target || target.userId !== ctx.userId) {
        throw new ApiError(404, 'SESSION_NOT_FOUND', 'Session not found.');
      }
      db.transaction(() => {
        identity.revokeSession(target.id);
        audit.record({
          tenantId: ctx.tenantId,
          schoolId: ctx.schoolId,
          campusId: ctx.campusId,
          actorUserId: ctx.userId,
          action: 'session.revoked',
          entityType: 'session',
          entityId: target.id,
          metadata: {},
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ---- Context Switcher ----
  api.get('/me/contexts', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const contexts = memberships.getAuthorizedContextsForUser(ctx.userId);
      res.json({ contexts });
    } catch (err) {
      next(err);
    }
  });

  api.post('/me/contexts/switch', requireAuth, (req, res, next) => {
    try {
      const current = req.authContext!;
      const body = switchContextSchema.parse(req.body);
      const nextCtx = authz.resolveContext({
        userId: current.userId,
        sessionId: current.sessionId,
        requestedTenantId: body.tenantId,
        requestedSchoolId: body.schoolId ?? null,
        requestedCampusId: body.campusId ?? null,
        correlationId: req.correlationId,
        ip: current.ip,
        userAgent: current.userAgent,
      });

      db.transaction(() => {
        audit.record({
          tenantId: nextCtx.tenantId,
          schoolId: nextCtx.schoolId,
          campusId: nextCtx.campusId,
          actorUserId: nextCtx.userId,
          action: 'context.switched',
          entityType: 'context',
          entityId: `${nextCtx.tenantId}:${nextCtx.schoolId ?? '*'}:${nextCtx.campusId ?? '*'}`,
          metadata: { scope: nextCtx.scope, roleKeys: nextCtx.roleKeys },
          correlationId: req.correlationId,
          ip: nextCtx.ip,
          userAgent: nextCtx.userAgent,
        });
      });

      events.emit({
        name: 'ContextSwitched',
        occurredAt: new Date().toISOString(),
        correlationId: req.correlationId,
        actorUserId: nextCtx.userId,
        tenantId: nextCtx.tenantId,
        schoolId: nextCtx.schoolId,
        campusId: nextCtx.campusId,
        payload: { scope: nextCtx.scope },
      });

      res.json({ activeContext: nextCtx });
    } catch (err) {
      next(err);
    }
  });

  // ---- Sample Kenyan Multi-Tenant Fixtures (scoped to authenticated user) ----
  api.post('/onboarding/seed-sample', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const result = db.transaction(() => {
        const tenant = tenancy.createTenant({
          name: 'Rift Valley Education Group',
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });

        memberships.addTenantMembership({
          tenantId: tenant.id,
          userId: ctx.userId,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });

        const standalone = tenancy.createSchool({
          tenantId: tenant.id,
          name: 'Mlimani Preparatory',
          code: 'MLM-01',
          operatingModel: 'STANDALONE',
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });

        const multi = tenancy.createSchool({
          tenantId: tenant.id,
          name: 'Savanna Academy',
          code: 'SAV-01',
          operatingModel: 'MULTI_CAMPUS',
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });

        const westlands = tenancy.createCampus({
          tenantId: tenant.id,
          schoolId: multi.school.id,
          name: 'Westlands Branch',
          code: 'WST',
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });

        const karen = tenancy.createCampus({
          tenantId: tenant.id,
          schoolId: multi.school.id,
          name: 'Karen Branch',
          code: 'KRN',
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });

        // Give the creator school-wide admin membership on both sample schools
        memberships.addSchoolMembership({
          tenantId: tenant.id,
          schoolId: standalone.school.id,
          userId: ctx.userId,
          scope: 'SCHOOL',
          roleKey: 'school_admin',
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });

        memberships.addSchoolMembership({
          tenantId: tenant.id,
          schoolId: multi.school.id,
          userId: ctx.userId,
          scope: 'SCHOOL',
          roleKey: 'school_admin',
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });

        return {
          tenant,
          schools: [standalone.school, multi.school],
          campuses: [standalone.defaultCampus, multi.defaultCampus, westlands, karen],
        };
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  // ---- Tenancy ----
  api.post('/tenants', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const body = createTenantSchema.parse(req.body);
      const created = db.transaction(() => {
        const tenant = tenancy.createTenant({
          name: body.name,
          slug: body.slug,
          schoolStructure: body.schoolStructure,
          logoUrl: body.logoUrl,
          motto: body.motto,
          vision: body.vision,
          mission: body.mission,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
        memberships.addTenantMembership({
          tenantId: tenant.id,
          userId: ctx.userId,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });

        const schools = [];
        const campuses = [];
        for (const schoolInput of body.initialSchools ?? []) {
          const out = tenancy.createSchool({
            tenantId: tenant.id,
            name: schoolInput.name,
            code: schoolInput.code,
            operatingModel: schoolInput.operatingModel,
            defaultCampusName: schoolInput.defaultCampusName,
            actorUserId: ctx.userId,
            correlationId: req.correlationId,
            ip: ctx.ip,
            userAgent: ctx.userAgent,
          });
          memberships.addSchoolMembership({
            tenantId: tenant.id,
            schoolId: out.school.id,
            userId: ctx.userId,
            scope: 'SCHOOL',
            roleKey: 'school_admin',
            actorUserId: ctx.userId,
            correlationId: req.correlationId,
            ip: ctx.ip,
            userAgent: ctx.userAgent,
          });
          schools.push(out.school);
          campuses.push(out.defaultCampus);
        }

        return { tenant, schools, campuses };
      });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  api.get('/tenants/:id', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      authz.assertTenantAccess(ctx, req.params.id);
      const tenant = tenancy.getTenantById(req.params.id);
      if (!tenant) throw new ApiError(404, 'TENANT_NOT_FOUND', 'Tenant not found.');
      const schoolCount = tenancy.listSchoolsByTenant(tenant.id).length;
      res.json({ tenant: { ...tenant, schoolStructure: tenant.schoolStructure ?? 'MULTIPLE' }, schoolCount });
    } catch (err) {
      next(err);
    }
  });

  api.patch('/tenants/:id', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      authz.assertTenantAccess(ctx, req.params.id);
      const tenantContexts = memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.tenantId === req.params.id && c.scope === 'TENANT');
      if (tenantContexts.length === 0) {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Only organization administrators can update organization settings.'
        );
      }
      const body = updateTenantSchema.parse(req.body);
      const tenant = db.transaction(() =>
        tenancy.updateTenant({
          tenantId: req.params.id,
          name: body.name,
          schoolStructure: body.schoolStructure,
          logoUrl: body.logoUrl,
          motto: body.motto,
          vision: body.vision,
          mission: body.mission,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        })
      );
      const schoolCount = tenancy.listSchoolsByTenant(tenant.id).length;
      res.json({ tenant, schoolCount });
    } catch (err) {
      next(err);
    }
  });

  api.post('/tenants/:tenantId/schools', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      authz.assertTenantAccess(ctx, req.params.tenantId);
      const tenantContexts = memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.tenantId === req.params.tenantId);
      if (!tenantContexts.some((c) => c.permissions.includes('school.create'))) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: school.create');
      }

      const body = createSchoolSchema.parse(req.body);
      const created = db.transaction(() => {
        const out = tenancy.createSchool({
          tenantId: req.params.tenantId,
          name: body.name,
          code: body.code,
          operatingModel: body.operatingModel,
          defaultCampusName: body.defaultCampusName,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
        memberships.addSchoolMembership({
          tenantId: req.params.tenantId,
          schoolId: out.school.id,
          userId: ctx.userId,
          scope: 'SCHOOL',
          roleKey: 'school_admin',
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
        return out;
      });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  api.get('/tenants/:tenantId/schools', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      authz.assertTenantAccess(ctx, req.params.tenantId);
      const userContexts = memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.tenantId === req.params.tenantId);
      const hasTenantWide = userContexts.some((c) => c.scope === 'TENANT');
      const allowedSchoolIds = new Set(
        userContexts.map((c) => c.schoolId).filter((id): id is string => Boolean(id))
      );

      const schools = tenancy
        .listSchoolsByTenant(req.params.tenantId)
        .filter((s) => hasTenantWide || allowedSchoolIds.has(s.id))
        .map((school) => {
          const campusCount = tenancy.listCampusesBySchool(req.params.tenantId, school.id).length;
          return { ...school, campusCount };
        });

      res.json({ schools });
    } catch (err) {
      next(err);
    }
  });

  api.get('/schools/:schoolId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId } = authz.assertSchoolAccess(ctx, req.params.schoolId);
      const school = tenancy.getSchoolScoped(tenantId, req.params.schoolId);
      if (!school) throw new ApiError(404, 'SCHOOL_NOT_FOUND', 'School not found.');
      res.json({ school });
    } catch (err) {
      next(err);
    }
  });

  api.patch('/schools/:schoolId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId } = authz.assertSchoolAccess(ctx, req.params.schoolId);
      authz.assertPermission(ctx, 'school.update');
      const body = updateSchoolSchema.parse(req.body);
      const school = db.transaction(() =>
        tenancy.updateSchool({
          tenantId,
          schoolId: req.params.schoolId,
          name: body.name,
          status: body.status,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        })
      );
      res.json({ school });
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/campuses', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId } = authz.assertSchoolAccess(ctx, req.params.schoolId);
      const schoolContexts = memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.tenantId === tenantId && (c.scope === 'TENANT' || c.schoolId === req.params.schoolId));
      if (!schoolContexts.some((c) => c.permissions.includes('campus.create') || c.scope === 'TENANT')) {
        throw new ApiError(403, 'FORBIDDEN_PERMISSION', 'Missing required permission: campus.create');
      }

      const body = createCampusSchema.parse(req.body);
      const campus = db.transaction(() =>
        tenancy.createCampus({
          tenantId,
          schoolId: req.params.schoolId,
          name: body.name,
          code: body.code,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        })
      );
      res.status(201).json({ campus });
    } catch (err) {
      next(err);
    }
  });

  api.get('/schools/:schoolId/campuses', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId } = authz.assertSchoolAccess(ctx, req.params.schoolId);
      const userContexts = memberships
        .getAuthorizedContextsForUser(ctx.userId)
        .filter((c) => c.tenantId === tenantId);
      const hasSchoolWide = userContexts.some(
        (c) => c.scope === 'TENANT' || (c.scope === 'SCHOOL' && c.schoolId === req.params.schoolId)
      );
      const allowedCampusIds = hasSchoolWide
        ? null
        : userContexts
            .filter((c) => c.schoolId === req.params.schoolId && c.campusId)
            .map((c) => c.campusId!);

      const campuses = tenancy.listCampusesBySchool(tenantId, req.params.schoolId, allowedCampusIds);
      res.json({ campuses });
    } catch (err) {
      next(err);
    }
  });

  api.patch('/campuses/:campusId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, schoolId } = authz.assertCampusAccess(ctx, req.params.campusId);
      authz.assertPermission(ctx, 'campus.update');
      const body = updateCampusSchema.parse(req.body);
      const campus = db.transaction(() =>
        tenancy.updateCampus({
          tenantId,
          schoolId,
          campusId: req.params.campusId,
          name: body.name,
          status: body.status,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        })
      );
      res.json({ campus });
    } catch (err) {
      next(err);
    }
  });

  api.post('/campuses/:campusId/deactivate', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, schoolId } = authz.assertCampusAccess(ctx, req.params.campusId);
      authz.assertPermission(ctx, 'campus.deactivate');
      const campus = db.transaction(() =>
        tenancy.deactivateCampus({
          tenantId,
          schoolId,
          campusId: req.params.campusId,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        })
      );
      res.json({ campus });
    } catch (err) {
      next(err);
    }
  });

  // ---- Memberships & RBAC ----
  api.get('/rbac/roles', requireAuth, (req, res) => {
    const ctx = req.authContext!;
    res.json({
      roles: rbac.listRoles(ctx.tenantId),
      permissions: rbac.listPermissions(),
      lockedTenantAdminPermissions: LOCKED_TENANT_ADMIN_PERMISSIONS,
    });
  });

  api.post('/rbac/roles', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      if (!ctx.tenantId) {
        throw new ApiError(400, 'CONTEXT_REQUIRED', 'Select an organization context first.');
      }
      authz.assertTenantAccess(ctx, ctx.tenantId);
      authz.assertPermission(ctx, 'membership.role.assign');
      const body = createRoleSchema.parse(req.body);
      const role = db.transaction(() =>
        rbac.createCustomRole({
          tenantId: ctx.tenantId!,
          name: body.name,
          key: body.key,
          description: body.description,
          scopeDefault: body.scopeDefault,
          permissionKeys: body.permissionKeys,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        })
      );
      events.emit({
        name: 'RoleCreated',
        occurredAt: new Date().toISOString(),
        correlationId: req.correlationId,
        actorUserId: ctx.userId,
        tenantId: ctx.tenantId,
        schoolId: null,
        campusId: null,
        payload: { roleId: role.id, roleKey: role.key },
      });
      res.status(201).json({ role });
    } catch (err) {
      next(err);
    }
  });

  api.patch('/rbac/roles/:roleId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      if (!ctx.tenantId) {
        throw new ApiError(400, 'CONTEXT_REQUIRED', 'Select an organization context first.');
      }
      authz.assertTenantAccess(ctx, ctx.tenantId);
      authz.assertPermission(ctx, 'membership.role.assign');
      const body = updateRoleSchema.parse(req.body);
      const role = db.transaction(() =>
        rbac.updateCustomRole({
          tenantId: ctx.tenantId!,
          roleId: req.params.roleId,
          patch: body,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        })
      );
      events.emit({
        name: 'RoleUpdated',
        occurredAt: new Date().toISOString(),
        correlationId: req.correlationId,
        actorUserId: ctx.userId,
        tenantId: ctx.tenantId,
        schoolId: null,
        campusId: null,
        payload: { roleId: role.id, roleKey: role.key },
      });
      res.json({ role });
    } catch (err) {
      next(err);
    }
  });

  api.delete('/rbac/roles/:roleId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      if (!ctx.tenantId) {
        throw new ApiError(400, 'CONTEXT_REQUIRED', 'Select an organization context first.');
      }
      authz.assertTenantAccess(ctx, ctx.tenantId);
      authz.assertPermission(ctx, 'membership.role.assign');
      const result = db.transaction(() =>
        rbac.deleteCustomRole({
          tenantId: ctx.tenantId!,
          roleId: req.params.roleId,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        })
      );
      events.emit({
        name: 'RoleDeleted',
        occurredAt: new Date().toISOString(),
        correlationId: req.correlationId,
        actorUserId: ctx.userId,
        tenantId: ctx.tenantId,
        schoolId: null,
        campusId: null,
        payload: { roleId: req.params.roleId, removedAssignments: result.removedAssignments },
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  api.patch('/rbac/roles/:roleId/permissions', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      if (!ctx.tenantId) {
        throw new ApiError(400, 'CONTEXT_REQUIRED', 'Select an organization context first.');
      }
      authz.assertTenantAccess(ctx, ctx.tenantId);
      authz.assertPermission(ctx, 'membership.role.assign');
      const body = updateRolePermissionsSchema.parse(req.body);
      const role = db.transaction(() =>
        rbac.updateRolePermissions({
          tenantId: ctx.tenantId!,
          roleId: req.params.roleId,
          permissionKeys: body.permissionKeys,
          actorIsTenantScope: ctx.scope === 'TENANT',
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        })
      );
      events.emit({
        name: 'RolePermissionsUpdated',
        occurredAt: new Date().toISOString(),
        correlationId: req.correlationId,
        actorUserId: ctx.userId,
        tenantId: ctx.tenantId,
        schoolId: null,
        campusId: null,
        payload: { roleId: role.id, roleKey: role.key, count: role.permissions.length },
      });
      res.json({ role });
    } catch (err) {
      next(err);
    }
  });

  api.post('/rbac/roles/:roleId/permissions/reset', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      if (!ctx.tenantId) {
        throw new ApiError(400, 'CONTEXT_REQUIRED', 'Select an organization context first.');
      }
      authz.assertTenantAccess(ctx, ctx.tenantId);
      authz.assertPermission(ctx, 'membership.role.assign');
      const role = db.transaction(() =>
        rbac.resetRolePermissions({
          tenantId: ctx.tenantId!,
          roleId: req.params.roleId,
          actorIsTenantScope: ctx.scope === 'TENANT',
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        })
      );
      events.emit({
        name: 'RolePermissionsUpdated',
        occurredAt: new Date().toISOString(),
        correlationId: req.correlationId,
        actorUserId: ctx.userId,
        tenantId: ctx.tenantId,
        schoolId: null,
        campusId: null,
        payload: { roleId: role.id, roleKey: role.key, reset: true },
      });
      res.json({ role });
    } catch (err) {
      next(err);
    }
  });

  api.get('/schools/:schoolId/memberships', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId } = authz.assertSchoolAccess(ctx, req.params.schoolId);
      authz.assertPermission(ctx, 'membership.read');
      const list = memberships.listSchoolMemberships(tenantId, req.params.schoolId);
      res.json({ memberships: list });
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/memberships', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId } = authz.assertSchoolAccess(ctx, req.params.schoolId);
      authz.assertPermission(ctx, 'membership.create');
      const body = createMembershipSchema.parse(req.body);
      if (body.roleKey === 'tenant_admin' && ctx.scope !== 'TENANT') {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Only tenant administrators can assign the Tenant Administrator role.'
        );
      }

      const summary = db.transaction(() => {
        let user = identity.findRawByEmail(body.email);
        if (!user) {
          // Provision invited account placeholder with unguessable random password hash
          const tempPass = `Inv#${generateUuid()}A1`;
          const created = identity.createUser({
            email: body.email,
            password: tempPass,
            fullName: body.fullName?.trim() || body.email.split('@')[0],
          });
          user = identity.findRawById(created.id)!;
        }
        return memberships.addSchoolMembership({
          tenantId,
          schoolId: req.params.schoolId,
          userId: user.id,
          scope: body.scope,
          campusIds: body.campusIds,
          roleKey: body.roleKey,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        });
      });

      res.status(201).json({ membership: summary });
    } catch (err) {
      next(err);
    }
  });

  api.post('/memberships/:id/roles', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const membership = memberships.getSchoolMembershipById(req.params.id);
      if (!membership) throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
      authz.assertSchoolAccess(ctx, membership.schoolId);
      authz.assertPermission(ctx, 'membership.role.assign');
      const body = assignRoleSchema.parse(req.body);
      const targetRole = body.roleId
        ? rbac.getRoleById(body.roleId)
        : body.roleKey
        ? rbac.getRoleByKey(body.roleKey, membership.tenantId)
        : null;
      if (targetRole?.key === 'tenant_admin' && ctx.scope !== 'TENANT') {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Only tenant administrators can assign the Tenant Administrator role.'
        );
      }

      const role = db.transaction(() =>
        rbac.assignRole({
          schoolMembershipId: membership.id,
          roleId: body.roleId,
          roleKey: body.roleKey,
          tenantId: membership.tenantId,
          schoolId: membership.schoolId,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        })
      );
      res.json({ role });
    } catch (err) {
      next(err);
    }
  });

  api.delete('/memberships/:id/roles/:roleId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const membership = memberships.getSchoolMembershipById(req.params.id);
      if (!membership) throw new ApiError(404, 'MEMBERSHIP_NOT_FOUND', 'Membership not found.');
      authz.assertSchoolAccess(ctx, membership.schoolId);
      authz.assertPermission(ctx, 'membership.role.assign');
      const targetRole = rbac.getRoleById(req.params.roleId);
      if (targetRole?.key === 'tenant_admin' && ctx.scope !== 'TENANT') {
        throw new ApiError(
          403,
          'FORBIDDEN_SCOPE',
          'Only tenant administrators can remove the Tenant Administrator role.'
        );
      }

      db.transaction(() =>
        rbac.removeRole({
          schoolMembershipId: membership.id,
          roleId: req.params.roleId,
          tenantId: membership.tenantId,
          schoolId: membership.schoolId,
          actorUserId: ctx.userId,
          correlationId: req.correlationId,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        })
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // ---- Audit ----
  api.get('/audit-logs', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      if (!ctx.tenantId) {
        res.json({ items: [], total: 0 });
        return;
      }
      authz.assertPermission(ctx, 'audit.read');
      const query = auditQuerySchema.parse(req.query);
      const data = audit.query({
        tenantId: ctx.tenantId,
        schoolId: ctx.scope === 'TENANT' ? null : ctx.schoolId,
        campusIds: ctx.scope === 'CAMPUS' && ctx.campusId ? [ctx.campusId] : null,
        action: query.action,
        entityType: query.entityType,
        search: query.search,
        limit: query.limit,
        offset: query.offset,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  // ---- Automated Phase 1 Isolation Verification ----
  api.post('/verification/isolation-suite', requireAuth, (_req, res, next) => {
    try {
      const report = runIsolationSuite();
      res.json(report);
    } catch (err) {
      next(err);
    }
  });

  // ---- Student Information Module ----
  function resolveSchoolScopeAndPermission(
    ctx: RequestAuthContext,
    schoolId: string,
    permission: string
  ): { tenantId: string; allowedCampusIds: string[] | null } {
    const { tenantId } = authz.assertSchoolAccess(ctx, schoolId);
    const matchingContexts = memberships
      .getAuthorizedContextsForUser(ctx.userId)
      .filter(
        (c) =>
          c.tenantId === tenantId &&
          (c.scope === 'TENANT' || c.schoolId === schoolId)
      );
    const permitted = matchingContexts.filter((c) => c.permissions.includes(permission));
    if (permitted.length === 0) {
      throw new ApiError(403, 'FORBIDDEN_PERMISSION', `Missing required permission: ${permission}`);
    }
    const hasSchoolWide = permitted.some(
      (c) => c.scope === 'TENANT' || (c.scope === 'SCHOOL' && c.schoolId === schoolId)
    );
    const allowedCampusIds = hasSchoolWide
      ? null
      : permitted
          .filter((c) => c.schoolId === schoolId && c.campusId)
          .map((c) => c.campusId!);
    return { tenantId, allowedCampusIds };
  }

  api.get('/schools/:schoolId/students', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'student.read'
      );
      const query = studentQuerySchema.parse(req.query);
      const data = students.listStudents({
        tenantId,
        schoolId: req.params.schoolId,
        allowedCampusIds,
        search: query.search,
        status: query.status,
        campusId: query.campusId,
        limit: query.limit,
        offset: query.offset,
      });
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/students', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'student.create'
      );
      const body = createStudentSchema.parse(req.body);
      const student = students.enrollStudent({
        tenantId,
        schoolId: req.params.schoolId,
        allowedCampusIds,
        data: body,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json({ student });
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/students/seed-sample', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'student.create'
      );
      const out = students.seedSampleStudents({
        tenantId,
        schoolId: req.params.schoolId,
        allowedCampusIds,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json(out);
    } catch (err) {
      next(err);
    }
  });

  api.get('/students/:studentId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const raw = students.getStudentById(req.params.studentId);
      if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        raw.schoolId,
        'student.read'
      );
      if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
      }
      const student = students.getStudentScoped(tenantId, raw.schoolId, allowedCampusIds, raw.id);
      if (!student) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
      res.json({ student });
    } catch (err) {
      next(err);
    }
  });

  api.patch('/students/:studentId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const raw = students.getStudentById(req.params.studentId);
      if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        raw.schoolId,
        'student.update'
      );
      if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
      }
      const body = updateStudentSchema.parse(req.body);
      const student = students.updateStudent({
        tenantId,
        schoolId: raw.schoolId,
        studentId: raw.id,
        allowedCampusIds,
        patch: body,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json({ student });
    } catch (err) {
      next(err);
    }
  });

  api.delete('/students/:studentId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const raw = students.getStudentById(req.params.studentId);
      if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        raw.schoolId,
        'student.delete'
      );
      if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
      }
      students.archiveStudent({
        tenantId,
        schoolId: raw.schoolId,
        studentId: raw.id,
        allowedCampusIds,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  api.post('/students/:studentId/guardians', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const raw = students.getStudentById(req.params.studentId);
      if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        raw.schoolId,
        'student.update'
      );
      if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
      }
      const body = linkGuardianSchema.parse(req.body);
      const student = students.linkGuardian({
        tenantId,
        schoolId: raw.schoolId,
        studentId: raw.id,
        allowedCampusIds,
        data: body,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json({ student });
    } catch (err) {
      next(err);
    }
  });

  api.delete('/students/:studentId/guardians/:guardianId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const raw = students.getStudentById(req.params.studentId);
      if (!raw) throw new ApiError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        raw.schoolId,
        'student.update'
      );
      if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this student campus scope.');
      }
      const student = students.unlinkGuardian({
        tenantId,
        schoolId: raw.schoolId,
        studentId: raw.id,
        guardianId: req.params.guardianId,
        allowedCampusIds,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json({ student });
    } catch (err) {
      next(err);
    }
  });

  // ---- Phase 3: Academic Foundation ----
  api.get('/schools/:schoolId/academics', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'academic.read'
      );
      res.json(academics.getOverview(tenantId, req.params.schoolId, allowedCampusIds));
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/academics/seed-sample', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'academic.manage'
      );
      const summary = academics.seedSampleAcademics({
        tenantId,
        schoolId: req.params.schoolId,
        allowedCampusIds,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json(summary);
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/curricula', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'academic.manage'
      );
      const body = setCurriculumSchema.parse(req.body);
      const out = academics.setCurriculum({
        tenantId,
        schoolId: req.params.schoolId,
        campusId: body.campusId,
        curriculumCode: body.curriculumCode,
        isEnabled: body.isEnabled,
        allowedCampusIds,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/academic-years', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'academic.manage'
      );
      if (allowedCampusIds !== null) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or tenant admins can manage academic years.');
      }
      const body = createAcademicYearSchema.parse(req.body);
      const academicYear = academics.createAcademicYear({
        tenantId,
        schoolId: req.params.schoolId,
        ...body,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json({ academicYear });
    } catch (err) {
      next(err);
    }
  });

  api.post('/academic-years/:yearId/activate', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const raw = academics.getAcademicYearById(req.params.yearId);
      if (!raw) throw new ApiError(404, 'ACADEMIC_YEAR_NOT_FOUND', 'Academic year not found.');
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        raw.schoolId,
        'academic.manage'
      );
      if (allowedCampusIds !== null) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or tenant admins can activate academic years.');
      }
      const academicYear = academics.activateAcademicYear(tenantId, raw.schoolId, raw.id, {
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json({ academicYear });
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/terms', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'academic.manage'
      );
      if (allowedCampusIds !== null) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or tenant admins can manage terms.');
      }
      const body = createTermSchema.parse(req.body);
      const term = academics.createTerm({
        tenantId,
        schoolId: req.params.schoolId,
        ...body,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json({ term });
    } catch (err) {
      next(err);
    }
  });

  api.patch('/terms/:termId/status', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const raw = academics.getTermById(req.params.termId);
      if (!raw) throw new ApiError(404, 'TERM_NOT_FOUND', 'Term not found.');
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        raw.schoolId,
        'academic.manage'
      );
      if (allowedCampusIds !== null) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or tenant admins can update term status.');
      }
      const body = updateTermStatusSchema.parse(req.body);
      const term = academics.updateTermStatus({
        tenantId,
        schoolId: raw.schoolId,
        termId: raw.id,
        status: body.status,
        setCurrent: body.setCurrent,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json({ term });
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/grades', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'academic.manage'
      );
      if (allowedCampusIds !== null) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or tenant admins can configure grade levels.');
      }
      const body = createGradeLevelSchema.parse(req.body);
      const gradeLevel = academics.createGradeLevel({
        tenantId,
        schoolId: req.params.schoolId,
        ...body,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json({ gradeLevel });
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/classes', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'academic.manage'
      );
      const body = createClassSchema.parse(req.body);
      const classRoom = academics.createClass({
        tenantId,
        schoolId: req.params.schoolId,
        ...body,
        allowedCampusIds,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json({ class: classRoom });
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/subjects', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'academic.manage'
      );
      if (allowedCampusIds !== null) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Only school-wide or tenant admins can manage subjects.');
      }
      const body = createSubjectSchema.parse(req.body);
      const subject = academics.createSubject({
        tenantId,
        schoolId: req.params.schoolId,
        ...body,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json({ subject });
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/enrollments', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'academic.manage'
      );
      const body = placeStudentSchema.parse(req.body);
      const enrollment = academics.placeStudent({
        tenantId,
        schoolId: req.params.schoolId,
        ...body,
        allowedCampusIds,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json({ enrollment });
    } catch (err) {
      next(err);
    }
  });

  api.post('/enrollments/:enrollmentId/transition', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const raw = academics.getEnrollmentById(req.params.enrollmentId);
      if (!raw) throw new ApiError(404, 'ENROLLMENT_NOT_FOUND', 'Enrollment not found.');
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        raw.schoolId,
        'academic.manage'
      );
      if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this enrollment campus scope.');
      }
      const body = transitionEnrollmentSchema.parse(req.body);
      const out = academics.transitionEnrollment({
        tenantId,
        schoolId: raw.schoolId,
        enrollmentId: raw.id,
        ...body,
        allowedCampusIds,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  // ---- Phase 3: Staff & Teacher Assignments ----
  api.get('/schools/:schoolId/staff', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'staff.read'
      );
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const status =
        req.query.status === 'ACTIVE' || req.query.status === 'ON_LEAVE' || req.query.status === 'INACTIVE'
          ? req.query.status
          : undefined;
      const campusId = typeof req.query.campusId === 'string' && req.query.campusId ? req.query.campusId : undefined;
      const items = staff.listStaff({
        tenantId,
        schoolId: req.params.schoolId,
        allowedCampusIds,
        search,
        status,
        campusId,
      });
      res.json({ staff: items });
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/staff', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'staff.manage'
      );
      const body = createStaffSchema.parse(req.body);
      const member = staff.createStaff({
        tenantId,
        schoolId: req.params.schoolId,
        allowedCampusIds,
        data: body,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json({ staff: member });
    } catch (err) {
      next(err);
    }
  });

  api.post('/schools/:schoolId/staff/seed-sample', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        req.params.schoolId,
        'staff.manage'
      );
      const out = staff.seedSampleStaff({
        tenantId,
        schoolId: req.params.schoolId,
        allowedCampusIds,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json(out);
    } catch (err) {
      next(err);
    }
  });

  api.patch('/staff/:staffId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const raw = staff.getStaffById(req.params.staffId);
      if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        raw.schoolId,
        'staff.manage'
      );
      if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
      }
      const body = updateStaffSchema.parse(req.body);
      const member = staff.updateStaff({
        tenantId,
        schoolId: raw.schoolId,
        staffId: raw.id,
        allowedCampusIds,
        patch: body,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json({ staff: member });
    } catch (err) {
      next(err);
    }
  });

  api.delete('/staff/:staffId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const raw = staff.getStaffById(req.params.staffId);
      if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        raw.schoolId,
        'staff.manage'
      );
      if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
      }
      staff.archiveStaff({
        tenantId,
        schoolId: raw.schoolId,
        staffId: raw.id,
        allowedCampusIds,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  api.post('/staff/:staffId/assignments', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const raw = staff.getStaffById(req.params.staffId);
      if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        raw.schoolId,
        'staff.manage'
      );
      if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
      }
      const body = createTeacherAssignmentSchema.parse(req.body);
      const member = staff.assignTeacher({
        tenantId,
        schoolId: raw.schoolId,
        staffId: raw.id,
        ...body,
        allowedCampusIds,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.status(201).json({ staff: member });
    } catch (err) {
      next(err);
    }
  });

  api.delete('/staff/:staffId/assignments/:assignmentId', requireAuth, (req, res, next) => {
    try {
      const ctx = req.authContext!;
      const raw = staff.getStaffById(req.params.staffId);
      if (!raw) throw new ApiError(404, 'STAFF_NOT_FOUND', 'Staff profile not found.');
      const { tenantId, allowedCampusIds } = resolveSchoolScopeAndPermission(
        ctx,
        raw.schoolId,
        'staff.manage'
      );
      if (allowedCampusIds !== null && !allowedCampusIds.includes(raw.campusId)) {
        throw new ApiError(403, 'FORBIDDEN_SCOPE', 'Access denied for this staff campus scope.');
      }
      const member = staff.removeAssignment({
        tenantId,
        schoolId: raw.schoolId,
        staffId: raw.id,
        assignmentId: req.params.assignmentId,
        allowedCampusIds,
        actorUserId: ctx.userId,
        correlationId: req.correlationId,
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      });
      res.json({ staff: member });
    } catch (err) {
      next(err);
    }
  });

  // ---- Deferred Phase 5+ endpoints return explicit 501 (never fake success) ----
  const deferredHandler = (phase: string) => (_req: Request, _res: Response, next: NextFunction) => {
    next(new ApiError(501, 'NOT_IMPLEMENTED', `Deferred to ${phase} per Darasa360 roadmap.`));
  };
  api.all('/finance*', deferredHandler('Phase 5'));
  api.all('/attendance*', deferredHandler('Phase 6'));

  app.use('/api/v1', api);

  // Unknown API routes -> JSON 404
  app.use('/api', (_req, _res, next) => {
    next(new ApiError(404, 'NOT_FOUND', 'API endpoint not found.'));
  });

  // Structured Error Envelope Handler
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const cid = req.correlationId ?? 'unknown';
    if (err instanceof ApiError) {
      res.status(err.statusCode).json(formatErrorEnvelope(err, cid));
      return;
    }
    if (err instanceof DbConstraintError) {
      res.status(409).json(
        formatErrorEnvelope(
          new ApiError(409, 'DB_CONSTRAINT_VIOLATION', err.message),
          cid
        )
      );
      return;
    }
    if (err && typeof err === 'object' && 'name' in err && err.name === 'ZodError' && 'issues' in err) {
      const issues = (err as { issues: Array<{ path: (string | number)[]; message: string }> }).issues;
      const msg = issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
      res.status(400).json(
        formatErrorEnvelope(new ApiError(400, 'VALIDATION_ERROR', msg, issues), cid)
      );
      return;
    }
    console.error(`[${cid}] Unhandled API error:`, err);
    res.status(500).json(
      formatErrorEnvelope(
        new ApiError(500, 'INTERNAL_ERROR', 'An unexpected server error occurred.'),
        cid
      )
    );
  });

  return app;
}
