import { DynamicModule, Module, RequestMethod } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { CommonModule } from './common/common.module.ts';
import { buildPinoHttpOptions } from './common/logging/pino.config.ts';
import { ConfigModule } from './config/config.module.ts';
import { CoreModule, type DarasaRuntime } from './core/core.module.ts';
import { DatabaseModule } from './database/database.module.ts';
import { EventsModule } from './events/events.module.ts';
import { HealthModule } from './health/health.module.ts';
import { AuditModule } from './modules/audit/audit.module.ts';
import { AcademicsModule } from './modules/academics/academics.module.ts';
import { AssignmentsModule } from './modules/assignments/assignments.module.ts';
import { BillingModule } from './modules/billing/billing.module.ts';
import { FinanceModule } from './modules/finance/finance.module.ts';
import { ParentModule } from './modules/parent/parent.module.ts';
import { ExamsModule } from './modules/exams/exams.module.ts';
import { AttendanceModule } from './modules/attendance/attendance.module.ts';
import { AuthModule } from './modules/auth/auth.module.ts';
import { AuthzModule } from './modules/authz/authz.module.ts';
import { IdentityModule } from './modules/identity/identity.module.ts';
import { IsolationModule } from './modules/isolation/isolation.module.ts';
import { MailModule } from './modules/mail/mail.module.ts';
import { MembershipsModule } from './modules/memberships/memberships.module.ts';
import { OpenapiModule } from './modules/openapi/openapi.module.ts';
import { PlatformModule } from './modules/platform/platform.module.ts';
import { RbacModule } from './modules/rbac/rbac.module.ts';
import { SettingsModule } from './modules/settings/settings.module.ts';
import { StaffModule } from './modules/staff/staff.module.ts';
import { StudentsModule } from './modules/students/students.module.ts';
import { AdmissionsModule } from './modules/admissions/admissions.module.ts';
import { SystemModule } from './modules/system/system.module.ts';
import { OrganizationsModule } from './modules/organizations/organizations.module.ts';
import { SignaturesModule } from './modules/signatures/signatures.module.ts';
import { LedgerModule } from './modules/ledger/ledger.module.ts';
import { PayrollModule } from './modules/payroll/payroll.module.ts';
import { TransportModule } from './modules/transport/transport.module.ts';
import { VisitorsModule } from './modules/visitors/visitors.module.ts';
import { LibraryModule } from './modules/library/library.module.ts';
import { InventoryModule } from './modules/inventory/inventory.module.ts';
import { ProcurementModule } from './modules/procurement/procurement.module.ts';
import { TimetableModule } from './modules/timetable/timetable.module.ts';
import { WalletModule } from './modules/wallet/wallet.module.ts';
import { CashierModule } from './modules/cashier/cashier.module.ts';
import { PromissoryModule } from './modules/promissory/promissory.module.ts';
import { ClearanceModule } from './modules/clearance/clearance.module.ts';
import { CbaModule } from './modules/cba/cba.module.ts';
import { SwaggerModuleConfig } from './swagger/swagger.module.ts';

@Module({})
export class AppModule {
  static register(runtime: DarasaRuntime): DynamicModule {
    const pinoHttp = buildPinoHttpOptions(runtime.config.get());
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot({
          pinoHttp,
          renameContext: 'component',
          forRoutes: [{ path: '{*path}', method: RequestMethod.ALL }],
        }),
        ConfigModule.forRoot(runtime.config),
        DatabaseModule.forRoot(runtime.db, runtime.postgres),
        EventsModule.forRoot(runtime.events),
        CoreModule.register(runtime),
        CommonModule,
        HealthModule,
        AuditModule,
        AuthzModule,
        IsolationModule,
        MailModule,
        MembershipsModule,
        OpenapiModule,
        SwaggerModuleConfig,
        SystemModule,
        AuthModule,
        IdentityModule,
        OrganizationsModule,
        PlatformModule,
        RbacModule,
        SettingsModule,
        StudentsModule,
        AdmissionsModule,
        AcademicsModule,
        AssignmentsModule,
        BillingModule,
        FinanceModule,
        ParentModule,
        ExamsModule,
        AttendanceModule,
        StaffModule,
        SignaturesModule,
        LedgerModule,
        PayrollModule,
        TransportModule,
        VisitorsModule,
        LibraryModule,
        InventoryModule,
        ProcurementModule,
        TimetableModule,
        WalletModule,
        CashierModule,
        PromissoryModule,
        ClearanceModule,
        CbaModule,
      ],
    };
  }
}
