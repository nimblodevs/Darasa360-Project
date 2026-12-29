# Server Agent Guidelines (`server/`)

Instructions for AI coding agents and contributors modifying the Darasa360° NestJS + Fastify backend.

## Tech Stack & Entry Points

- **Runtime**: Node.js 22 (ESM, `"type": "module"`, `.ts` extensions in imports)
- **Framework**: NestJS 12 with `FastifyAdapter` (`src/main.ts`, `src/app.module.ts`)
- **Validation**: Zod v4 (`zod`)
- **Logging**: `nestjs-pino` / `pino` (structured JSON logs with `x-request-id` correlation)
- **Database Layer**:
  - Primary dev/runtime store: `DarasaDatabase` (`src/core/db.ts`) with transactional rollback and atomic JSON flush under `server/data/`
  - PostgreSQL / Drizzle ORM (`src/database/`, SQL migrations in `docs/0001..0009_*.sql`)
- **PDF & QR**: `pdf-lib` + `qrcode` (pure-JS, no headless browser binary required)
- **API Docs**: `@nestjs/swagger` served at `/api/docs` (non-production)

## Mandatory Architecture Rules (Enforced by CI)

`npm --prefix server run test:architecture` executes `src/core/boundaryCheck.ts` and fails if any rule is violated:

1. **Required files in every module** (`src/modules/<name>/`):
   - `<name>.module.ts`
   - `<name>.repository.ts`
   - `<name>.schema.ts`
   - `README.md`
   - `index.ts` (public contract)
2. **Strict cross-module import boundary**:
   - Module `X` may **only** import from module `Y` through `../<Y>/index.ts` (or `events/*` payload types). Never reach into private internal files of another module.
3. **`src/common/` isolation**:
   - Files in `src/common/` must **never** import from `src/modules/`. Use DI string/symbol tokens in `src/common/constants/tokens.ts`.
4. **No shared monolith schema/types**:
   - Own Zod schemas and TypeScript domain types inside each module.

## Adding or Modifying a Module

1. Define DI tokens in `src/common/constants/tokens.ts`.
2. Wire instances and providers/exports in `src/core/core.module.ts`.
3. Import the NestJS module in `src/app.module.ts`.
4. Keep controllers thin: validate with Zod, extract auth context via `getAuthContext(req)`, delegate business logic to the module service.
5. Note global prefix is `api` (`app.setGlobalPrefix('api')`), so `@Controller('v1/exams')` mounts at `/api/v1/exams`.

## Security & Reliability Standards

1. **Auth & Tenancy on Every Protected Route**
   - Guard protected controllers with `@UseGuards(JwtAuthGuard)`.
   - Verify `organizationId`, `schoolId`, and `campusId` scoping on every read and mutation. Never trust client-supplied tenant IDs without checking `AuthzContext`.
   - Use `verifyGuardianLink()` from `modules/parent/index.ts` for parent-to-student access.
   - Public endpoints must live on a dedicated unguarded controller, apply `SlidingWindowRateLimiter`, validate inputs strictly, and return minimal non-PII responses.
2. **Secrets & Cryptography**
   - Read secrets strictly from `process.env` / `ConfigService` with ephemeral `crypto.randomBytes(32)` fallbacks in non-production (never hardcode secrets).
   - Compare signatures, tokens, and verification hashes using `crypto.timingSafeEqual`.
   - Keep audit records append-only via `AuditService.record(...)` (`entityType`, `entityId`, `campusId`, `requestId`).
3. **File Storage & Path Confinement**
   - Validate storage keys against an explicit allowlist regex.
   - Resolve paths with `path.resolve(baseDir, normalized)` and verify `resolved.startsWith(baseDir + path.sep)`.
   - Sanitize archive entry names (e.g., ZIP creation) against `..`, `/`, and `\`.
4. **Error Handling**
   - Throw `ApiError(statusCode, code, message, details?)` from `src/core/errors.ts`. (Note: the property is `statusCode`, not `status`.)
   - Never expose stack traces, passwords, or internal tokens in API errors or logs.
5. **Runtime Compatibility**
   - Avoid native addons requiring `node-gyp` or headless browser binaries in the AI Studio slim Node container.
   - Note `src/main.ts` returns `501` for legacy `/api/finance/*` and `/api/attendance/*` prefixes — versioned module routes live under `/api/v1/...`.

## Verification Commands

```bash
npm --prefix server run lint                                              # tsc --noEmit
npm --prefix server run test:architecture                                 # module boundary check
npm --prefix server run build                                             # tsc -p tsconfig.build.json
npx tsx --tsconfig server/tsconfig.json --test server/test/exams/report-cards.spec.ts
```
