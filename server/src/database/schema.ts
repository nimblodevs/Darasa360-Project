import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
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

// ---------------------------------------------------------------------------
// Assignment Module (Phase 1: Schema, RBAC & Core CRUD)
// Strictly separated from formal Exams / Assessments / Report-Card ranking.
// ---------------------------------------------------------------------------

export const assignmentCategoryEnum = pgEnum('assignment_category_enum', [
  'homework',
  'classwork',
  'project',
  'holiday_work',
  'cbc_activity',
]);

export const submissionModeEnum = pgEnum('submission_mode_enum', [
  'digital',
  'physical',
  'no_submission',
]);

export const evaluationModeEnum = pgEnum('evaluation_mode_enum', [
  'none',
  'feedback_only',
  'rubric',
  'scored',
]);

export const assignmentStatusEnum = pgEnum('assignment_status_enum', [
  'draft',
  'published',
  'closed',
]);

export const submissionStatusEnum = pgEnum('submission_status_enum', [
  'pending',
  'submitted',
  'completed',
  'returned',
  'reviewed',
]);

export const assignments = pgTable(
  'assignments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id'),
    academicTermId: uuid('academic_term_id').notNull(),
    subjectId: uuid('subject_id').notNull(),
    classSectionId: uuid('class_section_id').notNull(),
    createdByTeacherId: uuid('created_by_teacher_id').notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    instructions: text('instructions'),
    category: assignmentCategoryEnum('category').notNull().default('homework'),
    submissionMode: submissionModeEnum('submission_mode').notNull().default('digital'),
    evaluationMode: evaluationModeEnum('evaluation_mode').notNull().default('none'),
    maxScore: numeric('max_score', { precision: 6, scale: 2 }),
    rubricJson: jsonb('rubric_json'),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    allowLate: boolean('allow_late').notNull().default(true),
    status: assignmentStatusEnum('status').notNull().default('draft'),
    isCbcPortfolio: boolean('is_cbc_portfolio').notNull().default(false),
    coveredByTeacherId: uuid('covered_by_teacher_id'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_assignments_class_due').on(
      table.schoolId,
      table.campusId,
      table.classSectionId,
      table.status,
      table.dueAt
    ),
    index('idx_assignments_teacher').on(
      table.schoolId,
      table.createdByTeacherId,
      table.academicTermId
    ),
  ]
);

export const assignmentSubmissions = pgTable(
  'assignment_submissions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id').notNull(),
    status: submissionStatusEnum('status').notNull().default('pending'),
    textResponse: text('text_response'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    isLate: boolean('is_late').notNull().default(false),
    lateWaived: boolean('late_waived').notNull().default(false),
    teacherFeedback: text('teacher_feedback'),
    score: numeric('score', { precision: 6, scale: 2 }),
    rubricRating: varchar('rubric_rating', { length: 50 }),
    reviewedByTeacherId: uuid('reviewed_by_teacher_id'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_submission_student').on(table.schoolId, table.assignmentId, table.studentId),
    index('idx_submissions_student_status').on(table.schoolId, table.studentId, table.status),
  ]
);

// Phase 2: Attachments
export const assignmentAttachments = pgTable(
  'assignment_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    fileKey: text('file_key').notNull(),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 100 }).notNull(),
    sizeBytes: numeric('size_bytes', { precision: 12, scale: 0 }).notNull(),
    uploadedBy: uuid('uploaded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_assignment_attachments_assignment').on(table.schoolId, table.assignmentId),
  ]
);

export const submissionAttachments = pgTable(
  'submission_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    submissionId: uuid('submission_id')
      .notNull()
      .references(() => assignmentSubmissions.id, { onDelete: 'cascade' }),
    fileKey: text('file_key').notNull(),
    fileName: varchar('file_name', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 100 }).notNull(),
    sizeBytes: numeric('size_bytes', { precision: 12, scale: 0 }).notNull(),
    uploadedBy: uuid('uploaded_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_submission_attachments_submission').on(table.schoolId, table.submissionId),
  ]
);

