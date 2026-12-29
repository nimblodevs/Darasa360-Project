# Darasa360° Backend Architecture & Design (`server/Design.md`)

Architectural reference grounded in `server/src/`.

## 1. High-Level Architecture

Darasa360° uses a **modular monolith** built on **NestJS 12 + Fastify 5**, serving both the REST API (`/api/*`) and the compiled SPA (`client/dist`) from a single Node.js 22 process bound to `0.0.0.0:3000`.

```text
HTTP Request
   │
   ▼
Fastify + @fastify/helmet (frameguard off for iframe, nosniff, strict-origin referrer)
   │
   ├── onRequest hooks: x-request-id propagation, Permissions-Policy, SPA fallback
   ├── GlobalExceptionFilter (standardized ErrorEnvelope)
   ├── RequestIdInterceptor
   ├── JwtAuthGuard + AuthzContext resolution (org | school | campus | role)
   │
   ▼
Domain Modules (src/modules/*) — strict index.ts contracts
   ├── Identity / Auth / Authz / RBAC / Memberships / Organizations / Platform
   ├── Students / Staff / Admissions / Academics / Assignments / Attendance
   ├── Billing / Finance (voteheads, invoices, payments, fee clearance settings)
   ├── Parent (guardian links, portal, leave notes, pickups, announcements)
   ├── Exams (report card PDFs, caching, QR verification, bulk print bundles)
   └── Audit / Mail / Settings / Isolation / OpenAPI / System
   │
   ▼
Core Runtime (src/core/)
   ├── DarasaDatabase (transactional in-memory + atomic JSON store in dev)
   ├── PostgresClient (Drizzle ORM + SQL migrations 0001..0009 when configured)
   ├── DomainEventBus & SlidingWindowRateLimiter
   └── ReportCardStorageService (confined local store + HMAC-signed URLs)
```

## 2. Tenancy & Authorization Model

Hierarchy: **`Organization → School → Campus`**

- Authenticated requests pass:
  - `Authorization: Bearer <accessToken>`
  - `x-darasa-context: <organizationId>|<schoolId>|<campusId>`
  - `x-darasa-active-role: <roleKey>`
- `AuthzContext` carries verified `userId`, `organizationId`, `schoolId`, `campusId`, `authorizedCampusIds`, `scope`, `roleKeys`, `permissions`, and `isPlatformAdmin`.
- **RBAC tiers**:
  - `platform_admin`: cross-organization administration.
  - `organization_admin` / `school_admin`: school-wide access; bypasses fee clearance gate unconditionally for printing.
  - `campus_admin`: strictly confined to `authorizedCampusIds`; bypasses fee clearance gate unconditionally for printing.
  - `teacher` / `gate_security`: task-scoped campus permissions.
  - `parent`: requires verified active `parent_student_links` record with granular flags (`canViewAcademics`, `canViewFinance`, `isAuthorizedPickup`).
  - `student`: self-only access (`student.userId === ctx.userId`).

## 3. API & Error Conventions

- **Global Prefix**: `/api` (versioned routes use `@Controller('v1/...')` → `/api/v1/...`).
- **Validation**: Every request body, query object, and UUID route param is parsed with Zod.
- **Standard Error Envelope** (`formatErrorEnvelope`):
  ```json
  {
    "error": {
      "code": "FEE_CLEARANCE_REQUIRED",
      "message": "Fee clearance is required before downloading this report card...",
      "requestId": "uuid",
      "details": {
        "outstandingBalance": 10000,
        "threshold": 1000,
        "currency": "KES"
      }
    }
  }
  ```
- **Correlation**: Every response returns `x-request-id` matching structured Pino logs and append-only audit log entries.

## 4. Data Persistence Strategy

- **Development / Single-Container Preview**: `DarasaDatabase` enforces relational uniqueness, composite foreign-key checks, RLS filtering (`AsyncLocalStorage`), transactional rollback (`deepClone` snapshot), and atomic persistence (`write temp → rename`) to `server/data/darasa360-store.json`.
- **Production PostgreSQL**: `PostgresClient` supports standard `postgres` and `@neondatabase/serverless` drivers with checksummed SQL migrations in `server/docs/0001..0009_*.sql`.
- **Module-owned State Slices**: `finance` and `exams` persist dedicated slices (`templates`, `bulkJobs`, `studentInvoices`, `schoolFinanceSettings`) through their repositories.

## 5. Report Card PDF, Caching & Bulk Bundle Design (`modules/exams`)

### Individual Report Cards (Phase 3)
1. **RBAC**: `school_admin`, `campus_admin` (campus-scoped), `parent` (`verifyGuardianLink({ requireAcademics: true })`), or `student` (self).
2. **Fee Clearance Gate**: Enforced for `parent` and `student` only when `schoolFinanceSettings.requireFeeClearanceForReportCard === true` and unpaid invoice balance exceeds `feeClearanceThreshold`. Returns `403 FEE_CLEARANCE_REQUIRED` with `outstandingBalance`. Admins bypass unconditionally.
3. **Cache-First Rendering**:
   - Key format: `schools/{schoolId}/report-cards/{cycleId}/{studentId}.pdf`
   - Cache HIT when file exists and `templateVersionRendered === template.version` (`X-Report-Cache: HIT`, sub-10ms disk serve).
   - Cache MISS renders an A4 PDF via pure-JS `pdf-lib` with auto-pagination, template version badge, HMAC verification hash, and embedded scannable QR code PNG via `qrcode`.
4. **Public Verification**: `GET /api/v1/public/verify-report/:verificationHash` is rate-limited (`30 req/min/IP`), compares hashes with `crypto.timingSafeEqual`, and returns only non-PII authenticity metadata.

### Bulk Class/Stream Print Bundles (Phase 4)
1. `POST /api/v1/exams/cycles/:cycleId/report-cards/bulk-pdf` returns **`202 Accepted`** with `{ jobId, queue: 'exams.bulk_merge_report_cards' }`.
2. `BulkReportPdfWorker` sorts published learners alphabetically (tie-breaking on admission number), loads cached PDFs or renders missing ones in bounded concurrency batches (`concurrency = 3`).
3. `pdf-lib` merges all buffers in order; when `duplexSafe: true` (default), inserts a clean blank verso page after odd-page report cards (except the last learner) so double-sided duplex printing never combines two students on one sheet.
4. Optionally packages individual PDFs into a sanitized STORE-mode archival ZIP using Node 22 built-in `zlib.crc32`.
5. Saves artifacts to `schools/{schoolId}/report-bundles/{cycleId}-{classSectionId}.{pdf,zip}` and records an admin notification with time-limited HMAC-signed download URLs.

## 6. Security & Observability

- **Headers**: `@fastify/helmet` with `nosniff`, `strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`. `frameguard` is disabled specifically for AI Studio iframe hosting.
- **CORS**: Explicit origin allowlist from `CORS_ORIGINS`; never wildcard on authenticated routes.
- **Rate Limiting**: `SlidingWindowRateLimiter` protects login/auth routes and public report verification.
- **Audit Trail**: Append-only `AuditService.record()` with automatic redaction of passwords, tokens, and 2FA secrets.
- **Verification**: Security posture is validated with Burp Suite and OWASP ZAP as documented in the root `README.md`.
