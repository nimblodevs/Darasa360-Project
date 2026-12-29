-- Darasa360° Assignment Module — Phases 2, 3 & 4 Migration
-- Migration: 0007_assignments_phases_2_4.sql
-- Prerequisite: 0006_assignments.sql

BEGIN;

-- Phase 4 additions to assignments
ALTER TABLE assignments
  ADD COLUMN IF NOT EXISTS is_cbc_portfolio boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS covered_by_teacher_id uuid REFERENCES users(id);

-- Phase 2: assignment_attachments
CREATE TABLE IF NOT EXISTS assignment_attachments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  school_id       uuid NOT NULL,
  assignment_id   uuid NOT NULL,
  file_key        text NOT NULL,
  file_name       varchar(255) NOT NULL,
  mime_type       varchar(100) NOT NULL,
  size_bytes      integer NOT NULL CHECK (size_bytes > 0),
  uploaded_by     uuid NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_assignment_attachments_assignment
    FOREIGN KEY (assignment_id, school_id, organization_id)
    REFERENCES assignments(id, school_id, organization_id)
    ON DELETE CASCADE,
  CONSTRAINT chk_assignment_attachments_mime CHECK (
    mime_type IN (
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_assignment_attachments_assignment
  ON assignment_attachments(school_id, assignment_id);

-- Phase 2: submission_attachments
CREATE TABLE IF NOT EXISTS submission_attachments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  school_id       uuid NOT NULL,
  submission_id   uuid NOT NULL REFERENCES assignment_submissions(id) ON DELETE CASCADE,
  file_key        text NOT NULL,
  file_name       varchar(255) NOT NULL,
  mime_type       varchar(100) NOT NULL,
  size_bytes      integer NOT NULL CHECK (size_bytes > 0),
  uploaded_by     uuid NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT chk_submission_attachments_mime CHECK (
    mime_type IN (
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_submission_attachments_submission
  ON submission_attachments(school_id, submission_id);

-- Phase 3: Partial index for hourly reminder & daily overdue cron queries
CREATE INDEX IF NOT EXISTS idx_submissions_pending_due
  ON assignment_submissions(school_id, assignment_id)
  WHERE status = 'pending';

-- Phase 3: assignment_settings (one row per school_id)
CREATE TABLE IF NOT EXISTS assignment_settings (
  school_id                       uuid PRIMARY KEY,
  organization_id                 uuid NOT NULL,
  max_daily_assignments_per_class integer NOT NULL DEFAULT 3 CHECK (max_daily_assignments_per_class >= 1 AND max_daily_assignments_per_class <= 20),
  max_upload_size_mb              integer NOT NULL DEFAULT 10 CHECK (max_upload_size_mb >= 1 AND max_upload_size_mb <= 50),
  default_allow_late              boolean NOT NULL DEFAULT true,
  reminder_hours_before_due       integer NOT NULL DEFAULT 24 CHECK (reminder_hours_before_due >= 1 AND reminder_hours_before_due <= 168),
  notify_parents_on_publish       boolean NOT NULL DEFAULT true,
  notify_parents_on_overdue       boolean NOT NULL DEFAULT true,
  quiet_hours_start               varchar(5) DEFAULT '20:00',
  quiet_hours_end                 varchar(5) DEFAULT '06:30',
  updated_by                      uuid REFERENCES users(id),
  updated_at                      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_assignment_settings_school
    FOREIGN KEY (school_id, organization_id)
    REFERENCES schools(id, organization_id)
    ON DELETE CASCADE
);

-- Phase 3: assignment_notification_logs (idempotency & audit)
CREATE TABLE IF NOT EXISTS assignment_notification_logs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL,
  school_id         uuid NOT NULL,
  assignment_id     uuid NOT NULL,
  recipient_user_id uuid NOT NULL REFERENCES users(id),
  notification_type varchar(50) NOT NULL CHECK (
    notification_type IN ('published', 'due_reminder', 'overdue', 'reviewed', 'returned')
  ),
  channel           varchar(20) NOT NULL CHECK (
    channel IN ('in_app', 'push', 'sms', 'email')
  ),
  sent_at           timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_assignment_notif_assignment
    FOREIGN KEY (assignment_id, school_id, organization_id)
    REFERENCES assignments(id, school_id, organization_id)
    ON DELETE CASCADE,
  CONSTRAINT uq_notification_idempotency
    UNIQUE (school_id, assignment_id, recipient_user_id, notification_type, channel)
);

-- Phase 4: assignment_audit_logs (append-only)
CREATE TABLE IF NOT EXISTS assignment_audit_logs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  school_id       uuid NOT NULL,
  campus_id       uuid,
  assignment_id   uuid NOT NULL,
  submission_id   uuid REFERENCES assignment_submissions(id) ON DELETE SET NULL,
  actor_user_id   uuid NOT NULL REFERENCES users(id),
  actor_role      varchar(30) NOT NULL CHECK (actor_role IN ('school_admin', 'campus_admin', 'teacher')),
  action          varchar(50) NOT NULL CHECK (
    action IN ('published', 'updated_after_publish', 'closed', 'reassigned', 'review_updated', 'late_waived')
  ),
  changes_json    jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason          text,
  created_at      timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_assignment_audit_assignment
    FOREIGN KEY (assignment_id, school_id, organization_id)
    REFERENCES assignments(id, school_id, organization_id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_assignment
  ON assignment_audit_logs(school_id, assignment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_school_time
  ON assignment_audit_logs(school_id, campus_id, created_at DESC);

-- RLS Policies matching Darasa360° org isolation
ALTER TABLE assignment_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_notification_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'assignment_attachments' AND policyname = 'rls_assignment_attachments_org') THEN
    CREATE POLICY rls_assignment_attachments_org ON assignment_attachments
      USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'submission_attachments' AND policyname = 'rls_submission_attachments_org') THEN
    CREATE POLICY rls_submission_attachments_org ON submission_attachments
      USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'assignment_settings' AND policyname = 'rls_assignment_settings_org') THEN
    CREATE POLICY rls_assignment_settings_org ON assignment_settings
      USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'assignment_notification_logs' AND policyname = 'rls_assignment_notification_logs_org') THEN
    CREATE POLICY rls_assignment_notification_logs_org ON assignment_notification_logs
      USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'assignment_audit_logs' AND policyname = 'rls_assignment_audit_logs_org') THEN
    CREATE POLICY rls_assignment_audit_logs_org ON assignment_audit_logs
      USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
  END IF;
END $$;

COMMIT;
