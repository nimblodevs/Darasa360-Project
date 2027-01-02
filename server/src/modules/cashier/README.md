# Cashier Module

> **Implementation Status:** Backend starter scaffold (`0020_cashier.sql` defines the target PostgreSQL schema). Runtime endpoints currently require explicit `@Inject(...)` DI decorators, auth guards, and persistence wiring against `DarasaDatabase` before production use.

Designed for banking-grade teller shift accountability in multi-campus Kenyan schools, covering cash drawer limits, multi-tender receipting (`CASH_KES`, `BANKERS_CHEQUE`, `PDQ_CARD`, `WALLET_DEBIT`), mid-day safe drops, maker-checker voids/reversals, and blind end-of-day Z-report reconciliation.

## Current Endpoints (`/api/v1/cashier`)
- `POST /receipts/fee-payment` — Prototype fee receipt creation with change calculation and SHA-256 verification hash (`BANKERS_CHEQUE` flagged `PENDING_CLEARANCE`).
- `POST /shifts/:shiftId/blind-close` — Prototype blind shift close response.

## Files
- `cashier.module.ts` — NestJS module registration.
- `cashier.controller.ts` — `/v1/cashier` REST controller scaffold.
- `cashier.service.ts` — Receipt tender validation and blind-close calculation stub.
- `cashier.repository.ts` — Repository placeholder.
- `cashier.schema.ts` — Validation schema definitions.
- `cashier.types.ts` — Shift, tender, and receipt DTO/type definitions.
- `index.ts` — Module barrel exports.

## Related Modules
- [Finance](../finance/README.md), [Wallet](../wallet/README.md), [General Ledger](../ledger/README.md).
