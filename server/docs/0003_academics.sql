-- Darasa360° Phase 3 Migration Blueprint: Academic Foundation, Dual Curricula & Staff
-- Additive migration preserving all Phase 1 (0001_foundation.sql) and Phase 2 (0002_students.sql) tables.

BEGIN;

-- 1. Curriculum Offerings (school- and campus-level; supports CBE, IGCSE, or both)
CREATE TABLE IF NOT EXISTS school_curricula (
  id              UUID PRIMARY KEY,
  organization_id       UUID NOT NULL REFERENCES organizations(id),
  school_id       UUID NOT NULL,
  curriculum_code TEXT NOT NULL CHECK (curriculum_code IN ('CBE', 'IGCSE')),
  is_enabled      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_school_curricula_school FOREIGN KEY (school_id, organization_id)
    REFERENCES schools(id, organization_id),
  CONSTRAINT uq_school_curriculum UNIQUE (school_id, curriculum_code)
);

CREATE TABLE IF NOT EXISTS campus_curricula (
  id              UUID PRIMARY KEY,
  organization_id       UUID NOT NULL REFERENCES organizations(id),
  school_id       UUID NOT NULL,
  campus_id       UUID NOT NULL,
  curriculum_code TEXT NOT NULL CHECK (curriculum_code IN ('CBE', 'IGCSE')),
  is_enabled      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_campus_curricula_campus FOREIGN KEY (campus_id, school_id, organization_id)
    REFERENCES campuses(id, school_id, organization_id),
  CONSTRAINT uq_campus_curriculum UNIQUE (campus_id, curriculum_code)
);

