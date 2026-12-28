import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  API_URL: z.string().default(''),
  CORS_ORIGINS: z.string().default(''),
  JWT_ACCESS_TTL: z.coerce.number().int().min(1).max(1440).default(15),
  REFRESH_TOKEN_TTL: z.coerce.number().int().min(1).max(30).default(7),
  DATA_DIR: z.string().default('./data'),
  DATABASE_URL: z.string().default(''),
  JWT_ACCESS_SECRET: z.string().default(''),
  REFRESH_TOKEN_PEPPER: z.string().default(''),
  TWO_FACTOR_ENCRYPTION_KEY: z.string().default(''),
  PLATFORM_ADMIN_EMAIL: z.string().default(''),
  PLATFORM_ADMIN_PASSWORD: z.string().default(''),
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
  SMTP_SECURE: z.string().default(''),
  GMAIL_SMTP_USER: z.string().default(''),
  GMAIL_SMTP_APP_PASSWORD: z.string().default(''),
  SMTP_FROM_NAME: z.string().default('Darasa360°'),
  SMTP_FROM_EMAIL: z.string().default(''),
});

export type ParsedEnv = z.infer<typeof envSchema>;
