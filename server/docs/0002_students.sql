-- Darasa360° — Student Information Module Migration (PostgreSQL / Neon)
-- Migration: 0002_students.sql
-- Prerequisite: 0001_foundation.sql
-- Data Preservation: Additive migration; no existing tables altered or dropped.

BEGIN;

CREATE TYPE student_status_enum AS ENUM ('ACTIVE', 'GRADUATED', 'TRANSFERRED', 'WITHDRAWN');
CREATE TYPE gender_enum AS ENUM ('FEMALE', 'MALE', 'OTHER');
CREATE TYPE guardian_relationship_enum AS ENUM ('MOTHER', 'FATHER', 'GUARDIAN', 'SPONSOR', 'OTHER');

-- ---------------------------------------------------------------------------
-- 1. Students Table (owner: students)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  school_id uuid NOT NULL,
  campus_id uuid NOT NULL,
  admission_number text NOT NULL,
  first_name text NOT NULL,
  middle_name text,
  last_name text NOT NULL,
  date_of_birth date NOT NULL,
  gender gender_enum NOT NULL,
  grade_level text NOT NULL,
  stream text,
  admission_date date NOT NULL DEFAULT CURRENT_DATE,
  status student_status_enum NOT NULL DEFAULT 'ACTIVE',
  national_nemis_upi text,
  medical_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_students_campus_scope
    FOREIGN KEY (campus_id, school_id, organization_id)
    REFERENCES campuses(id, school_id, organization_id),
  CONSTRAINT uq_students_id_school_organization UNIQUE (id, school_id, organization_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_students_school_admission
  ON students(school_id, upper(admission_number)) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_students_scope
  ON students(organization_id, school_id, campus_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_students_status
  ON students(school_id, status) WHERE deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 2. Guardians Table (owner: students)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS guardians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  school_id uuid NOT NULL,
  full_name text NOT NULL,
  phone text NOT NULL,
  email citext,
  occupation text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_guardians_school_organization
    FOREIGN KEY (school_id, organization_id) REFERENCES schools(id, organization_id),
  CONSTRAINT uq_guardians_id_school_organization UNIQUE (id, school_id, organization_id)
);
CREATE INDEX IF NOT EXISTS idx_guardians_scope ON guardians(organization_id, school_id);

-- ---------------------------------------------------------------------------
-- 3. Student <-> Guardian Join Table (owner: students)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS student_guardians (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  school_id uuid NOT NULL,
  student_id uuid NOT NULL,
  guardian_id uuid NOT NULL,
  relationship guardian_relationship_enum NOT NULL,
  is_primary boolean NOT NULL DEFAULT false,
  is_emergency_contact boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_sg_student_scope
    FOREIGN KEY (student_id, school_id, organization_id)
    REFERENCES students(id, school_id, organization_id),
  CONSTRAINT fk_sg_guardian_scope
    FOREIGN KEY (guardian_id, school_id, organization_id)
    REFERENCES guardians(id, school_id, organization_id),
  CONSTRAINT uq_student_guardian_pair UNIQUE (student_id, guardian_id)
);
CREATE INDEX IF NOT EXISTS idx_sg_student ON student_guardians(student_id);

-- ---------------------------------------------------------------------------
-- 4. Row-Level Security (Defense-in-Depth)
-- ---------------------------------------------------------------------------
ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE guardians ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_guardians ENABLE ROW LEVEL SECURITY;

CREATE POLICY students_organization_isolation ON students
  USING (organization_id = current_setting('app.current_organization_id', true)::uuid);

CREATE POLICY guardians_organization_isolation ON guardians
  USING (organization_id = current_setting('app.current_organization_id', true)::uuid);

CREATE POLICY student_guardians_organization_isolation ON student_guardians
  USING (organization_id = current_setting('app.current_organization_id', true)::uuid);

COMMIT;
