-- Darasa360° Student Lifecycle, Placement & Enrollment Migration
-- Migration: 0005_student_lifecycle.sql
-- Prerequisite: 0001_foundation.sql, 0002_students.sql, 0003_academics.sql
-- Data Preservation: Additive migration preserving all existing student & academic tables.

BEGIN;

-- 1. Extend student_status_enum with PENDING, SUSPENDED, INACTIVE if missing
ALTER TYPE student_status_enum ADD VALUE IF NOT EXISTS 'PENDING';
ALTER TYPE student_status_enum ADD VALUE IF NOT EXISTS 'SUSPENDED';
ALTER TYPE student_status_enum ADD VALUE IF NOT EXISTS 'INACTIVE';

-- Ensure students table tracks optional linked portal user_id
ALTER TABLE students ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id);

-- Ensure terms supports composite FK (id, school_id, organization_id)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'uq_terms_composite'
  ) THEN
    ALTER TABLE terms
      ADD CONSTRAINT uq_terms_composite UNIQUE (id, school_id, organization_id);
  END IF;
END $$;

-- 2. Lifecycle Enums
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'boarding_type_enum') THEN
    CREATE TYPE boarding_type_enum AS ENUM ('DAY', 'BOARDING');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'placement_status_enum') THEN
    CREATE TYPE placement_status_enum AS ENUM ('PROVISIONAL', 'ASSIGNED', 'REASSIGNED', 'COMPLETED', 'CANCELLED');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'term_enrollment_status_enum') THEN
    CREATE TYPE term_enrollment_status_enum AS ENUM ('PENDING_FEES', 'ENROLLED', 'DEFERRED', 'COMPLETED', 'DROPPED');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'course_enrollment_status_enum') THEN
    CREATE TYPE course_enrollment_status_enum AS ENUM ('ENROLLED', 'DROPPED', 'COMPLETED', 'FAILED');
  END IF;
END $$;

-- 3. Student Academic Placements (yearly cohort / stream / campus / boarding assignment)
CREATE TABLE IF NOT EXISTS placements (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL,
  school_id         uuid NOT NULL,
  campus_id         uuid NOT NULL,
  student_id        uuid NOT NULL,
  academic_year_id  uuid NOT NULL,
  grade_level_id    uuid,
  class_id          uuid,
  boarding_type     boarding_type_enum NOT NULL DEFAULT 'DAY',
  status            placement_status_enum NOT NULL DEFAULT 'PROVISIONAL',
  effective_from    timestamptz NOT NULL DEFAULT now(),
  ended_at          timestamptz,
  notes             text,
  created_by        uuid REFERENCES users(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_placements_campus_scope
    FOREIGN KEY (campus_id, school_id, organization_id)
    REFERENCES campuses(id, school_id, organization_id),
  CONSTRAINT fk_placements_student_scope
    FOREIGN KEY (student_id, school_id, organization_id)
    REFERENCES students(id, school_id, organization_id),
  CONSTRAINT fk_placements_year_scope
    FOREIGN KEY (academic_year_id, school_id, organization_id)
    REFERENCES academic_years(id, school_id, organization_id),
  CONSTRAINT fk_placements_grade_scope
    FOREIGN KEY (grade_level_id, school_id, organization_id)
    REFERENCES grade_levels(id, school_id, organization_id),
  CONSTRAINT fk_placements_class_scope
    FOREIGN KEY (class_id, school_id, organization_id)
    REFERENCES classes(id, school_id, organization_id),
  CONSTRAINT uq_placements_composite UNIQUE (id, school_id, organization_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_placements_one_assigned_per_year
  ON placements(school_id, student_id, academic_year_id)
  WHERE status = 'ASSIGNED' AND ended_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_placements_scope
  ON placements(organization_id, school_id, academic_year_id, status);

-- 4. Term Enrollments (financial & academic eligibility per term)
CREATE TABLE IF NOT EXISTS term_enrollments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL,
  school_id         uuid NOT NULL,
  campus_id         uuid NOT NULL,
  student_id        uuid NOT NULL,
  placement_id      uuid NOT NULL,
  term_id           uuid NOT NULL,
  status            term_enrollment_status_enum NOT NULL DEFAULT 'PENDING_FEES',
  enrolled_at       timestamptz,
  dropped_at        timestamptz,
  notes             text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_term_enroll_campus_scope
    FOREIGN KEY (campus_id, school_id, organization_id)
    REFERENCES campuses(id, school_id, organization_id),
  CONSTRAINT fk_term_enroll_student_scope
    FOREIGN KEY (student_id, school_id, organization_id)
    REFERENCES students(id, school_id, organization_id),
  CONSTRAINT fk_term_enroll_placement_scope
    FOREIGN KEY (placement_id, school_id, organization_id)
    REFERENCES placements(id, school_id, organization_id),
  CONSTRAINT fk_term_enroll_term_scope
    FOREIGN KEY (term_id, school_id, organization_id)
    REFERENCES terms(id, school_id, organization_id),
  CONSTRAINT uq_term_enrollments_composite UNIQUE (id, school_id, organization_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_term_enrollments_student_term
  ON term_enrollments(school_id, student_id, term_id);

CREATE INDEX IF NOT EXISTS idx_term_enrollments_scope
  ON term_enrollments(organization_id, school_id, term_id, status);

-- 5. Course / Subject Enrollments (per term enrollment)
CREATE TABLE IF NOT EXISTS course_enrollments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     uuid NOT NULL,
  school_id           uuid NOT NULL,
  student_id          uuid NOT NULL,
  term_enrollment_id  uuid NOT NULL,
  subject_id          uuid NOT NULL,
  status              course_enrollment_status_enum NOT NULL DEFAULT 'ENROLLED',
  grade               text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_course_enroll_student_scope
    FOREIGN KEY (student_id, school_id, organization_id)
    REFERENCES students(id, school_id, organization_id),
  CONSTRAINT fk_course_enroll_term_scope
    FOREIGN KEY (term_enrollment_id, school_id, organization_id)
    REFERENCES term_enrollments(id, school_id, organization_id),
  CONSTRAINT fk_course_enroll_subject_scope
    FOREIGN KEY (subject_id, school_id, organization_id)
    REFERENCES subjects(id, school_id, organization_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_course_enrollments_term_subject
  ON course_enrollments(school_id, term_enrollment_id, subject_id);

-- 6. Immutable Status Audit Logs
CREATE TABLE IF NOT EXISTS status_audit_logs (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES organizations(id),
  school_id         uuid NOT NULL,
  campus_id         uuid,
  entity_type       text NOT NULL CHECK (entity_type IN ('STUDENT', 'PLACEMENT', 'TERM_ENROLLMENT', 'COURSE_ENROLLMENT')),
  entity_id         uuid NOT NULL,
  from_status       text,
  to_status         text NOT NULL,
  reason            text,
  changed_by        uuid REFERENCES users(id),
  metadata          jsonb NOT NULL DEFAULT '{}'::jsonb,
  changed_at        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_status_audit_logs_entity
  ON status_audit_logs(organization_id, school_id, entity_type, entity_id, changed_at DESC);

-- 7. Row-Level Security (Defense-in-Depth)
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'placements',
    'term_enrollments',
    'course_enrollments',
    'status_audit_logs'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE tablename = tbl AND policyname = tbl || '_organization_isolation'
    ) THEN
      EXECUTE format(
        'CREATE POLICY %I ON %I USING (organization_id = NULLIF(current_setting(''app.current_organization_id'', true), '''')::uuid)',
        tbl || '_organization_isolation',
        tbl
      );
    END IF;
  END LOOP;
END $$;

COMMIT;
