# Wallet Module

> **Implementation Status:** Backend starter scaffold (`0019_wallet.sql` defines the target PostgreSQL schema). Runtime endpoints currently require explicit `@Inject(...)` DI decorators, auth guards, and persistence wiring against `DarasaDatabase` before production use.

Designed for banking-grade stored-value student/parent wallets, double-entry immutable ledger postings, pessimistic locks, and canteen/uniform shop POS holds.

## Current Endpoints (`/api/v1/wallet`)
- `GET /accounts/:id` — Prototype wallet account lookup.
- `POST /pos/charge` — Validates positive posting amounts and the zero-sum double-entry invariant (`totalDebit === totalCredit`) before delegating to the repository.

## Files
- `wallet.module.ts` — NestJS module registration.
- `wallet.controller.ts` — `/v1/wallet` REST controller scaffold.
- `ledger-posting.service.ts` — Double-entry balance validator (`LedgerPostingService.postTransaction`).
- `wallet.repository.ts` — Repository placeholder.
- `wallet.schema.ts` — Validation schema definitions.
- `wallet.types.ts` — Wallet account and transaction posting types.
- `index.ts` — Module barrel exports.

## Related Modules
- [Cashier](../cashier/README.md), [Finance](../finance/README.md), [General Ledger](../ledger/README.md).
