import { Controller, Get, Inject } from '@nestjs/common';
import type { ConfigService } from '../config/config.service.ts';
import { CONFIG_SERVICE } from '../config/config.tokens.ts';

@Controller('health')
export class HealthController {
  constructor(@Inject(CONFIG_SERVICE) private readonly config: ConfigService) {}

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
}
