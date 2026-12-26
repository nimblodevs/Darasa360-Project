import { DynamicModule, Global, Module } from '@nestjs/common';
import { ConfigService } from './config.service.ts';
import { CONFIG_SERVICE } from './config.tokens.ts';

@Global()
@Module({})
export class ConfigModule {
  static forRoot(instance = new ConfigService()): DynamicModule {
    return {
      module: ConfigModule,
      providers: [{ provide: CONFIG_SERVICE, useValue: instance }],
      exports: [CONFIG_SERVICE],
    };
  }
}