// Phase 3: Settings & Notification Idempotency Logs
export const assignmentSettings = pgTable('assignment_settings', {
  schoolId: uuid('school_id').primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  maxDailyAssignmentsPerClass: numeric('max_daily_assignments_per_class', { precision: 4, scale: 0 })
    .notNull()
    .default('3'),
  maxUploadSizeMb: numeric('max_upload_size_mb', { precision: 4, scale: 0 }).notNull().default('10'),
  defaultAllowLate: boolean('default_allow_late').notNull().default(true),
  reminderHoursBeforeDue: numeric('reminder_hours_before_due', { precision: 4, scale: 0 })
    .notNull()
    .default('24'),
  notifyParentsOnPublish: boolean('notify_parents_on_publish').notNull().default(true),
  notifyParentsOnOverdue: boolean('notify_parents_on_overdue').notNull().default(true),
  quietHoursStart: varchar('quiet_hours_start', { length: 5 }).default('20:00'),
  quietHoursEnd: varchar('quiet_hours_end', { length: 5 }).default('06:30'),
  updatedBy: uuid('updated_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const assignmentNotificationLogs = pgTable(
  'assignment_notification_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    recipientUserId: uuid('recipient_user_id').notNull(),
    notificationType: varchar('notification_type', { length: 50 }).notNull(),
    channel: varchar('channel', { length: 20 }).notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_notification_idempotency').on(
      table.schoolId,
      table.assignmentId,
      table.recipientUserId,
      table.notificationType,
      table.channel
    ),
  ]
);

// Phase 4: Immutable Assignment Audit Logs
export const assignmentAuditLogs = pgTable(
  'assignment_audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id'),
    assignmentId: uuid('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    submissionId: uuid('submission_id').references(() => assignmentSubmissions.id, {
      onDelete: 'set null',
    }),
    actorUserId: uuid('actor_user_id').notNull(),
    actorRole: varchar('actor_role', { length: 30 }).notNull(),
    action: varchar('action', { length: 50 }).notNull(),
    changesJson: jsonb('changes_json').notNull().default({}),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_audit_logs_assignment').on(table.schoolId, table.assignmentId, table.createdAt),
    index('idx_audit_logs_school_time').on(table.schoolId, table.campusId, table.createdAt),
  ]
);

// =========================================================================
// Finance Module (Phases 1–4): Voteheads, Fee Structures, Invoicing,
// Payment Channels, Reconciliation, Adjustments, PDF & Immutable Audit
// =========================================================================

export const studentBoardingTypeEnum = pgEnum('student_boarding_type', ['day', 'boarding']);
export const financeChannelTypeEnum = pgEnum('finance_channel_type', [
  'mpesa_paybill',
  'mpesa_till',
  'mpesa_ratiba',
  'bank_account',
  'cash',
]);
export const financeInvoiceStatusEnum = pgEnum('finance_invoice_status', [
  'draft',
  'issued',
  'partially_paid',
  'paid',
  'voided',
]);
export const financePaymentMethodEnum = pgEnum('finance_payment_method', [
  'mpesa_stk',
  'mpesa_c2b',
  'mpesa_ratiba',
  'bank_slip',
  'cheque',
  'cash',
]);
export const financePaymentStatusEnum = pgEnum('finance_payment_status', [
  'pending_stk',
  'reconciled',
  'unallocated',
  'reversed',
  'failed',
]);
export const financeStandingOrderStatusEnum = pgEnum('finance_standing_order_status', [
  'pending',
  'active',
  'paused',
  'cancelled',
  'expired',
]);
export const financeAdjustmentTypeEnum = pgEnum('finance_adjustment_type', [
  'bursary',
  'scholarship',
  'sibling_discount',
  'waiver',
  'credit_note',
  'carry_forward',
]);
export const financeApprovalStatusEnum = pgEnum('finance_approval_status', [
  'pending_approval',
  'approved',
  'rejected',
]);
export const feeStructureStatusEnum = pgEnum('fee_structure_status', [
  'draft',
  'published',
  'archived',
]);
export const itemApplicabilityEnum = pgEnum('item_applicability', [
  'mandatory_all',
  'optional_opt_in',
  'new_admissions_only',
]);

export const feeVoteheads = pgTable(
  'fee_voteheads',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    code: varchar('code', { length: 30 }).notNull(),
    allocationPriority: integer('allocation_priority').notNull().default(10),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_fee_voteheads_school_code').on(table.schoolId, table.code),
    index('idx_fee_voteheads_priority').on(table.schoolId, table.allocationPriority),
  ]
);

export const feeStructures = pgTable(
  'fee_structures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    academicTermId: uuid('academic_term_id').notNull(),
    gradeLevelId: uuid('grade_level_id').notNull(),
    boardingType: studentBoardingTypeEnum('boarding_type').notNull(),
    status: feeStructureStatusEnum('status').notNull().default('draft'),
    name: varchar('name', { length: 160 }).notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    publishedBy: uuid('published_by'),
    createdBy: uuid('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_fee_structure_grade_scope')
      .on(
        table.schoolId,
        table.campusId,
        table.academicTermId,
        table.gradeLevelId,
        table.boardingType
      )
      .where(sql`${table.status} != 'archived'`),
    index('idx_fee_structures_workspace').on(
      table.schoolId,
      table.campusId,
      table.academicTermId,
      table.gradeLevelId
    ),
  ]
);

