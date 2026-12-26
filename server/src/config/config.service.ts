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
  platformAdminEmails: string[];
  jwtAccessSecret: string;
  jwtAccessTtl: number;
  refreshTokenPepper: string;
  refreshTokenTtl: number;
  twoFactorEncryptionKey: Buffer;
  dataDir: string;
  hasExternalDatabaseUrl: boolean;
  smtp: SmtpConfig;
}

export class ConfigService {
  private readonly config: AppConfig;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    const parsed = envSchema.parse(env);
    const corsOrigins = parsed.CORS_ORIGINS
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const platformAdminEmails = parsed.PLATFORM_ADMIN_EMAILS
      .split(',')
      .map((s) => s.trim().toLowerCase())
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
      parsed.APP_URL.trim().replace(/\/+$/, '') || `http://localhost:${parsed.PORT}`;

    this.config = {
      nodeEnv: parsed.NODE_ENV,
      port: parsed.PORT,
      logLevel: parsed.LOG_LEVEL,
      appUrl,
      corsOrigins,
      platformAdminEmails,
      jwtAccessSecret,
      jwtAccessTtl: parsed.JWT_ACCESS_TTL,
      refreshTokenPepper,
      refreshTokenTtl: parsed.REFRESH_TOKEN_TTL,
      twoFactorEncryptionKey,
      dataDir: parsed.DATA_DIR,
      hasExternalDatabaseUrl: Boolean(parsed.DATABASE_URL),
      smtp: {
        configured: Boolean(smtpUser && smtpAppPassword),
        host: parsed.SMTP_HOST.trim() || 'smtp.gmail.com',
        port: parsed.SMTP_PORT,
        secure: smtpSecure,
        user: smtpUser,
        appPassword: smtpAppPassword,
        fromName: parsed.SMTP_FROM_NAME.trim() || 'Darasa360',
        fromEmail: parsed.SMTP_FROM_EMAIL.trim() || smtpUser,
      },
    };
  }

  public get(): Readonly<AppConfig> {
    return this.config;
  }
}
