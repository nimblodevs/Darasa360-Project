# General Ledger Module (`server/src/modules/ledger`)

School-wide double-entry accounting foundation for Darasa360° supporting:

- Standard Kenyan school Chart of Accounts (`ASSET`, `LIABILITY`, `EQUITY`, `INCOME`, `EXPENSE`)
- Fiscal periods with `OPEN` / `CLOSED` posting locks
- Atomic, balanced (`DR === CR`), idempotent journal postings invoked synchronously inside domain transactions
- Manual & opening-balance journals with maker-checker review (`DRAFT → SUBMITTED → RETURNED → POSTED`) and full reversal entries
- Campus cost-center tagged Trial Balance, Profit & Loss, and Balance Sheet reports with formula-safe CSV export

## Public Contract

Import exclusively from `server/src/modules/ledger/index.ts`.
