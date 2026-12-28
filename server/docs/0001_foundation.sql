-- Darasa360° — Phase 1 Foundation Migration (PostgreSQL / Neon)
-- Migration: 0001_foundation.sql
-- Architecture: Modular Monolith with Composite FKs, Partial Unique Indexes,
--               Row-Level Security (RLS), and Append-Only Audit Logging.

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "citext";

-- ---------------------------------------------------------------------------
-- 1. Enums / Domains
-- ---------------------------------------------------------------------------
CREATE TYPE operating_model_enum AS ENUM ('STANDALONE', 'MULTI_CAMPUS');
CREATE TYPE scope_enum AS ENUM ('ORGANIZATION', 'SCHOOL', 'CAMPUS');
CREATE TYPE record_status_enum AS ENUM ('ACTIVE', 'INACTIVE', 'SUSPENDED');

-- ---------------------------------------------------------------------------
-- 2. Identity Module Tables (owner: identity)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL UNIQUE,
  password_hash text NOT NULL,
  full_name text NOT NULL,
  status record_status_enum NOT NULL DEFAULT 'ACTIVE',
  two_factor_enabled boolean NOT NULL DEFAULT false,
  two_factor_secret_encrypted text,
  two_factor_recovery_codes_hash jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash text NOT NULL,
  user_agent text,
  ip text,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  rotated_from uuid REFERENCES refresh_tokens(id),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_session_id ON refresh_tokens(session_id);

-- ---------------------------------------------------------------------------
-- 3. Tenancy Module Tables (owner: tenancy)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  school_structure text NOT NULL DEFAULT 'MULTIPLE' CHECK (school_structure IN ('SINGLE', 'MULTIPLE')),
  logo_url text,
  motto text,
  vision text,
  mission text,
  status record_status_enum NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS schools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  code text NOT NULL,
  operating_model operating_model_enum NOT NULL DEFAULT 'STANDALONE',
  status record_status_enum NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT uq_schools_organization_code UNIQUE (organization_id, code),
  CONSTRAINT uq_schools_id_organization UNIQUE (id, organization_id)
);
CREATE INDEX IF NOT EXISTS idx_schools_organization_id ON schools(organization_id);

CREATE TABLE IF NOT EXISTS campuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  school_id uuid NOT NULL,
  name text NOT NULL,
  code text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  status record_status_enum NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_campuses_school_organization
    FOREIGN KEY (school_id, organization_id) REFERENCES schools(id, organization_id),
  CONSTRAINT uq_campuses_school_code UNIQUE (school_id, code),
  CONSTRAINT uq_campuses_id_school_organization UNIQUE (id, school_id, organization_id)
);
CREATE INDEX IF NOT EXISTS idx_campuses_scope ON campuses(organization_id, school_id);
-- Partial unique index: exactly one default campus per school
CREATE UNIQUE INDEX IF NOT EXISTS uq_campuses_one_default_per_school
  ON campuses(school_id) WHERE is_default = true AND deleted_at IS NULL;

-- ---------------------------------------------------------------------------
-- 4. RBAC Module Tables (owner: rbac)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  name text NOT NULL,
  scope_default scope_enum NOT NULL,
  is_system boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  resource text NOT NULL,
  action text NOT NULL,
  description text NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id uuid NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

-- ---------------------------------------------------------------------------
-- 5. Memberships Module Tables (owner: memberships)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organization_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  status record_status_enum NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT uq_organization_memberships_organization_user UNIQUE (organization_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_organization_memberships_user ON organization_memberships(user_id);

CREATE TABLE IF NOT EXISTS school_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  school_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id),
  scope scope_enum NOT NULL CHECK (scope IN ('SCHOOL', 'CAMPUS')),
  status record_status_enum NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_school_memberships_school_organization
    FOREIGN KEY (school_id, organization_id) REFERENCES schools(id, organization_id),
  CONSTRAINT uq_school_memberships_school_user UNIQUE (school_id, user_id),
  CONSTRAINT uq_school_memberships_id_school_organization UNIQUE (id, school_id, organization_id)
);
CREATE INDEX IF NOT EXISTS idx_school_memberships_user ON school_memberships(user_id);
CREATE INDEX IF NOT EXISTS idx_school_memberships_scope ON school_memberships(organization_id, school_id);

CREATE TABLE IF NOT EXISTS campus_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_membership_id uuid NOT NULL,
  campus_id uuid NOT NULL,
  organization_id uuid NOT NULL,
  school_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  CONSTRAINT fk_campus_memberships_membership_scope
    FOREIGN KEY (school_membership_id, school_id, organization_id)
    REFERENCES school_memberships(id, school_id, organization_id),
  CONSTRAINT fk_campus_memberships_campus_scope
    FOREIGN KEY (campus_id, school_id, organization_id)
    REFERENCES campuses(id, school_id, organization_id),
  CONSTRAINT uq_campus_memberships_pair UNIQUE (school_membership_id, campus_id)
);
CREATE INDEX IF NOT EXISTS idx_campus_memberships_scope ON campus_memberships(organization_id, school_id, campus_id);

CREATE TABLE IF NOT EXISTS membership_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_membership_id uuid NOT NULL REFERENCES school_memberships(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id),
  granted_by uuid REFERENCES users(id),
  granted_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_membership_role UNIQUE (school_membership_id, role_id)
);

-- ---------------------------------------------------------------------------
-- 6. Audit Module Table (owner: audit) — Append-Only
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid,
  school_id uuid,
  campus_id uuid,
  actor_user_id uuid,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip text,
  user_agent text,
  request_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_scope_time
  ON audit_logs(organization_id, school_id, campus_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_user_id);

-- ---------------------------------------------------------------------------
-- 7. Row-Level Security (Defense-in-Depth)
-- ---------------------------------------------------------------------------
ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE campuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY schools_organization_isolation ON schools
  USING (organization_id = current_setting('app.current_organization_id', true)::uuid);

CREATE POLICY campuses_organization_isolation ON campuses
  USING (organization_id = current_setting('app.current_organization_id', true)::uuid);

CREATE POLICY organization_memberships_isolation ON organization_memberships
  USING (
    organization_id = current_setting('app.current_organization_id', true)::uuid
    OR user_id = current_setting('app.current_user_id', true)::uuid
  );

CREATE POLICY school_memberships_isolation ON school_memberships
  USING (
    organization_id = current_setting('app.current_organization_id', true)::uuid
    OR user_id = current_setting('app.current_user_id', true)::uuid
  );

CREATE POLICY campus_memberships_isolation ON campus_memberships
  USING (organization_id = current_setting('app.current_organization_id', true)::uuid);

CREATE POLICY audit_logs_organization_isolation ON audit_logs
  FOR SELECT USING (
    organization_id IS NOT NULL
    AND organization_id = current_setting('app.current_organization_id', true)::uuid
  );

CREATE POLICY audit_logs_insert_only ON audit_logs
  FOR INSERT WITH CHECK (true);

-- Note: Revoke UPDATE/DELETE on audit_logs from the application role in production:
-- REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM darasa360_app;

COMMIT;

-- Down migration (documented rollback)
-- DROP TABLE IF EXISTS audit_logs, membership_roles, campus_memberships,
--   school_memberships, organization_memberships, role_permissions, permissions,
--   roles, campuses, schools, organizations, refresh_tokens, sessions, users CASCADE;
-- DROP TYPE IF EXISTS record_status_enum, scope_enum, operating_model_enum;
