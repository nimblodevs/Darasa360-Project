import type { ConfigService } from '../config/public.ts';

export function getHealthStatus(config: ConfigService) {
  const cfg = config.get();
  return {
    status: 'ok',
    service: 'darasa360-api',
    architecture: 'modular-monolith',
    env: cfg.nodeEnv,
    timestamp: new Date().toISOString(),
  };
}
