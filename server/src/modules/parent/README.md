# Parent Module

Aggregation-first, guardian-scoped portal over Darasa360° student, academic, assignment, attendance, finance, leave, pickup, and circular domains.

## Core Files
- `parent.types.ts` — Domain models for `parent_profiles`, `parent_student_links`, `student_attendance`, `report_cards`, `parent_leave_requests`, `authorized_pickups`, `announcements`, `announcement_acknowledgments`, and `parent_notification_logs`.
- `parent.schema.ts` — Zod validation schemas for all Admin, Teacher, Gate Security, and Parent API endpoints.
- `parent.repository.ts` — Multi-tenant persistence queries and mutations backed by `DarasaDatabase`.
- `parent.policy.ts` — Reusable `verifyGuardianLink` authorization guard and RBAC policy helpers (`school_admin`, `campus_admin`, `teacher`, `gate_security`, `parent`).
- `parent.service.ts` — Batched family dashboard aggregation, sibling-aware linking, child deep-dive, attendance, report cards, leave requests, pickups, and circulars.
- `parent-pdf.service.ts` — Tamper-evident signed Helvetica PDF report card generator.
- `parent.worker.ts` — Bilingual (`en` / `sw`) leave alert dispatcher, EAT quiet-hours enforcement (`20:00`–`06:30`), and Friday 17:00 Weekly Family Summary Worker.
- `parent.controller.ts` — NestJS REST endpoints under `/api/v1/*`.
- `parent.module.ts` & `index.ts` — NestJS module registration and public module barrel exports.
