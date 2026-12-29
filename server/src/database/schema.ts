import {
  boolean,
  index,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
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

export const studentStatusEnum = pgEnum('student_status_enum', [
  'PENDING',
  'ACTIVE',
  'SUSPENDED',
  'INACTIVE',
  'GRADUATED',
  'TRANSFERRED',
  'WITHDRAWN',
]);

export const boardingTypeEnum = pgEnum('boarding_type_enum', ['DAY', 'BOARDING']);

export const placementStatusEnum = pgEnum('placement_status_enum', [
  'PROVISIONAL',
  'ASSIGNED',
  'REASSIGNED',
  'COMPLETED',
  'CANCELLED',
]);

export const termEnrollmentStatusEnum = pgEnum('term_enrollment_status_enum', [
  'PENDING_FEES',
  'ENROLLED',
  'DEFERRED',
  'COMPLETED',
  'DROPPED',
]);

export const courseEnrollmentStatusEnum = pgEnum('course_enrollment_status_enum', [
  'ENROLLED',
  'DROPPED',
  'COMPLETED',
  'FAILED',
]);

export const feeBehaviorEnum = pgEnum('fee_behavior_enum', [
  'NON_REFUNDABLE',
  'PRO_RATABLE',
  'TRACK_SPECIFIC',
]);

export const invoiceTypeEnum = pgEnum('invoice_type_enum', [
  'TERM_STANDARD',
  'SUPPLEMENTAL_TRANSFER',
]);

export const invoiceStatusEnum = pgEnum('invoice_status_enum', [
  'DRAFT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'VOID',
]);

export const creditNoteTriggerEnum = pgEnum('credit_note_trigger_enum', [
  'MID_TERM_TRANSFER',
  'WITHDRAWAL',
  'BURSARY_ADJUSTMENT',
  'BILLING_CORRECTION',
]);

export const creditDispositionEnum = pgEnum('credit_disposition_enum', [
  'CARRY_FORWARD',
  'REFUND_PENDING',
  'REFUNDED',
]);

export const students = pgTable(
  'students',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    userId: uuid('user_id'),
    admissionNumber: text('admission_number').notNull(),
    firstName: text('first_name').notNull(),
    middleName: text('middle_name'),
    lastName: text('last_name').notNull(),
    dateOfBirth: text('date_of_birth').notNull(),
    gender: text('gender').notNull(),
    gradeLevel: text('grade_level').notNull(),
    stream: text('stream'),
    admissionDate: text('admission_date').notNull(),
    status: studentStatusEnum('status').notNull().default('ACTIVE'),
    nationalNemisUpi: text('national_nemis_upi'),
    medicalNotes: text('medical_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('idx_students_scope').on(table.organizationId, table.schoolId, table.campusId)]
);

export const placements = pgTable(
  'placements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    studentId: uuid('student_id').notNull(),
    academicYearId: uuid('academic_year_id').notNull(),
    gradeLevelId: uuid('grade_level_id'),
    classId: uuid('class_id'),
    boardingType: boardingTypeEnum('boarding_type').notNull().default('DAY'),
    status: placementStatusEnum('status').notNull().default('PROVISIONAL'),
    effectiveFrom: timestamp('effective_from', { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    notes: text('notes'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_placements_scope').on(
      table.organizationId,
      table.schoolId,
      table.academicYearId,
      table.status
    ),
  ]
);

export const termEnrollments = pgTable(
  'term_enrollments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    studentId: uuid('student_id').notNull(),
    placementId: uuid('placement_id').notNull(),
    termId: uuid('term_id').notNull(),
    status: termEnrollmentStatusEnum('status').notNull().default('PENDING_FEES'),
    enrolledAt: timestamp('enrolled_at', { withTimezone: true }),
    droppedAt: timestamp('dropped_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_term_enrollments_scope').on(
      table.organizationId,
      table.schoolId,
      table.termId,
      table.status
    ),
  ]
);

export const courseEnrollments = pgTable(
  'course_enrollments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    studentId: uuid('student_id').notNull(),
    termEnrollmentId: uuid('term_enrollment_id').notNull(),
    subjectId: uuid('subject_id').notNull(),
    status: courseEnrollmentStatusEnum('status').notNull().default('ENROLLED'),
    grade: text('grade'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_course_enrollments_term').on(table.schoolId, table.termEnrollmentId)]
);

export const statusAuditLogs = pgTable(
  'status_audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id'),
    entityType: text('entity_type').notNull(),
    entityId: uuid('entity_id').notNull(),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    reason: text('reason'),
    changedBy: uuid('changed_by'),
    metadata: jsonb('metadata').notNull().default({}),
    changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_status_audit_logs_entity').on(
      table.organizationId,
      table.schoolId,
      table.entityType,
      table.entityId
    ),
  ]
);

