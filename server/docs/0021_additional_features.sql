-- Migration: 0021_additional_features.sql
-- Description: Promissory Notes, Student Clearance & Leaving Certificates, and KNEC CBA Assessment tables

CREATE TABLE IF NOT EXISTS promissory_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    student_id UUID NOT NULL,
    parent_name VARCHAR(150) NOT NULL,
    parent_phone VARCHAR(50) NOT NULL,
    amount_promised_cents BIGINT NOT NULL CHECK (amount_promised_cents > 0),
    promised_payment_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING', -- PENDING | HONOURED | OVERDUE | CANCELLED
    remarks TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS student_clearances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    student_id UUID NOT NULL,
    clearance_type VARCHAR(30) NOT NULL, -- MODULE_COMPLETION | GRADUATION | WITHDRAWAL
    fees_cleared BOOLEAN NOT NULL DEFAULT false,
    library_cleared BOOLEAN NOT NULL DEFAULT false,
    attachment_completed BOOLEAN NOT NULL DEFAULT false,
    exams_cleared BOOLEAN NOT NULL DEFAULT false,
    certificate_collected BOOLEAN NOT NULL DEFAULT false,
    headteacher_report TEXT,
    cleared_date DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cba_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    grade_level VARCHAR(20) NOT NULL,
    academic_year VARCHAR(10) NOT NULL,
    term VARCHAR(20) NOT NULL,
    learning_area VARCHAR(100) NOT NULL,
    assessment_type VARCHAR(40) NOT NULL, -- PROJECT | PRACTICAL | WRITTEN_TEST | PORTFOLIO | OBSERVATION
    out_of INT NOT NULL DEFAULT 100,
    title VARCHAR(150),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cba_scores (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    assessment_id UUID NOT NULL REFERENCES cba_assessments(id) ON DELETE CASCADE,
    student_id UUID NOT NULL,
    score DECIMAL(5,2) NOT NULL,
    performance_level VARCHAR(5) NOT NULL, -- EE | ME | AE | BE
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
