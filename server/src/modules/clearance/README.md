# Student Clearance Module

Tracks student clearance checklists across school departments (`feesCleared`, `libraryCleared`, `examsCleared`, `attachmentCompleted`, and `certificateCollected`) and generates leaving certificate payloads once all required items are cleared. For `WITHDRAWAL` clearances, `attachmentCompleted` is automatically skipped.

## Endpoints (`/api/v1/students/clearance`)
- `GET /schools/:schoolId` — List clearance records (supports `clearanceType` and `clearedOnly` filters).
- `GET /schools/:schoolId/:clearanceId` — Retrieve a single clearance record.
- `POST /schools/:schoolId` (or `POST /`) — Open a new clearance record (`MODULE_COMPLETION`, `GRADUATION`, or `WITHDRAWAL`).
- `PATCH /schools/:schoolId/:clearanceId` — Update checklist sign-offs, headteacher report, and remarks; automatically computes `isFullyCleared` and `clearedDate`.
- `GET /schools/:schoolId/:clearanceId/leaving-certificate` — Issue leaving certificate payload (returns `409` if clearance is incomplete).

## Security & Persistence
- Guarded by `JwtAuthGuard` and `resolveSchoolScopeAndPermission` (`student.read` for reads/certificates, `student.update` for create/checklist updates).
- Uses explicit `@Inject(...)` NestJS DI and persists atomically via `flushClearanceState()` in `DarasaDatabase` (SQL schema reference: `server/docs/0021_additional_features.sql`).

## Files & UI
- Files: `clearance.module.ts`, `clearance.controller.ts`, `clearance.service.ts`, `clearance.repository.ts`, `clearance.schema.ts`, `clearance.types.ts`, `index.ts`.
- Frontend: `/app/students/clearance` (`client/src/pages/StudentClearancePage.tsx`), mounted under **Students → Clearance**.
- Related modules: [Students](../students/README.md), [Library](../library/README.md), [Finance](../finance/README.md).