export const feeStructureItems = pgTable(
  'fee_structure_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id').notNull(),
    feeStructureId: uuid('fee_structure_id')
      .notNull()
      .references(() => feeStructures.id, { onDelete: 'cascade' }),
    voteheadId: uuid('votehead_id')
      .notNull()
      .references(() => feeVoteheads.id, { onDelete: 'restrict' }),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    isOptional: boolean('is_optional').notNull().default(false),
    applicability: itemApplicabilityEnum('applicability').notNull().default('mandatory_all'),
    notes: varchar('notes', { length: 200 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_fee_structure_items_votehead').on(table.feeStructureId, table.voteheadId),
  ]
);

export const schoolInvoiceSequences = pgTable(
  'school_invoice_sequences',
  {
    schoolId: uuid('school_id').notNull(),
    academicTermId: uuid('academic_term_id').notNull(),
    lastSeq: integer('last_seq').notNull().default(0),
  },
  (table) => [
    uniqueIndex('pk_school_invoice_sequences').on(table.schoolId, table.academicTermId),
  ]
);

export const studentInvoices = pgTable(
  'student_invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    academicTermId: uuid('academic_term_id').notNull(),
    studentId: uuid('student_id').notNull(),
    feeStructureId: uuid('fee_structure_id').references(() => feeStructures.id, {
      onDelete: 'set null',
    }),
    invoiceNumber: varchar('invoice_number', { length: 50 }).notNull(),
    subtotalAmount: numeric('subtotal_amount', { precision: 12, scale: 2 }).notNull(),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0'),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull(),
    amountPaid: numeric('amount_paid', { precision: 12, scale: 2 }).notNull().default('0'),
    status: financeInvoiceStatusEnum('status').notNull().default('issued'),
    dueDate: timestamp('due_date', { withTimezone: true }).notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_student_invoices_number').on(table.schoolId, table.invoiceNumber),
    uniqueIndex('uq_student_invoices_no_double_bill')
      .on(table.schoolId, table.academicTermId, table.studentId, table.feeStructureId)
      .where(sql`${table.status} != 'voided' AND ${table.feeStructureId} IS NOT NULL`),
    index('idx_student_invoices_lookup').on(
      table.schoolId,
      table.campusId,
      table.academicTermId,
      table.status
    ),
  ]
);

export const studentInvoiceItems = pgTable(
  'student_invoice_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id').notNull(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => studentInvoices.id, { onDelete: 'cascade' }),
    voteheadId: uuid('votehead_id').references(() => feeVoteheads.id, { onDelete: 'set null' }),
    description: varchar('description', { length: 200 }).notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    amountPaid: numeric('amount_paid', { precision: 12, scale: 2 }).notNull().default('0'),
    isCarryForward: boolean('is_carry_forward').notNull().default(false),
  },
  (table) => [index('idx_student_invoice_items_inv').on(table.schoolId, table.invoiceId)]
);

export const schoolPaymentChannels = pgTable(
  'school_payment_channels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id'),
    channelType: financeChannelTypeEnum('channel_type').notNull(),
    displayName: varchar('display_name', { length: 120 }).notNull(),
    accountNumber: varchar('account_number', { length: 60 }).notNull(),
    bankCode: varchar('bank_code', { length: 16 }),
    branchCode: varchar('branch_code', { length: 16 }),
    encryptedCredentials: text('encrypted_credentials'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_school_channel_account').on(
      table.schoolId,
      table.channelType,
      table.accountNumber
    ),
  ]
);

export const feePayments = pgTable(
  'fee_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id'),
    studentId: uuid('student_id'),
    channelId: uuid('channel_id')
      .notNull()
      .references(() => schoolPaymentChannels.id, { onDelete: 'restrict' }),
    paymentMethod: financePaymentMethodEnum('payment_method').notNull(),
    providerTxRef: varchar('provider_tx_ref', { length: 100 }),
    checkoutRequestId: varchar('checkout_request_id', { length: 100 }),
    accountRefEntered: varchar('account_ref_entered', { length: 100 }),
    receiptNumber: varchar('receipt_number', { length: 50 }),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    payerName: varchar('payer_name', { length: 150 }),
    payerPhone: varchar('payer_phone', { length: 20 }),
    status: financePaymentStatusEnum('status').notNull().default('reconciled'),
    paidAt: timestamp('paid_at', { withTimezone: true }).notNull().defaultNow(),
    recordedBy: uuid('recorded_by'),
    reversalReason: text('reversal_reason'),
    reversedAt: timestamp('reversed_at', { withTimezone: true }),
    reversedBy: uuid('reversed_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_payment_provider_tx_ref')
      .on(table.schoolId, table.channelId, table.providerTxRef)
      .where(sql`${table.providerTxRef} IS NOT NULL`),
    index('idx_payments_checkout_request').on(table.checkoutRequestId),
    index('idx_payments_student_paid').on(table.schoolId, table.studentId, table.paidAt),
    index('idx_payments_unallocated')
      .on(table.schoolId, table.campusId, table.status)
      .where(sql`${table.status} = 'unallocated'`),
  ]
);

