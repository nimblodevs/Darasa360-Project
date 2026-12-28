# Audit

## Purpose
Provides a shared, append-only record of security- and business-relevant actions.

## Responsibilities
- Record actor, request, organization/school/campus, action, and entity details.
- Redact sensitive fields from audit metadata before storing it.
- Query and filter audit records within the caller's authorized scope.

This module has no HTTP controller. Other modules write and query audit records through `AuditService`; the [RBAC](../rbac/README.md) API exposes permission-gated audit-log queries.

## Files
- [audit.module.ts](./audit.module.ts) declares the NestJS module.
- [audit.service.ts](./audit.service.ts) records and queries audit entries.
- [audit.schema.ts](./audit.schema.ts) is reserved for audit-specific input schemas; none are module-owned today.
- [audit.types.ts](./audit.types.ts) defines the audit-log record contract exposed through [index.ts](./index.ts).
- [audit.repository.ts](./audit.repository.ts) is a placeholder; persistence still uses the shared database.

## Current boundaries
The service is exposed through `index.ts`. Persistence remains in the shared `DarasaDatabase` in [core/db.ts](../../core/db.ts); the repository scaffold is not wired yet.
