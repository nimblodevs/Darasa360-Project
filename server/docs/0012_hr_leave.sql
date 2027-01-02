-- 0012_hr_leave.sql
-- Kenyan Employment Act Leave Management, Contracts, Offboarding & Payroll Sync schema for Darasa360°

CREATE TABLE IF NOT EXISTS hr_leave_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  school_id UUID NOT NULL,
  leave_type VARCHAR(30) NOT NULL
    CHECK (leave_type IN ('ANNUAL', 'SICK', 'MATERNITY', 'PATERNITY', 'COMPASSIONATE', 'UNPAID')),
  name VARCHAR(160) NOT NULL,
  annual_entitlement_days NUMERIC(6, 2) NOT NULL DEFAULT 21.00,
  accrual_method VARCHAR(30) NOT NULL DEFAULT 'MONTHLY_ACCRUAL'
    CHECK (accrual_method IN ('MONTHLY_ACCRUAL', 'UPFRONT_ANNUAL', 'SCHOOL_TERM_RECESS')),
  max_carry_over_days NUMERIC(6, 2) NOT NULL DEFAULT 10.00,
  is_paid BOOLEAN NOT NULL DEFAULT TRUE,
  sick_full_pay_days INT NOT NULL DEFAULT 0,
  sick_half_pay_days INT NOT NULL DEFAULT 0,
  requires_medical_note_after_days INT NOT NULL DEFAULT 0,
  exclude_weekends_and_public_holidays BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_hr_leave_policy_school_type UNIQUE (school_id, leave_type)
);

CREATE TABLE IF NOT EXISTS hr_public_holidays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  school_id UUID NOT NULL,
  holiday_date VARCHAR(10) NOT NULL,
  name VARCHAR(160) NOT NULL,
  is_national_kenya BOOLEAN NOT NULL DEFAULT FALSE,
  is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_hr_public_holiday_school_date UNIQUE (school_id, holiday_date)
);

CREATE INDEX IF NOT EXISTS idx_hr_public_holidays_school_date
  ON hr_public_holidays (school_id, holiday_date);

CREATE TABLE IF NOT EXISTS staff_leave_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  school_id UUID NOT NULL,
  staff_id UUID NOT NULL,
  leave_year INT NOT NULL,
  leave_type VARCHAR(30) NOT NULL
    CHECK (leave_type IN ('ANNUAL', 'SICK', 'MATERNITY', 'PATERNITY', 'COMPASSIONATE', 'UNPAID')),
  opening_carry_over_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
  accrued_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
  taken_paid_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
  taken_half_pay_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
  taken_unpaid_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
  pending_approval_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
  available_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_staff_leave_balance_year_type UNIQUE (school_id, staff_id, leave_year, leave_type)
);

CREATE INDEX IF NOT EXISTS idx_staff_leave_balances_school_staff
  ON staff_leave_balances (school_id, staff_id, leave_year);

CREATE TABLE IF NOT EXISTS staff_leave_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  school_id UUID NOT NULL,
  staff_id UUID NOT NULL,
  leave_year INT NOT NULL,
  leave_type VARCHAR(30) NOT NULL
    CHECK (leave_type IN ('ANNUAL', 'SICK', 'MATERNITY', 'PATERNITY', 'COMPASSIONATE', 'UNPAID')),
  transaction_type VARCHAR(30) NOT NULL
    CHECK (
      transaction_type IN (
        'OPENING_CARRYOVER',
        'MONTHLY_ACCRUAL',
        'LEAVE_TAKEN_PAID',
        'LEAVE_TAKEN_HALF_PAY',
        'LEAVE_TAKEN_UNPAID',
        'ENCASHMENT_DEBIT',
        'MANUAL_ADJUSTMENT'
      )
    ),
  days_delta NUMERIC(6, 2) NOT NULL,
  reference_id UUID,
  period_month INT,
  notes TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_leave_tx_school_staff_year
  ON staff_leave_transactions (school_id, staff_id, leave_year, created_at DESC);