export const paymentAllocations = pgTable(
  'payment_allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    schoolId: uuid('school_id').notNull(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => feePayments.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => studentInvoices.id, { onDelete: 'restrict' }),
    invoiceItemId: uuid('invoice_item_id')
      .notNull()
      .references(() => studentInvoiceItems.id, { onDelete: 'restrict' }),
    amountAllocated: numeric('amount_allocated', { precision: 12, scale: 2 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_payment_allocations_payment').on(table.schoolId, table.paymentId),
    index('idx_payment_allocations_invoice').on(table.schoolId, table.invoiceId),
  ]
);

export const mpesaStandingOrders = pgTable('mpesa_standing_orders', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull(),
  schoolId: uuid('school_id').notNull(),
  studentId: uuid('student_id').notNull(),
  parentUserId: uuid('parent_user_id').notNull(),
  channelId: uuid('channel_id')
    .notNull()
    .references(() => schoolPaymentChannels.id, { onDelete: 'restrict' }),
  standingOrderName: varchar('standing_order_name', { length: 100 }).notNull(),
  phone: varchar('phone', { length: 20 }).notNull(),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  frequency: varchar('frequency', { length: 20 }).notNull(),
  startDate: varchar('start_date', { length: 10 }).notNull(),
  endDate: varchar('end_date', { length: 10 }).notNull(),
  accountReference: varchar('account_reference', { length: 60 }).notNull(),
  providerStandingOrderId: varchar('provider_standing_order_id', { length: 100 }),
  status: financeStandingOrderStatusEnum('status').notNull().default('pending'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const paymentWebhookLogs = pgTable('payment_webhook_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  schoolId: uuid('school_id'),
  provider: varchar('provider', { length: 40 }).notNull(),
  providerTxRef: varchar('provider_tx_ref', { length: 100 }),
  rawPayload: jsonb('raw_payload').notNull(),
  processingStatus: varchar('processing_status', { length: 30 }).notNull().default('received'),
  errorMessage: text('error_message'),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
});

export const feeAdjustments = pgTable(
  'fee_adjustments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    academicTermId: uuid('academic_term_id').notNull(),
    studentId: uuid('student_id').notNull(),
    invoiceId: uuid('invoice_id').references(() => studentInvoices.id, { onDelete: 'restrict' }),
    type: financeAdjustmentTypeEnum('type').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    referenceNo: varchar('reference_no', { length: 100 }),
    reason: text('reason').notNull(),
    status: financeApprovalStatusEnum('status').notNull().default('pending_approval'),
    requestedBy: uuid('requested_by').notNull(),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_adjustments_school_status').on(
      table.schoolId,
      table.campusId,
      table.status,
      table.createdAt
    ),
    index('idx_adjustments_student_term').on(
      table.schoolId,
      table.studentId,
      table.academicTermId
    ),
  ]
);

export const financeAuditLogs = pgTable(
  'finance_audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id'),
    actorUserId: uuid('actor_user_id').notNull(),
    actorRole: varchar('actor_role', { length: 30 }).notNull(),
    action: varchar('action', { length: 60 }).notNull(),
    entityType: varchar('entity_type', { length: 40 }).notNull(),
    entityId: uuid('entity_id').notNull(),
    metadataJson: jsonb('metadata_json').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_finance_audit_school_time').on(table.schoolId, table.campusId, table.createdAt),
  ]
);

// =========================================================================
// Parent Module (Phases 1 - 4)
// =========================================================================

