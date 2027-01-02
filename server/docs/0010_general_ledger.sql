-- 0010_general_ledger.sql
-- School-wide Double-Entry General Ledger Foundation for Darasa360°

CREATE TABLE IF NOT EXISTS ledger_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  school_id UUID NOT NULL,
  code VARCHAR(20) NOT NULL,
  name VARCHAR(120) NOT NULL,
  account_type VARCHAR(20) NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE')),
  normal_balance VARCHAR(10) NOT NULL CHECK (normal_balance IN ('DEBIT', 'CREDIT')),
  parent_account_id UUID REFERENCES ledger_accounts(id) ON DELETE SET NULL,
  description VARCHAR(400),
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_ledger_accounts_school_code UNIQUE (school_id, code)
);

CREATE INDEX IF NOT EXISTS idx_ledger_accounts_school_type
  ON ledger_accounts (school_id, account_type, is_active);

CREATE TABLE IF NOT EXISTS fiscal_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  school_id UUID NOT NULL,
  period_year INT NOT NULL CHECK (period_year BETWEEN 2020 AND 2100),
  period_month INT NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  label VARCHAR(7) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
  closed_by UUID,
  closed_at TIMESTAMPTZ,
  reopened_by UUID,
  reopened_at TIMESTAMPTZ,
  notes VARCHAR(400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_fiscal_periods_school_ym UNIQUE (school_id, period_year, period_month)
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  school_id UUID NOT NULL,
  campus_id UUID,
  journal_number VARCHAR(32) NOT NULL,
  entry_date DATE NOT NULL,
  period_year INT NOT NULL,
  period_month INT NOT NULL,
  source_type VARCHAR(30) NOT NULL,
  source_id UUID,
  idempotency_key VARCHAR(160),
  reference VARCHAR(120),
  description VARCHAR(400) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'SUBMITTED', 'RETURNED', 'POSTED', 'REVERSED')),
  total_debit_cents BIGINT NOT NULL CHECK (total_debit_cents > 0),
  total_credit_cents BIGINT NOT NULL CHECK (total_credit_cents > 0),
  created_by UUID NOT NULL,
  submitted_by UUID,
  submitted_at TIMESTAMPTZ,
  returned_by UUID,
  returned_at TIMESTAMPTZ,
  return_reason VARCHAR(600),
  posted_by UUID,
  posted_at TIMESTAMPTZ,
  reversed_by UUID,
  reversed_at TIMESTAMPTZ,
  reversal_of_journal_id UUID REFERENCES journal_entries(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_journal_balanced CHECK (total_debit_cents = total_credit_cents),
  CONSTRAINT uq_journal_school_number UNIQUE (school_id, journal_number)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_journal_school_idempotency
  ON journal_entries (school_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_journal_entries_school_date
  ON journal_entries (school_id, entry_date DESC, status);

CREATE TABLE IF NOT EXISTS journal_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  school_id UUID NOT NULL,
  journal_entry_id UUID NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES ledger_accounts(id),
  account_code VARCHAR(20) NOT NULL,
  account_name VARCHAR(120) NOT NULL,
  campus_id UUID,
  debit_cents BIGINT NOT NULL DEFAULT 0 CHECK (debit_cents >= 0),
  credit_cents BIGINT NOT NULL DEFAULT 0 CHECK (credit_cents >= 0),
  description VARCHAR(240),
  line_order INT NOT NULL,
  CONSTRAINT chk_journal_line_one_side CHECK (
    (debit_cents > 0 AND credit_cents = 0) OR
    (credit_cents > 0 AND debit_cents = 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_journal_lines_account
  ON journal_lines (school_id, account_id, campus_id);
