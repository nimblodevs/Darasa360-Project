# Library Management Module

Handles catalog management (CBC / 8-4-4 / IGCSE textbooks, storybooks, references), physical copy accession & barcode tracking, borrow policies, circulation (issue, rapid barcode scan-return, renew, mark lost, waive fine), bulk termly textbook issuance, FIFO reservation holds (48-hour pickup window), printable PDF barcode labels & issuance sheets, and student/staff exit clearance hooks.

## Domain Events Emitted
- `library.fine_assessed` — Student overdue fine or lost-book replacement billed to Finance.
- `library.staff_recovery_requested` — Staff overdue fine or lost-book recovery routed to Payroll.
- `library.book_overdue` — Emitted when clearance check finds active/overdue items.

## Domain Events Consumed
- `hr.exit_clearance_requested` — Checks staff library clearance status during offboarding.