export const parentProfiles = pgTable(
  'parent_profiles',
  {
    userId: uuid('user_id').primaryKey(),
    schoolId: uuid('school_id').notNull(),
    organizationId: uuid('organization_id').notNull(),
    nationalIdEncrypted: text('national_id_encrypted'),
    preferredLanguage: varchar('preferred_language', { length: 5 }).notNull().default('en'),
    notificationPreferences: jsonb('notification_preferences')
      .notNull()
      .default({ sms: true, push: true, email: false, quietHours: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_parent_profiles_school').on(table.schoolId, table.userId)]
);

export const parentStudentLinks = pgTable(
  'parent_student_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    parentUserId: uuid('parent_user_id').notNull(),
    studentId: uuid('student_id').notNull(),
    relationship: varchar('relationship', { length: 30 }).notNull(),
    isPrimaryContact: boolean('is_primary_contact').notNull().default(false),
    canViewAcademics: boolean('can_view_academics').notNull().default(true),
    canViewFinance: boolean('can_view_finance').notNull().default(true),
    isAuthorizedPickup: boolean('is_authorized_pickup').notNull().default(true),
    status: varchar('status', { length: 30 }).notNull().default('active'),
    linkedBy: uuid('linked_by'),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_parent_student_link').on(table.schoolId, table.parentUserId, table.studentId),
    index('idx_parent_links_parent').on(table.schoolId, table.parentUserId, table.status),
    index('idx_parent_links_student').on(table.schoolId, table.studentId, table.status),
  ]
);

export const studentAttendance = pgTable(
  'student_attendance',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    studentId: uuid('student_id').notNull(),
    classSectionId: uuid('class_section_id'),
    attendanceDate: varchar('attendance_date', { length: 10 }).notNull(),
    status: varchar('status', { length: 20 }).notNull(),
    remarks: text('remarks'),
    recordedBy: uuid('recorded_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_student_attendance_day').on(
      table.schoolId,
      table.studentId,
      table.attendanceDate
    ),
    index('idx_student_attendance_month').on(
      table.schoolId,
      table.studentId,
      table.attendanceDate
    ),
  ]
);

export const reportCards = pgTable(
  'report_cards',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    studentId: uuid('student_id').notNull(),
    academicYearId: uuid('academic_year_id').notNull(),
    academicTermId: uuid('academic_term_id').notNull(),
    termLabel: varchar('term_label', { length: 80 }).notNull(),
    curriculumCode: varchar('curriculum_code', { length: 30 }).notNull().default('CBC'),
    overallGrade: varchar('overall_grade', { length: 20 }).notNull(),
    overallScore: numeric('overall_score', { precision: 5, scale: 2 }),
    cbcCompetencySummary: text('cbc_competency_summary'),
    classTeacherComment: text('class_teacher_comment'),
    principalComment: text('principal_comment'),
    subjectResults: jsonb('subject_results').notNull().default([]),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_report_card_student_term').on(
      table.schoolId,
      table.studentId,
      table.academicTermId
    ),
    index('idx_report_cards_student').on(table.schoolId, table.studentId, table.publishedAt),
  ]
);

export const parentLeaveRequests = pgTable(
  'parent_leave_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    studentId: uuid('student_id').notNull(),
    parentUserId: uuid('parent_user_id').notNull(),
    leaveType: varchar('leave_type', { length: 30 }).notNull(),
    startDate: varchar('start_date', { length: 10 }).notNull(),
    endDate: varchar('end_date', { length: 10 }).notNull(),
    reason: text('reason').notNull(),
    attachmentUrl: text('attachment_url'),
    status: varchar('status', { length: 20 }).notNull().default('pending'),
    reviewedBy: uuid('reviewed_by'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNotes: text('review_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_parent_leave_requests_student').on(table.schoolId, table.studentId, table.status),
    index('idx_parent_leave_requests_campus').on(
      table.schoolId,
      table.campusId,
      table.status,
      table.startDate
    ),
  ]
);

export const authorizedPickups = pgTable(
  'authorized_pickups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    studentId: uuid('student_id').notNull(),
    registeredByParentId: uuid('registered_by_parent_id').notNull(),
    fullName: varchar('full_name', { length: 120 }).notNull(),
    relationship: varchar('relationship', { length: 40 }).notNull(),
    phone: varchar('phone', { length: 20 }).notNull(),
    nationalIdEncrypted: text('national_id_encrypted'),
    nationalIdLast4: varchar('national_id_last4', { length: 8 }),
    photoUrl: text('photo_url'),
    validUntil: timestamp('valid_until', { withTimezone: true }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_authorized_pickups_student').on(table.schoolId, table.studentId, table.isActive),
  ]
);

export const announcements = pgTable(
  'announcements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id'),
    targetGradeId: uuid('target_grade_id'),
    title: varchar('title', { length: 200 }).notNull(),
    body: text('body').notNull(),
    category: varchar('category', { length: 30 }).notNull(),
    requiresAcknowledgment: boolean('requires_acknowledgment').notNull().default(false),
    consentDeadline: timestamp('consent_deadline', { withTimezone: true }),
    publishedBy: uuid('published_by').notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_announcements_targeting').on(
      table.schoolId,
      table.campusId,
      table.targetGradeId,
      table.publishedAt
    ),
  ]
);

export const announcementAcknowledgments = pgTable(
  'announcement_acknowledgments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    announcementId: uuid('announcement_id').notNull(),
    parentUserId: uuid('parent_user_id').notNull(),
    studentId: uuid('student_id').notNull(),
    consentGranted: boolean('consent_granted'),
    signedByName: varchar('signed_by_name', { length: 120 }).notNull(),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_announcement_ack').on(
      table.schoolId,
      table.announcementId,
      table.parentUserId,
      table.studentId
    ),
    index('idx_announcement_acks_ann').on(table.schoolId, table.announcementId),
  ]
);

