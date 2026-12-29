# Billing Module

Owns school fee schedules (`PRO_RATABLE`, `TRACK_SPECIFIC`, `NON_REFUNDABLE` vote heads), term standard and supplemental invoices, immutable credit notes, student credit balances, and payment receipts, plus idempotent event-driven workers reacting to `TermEnrollmentCreated`, `TermEnrollmentStatusChanged`, and `PlacementReassigned`.
