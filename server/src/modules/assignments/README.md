# Assignments Module

Tenant- and campus-scoped coursework module for daily homework, classwork, projects, CBC activities, and holiday assignments. Strictly excludes exams, CATs, and report-card mean/ranking logic.

## Phases Implemented

- **Phase 1 (Core CRUD & RBAC)**: Draft/publish/close lifecycle, composite FK isolation, `digital` / `physical` / `no_submission` modes, `none` / `feedback_only` / `rubric` / `scored` evaluation integrity, student & linked-parent read views.
- **Phase 2 (Storage, Submissions & Review)**: `assignment_attachments` & `submission_attachments`, HMAC-SHA256 presigned PUT/GET URLs (allowlisted MIME types, school upload limit, 5-min TTL, server-side `schools/{schoolId}/...` prefix), student digital submit/resubmit & `no_submission` completion, teacher roster, bulk review, individual review with strict evaluation guardrails, late waivers, orphan storage key queue.
- **Phase 3 (Settings, Workload, Analytics & Workers)**: Lazily defaulted `assignment_settings`, `GET/PATCH /api/v1/assignments/settings`, homework overload check (`GET /api/v1/assignments/workload-check`) + `workloadWarning` on create/update, role-scoped analytics (`overview`, `class-workload`), `Africa/Nairobi` quiet hours, idempotent `assignment_notification_logs`, consolidated parent overdue digest, weekly orphan cleanup.
- **Phase 4 (Audit Trail, Reassignment, Exports & CBC Portfolio)**: Immutable append-only `assignment_audit_logs`, teacher cover/reassignment (`POST /api/v1/assignments/:id/reassign`), mid-term roster sync listener (`student.enrolled_in_section`, `student.transferred_section`), streaming CSV term summary export (`GET /api/v1/assignments/exports/term-summary.csv` with formula-injection protection and EAT timestamps), `?holidayOnly=true` filters, CBC portfolio endpoints, and `closeTermAssignments`.

## Route Ordering Note

`AnalyticsController` and `SubmissionsController` are registered before `AssignmentsController` in `AssignmentsModule` so static paths (`settings`, `workload-check`, `analytics/*`, `uploads/presign`, `attachments/*`, `exports/term-summary.csv`) never collide with `assignments/:id`.

## Module Boundaries

Do **not** re-export NestJS module/controller classes from `index.ts` so pure `tsx --test` suites can import services without decorator compilation requirements.
