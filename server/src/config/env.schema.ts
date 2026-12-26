import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  APP_URL: z.string().default(''),
  CORS_ORIGINS: z.string().default(''),
  PLATFORM_ADMIN_EMAILS: z.string().default(''),
  JWT_ACCESS_TTL: z.coerce.number().int().min(60).max(86400).default(900),
  REFRESH_TOKEN_TTL: z.coerce.number().int().min(300).max(2592000).default(604800),
  DATA_DIR: z.string().default('./data'),
  DATABASE_URL: z.string().default(''),
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
  SMTP_SECURE: z.string().default(''),
  GMAIL_SMTP_USER: z.string().default(''),
  GMAIL_SMTP_APP_PASSWORD: z.string().default(''),
  SMTP_FROM_NAME: z.string().default('Darasa360'),
  SMTP_FROM_EMAIL: z.string().default(''),
});

export type ParsedEnv = z.infer<typeof envSchema>;