export const feeSchedules = pgTable(
  'fee_schedules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    academicYearId: uuid('academic_year_id').notNull(),
    termId: uuid('term_id'),
    gradeLevelId: uuid('grade_level_id'),
    boardingType: varchar('boarding_type', { length: 20 }).notNull().default('ALL'),
    name: text('name').notNull(),
    lineItems: jsonb('line_items').notNull().default([]),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_fee_schedules_scope').on(
      table.organizationId,
      table.schoolId,
      table.academicYearId,
      table.termId
    ),
  ]
);

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    studentId: uuid('student_id').notNull(),
    termEnrollmentId: uuid('term_enrollment_id').notNull(),
    termId: uuid('term_id').notNull(),
    invoiceNumber: varchar('invoice_number', { length: 50 }).notNull(),
    invoiceType: invoiceTypeEnum('invoice_type').notNull().default('TERM_STANDARD'),
    status: invoiceStatusEnum('status').notNull().default('ISSUED'),
    originalAmount: numeric('original_amount', { precision: 12, scale: 2 }).notNull(),
    creditedAmount: numeric('credited_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    lineItems: jsonb('line_items').notNull().default([]),
    idempotencyKey: varchar('idempotency_key', { length: 160 }).notNull(),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_invoices_school_number').on(table.schoolId, table.invoiceNumber),
    uniqueIndex('uq_invoices_idempotency').on(table.schoolId, table.idempotencyKey),
    index('idx_invoices_student').on(table.organizationId, table.schoolId, table.studentId),
  ]
);

export const creditNotes = pgTable(
  'credit_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    studentId: uuid('student_id').notNull(),
    invoiceId: uuid('invoice_id').notNull(),
    creditNoteNumber: varchar('credit_note_number', { length: 50 }).notNull(),
    triggerEvent: creditNoteTriggerEnum('trigger_event').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    lineAdjustments: jsonb('line_adjustments').notNull().default([]),
    reason: text('reason').notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 160 }).notNull(),
    approvedBy: uuid('approved_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_credit_notes_school_number').on(table.schoolId, table.creditNoteNumber),
    uniqueIndex('uq_credit_notes_idempotency').on(table.schoolId, table.idempotencyKey),
    index('idx_credit_notes_student').on(table.organizationId, table.schoolId, table.studentId),
  ]
);

export const studentCreditBalances = pgTable(
  'student_credit_balances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    studentId: uuid('student_id').notNull(),
    sourceCreditNoteId: uuid('source_credit_note_id'),
    availableBalance: numeric('available_balance', { precision: 12, scale: 2 }).notNull(),
    disposition: creditDispositionEnum('disposition').notNull().default('CARRY_FORWARD'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_student_credit_balances_student').on(table.organizationId, table.schoolId, table.studentId),
  ]
);

export const invoicePayments = pgTable(
  'invoice_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    studentId: uuid('student_id').notNull(),
    invoiceId: uuid('invoice_id').notNull(),
    receiptNumber: varchar('receipt_number', { length: 50 }).notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    method: varchar('method', { length: 30 }).notNull(),
    reference: text('reference'),
    paidAt: timestamp('paid_at', { withTimezone: true }).notNull().defaultNow(),
    recordedBy: uuid('recorded_by'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_invoice_payments_receipt').on(table.schoolId, table.receiptNumber),
    index('idx_invoice_payments_student').on(table.organizationId, table.schoolId, table.studentId),
  ]
);

