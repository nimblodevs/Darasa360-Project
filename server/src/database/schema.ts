import {
  boolean,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const recordStatus = pgEnum('record_status_enum', ['ACTIVE', 'INACTIVE', 'SUSPENDED']);
export const operatingModel = pgEnum('operating_model_enum', ['STANDALONE', 'MULTI_CAMPUS']);
export const scopeLevel = pgEnum('scope_enum', ['ORGANIZATION', 'SCHOOL', 'CAMPUS']);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  userCode: varchar('user_code', { length: 64 }),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name').notNull(),
  avatarUrl: text('avatar_url'),
  status: recordStatus('status').notNull().default('ACTIVE'),
  isPlatformAdmin: boolean('is_platform_admin').notNull().default(false),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  emailVerified: boolean('email_verified').notNull().default(true),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  emailVerificationTokenHash: text('email_verification_token_hash'),
  emailVerificationExpiresAt: timestamp('email_verification_expires_at', { withTimezone: true }),
  twoFactorEnabled: boolean('two_factor_enabled').notNull().default(false),
  twoFactorMethod: text('two_factor_method'),
  twoFactorSecretEncrypted: text('two_factor_secret_encrypted'),
  twoFactorEmailOtpHash: text('two_factor_email_otp_hash'),
  twoFactorEmailOtpExpiresAt: timestamp('two_factor_email_otp_expires_at', { withTimezone: true }),
  twoFactorRecoveryCodesHash: jsonb('two_factor_recovery_codes_hash').notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

export const organizations = pgTable('organizations', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  code: varchar('code', { length: 64 }),
  slug: text('slug').notNull().unique(),
  schoolStructure: text('school_structure').notNull().default('MULTIPLE'),
  logoUrl: text('logo_url'),
  motto: text('motto'),
  vision: text('vision'),
  mission: text('mission'),
  county: text('county'),
  subCounty: text('sub_county'),
  poAddress: text('po_address'),
  phoneNumber: text('phone_number'),
  email: text('email'),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
  status: recordStatus('status').notNull().default('ACTIVE'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

export const schools = pgTable(
  'schools',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    name: text('name').notNull(),
    code: text('code').notNull(),
    operatingModel: operatingModel('operating_model').notNull().default('STANDALONE'),
    status: recordStatus('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('idx_schools_organization_id').on(table.organizationId)]
);

export const campuses = pgTable(
  'campuses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    name: text('name').notNull(),
    code: text('code').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    status: recordStatus('status').notNull().default('ACTIVE'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('idx_campuses_scope').on(table.organizationId, table.schoolId)]
);

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull(),
    refreshTokenHash: text('refresh_token_hash').notNull(),
    userAgent: text('user_agent'),
    ip: text('ip'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_sessions_user_id').on(table.userId)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id'),
    schoolId: uuid('school_id'),
    campusId: uuid('campus_id'),
    actorUserId: uuid('actor_user_id'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    metadata: jsonb('metadata').notNull().default({}),
    ip: text('ip'),
    userAgent: text('user_agent'),
    requestId: text('request_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_audit_logs_scope_time').on(table.organizationId, table.schoolId, table.campusId)]
);