export const parentNotificationLogs = pgTable(
  'parent_notification_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    recipientUserId: uuid('recipient_user_id').notNull(),
    notificationType: varchar('notification_type', { length: 40 }).notNull(),
    channel: varchar('channel', { length: 20 }).notNull(),
    language: varchar('language', { length: 5 }).notNull().default('en'),
    subject: varchar('subject', { length: 200 }).notNull(),
    body: text('body').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('sent'),
    metadataJson: jsonb('metadata_json').notNull().default({}),
    dedupeKey: varchar('dedupe_key', { length: 160 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_parent_notifications_recipient').on(
      table.schoolId,
      table.recipientUserId,
      table.createdAt
    ),
  ]
);

// =========================================================================
// Attendance Module (Phases 1-4)
// =========================================================================

export const attendanceModeEnum = pgEnum('attendance_mode_enum', [
  'daily_once',
  'morning_afternoon',
  'lesson_based',
]);

export const attendanceSessionTypeEnum = pgEnum('attendance_session_type_enum', [
  'morning',
  'afternoon',
  'lesson',
  'evening_prep',
  'dormitory',
]);

export const attendanceSessionStatusEnum = pgEnum('attendance_session_status_enum', [
  'draft',
  'submitted',
  'locked',
]);

export const studentAttendanceStatusEnum = pgEnum('student_attendance_status_enum', [
  'present',
  'absent',
  'late',
  'excused',
  'sick_bay',
  'sent_home',
]);

export const attendanceSettings = pgTable('attendance_settings', {
  schoolId: uuid('school_id').primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  attendanceMode: attendanceModeEnum('attendance_mode')
    .notNull()
    .default('morning_afternoon'),
  morningCutoffTime: varchar('morning_cutoff_time', { length: 5 })
    .notNull()
    .default('08:30'),
  autoNotifyParentOnAbsent: boolean('auto_notify_parent_on_absent')
    .notNull()
    .default(true),
  autoNotifyParentOnLate: boolean('auto_notify_parent_on_late')
    .notNull()
    .default(true),
  lockEditsAfterHours: integer('lock_edits_after_hours').notNull().default(24),
  chronicAbsenceThresholdPct: integer('chronic_absence_threshold_pct')
    .notNull()
    .default(80),
  updatedBy: uuid('updated_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const schoolCalendarExceptions = pgTable(
  'school_calendar_exceptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id'),
    exceptionDate: varchar('exception_date', { length: 10 }).notNull(),
    title: varchar('title', { length: 150 }).notNull(),
    isInstructionalDay: boolean('is_instructional_day').notNull().default(false),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_school_calendar_exception').on(
      table.schoolId,
      sql`COALESCE(${table.campusId}, '00000000-0000-0000-0000-000000000000'::uuid)`,
      table.exceptionDate
    ),
    index('idx_school_calendar_exceptions_school_date').on(
      table.schoolId,
      table.exceptionDate
    ),
  ]
);

export const attendanceSessions = pgTable(
  'attendance_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    academicTermId: uuid('academic_term_id').notNull(),
    classSectionId: uuid('class_section_id').notNull(),
    subjectId: uuid('subject_id'),
    sessionDate: varchar('session_date', { length: 10 }).notNull(),
    sessionType: attendanceSessionTypeEnum('session_type').notNull(),
    periodNumber: integer('period_number').notNull().default(0),
    takenByTeacherId: uuid('taken_by_teacher_id'),
    status: attendanceSessionStatusEnum('status').notNull().default('draft'),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_attendance_session_slot').on(
      table.schoolId,
      table.classSectionId,
      table.sessionDate,
      table.sessionType,
      table.periodNumber
    ),
    index('idx_attendance_sessions_campus_date').on(
      table.schoolId,
      table.campusId,
      table.sessionDate,
      table.sessionType
    ),
  ]
);

export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => attendanceSessions.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id').notNull(),
    status: studentAttendanceStatusEnum('status').notNull().default('present'),
    arrivalTime: varchar('arrival_time', { length: 5 }),
    leaveRequestId: uuid('leave_request_id'),
    remarks: varchar('remarks', { length: 250 }),
    markedByUserId: uuid('marked_by_user_id'),
    parentNotifiedAt: timestamp('parent_notified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_attendance_record_session_student').on(
      table.schoolId,
      table.sessionId,
      table.studentId
    ),
    index('idx_attendance_records_student').on(table.schoolId, table.studentId),
  ]
);

