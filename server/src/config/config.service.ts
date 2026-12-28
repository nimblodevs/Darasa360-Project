import crypto from 'node:crypto';
import { envSchema } from './env.schema.ts';

export interface SmtpConfig {
  configured: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  appPassword: string;
  fromName: string;
  fromEmail: string;
}

export interface AppConfig {
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  appUrl: string;
  corsOrigins: string[];
  jwtAccessSecret: string;
  jwtAccessTtl: number;
  refreshTokenPepper: string;
  refreshTokenTtl: number;
  twoFactorEncryptionKey: Buffer;
  dataDir: string;
  hasExternalDatabaseUrl: boolean;
  databaseUrl: string;
  smtp: SmtpConfig;
}

function zEmailIsValid(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isPostgresUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'postgres:' || url.protocol === 'postgresql:') &&
      Boolean(url.hostname) &&
      Boolean(url.pathname && url.pathname !== '/')
    );
  } catch {
    return false;
  }
}

function isCanonicalAppUrl(value: string): boolean {
  if (!value.trim() || value.includes(',')) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

export class ConfigService {
  private readonly config: AppConfig;

  constructor(
    env: NodeJS.ProcessEnv = process.env,
    options: { validateRequired?: boolean } = {}
  ) {
    const parsed = envSchema.parse(env);
    if (options.validateRequired !== false && parsed.NODE_ENV === 'production') {
      const invalidSettings: string[] = [];
      if (!parsed.DATABASE_URL.trim() || !isPostgresUrl(parsed.DATABASE_URL)) {
        invalidSettings.push('DATABASE_URL (valid PostgreSQL connection URL)');
      }
      if (parsed.JWT_ACCESS_SECRET.length < 32) {
        invalidSettings.push('JWT_ACCESS_SECRET (at least 32 characters)');
      }
      if (parsed.REFRESH_TOKEN_PEPPER.length < 32) {
        invalidSettings.push('REFRESH_TOKEN_PEPPER (at least 32 characters)');
      }
      if (parsed.TWO_FACTOR_ENCRYPTION_KEY.length < 32) {
        invalidSettings.push('TWO_FACTOR_ENCRYPTION_KEY (at least 32 characters)');
      }
      if (!zEmailIsValid(parsed.PLATFORM_ADMIN_EMAIL)) {
        invalidSettings.push('PLATFORM_ADMIN_EMAIL (valid email address)');
      }
      if (parsed.PLATFORM_ADMIN_PASSWORD.length < 16) {
        invalidSettings.push('PLATFORM_ADMIN_PASSWORD (at least 16 characters)');
      }
      if (!isCanonicalAppUrl(parsed.API_URL)) {
        invalidSettings.push('API_URL (one valid http(s) base URL)');
      }
      if (invalidSettings.length > 0) {
        throw new Error(
          `Server startup blocked. Set valid required environment variables: ${invalidSettings.join(', ')}.`
        );
      }
    }
    const corsOrigins = parsed.CORS_ORIGINS
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    // Ephemeral CSPRNG fallbacks when env secrets are not configured (never hardcoded).
    const jwtAccessSecret =
      parsed.JWT_ACCESS_SECRET && parsed.JWT_ACCESS_SECRET.length >= 32
        ? parsed.JWT_ACCESS_SECRET
        : parsed.NODE_ENV === 'production'
          ? ''
          : crypto.randomBytes(32).toString('hex');

    const refreshTokenPepper =
      parsed.REFRESH_TOKEN_PEPPER && parsed.REFRESH_TOKEN_PEPPER.length >= 32
        ? parsed.REFRESH_TOKEN_PEPPER
        : parsed.NODE_ENV === 'production'
          ? ''
          : crypto.randomBytes(32).toString('hex');

    const twoFactorEncryptionKey =
      parsed.TWO_FACTOR_ENCRYPTION_KEY && parsed.TWO_FACTOR_ENCRYPTION_KEY.length >= 32
        ? crypto.createHash('sha256').update(parsed.TWO_FACTOR_ENCRYPTION_KEY).digest()
        : parsed.NODE_ENV === 'production'
          ? Buffer.alloc(0)
          : crypto.randomBytes(32);

    const smtpUser = parsed.GMAIL_SMTP_USER.trim();
    const smtpAppPassword = parsed.GMAIL_SMTP_APP_PASSWORD.replace(/\s+/g, '');
    const smtpSecureRaw = parsed.SMTP_SECURE.trim().toLowerCase();
    const smtpSecure =
      smtpSecureRaw === 'true'
        ? true
        : smtpSecureRaw === 'false'
        ? false
        : parsed.SMTP_PORT === 465;

    const appUrl =
      parsed.API_URL.trim().replace(/\/+$/, '') || `http://localhost:${parsed.PORT}`;

    this.config = {
      nodeEnv: parsed.NODE_ENV,
      port: parsed.PORT,
      logLevel: parsed.LOG_LEVEL,
      appUrl,
      corsOrigins,
      jwtAccessSecret,
      jwtAccessTtl: parsed.JWT_ACCESS_TTL * 60,
      refreshTokenPepper,
      refreshTokenTtl: parsed.REFRESH_TOKEN_TTL * 86_400,
      twoFactorEncryptionKey,
      dataDir: parsed.DATA_DIR,
      hasExternalDatabaseUrl: Boolean(parsed.DATABASE_URL),
      databaseUrl: parsed.DATABASE_URL.trim(),
      smtp: {
        configured: Boolean(smtpUser && smtpAppPassword),
        host: parsed.SMTP_HOST.trim() || 'smtp.gmail.com',
        port: parsed.SMTP_PORT,
        secure: smtpSecure,
        user: smtpUser,
        appPassword: smtpAppPassword,
        fromName: parsed.SMTP_FROM_NAME.trim() || 'Darasa360°',
        fromEmail: parsed.SMTP_FROM_EMAIL.trim() || smtpUser,
      },
    };
  }

  public get(): Readonly<AppConfig> {
    return this.config;
  }
}
