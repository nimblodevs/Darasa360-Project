# Finance Module

Tenant-scoped double-entry-aligned school finance module covering Phases 1–4 of the Darasa360° Finance blueprint, with Safaricom M-Pesa live integration intentionally deferred behind an adapter seam.

## Capabilities
- **Phase 1 — Voteheads, Fee Structures & Bulk Invoicing**: Priority-ordered voteheads, day/boarding multi-campus fee structures (`draft -> published`), optional votehead opt-ins, sequential invoice numbering (`INV-{YEAR}-T{TERM}-{SEQ}`), idempotent bulk generation with carry-forward arrears and prior overpayment auto-credit, and guardian/student read-only summaries.
- **Phase 2 — Channels, Payments & Suspense**: AES-256-GCM encrypted channel credentials (strictly masked on read), manual Cash/Cheque/Bank Slip recording, priority auto-allocation (`dueDate ASC`, carry-forward first, then `allocationPriority ASC`), idempotent webhook ingestion with suspense parking (`unallocated`), and deferred M-Pesa STK Push / Ratiba standing orders (`503 MPESA_NOT_ENABLED`).
- **Phase 3 — Bursaries, Maker-Checker & PDF Receipts**: Atomic bulk bursary voucher splitting, Maker-Checker dual approval (`school_admin` only, self-approval blocked), payment reversal unwinding allocations and surplus credit, append-only immutable audit logs, and zero-dependency HMAC-SHA256 verifiable PDF receipts and statements.
- **Phase 4 — Reporting, Reminders & Exports**: Overview KPIs, exact-cent votehead collections, aged arrears (`0-30d | 31-60d | 60d+`), EOD summaries, quiet-hours-aware multi-child consolidated fee reminders (skipping active Ratiba payers), and formula-injection-neutralized streaming CSV exports.

## Security Boundaries
- `teacher` role is strictly blocked (`403`) across all Finance endpoints.
- Parent endpoints verify active guardian-to-student linkage in the same school.
- Webhook endpoints require `MPESA_WEBHOOK_SECRET` (timing-safe match) and return `503 MPESA_NOT_ENABLED` while M-Pesa is deferred.
- Channel secrets are encrypted at rest with AES-256-GCM and never returned by API responses.

## Related Modules
- [Billing](../billing/README.md) — Fee schedules, term invoices, credit notes, and student credit balances.
- [Promissory Notes](../promissory/README.md) — Parent fee payment promises, overdue tracking, and partial/full settlement.
- [General Ledger](../ledger/README.md) — Double-entry chart of accounts, journals, and financial statements.
- [Cashier](../cashier/README.md) & [Wallet](../wallet/README.md) — Teller shift/POS and stored-value wallet starter scaffolds.
