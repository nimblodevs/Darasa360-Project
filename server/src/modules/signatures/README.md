# Digital Signatures Module

Provides private, auditable staff signature capture, grayscale thresholding (`150–230`), rotation, revocation, and immutable resolution for issued finance receipts and published report cards.

## Security & Audit Guarantees
- **No public URLs**: PNG binaries are stored under `data/private-signatures/` outside static web roots and streamed strictly through authenticated endpoints with `Cache-Control: private, no-store`.
- **Audit trail**: Emits `SIGNATURE_UPLOADED` and `SIGNATURE_REVOKED` audit logs containing `userId`, `tenantId`, `campusId`, `ipAddress`, and `sha256Hex`.
- **Historical immutability**: Rotating or revoking a signature never deletes prior binaries or records so past receipts and report cards referencing an older `signatureId` remain intact.

## Structure
- `signatures.types.ts` — Domain record & safe summary view types (no public URLs).
- `signatures.schema.ts` — Zod validation schemas (`threshold` 150–230, 2 MB PNG limit).
- `signature-storage.ts` — Path-confined private local storage adapter.
- `signature-processor.ts` — Pure-JS `pngjs` magic-byte/dimension guard, luminance threshold extractor, trimmer, and SHA-256 hasher.
- `signatures.repository.ts` — Tenant-scoped repository over `DarasaDatabase`.
- `signatures.service.ts` — Orchestration, rotation, revocation, audit logging, and immutable PDF resolvers.
- `signatures.controller.ts` — Authenticated `/api/v1/signatures/*` REST controller.
- `signatures.module.ts` — NestJS module registration.
