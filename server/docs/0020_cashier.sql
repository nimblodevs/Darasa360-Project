-- Migration: 0020_cashier.sql
-- Description: Banking-Grade Cashier & Teller Features (shifts, tills, multi-tender receipts, safe drops, voids, blind close)

CREATE TABLE IF NOT EXISTS cashier_tills (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    campus_id UUID NOT NULL,
    till_code VARCHAR(50) UNIQUE NOT NULL,
    till_name VARCHAR(100) NOT NULL,
    max_drawer_cash_cents BIGINT NOT NULL DEFAULT 10000000, -- KES 100,000 default
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE', -- ACTIVE | CLOSED
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cashier_shifts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    till_id UUID NOT NULL REFERENCES cashier_tills(id) ON DELETE RESTRICT,
    cashier_user_id UUID NOT NULL,
    opening_float_cents BIGINT NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN', -- OPEN | CLOSED_BALANCED | CLOSED_WITH_VARIANCE
    opened_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    closed_at TIMESTAMP WITH TIME ZONE,
    expected_closing_cash_cents BIGINT,
    actual_counted_cash_cents BIGINT,
    variance_cents BIGINT,
    supervisor_approved_by_user_id UUID
);

CREATE TABLE IF NOT EXISTS cashier_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    shift_id UUID NOT NULL REFERENCES cashier_shifts(id) ON DELETE RESTRICT,
    receipt_number VARCHAR(60) UNIQUE NOT NULL,
    payer_name VARCHAR(150) NOT NULL,
    tender_type VARCHAR(30) NOT NULL, -- CASH_KES | BANKERS_CHEQUE | PDQ_CARD | WALLET_DEBIT
    amount_tendered_cents BIGINT NOT NULL,
    change_given_cents BIGINT NOT NULL DEFAULT 0,
    net_collected_cents BIGINT NOT NULL,
    cheque_number VARCHAR(50),
    bank_code VARCHAR(20),
    pdq_auth_code VARCHAR(50),
    status VARCHAR(20) NOT NULL DEFAULT 'POSTED', -- POSTED | PENDING_CLEARANCE | VOID_REQUESTED | VOIDED
    verification_hash VARCHAR(64) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cashier_safe_drops (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    shift_id UUID NOT NULL REFERENCES cashier_shifts(id) ON DELETE RESTRICT,
    amount_cents BIGINT NOT NULL CHECK (amount_cents > 0),
    dropped_by_user_id UUID NOT NULL,
    received_by_user_id UUID NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cashier_void_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    receipt_id UUID NOT NULL REFERENCES cashier_receipts(id) ON DELETE RESTRICT,
    requested_by_user_id UUID NOT NULL,
    reason TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING', -- PENDING | APPROVED | REJECTED
    approved_by_user_id UUID,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
