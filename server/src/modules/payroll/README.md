# Payroll Module (`payroll`)

Complete Kenyan 2026 Payroll Engine & Disbursement Suite for Darasa360°.

## Architecture & Pure Engines
- `engines/proration.engine.ts` — `ACTUAL_CALENDAR_DAYS` & `FIXED_30_DAYS` proration for mid-month hires, exits, and unpaid leave.
- `engines/statutory-kenya.engine.ts` — Pure integer-cent 2026 Kenya computation: NSSF Year 4 (Tier I 9,000 / Tier II 108,000 with Tier II opt-out support), SHIF 2.75% (KES 300 floor), AHL 1.5%+1.5%, combined NSSF+RBA cap (lowest of actual, 30%, KES 30k/mo), Post-Retirement Medical Fund (KES 15,000/mo pre-tax), mortgage interest (KES 30k/mo), NCPWD disability exemption (KES 150k/mo), 2026 PAYE brackets, personal & insurance reliefs, and NITA KES 50/employee.
- `engines/deduction-ledger.engine.ts` — Declining-balance staff loan and salary advance recovery scheduler.
- `engines/export.engine.ts` — Formula-safe CRLF bank EFT/RTGS CSV generators (`KCB_IBANK`, `EQUITY_EAZZYBIZ`, `COOP_NET`, `CBK_GENERIC`), headerless KRA iTax P10 (Sheet B 19-col & Sheet M AHL 6-col), NSSF SF24, SHA/SHIF CSV, Node 22 `zlib.crc32` ZIP bundler, and annual P9A-vs-P10 audit cross-checker.
- `engines/payslip-pdf.engine.ts` — Pure-JS `pdf-lib` + `qrcode` A4 Payslip (with masked bank account, optional immutable PNG signature, and QR verification code) and Landscape A4 KRA Form P9A (Columns A–L).

## Security & Governance
- AES-256-GCM encryption for bank accounts, M-Pesa phone numbers, NSSF, SHA, and HELB account numbers; masked in UI responses and PDFs; redacted in logs and audit records.
- Segregation of duties: `hr_officer`, `bursar`, and `campus_admin` prepare & submit; `school_admin` / `organization_admin` return, approve, mark paid, void, handle bounces/reissues, and finalize reconciliation.
- Synchronous atomic General Ledger integration (`PAYROLL_ACCRUAL`, `PAYROLL_PAYMENT`, `PAYROLL_REVERSAL`, `PAYROLL_REMITTANCE`) inside DB transactions.
- Async bounded-concurrency (`concurrency = 3`) worker for tamper-evident PDF payslip rendering on `PAID` and `REISSUED`.
- Public QR verification endpoint (`/v1/public/verify-payslip/:verificationHash`) rate-limited and leak-free.
