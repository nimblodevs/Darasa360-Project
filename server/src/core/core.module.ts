import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DynamicModule, Global, Module } from '@nestjs/common';
import { TOKENS } from '../common/constants/tokens.ts';
import {
  AUTH_CONTEXT_RESOLVER,
  type AuthContextResolver,
} from '../common/types/authz-context.ts';
import { ConfigService } from '../config/config.service.ts';
import { DomainEventBus } from '../events/domain-event-bus.ts';
import { AcademicsService, ACADEMICS_CONTRACT } from '../modules/academics/public.ts';
import { AuditService, AUDIT_CONTRACT } from '../modules/audit/public.ts';
import { AuthService, AUTH_CONTRACT } from '../modules/auth/public.ts';
import { AuthzService, AUTHZ_CONTRACT } from '../modules/authz/public.ts';
import { IdentityService, IDENTITY_CONTRACT } from '../modules/identity/public.ts';
import { MembershipService, MEMBERSHIPS_CONTRACT } from '../modules/memberships/public.ts';
import { RbacService, RBAC_CONTRACT } from '../modules/rbac/public.ts';
import { StaffService, STAFF_CONTRACT } from '../modules/staff/public.ts';
import { StudentsService, STUDENTS_CONTRACT } from '../modules/students/public.ts';
import { TenancyService, TENANCY_CONTRACT } from '../modules/tenancy/public.ts';
import { MailService, MAIL_CONTRACT } from '../modules/mail/public.ts';
import { DarasaDatabase } from './db.ts';
import { SlidingWindowRateLimiter } from './rateLimiter.ts';
import { seedDemoDataIfEmpty } from './seed.ts';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface DarasaRuntime {
  config: ConfigService;
  db: DarasaDatabase;
  events: DomainEventBus;
  audit: AuditService;
  rbac: RbacService;
  identity: IdentityService;
  tenancy: TenancyService;
  memberships: MembershipService;
  authz: AuthzService;
  auth: AuthService;
  students: StudentsService;
  academics: AcademicsService;
  staff: StaffService;
  mail: MailService;
  authIpLimiter: SlidingWindowRateLimiter;
  loginAccountLimiter: SlidingWindowRateLimiter;
  authContextResolver: AuthContextResolver;
}

