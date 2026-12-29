# Attendance Module

Implements multi-campus roll-call sessions, parent leave-note prefill, idempotent register submission with lock window & admin override auditing, instant SMS/Push absence/late alerts, gate late arrival & checkout updates, campus morning cutoff escalation monitoring, chronic absenteeism analytics, and memory-safe streaming term register CSV exports.

## Boundaries

- Owns `attendance_settings`, `school_calendar_exceptions`, `attendance_sessions`, `attendance_records`, and `attendance_audit_logs`.
- Cross-module imports use barrel exports (`../parent/index.ts`, etc.) only.