export const attendanceAuditLogs = pgTable(
  'attendance_audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    sessionId: uuid('session_id').notNull(),
    studentId: uuid('student_id'),
    actorUserId: uuid('actor_user_id').notNull(),
    actorRole: varchar('actor_role', { length: 30 }).notNull(),
    action: varchar('action', { length: 50 }).notNull(),
    changesJson: jsonb('changes_json').notNull().default({}),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_attendance_audit_session').on(table.schoolId, table.sessionId, table.createdAt),
    index('idx_attendance_audit_student').on(table.schoolId, table.studentId, table.createdAt),
  ]
);

// =========================================================================
// HR Leave Management, Contracts & Offboarding (0012_hr_leave.sql)
// =========================================================================

export const hrLeavePolicies = pgTable(
  'hr_leave_policies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    leaveType: varchar('leave_type', { length: 30 }).notNull(),
    name: varchar('name', { length: 160 }).notNull(),
    annualEntitlementDays: numeric('annual_entitlement_days', { precision: 6, scale: 2 })
      .notNull()
      .default('21.00'),
    accrualMethod: varchar('accrual_method', { length: 30 })
      .notNull()
      .default('MONTHLY_ACCRUAL'),
    maxCarryOverDays: numeric('max_carry_over_days', { precision: 6, scale: 2 })
      .notNull()
      .default('10.00'),
    isPaid: boolean('is_paid').notNull().default(true),
    sickFullPayDays: integer('sick_full_pay_days').notNull().default(0),
    sickHalfPayDays: integer('sick_half_pay_days').notNull().default(0),
    requiresMedicalNoteAfterDays: integer('requires_medical_note_after_days').notNull().default(0),
    excludeWeekendsAndPublicHolidays: boolean('exclude_weekends_and_public_holidays')
      .notNull()
      .default(true),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_hr_leave_policy_school_type').on(table.schoolId, table.leaveType),
  ]
);

export const hrPublicHolidays = pgTable(
  'hr_public_holidays',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    holidayDate: varchar('holiday_date', { length: 10 }).notNull(),
    name: varchar('name', { length: 160 }).notNull(),
    isNationalKenya: boolean('is_national_kenya').notNull().default(false),
    isRecurring: boolean('is_recurring').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_hr_public_holiday_school_date').on(table.schoolId, table.holidayDate),
    index('idx_hr_public_holidays_school_date').on(table.schoolId, table.holidayDate),
  ]
);

export const staffLeaveBalances = pgTable(
  'staff_leave_balances',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    staffId: uuid('staff_id').notNull(),
    leaveYear: integer('leave_year').notNull(),
    leaveType: varchar('leave_type', { length: 30 }).notNull(),
    openingCarryOverDays: numeric('opening_carry_over_days', { precision: 6, scale: 2 })
      .notNull()
      .default('0'),
    accruedDays: numeric('accrued_days', { precision: 6, scale: 2 }).notNull().default('0'),
    takenPaidDays: numeric('taken_paid_days', { precision: 6, scale: 2 }).notNull().default('0'),
    takenHalfPayDays: numeric('taken_half_pay_days', { precision: 6, scale: 2 })
      .notNull()
      .default('0'),
    takenUnpaidDays: numeric('taken_unpaid_days', { precision: 6, scale: 2 })
      .notNull()
      .default('0'),
    pendingApprovalDays: numeric('pending_approval_days', { precision: 6, scale: 2 })
      .notNull()
      .default('0'),
    availableDays: numeric('available_days', { precision: 6, scale: 2 }).notNull().default('0'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_staff_leave_balance_year_type').on(
      table.schoolId,
      table.staffId,
      table.leaveYear,
      table.leaveType
    ),
    index('idx_staff_leave_balances_school_staff').on(
      table.schoolId,
      table.staffId,
      table.leaveYear
    ),
  ]
);

export const staffLeaveTransactions = pgTable(
  'staff_leave_transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    staffId: uuid('staff_id').notNull(),
    leaveYear: integer('leave_year').notNull(),
    leaveType: varchar('leave_type', { length: 30 }).notNull(),
    transactionType: varchar('transaction_type', { length: 30 }).notNull(),
    daysDelta: numeric('days_delta', { precision: 6, scale: 2 }).notNull(),
    referenceId: uuid('reference_id'),
    periodMonth: integer('period_month'),
    notes: text('notes'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_staff_leave_tx_school_staff_year').on(
      table.schoolId,
      table.staffId,
      table.leaveYear,
      table.createdAt
    ),
  ]
);

