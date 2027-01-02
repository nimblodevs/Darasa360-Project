-- Migration: 0019_wallet.sql
-- Description: Banking-Grade Stored-Value Wallet & Canteen POS Ledger tables

CREATE TABLE IF NOT EXISTS wallet_accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL,
    school_id UUID NOT NULL,
    campus_id UUID,
    account_number VARCHAR(60) UNIQUE NOT NULL,
    wallet_type VARCHAR(40) NOT NULL, -- STUDENT_POCKET_MONEY | PARENT_FEE_RESERVE | STAFF_IMPREST | SYSTEM_SETTLEMENT_POOL
    owner_type VARCHAR(20) NOT NULL, -- STUDENT | PARENT | STAFF | SYSTEM
    owner_id UUID, -- studentId / parentUserId / staffId / null for system
    currency VARCHAR(3) NOT NULL DEFAULT 'KES',
    posted_balance_cents BIGINT NOT NULL DEFAULT 0,
    held_balance_cents BIGINT NOT NULL DEFAULT 0,
    allow_negative_balance BOOLEAN NOT NULL DEFAULT false,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE', -- ACTIVE | FROZEN | CLOSED
    daily_spend_limit_cents BIGINT,
    pin_hash VARCHAR(255),
    last_entry_hash VARCHAR(64),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_non_negative_balance CHECK (allow_negative_balance OR (posted_balance_cents - held_balance_cents >= 0))
);

CREATE TABLE IF NOT EXISTS wallet_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    idempotency_Key VARCHAR(128) NOT NULL,
    tx_type VARCHAR(40) NOT NULL, -- MPESA_TOPUP | POS_PURCHASE | FEE_SWEEP | IMPREST_DISBURSE | REFUND_REVERSAL | ADJUSTMENT
    status VARCHAR(20) NOT NULL DEFAULT 'POSTED', -- POSTED | REVERSED
    external_reference VARCHAR(100),
    narration TEXT,
    initiated_by_user_id UUID,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_school_idempotency UNIQUE (school_id, idempotency_Key)
);

CREATE TABLE IF NOT EXISTS wallet_ledger_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id UUID NOT NULL REFERENCES wallet_transactions(id) ON DELETE CASCADE,
    school_id UUID NOT NULL,
    account_id UUID NOT NULL REFERENCES wallet_accounts(id) ON DELETE RESTRICT,
    direction VARCHAR(10) NOT NULL, -- DEBIT | CREDIT
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    running_balance_cents BIGINT NOT NULL,
    prev_entry_hash VARCHAR(64),
    entry_hash VARCHAR(64) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS wallet_holds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    account_id UUID NOT NULL REFERENCES wallet_accounts(id) ON DELETE CASCADE,
    idempotency_Key VARCHAR(128) NOT NULL,
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    merchant_code VARCHAR(50) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE', -- ACTIVE | CAPTURED | RELEASED | EXPIRED
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    captured_transaction_id UUID REFERENCES wallet_transactions(id) ON DELETE SET NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
