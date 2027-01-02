# Exams & Report Card Print Bundles Module

Implements Phase 3 (Cached Individual Report Card PDFs with QR Verification & Fee Clearance Gate) and Phase 4 (Async Bulk Class/Stream Duplex-Safe Print Bundles & Archival ZIP).

## Structure
- `exams.types.ts` — Template, bulk job, exam cycle summary, and public verification types.
- `exams.schema.ts` — Zod validation schemas.
- `exams.repository.ts` — Tenant-scoped repository over `DarasaDatabase`.
- `report-card-storage.ts` — Path-confined local storage adapter with HMAC-signed download URLs.
- `report-card-pdf.service.ts` — `pdf-lib` + `qrcode` renderer, duplex-safe merger, and ZIP archiver.
- `bulk-report-pdf.worker.ts` — Bounded concurrency (`3`) queue worker (`exams.bulk_merge_report_cards`).
- `exams.service.ts` — RBAC, fee clearance gate, cache-first rendering, verification, and bundle orchestration.
- `exams.controller.ts` — Authenticated `/api/v1/exams/*` and public `/api/v1/public/verify-report/:verificationHash` endpoints.
- `exams.module.ts` — NestJS module registration.

## Related Modules & UI
- Frontend: `/app/exams` (`ExamMarksPage.tsx`), `/app/report-cards` (`ReportCardBundlesPage.tsx`), and public `/verify-report/:hash` (`VerifyReportCardPage.tsx`).
- School-Based Assessments (CBC projects, practicals, portfolios, and KNEC CSV exports) live in [KNEC CBA](../cba/README.md).
