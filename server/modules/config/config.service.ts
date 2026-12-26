import crypto from 'node:crypto';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  CORS_ORIGINS: z.string().default(''),
  JWT_ACCESS_TTL: z.coerce.number().int().min(60).max(86400).default(900),
  REFRESH_TOKEN_TTL: z.coerce.number().int().min(300).max(2592000).default(604800),
  DATA_DIR: z.string().default('./data'),
  DATABASE_URL: z.string().default(''),
});

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  corsOrigins: string[];
  jwtAccessSecret: string;
  jwtAccessTtl: number;
  refreshTokenPepper: string;
  refreshTokenTtl: number;
  twoFactorEncryptionKey: Buffer;
  dataDir: string;
  hasExternalDatabaseUrl: boolean;
}

export class ConfigService {
  private readonly config: AppConfig;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    const parsed = envSchema.parse(env);
    const corsOrigins = parsed.CORS_ORIGINS
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    // Ephemeral CSPRNG fallbacks when env secrets are not configured (never hardcoded).
    const jwtAccessSecret =
      env.JWT_ACCESS_SECRET && env.JWT_ACCESS_SECRET.length >= 16
        ? env.JWT_ACCESS_SECRET
        : crypto.randomBytes(32).toString('hex');

    const refreshTokenPepper =
      env.REFRESH_TOKEN_PEPPER && env.REFRESH_TOKEN_PEPPER.length >= 16
        ? env.REFRESH_TOKEN_PEPPER
        : crypto.randomBytes(32).toString('hex');

    const twoFactorEncryptionKey =
      env.TWO_FACTOR_ENCRYPTION_KEY && env.TWO_FACTOR_ENCRYPTION_KEY.length >= 16
        ? crypto.createHash('sha256').update(env.TWO_FACTOR_ENCRYPTION_KEY).digest()
        : crypto.randomBytes(32);

    this.config = {
      nodeEnv: parsed.NODE_ENV,
      port: parsed.PORT,
      logLevel: parsed.LOG_LEVEL,
      corsOrigins,
      jwtAccessSecret,
      jwtAccessTtl: parsed.JWT_ACCESS_TTL,
      refreshTokenPepper,
      refreshTokenTtl: parsed.REFRESH_TOKEN_TTL,
      twoFactorEncryptionKey,
      dataDir: parsed.DATA_DIR,
      hasExternalDatabaseUrl: Boolean(parsed.DATABASE_URL),
    };
  }

  public get(): Readonly<AppConfig> {
    return this.config;
  }
}
