-- Migration: 0018_timetable.sql
-- Description: Timetable Management Module tables supporting Kenyan CBC & 8-4-4 structures

CREATE TABLE IF NOT EXISTS timetable_bell_schedules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    campus_id UUID NOT NULL,
    name VARCHAR(100) NOT NULL, -- e.g. "Junior School Bell Schedule (Grades 7-9)"
    education_level VARCHAR(50) NOT NULL, -- PRE_PRIMARY | LOWER_PRIMARY | UPPER_PRIMARY | JUNIOR_SCHOOL | SENIOR_SCHOOL
    is_default BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS timetable_periods (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    bell_schedule_id UUID NOT NULL REFERENCES timetable_bell_schedules(id) ON DELETE CASCADE,
    period_order INT NOT NULL,
    code VARCHAR(20) NOT NULL, -- e.g. "P1", "BREAK", "LUNCH", "P2"
    period_type VARCHAR(30) NOT NULL, -- LESSON | ASSEMBLY | BREAK | LUNCH | PREP_GAMES
    day_of_week INT NOT NULL, -- 1 = Monday .. 5 = Friday, 6 = Saturday
    start_time VARCHAR(5) NOT NULL, -- "08:00"
    end_time VARCHAR(5) NOT NULL -- "08:40"
);

CREATE TABLE IF NOT EXISTS timetable_rooms (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    campus_id UUID NOT NULL,
    code VARCHAR(50) NOT NULL,
    name VARCHAR(100) NOT NULL,
    room_type VARCHAR(30) NOT NULL, -- HOMEROOM | SCIENCE_LAB | COMPUTER_LAB | WORKSHOP | HALL
    capacity INT NOT NULL DEFAULT 40,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS timetable_subject_allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    campus_id UUID NOT NULL,
    academic_year VARCHAR(20) NOT NULL,
    term_id UUID NOT NULL,
    class_section_id UUID NOT NULL, -- stream ID from academics
    subject_id UUID NOT NULL,
    teacher_staff_id UUID NOT NULL,
    lessons_per_week INT NOT NULL DEFAULT 5,
    double_periods_per_week INT NOT NULL DEFAULT 0,
    required_room_type VARCHAR(30), -- nullable
    split_group_code VARCHAR(30), -- e.g. "GROUP_A", "CRE", "IRE"
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS timetables (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    campus_id UUID NOT NULL,
    academic_year VARCHAR(20) NOT NULL,
    term_id UUID NOT NULL,
    version_number INT NOT NULL DEFAULT 1,
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT', -- DRAFT | PUBLISHED | ARCHIVED
    published_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS timetable_slots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    timetable_id UUID NOT NULL REFERENCES timetables(id) ON DELETE CASCADE,
    day_of_week INT NOT NULL,
    period_id UUID NOT NULL REFERENCES timetable_periods(id) ON DELETE CASCADE,
    class_section_id UUID NOT NULL,
    subject_id UUID NOT NULL,
    teacher_staff_id UUID NOT NULL,
    room_id UUID REFERENCES timetable_rooms(id) ON DELETE SET NULL,
    is_double_period_continuation BOOLEAN NOT NULL DEFAULT false,
    split_group_code VARCHAR(30)
);

CREATE TABLE IF NOT EXISTS timetable_substitutions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    school_id UUID NOT NULL,
    substitution_date DATE NOT NULL,
    slot_id UUID NOT NULL REFERENCES timetable_slots(id) ON DELETE CASCADE,
    absent_teacher_staff_id UUID NOT NULL,
    cover_teacher_staff_id UUID NOT NULL,
    reason VARCHAR(50) NOT NULL, -- APPROVED_LEAVE | SICK_OFF | OFFICIAL_DUTY
    status VARCHAR(20) NOT NULL DEFAULT 'PROPOSED', -- PROPOSED | CONFIRMED
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