CREATE TABLE IF NOT EXISTS staff_leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  school_id UUID NOT NULL,
  campus_id UUID NOT NULL,
  staff_id UUID NOT NULL,
  user_id UUID NOT NULL,
  category VARCHAR(30) NOT NULL
    CHECK (category IN ('ANNUAL', 'SICK', 'COMPASSIONATE', 'MATERNITY', 'PATERNITY', 'UNPAID')),
  start_date VARCHAR(10) NOT NULL,
  end_date VARCHAR(10) NOT NULL,
  days_count NUMERIC(6, 2) NOT NULL,
  is_half_day BOOLEAN NOT NULL DEFAULT FALSE,
  working_days_basis VARCHAR(20) NOT NULL DEFAULT 'MON_FRI'
    CHECK (working_days_basis IN ('MON_FRI', 'MON_SAT')),
  chargeable_leave_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
  calendar_days_count INT NOT NULL DEFAULT 0,
  weekend_days_excluded INT NOT NULL DEFAULT 0,
  public_holidays_excluded INT NOT NULL DEFAULT 0,
  matched_holidays JSONB NOT NULL DEFAULT '[]',
  paid_days_portion NUMERIC(6, 2) NOT NULL DEFAULT 0,
  half_pay_days_portion NUMERIC(6, 2) NOT NULL DEFAULT 0,
  unpaid_days_portion NUMERIC(6, 2) NOT NULL DEFAULT 0,
  effective_unpaid_leave_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
  payroll_deducted_in_run_id UUID,
  reason TEXT NOT NULL,
  attachment_json JSONB,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
  reviewed_by UUID,
  reviewed_by_name VARCHAR(160),
  reviewed_at TIMESTAMPTZ,
  review_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_leave_requests_school_status
  ON staff_leave_requests (school_id, status, start_date);

CREATE INDEX IF NOT EXISTS idx_staff_leave_requests_staff
  ON staff_leave_requests (school_id, staff_id, start_date, end_date);

CREATE TABLE IF NOT EXISTS staff_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  school_id UUID NOT NULL,
  staff_id UUID NOT NULL,
  contract_number VARCHAR(60) NOT NULL,
  contract_type VARCHAR(30) NOT NULL
    CHECK (
      contract_type IN (
        'PERMANENT_PENSIONABLE',
        'FIXED_TERM',
        'PROBATION',
        'CASUAL',
        'INTERNSHIP'
      )
    ),
  working_days_basis VARCHAR(20) NOT NULL DEFAULT 'MON_FRI'
    CHECK (working_days_basis IN ('MON_FRI', 'MON_SAT')),
  leave_scheme VARCHAR(30) NOT NULL DEFAULT 'ACCRUAL_21_DAYS'
    CHECK (leave_scheme IN ('ACCRUAL_21_DAYS', 'SCHOOL_TERM_RECESS')),
  job_title VARCHAR(160) NOT NULL,
  department VARCHAR(120),
  reporting_to_staff_id UUID,
  basic_salary_cents BIGINT,
  start_date VARCHAR(10) NOT NULL,
  end_date VARCHAR(10),
  probation_end_date VARCHAR(10),
  notice_period_days INT NOT NULL DEFAULT 30,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'EXPIRED', 'SUPERSEDED', 'TERMINATED')),
  notes TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_staff_contract_number UNIQUE (school_id, contract_number)
);

CREATE INDEX IF NOT EXISTS idx_staff_contracts_school_staff
  ON staff_contracts (school_id, staff_id, status);

CREATE TABLE IF NOT EXISTS staff_exit_cases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  school_id UUID NOT NULL,
  campus_id UUID NOT NULL,
  staff_id UUID NOT NULL,
  exit_type VARCHAR(30) NOT NULL
    CHECK (exit_type IN ('RESIGNATION', 'TERMINATION', 'RETIREMENT', 'CONTRACT_END')),
  exit_date VARCHAR(10) NOT NULL,
  notice_period_days INT NOT NULL DEFAULT 30,
  notice_waived BOOLEAN NOT NULL DEFAULT FALSE,
  reason TEXT,
  clearance_items JSONB NOT NULL DEFAULT '[]',
  unused_annual_leave_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
  basic_salary_cents BIGINT,
  estimated_leave_encashment_cents BIGINT NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'INITIATED'
    CHECK (status IN ('INITIATED', 'CLEARED', 'SETTLED_IN_PAYROLL', 'CANCELLED')),
  settled_payroll_run_id UUID,
  settled_at TIMESTAMPTZ,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_exit_cases_school_staff
  ON staff_exit_cases (school_id, staff_id, status);

-- Payroll Entry extensions for HR Leave & Exit Encashment sync (idempotent if payroll_entries exists)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'payroll_entries') THEN
    ALTER TABLE payroll_entries
      ADD COLUMN IF NOT EXISTS unpaid_leave_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS half_pay_sick_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS annual_leave_balance_days NUMERIC(6, 2),
      ADD COLUMN IF NOT EXISTS leave_encashment_days NUMERIC(6, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS leave_encashment_cents BIGINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS deducted_leave_request_ids JSONB NOT NULL DEFAULT '[]',
      ADD COLUMN IF NOT EXISTS settled_exit_case_id UUID;
  END IF;
END $$;