-- 2. Academic Years & Terms
CREATE TABLE IF NOT EXISTS academic_years (
  id          UUID PRIMARY KEY,
  organization_id   UUID NOT NULL REFERENCES organizations(id),
  school_id   UUID NOT NULL,
  name        TEXT NOT NULL,
  start_date  DATE NOT NULL,
  end_date    DATE NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('PLANNED', 'ACTIVE', 'CLOSED')),
  is_current  BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at  TIMESTAMPTZ,
  CONSTRAINT chk_academic_year_dates CHECK (end_date > start_date),
  CONSTRAINT fk_academic_years_school FOREIGN KEY (school_id, organization_id)
    REFERENCES schools(id, organization_id),
  CONSTRAINT uq_academic_years_composite UNIQUE (id, school_id, organization_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_academic_years_one_current
  ON academic_years(school_id)
  WHERE is_current = TRUE AND deleted_at IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_academic_years_school_name
  ON academic_years(school_id, LOWER(name))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS terms (
  id               UUID PRIMARY KEY,
  organization_id        UUID NOT NULL REFERENCES organizations(id),
  school_id        UUID NOT NULL,
  academic_year_id UUID NOT NULL,
  name             TEXT NOT NULL,
  sequence_order   INT NOT NULL CHECK (sequence_order > 0),
  start_date       DATE NOT NULL,
  end_date         DATE NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('PLANNED', 'ACTIVE', 'CLOSED')),
  is_current       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at       TIMESTAMPTZ,
  CONSTRAINT chk_term_dates CHECK (end_date > start_date),
  CONSTRAINT fk_terms_academic_year FOREIGN KEY (academic_year_id, school_id, organization_id)
    REFERENCES academic_years(id, school_id, organization_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_terms_one_current_per_year
  ON terms(academic_year_id)
  WHERE is_current = TRUE AND deleted_at IS NULL;

-- 3. Configurable Grade Levels, Classes/Streams & Subjects (Learning Areas)
CREATE TABLE IF NOT EXISTS grade_levels (
  id              UUID PRIMARY KEY,
  organization_id       UUID NOT NULL REFERENCES organizations(id),
  school_id       UUID NOT NULL,
  name            TEXT NOT NULL,
  code            TEXT NOT NULL,
  curriculum_code TEXT NOT NULL CHECK (curriculum_code IN ('CBE', 'IGCSE', 'SHARED')),
  sequence_order  INT NOT NULL DEFAULT 1,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ,
  CONSTRAINT fk_grade_levels_school FOREIGN KEY (school_id, organization_id)
    REFERENCES schools(id, organization_id),
  CONSTRAINT uq_grade_levels_composite UNIQUE (id, school_id, organization_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_grade_levels_school_code
  ON grade_levels(school_id, UPPER(code))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS classes (
  id             UUID PRIMARY KEY,
  organization_id      UUID NOT NULL REFERENCES organizations(id),
  school_id      UUID NOT NULL,
  campus_id      UUID NOT NULL,
  grade_level_id UUID NOT NULL,
  name           TEXT NOT NULL,
  stream_name    TEXT,
  code           TEXT NOT NULL,
  capacity       INT CHECK (capacity IS NULL OR capacity > 0),
  status         TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at     TIMESTAMPTZ,
  CONSTRAINT fk_classes_campus_scope FOREIGN KEY (campus_id, school_id, organization_id)
    REFERENCES campuses(id, school_id, organization_id),
  CONSTRAINT fk_classes_grade_scope FOREIGN KEY (grade_level_id, school_id, organization_id)
    REFERENCES grade_levels(id, school_id, organization_id),
  CONSTRAINT uq_classes_composite UNIQUE (id, school_id, organization_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_classes_campus_code
  ON classes(campus_id, UPPER(code))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS subjects (
  id              UUID PRIMARY KEY,
  organization_id       UUID NOT NULL REFERENCES organizations(id),
  school_id       UUID NOT NULL,
  name            TEXT NOT NULL,
  code            TEXT NOT NULL,
  curriculum_code TEXT NOT NULL CHECK (curriculum_code IN ('CBE', 'IGCSE', 'SHARED')),
  syllabus_ref    TEXT,
  is_elective     BOOLEAN NOT NULL DEFAULT FALSE,
  status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ,
  CONSTRAINT fk_subjects_school FOREIGN KEY (school_id, organization_id)
    REFERENCES schools(id, organization_id),
  CONSTRAINT uq_subjects_composite UNIQUE (id, school_id, organization_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_subjects_school_code
  ON subjects(school_id, UPPER(code))
  WHERE deleted_at IS NULL;

-- 4. Student Academic Enrollments & Progression History
CREATE TABLE IF NOT EXISTS student_enrollments (
  id               UUID PRIMARY KEY,
  organization_id        UUID NOT NULL REFERENCES organizations(id),
  school_id        UUID NOT NULL,
  campus_id        UUID NOT NULL,
  student_id       UUID NOT NULL,
  academic_year_id UUID NOT NULL,
  class_id         UUID NOT NULL,
  status           TEXT NOT NULL CHECK (status IN ('ENROLLED', 'PROMOTED', 'TRANSFERRED', 'WITHDRAWN', 'GRADUATED')),
  enrolled_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at         TIMESTAMPTZ,
  notes            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_enroll_campus_scope FOREIGN KEY (campus_id, school_id, organization_id)
    REFERENCES campuses(id, school_id, organization_id),
  CONSTRAINT fk_enroll_student_scope FOREIGN KEY (student_id, school_id, organization_id)
    REFERENCES students(id, school_id, organization_id),
  CONSTRAINT fk_enroll_year_scope FOREIGN KEY (academic_year_id, school_id, organization_id)
    REFERENCES academic_years(id, school_id, organization_id),
  CONSTRAINT fk_enroll_class_scope FOREIGN KEY (class_id, school_id, organization_id)
    REFERENCES classes(id, school_id, organization_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_student_active_enrollment_per_year
  ON student_enrollments(student_id, academic_year_id)
  WHERE status = 'ENROLLED' AND ended_at IS NULL;

-- 5. Staff Profiles & Teacher Assignments
CREATE TABLE IF NOT EXISTS staff_profiles (
  id              UUID PRIMARY KEY,
  organization_id       UUID NOT NULL REFERENCES organizations(id),
  school_id       UUID NOT NULL,
  campus_id       UUID NOT NULL,
  user_id         UUID REFERENCES users(id),
  staff_number    TEXT NOT NULL,
  full_name       TEXT NOT NULL,
  email           TEXT NOT NULL,
  phone           TEXT,
  department      TEXT,
  designation     TEXT NOT NULL,
  employment_type TEXT NOT NULL CHECK (employment_type IN ('PERMANENT', 'CONTRACT', 'PART_TIME', 'INTERN')),
  status          TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ON_LEAVE', 'INACTIVE')),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at      TIMESTAMPTZ,
  CONSTRAINT fk_staff_campus_scope FOREIGN KEY (campus_id, school_id, organization_id)
    REFERENCES campuses(id, school_id, organization_id),
  CONSTRAINT uq_staff_composite UNIQUE (id, school_id, organization_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_staff_school_number
  ON staff_profiles(school_id, UPPER(staff_number))
  WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS teacher_assignments (
  id               UUID PRIMARY KEY,
  organization_id        UUID NOT NULL REFERENCES organizations(id),
  school_id        UUID NOT NULL,
  campus_id        UUID NOT NULL,
  staff_id         UUID NOT NULL,
  academic_year_id UUID NOT NULL,
  class_id         UUID NOT NULL,
  subject_id       UUID,
  role_type        TEXT NOT NULL CHECK (role_type IN ('CLASS_TEACHER', 'SUBJECT_TEACHER')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at       TIMESTAMPTZ,
  CONSTRAINT fk_ta_campus_scope FOREIGN KEY (campus_id, school_id, organization_id)
    REFERENCES campuses(id, school_id, organization_id),
  CONSTRAINT fk_ta_staff_scope FOREIGN KEY (staff_id, school_id, organization_id)
    REFERENCES staff_profiles(id, school_id, organization_id),
  CONSTRAINT fk_ta_year_scope FOREIGN KEY (academic_year_id, school_id, organization_id)
    REFERENCES academic_years(id, school_id, organization_id),
  CONSTRAINT fk_ta_class_scope FOREIGN KEY (class_id, school_id, organization_id)
    REFERENCES classes(id, school_id, organization_id)
);

-- Enable Row-Level Security on all Phase 3 organization-scoped tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'school_curricula',
    'campus_curricula',
    'academic_years',
    'terms',
    'grade_levels',
    'classes',
    'subjects',
    'student_enrollments',
    'staff_profiles',
    'teacher_assignments'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (organization_id = NULLIF(current_setting(''app.current_organization_id'', true), '''')::uuid)',
      tbl || '_organization_isolation',
      tbl
    );
  END LOOP;
END $$;

COMMIT;
