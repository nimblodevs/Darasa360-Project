# Procurement Management Module

Audit-grade Kenyan school procurement governance covering supplier KYC (KRA PIN, eTIMS, TCC expiry control), votehead budget encumbrances, requisitions, competitive RFQs (default KES 50,000 three-quote threshold), maker-checker Local Purchase Orders (LPOs) with tamper-evident SHA-256 PDFs, Goods Received Notes (GRNs), three-way matching (LPO <-> GRN <-> KRA eTIMS Invoice), and Kenyan WHT calculation (2%, 3%, 5%).

## Event Bus Integration
- Emits `procurement.lpo_approved` when an LPO passes maker-checker approval and locks budget encumbrance.
- Emits `procurement.grn_approved` when goods are accepted, triggering Inventory stock receipt and Weighted Average Cost (WAC) recalculation.
- Emits `procurement.invoice_matched` when an eTIMS invoice passes three-way match, posting GL accrual (`DR 1310/5410`, `CR 2210`, `CR 2220`).
- Emits `procurement.vendor_paid` when payout is confirmed via EFT or M-Pesa B2B (`DR 2210`, `CR 1110`).
