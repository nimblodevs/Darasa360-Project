-- Darasa360° Parent Module Schema Migration (Phases 1 - 4)
-- Guardian profiles, sibling-aware parent-student links, attendance, report cards,
-- leave requests, authorized gate pickups, circulars/consent acknowledgments, and notification logs.

CREATE TABLE IF NOT EXISTS parent_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  national_id_encrypted text NULL,
  preferred_language varchar(5) NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'sw')),
  notification_preferences jsonb NOT NULL DEFAULT '{"sms":true,"push":true,"email":false,"quietHours":true}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_parent_profiles_school
  ON parent_profiles (school_id, user_id);

CREATE TABLE IF NOT EXISTS parent_student_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  parent_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  relationship varchar(30) NOT NULL CHECK (relationship IN ('mother', 'father', 'guardian', 'sponsor')),
  is_primary_contact boolean NOT NULL DEFAULT false,
  can_view_academics boolean NOT NULL DEFAULT true,
  can_view_finance boolean NOT NULL DEFAULT true,
  is_authorized_pickup boolean NOT NULL DEFAULT true,
  status varchar(30) NOT NULL DEFAULT 'active' CHECK (status IN ('pending_verification', 'active', 'revoked')),
  linked_by uuid NULL REFERENCES users(id),
  verified_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_parent_student_link UNIQUE (school_id, parent_user_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_parent_links_parent
  ON parent_student_links (school_id, parent_user_id, status);

CREATE INDEX IF NOT EXISTS idx_parent_links_student
  ON parent_student_links (school_id, student_id, status);

CREATE TABLE IF NOT EXISTS student_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  campus_id uuid NOT NULL REFERENCES campuses(id),
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  class_section_id uuid NULL,
  attendance_date date NOT NULL,
  status varchar(20) NOT NULL CHECK (status IN ('present', 'absent', 'late', 'excused')),
  remarks text NULL,
  recorded_by uuid NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_student_attendance_day UNIQUE (school_id, student_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_student_attendance_month
  ON student_attendance (school_id, student_id, attendance_date);

CREATE TABLE IF NOT EXISTS report_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  campus_id uuid NOT NULL REFERENCES campuses(id),
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  academic_year_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  term_label varchar(80) NOT NULL,
  curriculum_code varchar(30) NOT NULL DEFAULT 'CBC',
  overall_grade varchar(20) NOT NULL,
  overall_score numeric(5, 2) NULL,
  cbc_competency_summary text NULL,
  class_teacher_comment text NULL,
  principal_comment text NULL,
  subject_results jsonb NOT NULL DEFAULT '[]'::jsonb,
  published_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_report_card_student_term UNIQUE (school_id, student_id, academic_term_id)
);

CREATE INDEX IF NOT EXISTS idx_report_cards_student
  ON report_cards (school_id, student_id, published_at DESC);

CREATE TABLE IF NOT EXISTS parent_leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  campus_id uuid NOT NULL REFERENCES campuses(id),
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  parent_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  leave_type varchar(30) NOT NULL CHECK (leave_type IN ('sick_leave', 'family_event', 'early_pickup', 'other')),
  start_date date NOT NULL,
  end_date date NOT NULL,
  reason text NOT NULL,
  attachment_url text NULL,
  status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'acknowledged', 'approved', 'rejected')),
  reviewed_by uuid NULL REFERENCES users(id),
  reviewed_at timestamptz NULL,
  review_notes text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_parent_leave_requests_student
  ON parent_leave_requests (school_id, student_id, status);

CREATE INDEX IF NOT EXISTS idx_parent_leave_requests_campus
  ON parent_leave_requests (school_id, campus_id, status, start_date);

CREATE TABLE IF NOT EXISTS authorized_pickups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  registered_by_parent_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name varchar(120) NOT NULL,
  relationship varchar(40) NOT NULL,
  phone varchar(20) NOT NULL,
  national_id_encrypted text NULL,
  national_id_last4 varchar(8) NULL,
  photo_url text NULL,
  valid_until timestamptz NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_authorized_pickups_student
  ON authorized_pickups (school_id, student_id, is_active);

CREATE TABLE IF NOT EXISTS announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  campus_id uuid NULL REFERENCES campuses(id),
  target_grade_id uuid NULL REFERENCES grade_levels(id),
  title varchar(200) NOT NULL,
  body text NOT NULL,
  category varchar(30) NOT NULL CHECK (category IN ('general', 'urgent', 'trip_consent', 'fee_notice', 'academic')),
  requires_acknowledgment boolean NOT NULL DEFAULT false,
  consent_deadline timestamptz NULL,
  published_by uuid NOT NULL REFERENCES users(id),
  published_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_announcements_targeting
  ON announcements (school_id, campus_id, target_grade_id, published_at DESC);

CREATE TABLE IF NOT EXISTS announcement_acknowledgments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  announcement_id uuid NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  parent_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  consent_granted boolean NULL,
  signed_by_name varchar(120) NOT NULL,
  acknowledged_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_announcement_ack UNIQUE (school_id, announcement_id, parent_user_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_announcement_acks_ann
  ON announcement_acknowledgments (school_id, announcement_id);

CREATE TABLE IF NOT EXISTS parent_notification_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notification_type varchar(40) NOT NULL,
  channel varchar(20) NOT NULL CHECK (channel IN ('sms', 'push', 'email', 'in_app')),
  language varchar(5) NOT NULL DEFAULT 'en',
  subject varchar(200) NOT NULL,
  body text NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'deferred_quiet_hours', 'skipped')),
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key varchar(160) NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_parent_notifications_recipient
  ON parent_notification_logs (school_id, recipient_user_id, created_at DESC);
