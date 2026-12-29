-- Darasa360° Assignment Module — Phase 1 Migration
-- Migration: 0006_assignments.sql
-- Prerequisite: 0001_foundation.sql, 0002_students.sql, 0003_academics.sql, 0005_student_lifecycle.sql
-- Scope: Daily homework, classwork, projects, holiday work, and CBC practical/portfolio activities.
-- Out of Scope: Formal CATs, mid-terms, end-term exams, and report-card mean/ranking calculations.

BEGIN;

-- 1. Assignment Module Enums
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'assignment_category_enum') THEN
    CREATE TYPE assignment_category_enum AS ENUM (
      'homework',
      'classwork',
      'project',
      'holiday_work',
      'cbc_activity'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'submission_mode_enum') THEN
    CREATE TYPE submission_mode_enum AS ENUM (
      'digital',
      'physical',
      'no_submission'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'evaluation_mode_enum') THEN
    CREATE TYPE evaluation_mode_enum AS ENUM (
      'none',
      'feedback_only',
      'rubric',
      'scored'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'assignment_status_enum') THEN
    CREATE TYPE assignment_status_enum AS ENUM (
      'draft',
      'published',
      'closed'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'submission_status_enum') THEN
    CREATE TYPE submission_status_enum AS ENUM (
      'pending',
      'submitted',
      'completed',
      'returned',
      'reviewed'
    );
  END IF;
END $$;

-- 2. Assignments Table
-- Tenant-scoped via (school_id, organization_id) with optional campus_id scoping.
-- Cross-field evaluation integrity enforced by CHECK constraints in addition to Zod validation.
CREATE TABLE IF NOT EXISTS assignments (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id        uuid NOT NULL,
  school_id              uuid NOT NULL,
  campus_id              uuid,
  academic_term_id       uuid NOT NULL,
  subject_id             uuid NOT NULL,
  class_section_id       uuid NOT NULL,
  created_by_teacher_id  uuid NOT NULL REFERENCES users(id),
  title                  varchar(200) NOT NULL,
  instructions           text,
  category               assignment_category_enum NOT NULL DEFAULT 'homework',
  submission_mode        submission_mode_enum NOT NULL DEFAULT 'digital',
  evaluation_mode        evaluation_mode_enum NOT NULL DEFAULT 'none',
  max_score              numeric(6, 2),
  rubric_json            jsonb,
  due_at                 timestamptz NOT NULL,
  allow_late             boolean NOT NULL DEFAULT true,
  status                 assignment_status_enum NOT NULL DEFAULT 'draft',
  published_at           timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_assignments_school_scope
    FOREIGN KEY (school_id, organization_id)
    REFERENCES schools(id, organization_id),
  CONSTRAINT fk_assignments_campus_scope
    FOREIGN KEY (campus_id, school_id, organization_id)
    REFERENCES campuses(id, school_id, organization_id),
  CONSTRAINT fk_assignments_term_scope
    FOREIGN KEY (academic_term_id, school_id, organization_id)
    REFERENCES terms(id, school_id, organization_id),
  CONSTRAINT fk_assignments_subject_scope
    FOREIGN KEY (subject_id, school_id, organization_id)
    REFERENCES subjects(id, school_id, organization_id),
  CONSTRAINT fk_assignments_class_scope
    FOREIGN KEY (class_section_id, school_id, organization_id)
    REFERENCES classes(id, school_id, organization_id),

  CONSTRAINT chk_assignments_eval_mode_integrity CHECK (
    (evaluation_mode = 'scored' AND max_score IS NOT NULL AND max_score > 0 AND rubric_json IS NULL)
    OR (evaluation_mode = 'rubric' AND max_score IS NULL AND rubric_json IS NOT NULL AND jsonb_typeof(rubric_json) = 'array' AND jsonb_array_length(rubric_json) > 0)
    OR (evaluation_mode IN ('none', 'feedback_only') AND max_score IS NULL AND rubric_json IS NULL)
  ),
  CONSTRAINT uq_assignments_composite UNIQUE (id, school_id, organization_id)
);

CREATE INDEX IF NOT EXISTS idx_assignments_class_due
  ON assignments(school_id, campus_id, class_section_id, status, due_at);

CREATE INDEX IF NOT EXISTS idx_assignments_teacher
  ON assignments(school_id, created_by_teacher_id, academic_term_id);

-- 3. Assignment Submissions Table
-- Pre-populated with status = 'pending' when an assignment is published.
CREATE TABLE IF NOT EXISTS assignment_submissions (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id        uuid NOT NULL,
  school_id              uuid NOT NULL,
  assignment_id          uuid NOT NULL,
  student_id             uuid NOT NULL,
  status                 submission_status_enum NOT NULL DEFAULT 'pending',
  text_response          text,
  submitted_at           timestamptz,
  is_late                boolean NOT NULL DEFAULT false,
  late_waived            boolean NOT NULL DEFAULT false,
  teacher_feedback       text,
  score                  numeric(6, 2),
  rubric_rating          varchar(50),
  reviewed_by_teacher_id uuid REFERENCES users(id),
  reviewed_at            timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT fk_assignment_submissions_assignment
    FOREIGN KEY (assignment_id, school_id, organization_id)
    REFERENCES assignments(id, school_id, organization_id)
    ON DELETE CASCADE,
  CONSTRAINT fk_assignment_submissions_student_scope
    FOREIGN KEY (student_id, school_id, organization_id)
    REFERENCES students(id, school_id, organization_id),
  CONSTRAINT chk_assignment_submissions_score_non_negative
    CHECK (score IS NULL OR score >= 0),
  CONSTRAINT uq_submission_student
    UNIQUE (school_id, assignment_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_submissions_student_status
  ON assignment_submissions(school_id, student_id, status);

-- 4. Row-Level Security (RLS) matching Darasa360° organization isolation model
ALTER TABLE assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_submissions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'assignments' AND policyname = 'rls_assignments_org_isolation'
  ) THEN
    CREATE POLICY rls_assignments_org_isolation ON assignments
      USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'assignment_submissions' AND policyname = 'rls_assignment_submissions_org_isolation'
  ) THEN
    CREATE POLICY rls_assignment_submissions_org_isolation ON assignment_submissions
      USING (organization_id = NULLIF(current_setting('app.current_organization_id', true), '')::uuid);
  END IF;
END $$;

COMMIT;
