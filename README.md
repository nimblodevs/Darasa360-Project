# Darasa360°

Multi-tenant school management architecture built as an npm workspaces monorepo with a **React + Vite** client (`client/`) and a **NestJS + Fastify** modular monolith server (`server/`).

## Repository Structure

```text
.
├── client/                  # React 19 + Vite + Tailwind CSS v4 SPA
│   ├── src/                 # Pages, components, contexts, API client
│   ├── Agent.md             # Agent conventions for frontend work
│   ├── Design.md            # Frontend design system & visual tokens
│   └── README.md            # Client guide & UI Laws verification checklist
├── server/                  # NestJS + Fastify modular monolith API (37 modules)
│   ├── docs/                # PostgreSQL SQL migrations (0001..0021)
│   ├── src/                 # Core runtime, common guards, domain modules
│   ├── test/                # Architecture & module test suites
│   ├── Agent.md             # Agent conventions for backend work
│   ├── Design.md            # Backend architecture & API design spec
│   └── src/modules/*/README.md # Per-module documentation
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── package.json             # Workspace scripts
```

## Quick Start

```bash
npm install
npm run dev                  # Builds client/dist and starts API + SPA on port 3000
```

Common workspace scripts:

| Command | Description |
| :--- | :--- |
| `npm run dev` | Builds `client` and starts the single-port server (`0.0.0.0:3000`). |
| `npm run build` | Builds the frontend bundle into `client/dist`. |
| `npm run start` | Starts the NestJS + Fastify server via `tsx`. |
| `npm run lint` | Runs server `tsc`, module-boundary architecture tests, and client `tsc`. |
| `npm --prefix server run build` | Compiles `server/dist` via `tsconfig.build.json`. |
| `npm --prefix server run test:architecture` | Verifies module boundaries and required module structure. |

When `DATABASE_URL` is unset or PostgreSQL is unreachable in development, the server automatically uses its built-in JSON store under `server/data/`. In production (`NODE_ENV=production`), configure all required variables listed in `.env.example`.

## Domain Modules (`server/src/modules/`)

- **Platform & Access**: `auth`, `authz`, `identity`, `memberships`, `organizations`, `platform`, `rbac`, `settings`, `audit`, `mail`, `signatures`, `isolation`, `openapi`, `system`
- **Academics & Learners**: `academics`, `admissions`, `assignments`, `attendance`, `cba` (KNEC SBA & CSV export), `clearance` (department checklists & leaving certificates), `exams`, `parent`, `students`, `timetable` _(backend scaffold)_
- **Finance & Accounting**: `billing`, `cashier` _(backend scaffold)_, `finance`, `ledger`, `payroll`, `promissory`, `wallet` _(backend scaffold)_
- **Operations & HR**: `inventory`, `library`, `procurement` (Internal Purchase Requisitions, RFQs, LPOs, GRNs, eTIMS matching), `staff` (HR, leave, compliance & offboarding), `transport`, `visitors`

> **Note:** Form S11 Kitchen Counter Requisitions are intentionally excluded from this build. `cashier`, `timetable`, and `wallet` currently contain starter scaffolding pending full DI/persistence wiring.

## Key Endpoints

- **Health**: `GET /api/health`, `GET /api/health/ready`
- **API Docs (non-production)**: `GET /api/docs`, `GET /api/docs-json`
- **Auth & Identity**: `POST /api/auth/login`, `GET /api/me/contexts`
- **Academics & KNEC CBA**: `/api/schools/:schoolId/*`, `/api/v1/academics/cba/schools/:schoolId/*`
- **Students & Clearance**: `/api/schools/:schoolId/students/*`, `/api/v1/students/clearance/schools/:schoolId/*`
- **Parent Portal & Report Cards**: `/api/v1/parent/*`
- **Exams & Bulk Print Bundles**: `/api/v1/exams/*`
- **Finance, Billing & Promissory Notes**: `/api/v1/finance/*`, `/api/schools/:schoolId/billing/*`, `/api/v1/finance/promissory-notes/schools/:schoolId/*`
- **General Ledger & Payroll**: `/api/v1/ledger/*`, `/api/v1/payroll/*`
- **Operations**: `/api/v1/library/*`, `/api/v1/inventory/*`, `/api/v1/procurement/*`, `/api/v1/transport/*`, `/api/v1/visitors/*`
- **Public Verification (rate-limited)**:
  - `GET /api/v1/public/verify-report/:verificationHash`
  - `GET /api/v1/public/verify-payslip/:verificationHash`
  - `GET /api/v1/public/verify-lpo/:verificationHash`
