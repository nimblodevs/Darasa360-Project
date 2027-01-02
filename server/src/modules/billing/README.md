# Billing Module

Owns school fee schedules (`PRO_RATABLE`, `TRACK_SPECIFIC`, `NON_REFUNDABLE` vote heads), term standard and supplemental invoices, immutable credit notes, student credit balances, and payment receipts, plus idempotent event-driven workers reacting to `TermEnrollmentCreated`, `TermEnrollmentStatusChanged`, and `PlacementReassigned`.

## Endpoints (`/api/...`)
- `GET /schools/:schoolId/billing/fee-schedules` — List school fee schedules and currency.
- `POST /schools/:schoolId/billing/fee-schedules` — Create a fee schedule.
- `PATCH /billing/fee-schedules/:scheduleId` — Update a fee schedule.
- `DELETE /billing/fee-schedules/:scheduleId` — Remove a fee schedule.
- `GET /schools/:schoolId/billing/ledger` — Query school billing ledger.
- `GET /students/:studentId/billing` — View a student's invoices, payments, and credit balance.
- `POST /term-enrollments/:termEnrollmentId/invoice` — Generate an invoice for a term enrollment.
- `POST /invoices/:invoiceId/payments` — Record a payment against an invoice.
- `POST /invoices/:invoiceId/credit-notes` — Issue a manual credit note.
- `PATCH /credit-balances/:balanceId` — Update a student credit balance.

## Security & Files
- Guarded by `JwtAuthGuard` and `resolveSchoolScopeAndPermission` (`finance.read`, `finance.manage`, `settings.finance.read`, `academic.read`).
- Uses explicit `@Inject(...)` NestJS DI (`TOKENS.DB`, `TOKENS.BILLING`, `TOKENS.ACADEMICS`, `TOKENS.AUTHZ`, `TOKENS.MEMBERSHIPS`).
- Files: `billing.module.ts`, `billing.controller.ts`, `billing.service.ts`, `billing.repository.ts`, `billing.schema.ts`, `billing.types.ts`, `index.ts`.

## Related Modules & UI
- Frontend: `/app/finance/fee-schedules`, `/app/finance/credit-notes`, `/app/finance/wallets` (`client/src/pages/FinancePage.tsx`).
- Related modules: [Finance](../finance/README.md), [Promissory Notes](../promissory/README.md), [General Ledger](../ledger/README.md).
