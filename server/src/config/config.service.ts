import crypto from 'node:crypto';
import { envSchema } from './env.schema.ts';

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