- **Signed Bundle Downloads**: `GET /api/v1/exams/report-bundles/download?key=...&expires=...&sig=...`

## Database Migrations (`server/docs/`)

SQL reference migrations run sequentially from `0001_foundation.sql` through `0021_additional_features.sql` (foundation, students, academics, assignments, fee structure builder, parent module, general ledger, payroll, HR leave, timetable, wallet, cashier, promissory notes, student clearance, and KNEC CBA).

---

## Security Testing & Verification (Burp Suite & OWASP ZAP)

> **Authorization Notice:** Run Burp Suite and OWASP ZAP **only** against local, development, or staging environments that you own and are explicitly authorized to test. Never run active scans against production tenants or real student data.

### 1. Burp Suite (Manual & Proxy-Assisted Verification)

#### Proxy & Scope Setup
1. Start Darasa360° locally (`npm run dev`, listening on `http://127.0.0.1:3000`).
2. Configure Burp Proxy listener on `127.0.0.1:8080` and launch Burp's built-in browser (or route a test browser through it with the Burp CA certificate installed).
3. Under **Target → Scope**, add:
   - Include: `http://127.0.0.1:3000` (and your staging origin if applicable).
   - Exclude: `/assets/*`, `*.jpg`, `*.png`, `*.css`, `*.woff2` during API testing to reduce noise.
4. Confirm traffic flows through **Proxy → HTTP history** and inspect response headers (`x-request-id`, `x-content-type-options`, `permissions-policy`, `referrer-policy`).

#### Authenticated Context Headers
Most tenant-scoped routes require these headers in **Repeater** / **Intruder** / **Autorize**:

```http
Authorization: Bearer <accessToken>
x-darasa-context: <organizationId>|<schoolId>|<campusId>
x-darasa-active-role: <roleKey>
```

Retrieve valid context keys via `GET /api/me/contexts` after calling `POST /api/auth/login`.

#### Priority Burp Suite Test Matrix
| Area | What to Test | Expected Result |
| :--- | :--- | :--- |
| **Multi-Tenant Isolation (IDOR)** | Replay `schoolA` user tokens with `schoolB` UUIDs in path params, query params, and `x-darasa-context`. | `403 FORBIDDEN_SCOPE` / `CROSS_TENANT_FORBIDDEN` or `404` — never cross-tenant data. |
| **Campus Scoping** | Replay a `campus_admin` token targeting a student/section on a different campus. | `403 FORBIDDEN_CAMPUS_SCOPE`. |
| **Guardian Link RBAC** | Access `/api/v1/parent/children/:studentId/report-cards` with an unlinked parent, revoked link, or `canViewAcademics: false`. | `403 GUARDIAN_LINK_REQUIRED` / `GUARDIAN_LINK_NOT_ACTIVE` / `FORBIDDEN_ACADEMICS_ACCESS`. |
| **Fee Clearance Gate** | Enable `requireFeeClearanceForReportCard`, then request report card PDFs as `parent`, `student`, `campus_admin`, and `school_admin`. | `parent`/`student` receive `403 FEE_CLEARANCE_REQUIRED` with `outstandingBalance`; admins download `200 OK`. |
| **Signed Download Security** | Tamper with `sig`, expire `expires`, or inject `../` / `%2e%2e` into `key` on `/api/v1/exams/report-bundles/download`. | `400 INVALID_FILE_KEY` or `403 INVALID_DOWNLOAD_SIGNATURE` / `DOWNLOAD_LINK_EXPIRED`. |
| **Public Verification Endpoint** | Send > 30 req/min via Intruder to `GET /api/v1/public/verify-report/:hash`; test invalid/short hashes and verify response fields. | `429 RATE_LIMIT_EXCEEDED` with `Retry-After`; invalid hashes return `404`; valid responses exclude PII (phone, email, national ID, fees). |
| **Auth & Session Hardening** | Test tampered JWTs, expired tokens, missing `Authorization`, and brute-force login attempts. | `401` on invalid/missing tokens; login rate limiter triggers on rapid retries; passwords/secrets never appear in responses or logs. |
| **Injection & Input Validation** | Fuzz UUID params, JSON bodies, search filters, and PDF text inputs (e.g., report card remarks, announcement titles) with SQLi/XSS/control characters. | `400` Zod validation errors; safe JSON serialization; no stack traces in error envelopes. |
| **CORS & Security Headers** | Send `OPTIONS` and `GET` requests with an arbitrary `Origin: https://evil.example`. | No wildcard `Access-Control-Allow-Origin: *` on authenticated endpoints; `X-Content-Type-Options: nosniff` present. |

