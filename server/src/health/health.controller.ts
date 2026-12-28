import { Controller, Get, Inject } from '@nestjs/common';
import type { ConfigService } from '../config/config.service.ts';
import { CONFIG_SERVICE } from '../config/config.tokens.ts';
import { POSTGRES_CLIENT } from '../database/database.tokens.ts';
import type { PostgresClient } from '../database/postgres.client.ts';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(CONFIG_SERVICE) private readonly config: ConfigService,
    @Inject(POSTGRES_CLIENT) private readonly postgres: PostgresClient | null
  ) {}

  @Get()
  check() {
    const cfg = this.config.get();
    return {
      status: 'ok',
      service: 'darasa360-api',
      architecture: 'modular-monolith',
      env: cfg.nodeEnv,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('live')
  live() {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }

  @Get('ready')
  async ready() {
    if (!this.postgres || !this.postgres.isAvailable) {
      if (this.config.get().nodeEnv === 'production') {
        throw new Error('PostgreSQL is not configured.');
      }
      return { status: 'ok', database: 'development-json', timestamp: new Date().toISOString() };
    }
    try {
      await this.postgres.healthCheck();
      return { status: 'ok', database: 'postgresql', timestamp: new Date().toISOString() };
    } catch (err) {
      if (this.config.get().nodeEnv === 'production') {
        throw err;
      }
      return { status: 'ok', database: 'development-json', timestamp: new Date().toISOString() };
    }
  }
}
