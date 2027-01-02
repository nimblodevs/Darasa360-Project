# Inventory Management Module

Pure multi-campus inventory, asset custody, and Weighted Average Cost (WAC) valuation module decoupled from Procurement.

## Domain Events Consumed
- `procurement.grn_approved` — Automatically credits store balances, updates WAC, creates FEFO batches, and appends `PROCUREMENT_RECEIPT` movements.
- `hr.exit_clearance_requested` — Verifies staff have returned all assigned serialized assets before final payroll settlement.

## Domain Events Emitted
- `inventory.department_issued` — Posts DR `5310`/`5320`/`5330` departmental expense / CR `1310` Stores Inventory to General Ledger.
- `inventory.stocktake_adjusted` — Posts shrinkage or surplus adjustments against `5390` / `1310` on maker-checker stocktake approval.
- `inventory.low_stock_alert` — Alerts procurement when stock reaches or falls below reorder level.