export function createDarasaRuntime(): DarasaRuntime {
  const config = new ConfigService();
  const cfg = config.get();
  const persistPath = path.resolve(serverRoot, cfg.dataDir, 'darasa360-store.json');

  const db = new DarasaDatabase({ persistPath });
  seedDemoDataIfEmpty(db);
  const events = new DomainEventBus();
  const audit = new AuditService(db);
  const rbac = new RbacService(db, audit);
  const identity = new IdentityService(db);
  const tenancy = new TenancyService(db, audit, events);
  const memberships = new MembershipService(db, tenancy, rbac, identity, audit, events);
  const authz = new AuthzService(identity, memberships, rbac, tenancy, config);
  const mail = new MailService(config);
  const auth = new AuthService(db, config, identity, tenancy, memberships, audit, events, mail);
  const students = new StudentsService(db, tenancy, audit, events);
  const academics = new AcademicsService(db, tenancy, audit, events);
  const staff = new StaffService(db, tenancy, audit, events);

  const authIpLimiter = new SlidingWindowRateLimiter(60_000, 30);
  const loginAccountLimiter = new SlidingWindowRateLimiter(60_000, 12);

  const authContextResolver: AuthContextResolver = {
    resolveFromBearerToken(input) {
      const verified = auth.verifyAccessToken(input.token);
      return authz.resolveContext({
        userId: verified.userId,
        sessionId: verified.sessionId,
        requestedTenantId: input.requestedTenantId,
        requestedSchoolId: input.requestedSchoolId,
        requestedCampusId: input.requestedCampusId,
        requestedRoleKey: input.requestedRoleKey ?? null,
        correlationId: input.correlationId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    },
  };

  return {
    config,
    db,
    events,
    audit,
    rbac,
    identity,
    tenancy,
    memberships,
    authz,
    auth,
    students,
    academics,
    staff,
    mail,
    authIpLimiter,
    loginAccountLimiter,
    authContextResolver,
  };
}

@Global()
@Module({})
export class CoreModule {
  static register(runtime: DarasaRuntime): DynamicModule {
    const providers = [
      { provide: TOKENS.CONFIG, useValue: runtime.config },
      { provide: TOKENS.DB, useValue: runtime.db },
      { provide: TOKENS.EVENTS, useValue: runtime.events },
      { provide: TOKENS.AUDIT, useValue: runtime.audit },
      { provide: TOKENS.RBAC, useValue: runtime.rbac },
      { provide: TOKENS.IDENTITY, useValue: runtime.identity },
      { provide: TOKENS.TENANCY, useValue: runtime.tenancy },
      { provide: TOKENS.MEMBERSHIPS, useValue: runtime.memberships },
      { provide: TOKENS.AUTHZ, useValue: runtime.authz },
      { provide: TOKENS.AUTH, useValue: runtime.auth },
      { provide: TOKENS.STUDENTS, useValue: runtime.students },
      { provide: TOKENS.ACADEMICS, useValue: runtime.academics },
      { provide: TOKENS.STAFF, useValue: runtime.staff },
      { provide: TOKENS.MAIL, useValue: runtime.mail },
      { provide: TOKENS.AUTH_IP_LIMITER, useValue: runtime.authIpLimiter },
      { provide: TOKENS.LOGIN_ACCOUNT_LIMITER, useValue: runtime.loginAccountLimiter },
      { provide: AUTH_CONTEXT_RESOLVER, useValue: runtime.authContextResolver },
      { provide: AUDIT_CONTRACT, useValue: runtime.audit },
      { provide: RBAC_CONTRACT, useValue: runtime.rbac },
      { provide: IDENTITY_CONTRACT, useValue: runtime.identity },
      { provide: TENANCY_CONTRACT, useValue: runtime.tenancy },
      { provide: MEMBERSHIPS_CONTRACT, useValue: runtime.memberships },
      { provide: AUTHZ_CONTRACT, useValue: runtime.authz },
      { provide: AUTH_CONTRACT, useValue: runtime.auth },
      { provide: STUDENTS_CONTRACT, useValue: runtime.students },
      { provide: ACADEMICS_CONTRACT, useValue: runtime.academics },
      { provide: STAFF_CONTRACT, useValue: runtime.staff },
      { provide: MAIL_CONTRACT, useValue: runtime.mail },
    ];

    return {
      module: CoreModule,
      providers,
      exports: [
        TOKENS.CONFIG,
        TOKENS.DB,
        TOKENS.EVENTS,
        TOKENS.AUDIT,
        TOKENS.RBAC,
        TOKENS.IDENTITY,
        TOKENS.TENANCY,
        TOKENS.MEMBERSHIPS,
        TOKENS.AUTHZ,
        TOKENS.AUTH,
        TOKENS.STUDENTS,
        TOKENS.ACADEMICS,
        TOKENS.STAFF,
        TOKENS.MAIL,
        TOKENS.AUTH_IP_LIMITER,
        TOKENS.LOGIN_ACCOUNT_LIMITER,
        AUTH_CONTEXT_RESOLVER,
        AUDIT_CONTRACT,
        RBAC_CONTRACT,
        IDENTITY_CONTRACT,
        TENANCY_CONTRACT,
        MEMBERSHIPS_CONTRACT,
        AUTHZ_CONTRACT,
        AUTH_CONTRACT,
        STUDENTS_CONTRACT,
        ACADEMICS_CONTRACT,
        STAFF_CONTRACT,
        MAIL_CONTRACT,
      ],
    };
  }
}
