# Promissory Notes Module

Tracks parent fee payment promises with future due dates, automatically flags overdue `PENDING` notes, records partial or full settlement payments, and transitions notes to `HONOURED` when the promised amount is fully paid.

## Status Lifecycle
`PENDING` → `HONOURED` (when `amountPaidCents >= amountPromisedCents`) | `OVERDUE` (auto-flagged past `promisedPaymentDate`) | `CANCELLED`

## Endpoints (`/api/v1/finance/promissory-notes`)
- `GET /schools/:schoolId` — List promissory notes and summary KPIs (supports `status` and `studentId` filters).
- `POST /schools/:schoolId` (or `POST /`) — Create a promissory note with parent contact details, promised amount (KES cents), and due date.
- `POST /schools/:schoolId/:noteId/payments` — Record a partial or full payment against a note and auto-reconcile status.
- `PATCH /schools/:schoolId/:noteId/status` — Update note status (e.g. `CANCELLED`, `PENDING`, `HONOURED`, `OVERDUE`).

## Security & Persistence
- Guarded by `JwtAuthGuard` and `resolveSchoolScopeAndPermission` (`finance.read` for reads, `finance.manage` for writes/payments/status updates).
- Uses explicit `@Inject(...)` NestJS DI and persists atomically via `flushPromissoryState()` in `DarasaDatabase` (SQL schema reference: `server/docs/0021_additional_features.sql`).

## Files & UI
- Files: `promissory.module.ts`, `promissory.controller.ts`, `promissory.service.ts`, `promissory.repository.ts`, `promissory.schema.ts`, `promissory.types.ts`, `index.ts`.
- Frontend: `/app/finance/promissory-notes` (`client/src/pages/PromissoryNotesPage.tsx`), mounted under **Finance & Fees → Promissory Notes**.
- Related modules: [Finance](../finance/README.md), [Billing](../billing/README.md).