export const staffLeaveRequests = pgTable(
  'staff_leave_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    staffId: uuid('staff_id').notNull(),
    userId: uuid('user_id').notNull(),
    category: varchar('category', { length: 30 }).notNull(),
    startDate: varchar('start_date', { length: 10 }).notNull(),
    endDate: varchar('end_date', { length: 10 }).notNull(),
    daysCount: numeric('days_count', { precision: 6, scale: 2 }).notNull(),
    isHalfDay: boolean('is_half_day').notNull().default(false),
    workingDaysBasis: varchar('working_days_basis', { length: 20 })
      .notNull()
      .default('MON_FRI'),
    chargeableLeaveDays: numeric('chargeable_leave_days', { precision: 6, scale: 2 })
      .notNull()
      .default('0'),
    calendarDaysCount: integer('calendar_days_count').notNull().default(0),
    weekendDaysExcluded: integer('weekend_days_excluded').notNull().default(0),
    publicHolidaysExcluded: integer('public_holidays_excluded').notNull().default(0),
    matchedHolidays: jsonb('matched_holidays').notNull().default([]),
    paidDaysPortion: numeric('paid_days_portion', { precision: 6, scale: 2 })
      .notNull()
      .default('0'),
    halfPayDaysPortion: numeric('half_pay_days_portion', { precision: 6, scale: 2 })
      .notNull()
      .default('0'),
    unpaidDaysPortion: numeric('unpaid_days_portion', { precision: 6, scale: 2 })
      .notNull()
      .default('0'),
    effectiveUnpaidLeaveDays: numeric('effective_unpaid_leave_days', {
      precision: 6,
      scale: 2,
    })
      .notNull()
      .default('0'),
    payrollDeductedInRunId: uuid('payroll_deducted_in_run_id'),
    reason: text('reason').notNull(),
    attachmentJson: jsonb('attachment_json'),
    status: varchar('status', { length: 20 }).notNull().default('PENDING'),
    reviewedBy: uuid('reviewed_by'),
    reviewedByName: varchar('reviewed_by_name', { length: 160 }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_staff_leave_requests_school_status').on(
      table.schoolId,
      table.status,
      table.startDate
    ),
    index('idx_staff_leave_requests_staff').on(
      table.schoolId,
      table.staffId,
      table.startDate,
      table.endDate
    ),
  ]
);

export const staffContracts = pgTable(
  'staff_contracts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    staffId: uuid('staff_id').notNull(),
    contractNumber: varchar('contract_number', { length: 60 }).notNull(),
    contractType: varchar('contract_type', { length: 30 }).notNull(),
    workingDaysBasis: varchar('working_days_basis', { length: 20 })
      .notNull()
      .default('MON_FRI'),
    leaveScheme: varchar('leave_scheme', { length: 30 })
      .notNull()
      .default('ACCRUAL_21_DAYS'),
    jobTitle: varchar('job_title', { length: 160 }).notNull(),
    department: varchar('department', { length: 120 }),
    reportingToStaffId: uuid('reporting_to_staff_id'),
    basicSalaryCents: bigint('basic_salary_cents', { mode: 'number' }),
    startDate: varchar('start_date', { length: 10 }).notNull(),
    endDate: varchar('end_date', { length: 10 }),
    probationEndDate: varchar('probation_end_date', { length: 10 }),
    noticePeriodDays: integer('notice_period_days').notNull().default(30),
    status: varchar('status', { length: 20 }).notNull().default('ACTIVE'),
    notes: text('notes'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_staff_contract_number').on(table.schoolId, table.contractNumber),
    index('idx_staff_contracts_school_staff').on(table.schoolId, table.staffId, table.status),
  ]
);

export const staffExitCases = pgTable(
  'staff_exit_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    schoolId: uuid('school_id').notNull(),
    campusId: uuid('campus_id').notNull(),
    staffId: uuid('staff_id').notNull(),
    exitType: varchar('exit_type', { length: 30 }).notNull(),
    exitDate: varchar('exit_date', { length: 10 }).notNull(),
    noticePeriodDays: integer('notice_period_days').notNull().default(30),
    noticeWaived: boolean('notice_waived').notNull().default(false),
    reason: text('reason'),
    clearanceItems: jsonb('clearance_items').notNull().default([]),
    unusedAnnualLeaveDays: numeric('unused_annual_leave_days', {
      precision: 6,
      scale: 2,
    })
      .notNull()
      .default('0'),
    basicSalaryCents: bigint('basic_salary_cents', { mode: 'number' }),
    estimatedLeaveEncashmentCents: bigint('estimated_leave_encashment_cents', {
      mode: 'number',
    })
      .notNull()
      .default(0),
    status: varchar('status', { length: 30 }).notNull().default('INITIATED'),
    settledPayrollRunId: uuid('settled_payroll_run_id'),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_staff_exit_cases_school_staff').on(table.schoolId, table.staffId, table.status),
  ]
);

