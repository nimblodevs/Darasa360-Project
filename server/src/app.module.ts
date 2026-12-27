import { DynamicModule, Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { CommonModule } from './common/common.module.ts';
import { buildPinoHttpOptions } from './common/logging/pino.config.ts';
import { ConfigModule } from './config/config.module.ts';
import { CoreModule, type DarasaRuntime } from './core/core.module.ts';
import { DatabaseModule } from './database/database.module.ts';
import { EventsModule } from './events/events.module.ts';
import { HealthModule } from './health/health.module.ts';
import { AcademicsModule } from './modules/academics/academics.module.ts';
import { AuthModule } from './modules/auth/auth.module.ts';
import { IdentityModule } from './modules/identity/identity.module.ts';
import { PlatformModule } from './modules/platform/platform.module.ts';
import { RbacModule } from './modules/rbac/rbac.module.ts';
import { SettingsModule } from './modules/settings/settings.module.ts';
import { StaffModule } from './modules/staff/staff.module.ts';
import { StudentsModule } from './modules/students/students.module.ts';
import { SystemModule } from './modules/system/system.module.ts';
import { TenancyModule } from './modules/tenancy/tenancy.module.ts';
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
          forRoutes: ['*'],
        }),
        ConfigModule.forRoot(runtime.config),
        DatabaseModule.forRoot(runtime.db),
        EventsModule.forRoot(runtime.events),
        CoreModule.register(runtime),
        CommonModule,
        HealthModule,
        SwaggerModuleConfig,
        SystemModule,
        AuthModule,
        IdentityModule,
        TenancyModule,
        PlatformModule,
        RbacModule,
        SettingsModule,
        StudentsModule,
        AcademicsModule,
        StaffModule,
      ],
    };
  }
}