---

### 2. OWASP ZAP (Automated Baseline & OpenAPI Scans)

#### Desktop GUI Quick Start
1. Open OWASP ZAP and select **Manual Explore** with URL `http://127.0.0.1:3000`.
2. Sign in with dedicated seeded test accounts (`school_admin`, `campus_admin`, `parent`, `student`) so the Sites tree captures authenticated routes.
3. Configure an **Authentication Script** or **Replacer** rule injecting `Authorization: Bearer <token>` and `x-darasa-context: <org>|<school>|<campus>`.
4. Import the live OpenAPI schema from `http://127.0.0.1:3000/api/docs-json` (non-production) via **Import → Import an OpenAPI Definition**.
5. Run **Active Scan** against the local/staging context only, then review **Alerts** by severity (High → Medium → Low → Informational).

#### Docker CLI Scans (Local / CI Staging)

Baseline passive scan against the running frontend & public routes:

```bash
docker run --rm --network host -t ghcr.io/zaproxy/zaproxy:stable \
  zap-baseline.py \
  -t http://127.0.0.1:3000 \
  -I
```

OpenAPI active scan against the non-production API (use a dedicated test token):

```bash
docker run --rm --network host -t ghcr.io/zaproxy/zaproxy:stable \
  zap-api-scan.py \
  -t http://127.0.0.1:3000/api/docs-json \
  -f openapi \
  -z "-config replacer.full_list(0).description=auth \
      -config replacer.full_list(0).enabled=true \
      -config replacer.full_list(0).matchtype=REQ_HEADER \
      -config replacer.full_list(0).matchstr=Authorization \
      -config replacer.full_list(0).replacement='Bearer <TEST_TOKEN>' \
      -config replacer.full_list(1).description=ctx \
      -config replacer.full_list(1).enabled=true \
      -config replacer.full_list(1).matchtype=REQ_HEADER \
      -config replacer.full_list(1).matchstr=x-darasa-context \
      -config replacer.full_list(1).replacement='<ORG_ID>|<SCHOOL_ID>|'"
```

#### Post-Scan Triage & Sign-Off Checklist
- [ ] Zero unresolved **High** or **Critical** alerts across Burp Suite and OWASP ZAP.
- [ ] All **Medium** alerts investigated, fixed, or formally documented with compensating controls.
- [ ] Cross-tenant, cross-campus, and guardian-link IDOR checks pass for every new route.
- [ ] Fee clearance bypass verified **only** for `school_admin` / `campus_admin`, never `parent` / `student`.
- [ ] Signed download URLs reject tampered signatures, expired links, and path traversal payloads.
- [ ] Public verification endpoint rate-limits abuse and leaks zero sensitive PII.
- [ ] Secrets scan confirms no API keys, SMTP passwords, or signing secrets exist in client bundles or git history.
- [ ] Re-run `npm run lint` and targeted security regression tests after any fix.
