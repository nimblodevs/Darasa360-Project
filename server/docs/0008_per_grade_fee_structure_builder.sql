-- 0008_per_grade_fee_structure_builder.sql
-- Adds item_applicability and fee_structure_status enums, partial unique index,
-- workspace lookup index, published_by audit column, notes/created_at on items,
-- and students.admitted_term_id for new_admissions_only fee billing.

DO $$ BEGIN
  CREATE TYPE student_boarding_type AS ENUM ('day', 'boarding');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE fee_structure_status AS ENUM ('draft', 'published', 'archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE item_applicability AS ENUM (
    'mandatory_all',
    'optional_opt_in',
    'new_admissions_only'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS fee_voteheads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  school_id uuid NOT NULL,
  name varchar(100) NOT NULL,
  code varchar(30) NOT NULL,
  allocation_priority integer NOT NULL DEFAULT 10,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fee_voteheads_school_code
  ON fee_voteheads (school_id, code);
CREATE INDEX IF NOT EXISTS idx_fee_voteheads_priority
  ON fee_voteheads (school_id, allocation_priority);

CREATE TABLE IF NOT EXISTS fee_structures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  school_id uuid NOT NULL,
  campus_id uuid NOT NULL,
  academic_term_id uuid NOT NULL,
  grade_level_id uuid NOT NULL,
  boarding_type student_boarding_type NOT NULL,
  status fee_structure_status NOT NULL DEFAULT 'draft',
  name varchar(160) NOT NULL,
  published_at timestamptz,
  published_by uuid,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE fee_structures
  ADD COLUMN IF NOT EXISTS published_by uuid;

DROP INDEX IF EXISTS uq_fee_structures_scope;
CREATE UNIQUE INDEX IF NOT EXISTS uq_fee_structure_grade_scope
  ON fee_structures (school_id, campus_id, academic_term_id, grade_level_id, boarding_type)
  WHERE status != 'archived';

CREATE INDEX IF NOT EXISTS idx_fee_structures_workspace
  ON fee_structures (school_id, campus_id, academic_term_id, grade_level_id);

CREATE TABLE IF NOT EXISTS fee_structure_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  fee_structure_id uuid NOT NULL REFERENCES fee_structures(id) ON DELETE CASCADE,
  votehead_id uuid NOT NULL REFERENCES fee_voteheads(id) ON DELETE RESTRICT,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  is_optional boolean NOT NULL DEFAULT false,
  applicability item_applicability NOT NULL DEFAULT 'mandatory_all',
  notes varchar(200),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE fee_structure_items
  ADD COLUMN IF NOT EXISTS applicability item_applicability NOT NULL DEFAULT 'mandatory_all';
ALTER TABLE fee_structure_items
  ADD COLUMN IF NOT EXISTS notes varchar(200);
ALTER TABLE fee_structure_items
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

UPDATE fee_structure_items
SET applicability = 'optional_opt_in'
WHERE is_optional = true AND applicability = 'mandatory_all';

CREATE UNIQUE INDEX IF NOT EXISTS uq_fee_structure_items_votehead
  ON fee_structure_items (fee_structure_id, votehead_id);

DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'students'
  ) THEN
    ALTER TABLE students ADD COLUMN IF NOT EXISTS admitted_term_id uuid;
  END IF;
END $$;
