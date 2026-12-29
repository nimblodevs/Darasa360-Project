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
import { AcademicsService, ACADEMICS_CONTRACT } from '../modules/academics/index.ts';
import { AuditService, AUDIT_CONTRACT } from '../modules/audit/index.ts';
import { AuthService, AUTH_CONTRACT } from '../modules/auth/index.ts';
import { AuthzService, AUTHZ_CONTRACT } from '../modules/authz/index.ts';
import { IdentityService, IDENTITY_CONTRACT } from '../modules/identity/index.ts';
import { MembershipService, MEMBERSHIPS_CONTRACT } from '../modules/memberships/index.ts';
import { RbacService, RBAC_CONTRACT } from '../modules/rbac/index.ts';
import { StaffService, STAFF_CONTRACT } from '../modules/staff/index.ts';
import { StudentsService, STUDENTS_CONTRACT } from '../modules/students/index.ts';
import { AdmissionsService, ADMISSIONS_CONTRACT } from '../modules/admissions/index.ts';
import { OrganizationsService, ORGANIZATIONS_CONTRACT } from '../modules/organizations/index.ts';
import { BillingService, BILLING_CONTRACT } from '../modules/billing/index.ts';
import { MailService, MAIL_CONTRACT } from '../modules/mail/index.ts';
import { DarasaDatabase } from './db.ts';
import { SlidingWindowRateLimiter } from './rateLimiter.ts';
import {
  seedDemoApplicantsIfEmpty,
  seedDemoDataIfEmpty,
  seedV2PlacementsAndBillingIfEmpty,
} from './seed.ts';
import { PostgresClient } from '../database/postgres.client.ts';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface DarasaRuntime {
  config: ConfigService;
  db: DarasaDatabase;
  postgres: PostgresClient | null;
  events: DomainEventBus;
  audit: AuditService;
  rbac: RbacService;
  identity: IdentityService;
  organizations: OrganizationsService;
  memberships: MembershipService;
  authz: AuthzService;
  auth: AuthService;
  students: StudentsService;
  admissions: AdmissionsService;
  academics: AcademicsService;
  billing: BillingService;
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
  if (cfg.nodeEnv !== 'production') {
    seedDemoDataIfEmpty(db);
    seedDemoApplicantsIfEmpty(db);
    seedV2PlacementsAndBillingIfEmpty(db);
  }
  const postgres = cfg.databaseUrl ? new PostgresClient(cfg.databaseUrl) : null;
  const events = new DomainEventBus();
  const audit = new AuditService(db);
  const rbac = new RbacService(db, audit);
  const identity = new IdentityService(db);
  const organizations = new OrganizationsService(db, audit, events);
  const memberships = new MembershipService(db, organizations, rbac, identity, audit, events);
  const authz = new AuthzService(identity, memberships, rbac, organizations, config);
  const mail = new MailService(config);
  const auth = new AuthService(db, config, identity, organizations, memberships, audit, events, mail);
  const students = new StudentsService(db, organizations, audit, events);
  const admissions = new AdmissionsService(db, organizations, audit, events);
  const academics = new AcademicsService(db, organizations, audit, events);
  const billing = new BillingService(db, organizations, academics, audit, events);
  billing.registerEventHandlers();
  const staff = new StaffService(db, organizations, audit, events);

  const authIpLimiter = new SlidingWindowRateLimiter(60_000, 30);
  const loginAccountLimiter = new SlidingWindowRateLimiter(60_000, 12);

  const authContextResolver: AuthContextResolver = {
    resolveFromBearerToken(input) {
      const verified = auth.verifyAccessToken(input.token);
      return authz.resolveContext({
        userId: verified.userId,
        sessionId: verified.sessionId,
        requestedOrganizationId: input.requestedOrganizationId,
        requestedSchoolId: input.requestedSchoolId,
        requestedCampusId: input.requestedCampusId,
        requestedRoleKey: input.requestedRoleKey ?? null,
        requestId: input.requestId,
        ip: input.ip,
        userAgent: input.userAgent,
      });
    },
  };

  return {
    config,
    db,
    postgres,
    events,
    audit,
    rbac,
    identity,
    organizations,
    memberships,
    authz,
    auth,
    students,
    admissions,
    academics,
    billing,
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
      { provide: TOKENS.ORGANIZATIONS, useValue: runtime.organizations },
      { provide: TOKENS.MEMBERSHIPS, useValue: runtime.memberships },
      { provide: TOKENS.AUTHZ, useValue: runtime.authz },
      { provide: TOKENS.AUTH, useValue: runtime.auth },
      { provide: TOKENS.STUDENTS, useValue: runtime.students },
      { provide: TOKENS.ADMISSIONS, useValue: runtime.admissions },
      { provide: TOKENS.ACADEMICS, useValue: runtime.academics },
      { provide: TOKENS.BILLING, useValue: runtime.billing },
      { provide: TOKENS.STAFF, useValue: runtime.staff },
      { provide: TOKENS.MAIL, useValue: runtime.mail },
      { provide: TOKENS.AUTH_IP_LIMITER, useValue: runtime.authIpLimiter },
      { provide: TOKENS.LOGIN_ACCOUNT_LIMITER, useValue: runtime.loginAccountLimiter },
      { provide: AUTH_CONTEXT_RESOLVER, useValue: runtime.authContextResolver },
      { provide: AUDIT_CONTRACT, useValue: runtime.audit },
      { provide: RBAC_CONTRACT, useValue: runtime.rbac },
      { provide: IDENTITY_CONTRACT, useValue: runtime.identity },
      { provide: ORGANIZATIONS_CONTRACT, useValue: runtime.organizations },
      { provide: MEMBERSHIPS_CONTRACT, useValue: runtime.memberships },
      { provide: AUTHZ_CONTRACT, useValue: runtime.authz },
      { provide: AUTH_CONTRACT, useValue: runtime.auth },
      { provide: STUDENTS_CONTRACT, useValue: runtime.students },
      { provide: ADMISSIONS_CONTRACT, useValue: runtime.admissions },
      { provide: ACADEMICS_CONTRACT, useValue: runtime.academics },
      { provide: BILLING_CONTRACT, useValue: runtime.billing },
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
        TOKENS.ORGANIZATIONS,
        TOKENS.MEMBERSHIPS,
        TOKENS.AUTHZ,
        TOKENS.AUTH,
        TOKENS.STUDENTS,
        TOKENS.ADMISSIONS,
        TOKENS.ACADEMICS,
        TOKENS.BILLING,
        TOKENS.STAFF,
        TOKENS.MAIL,
        TOKENS.AUTH_IP_LIMITER,
        TOKENS.LOGIN_ACCOUNT_LIMITER,
        AUTH_CONTEXT_RESOLVER,
        AUDIT_CONTRACT,
        RBAC_CONTRACT,
        IDENTITY_CONTRACT,
        ORGANIZATIONS_CONTRACT,
        MEMBERSHIPS_CONTRACT,
        AUTHZ_CONTRACT,
        AUTH_CONTRACT,
        STUDENTS_CONTRACT,
        ADMISSIONS_CONTRACT,
        ACADEMICS_CONTRACT,
        BILLING_CONTRACT,
        STAFF_CONTRACT,
        MAIL_CONTRACT,
      ],
    };
  }
}
