# Memberships

## Purpose
Connects users to the organizations, schools, and campuses they are allowed to access.

## Responsibilities
- Create and retrieve organization- and school-level membership records.
- List memberships within a organization and school scope.
- Derive the authorized contexts a user can select when making requests.

Memberships describe **where a user belongs**. [RBAC](../rbac/README.md) assigns roles and permissions; [Authorization](../authz/README.md) uses memberships to resolve request access.

## Files
- [memberships.module.ts](./memberships.module.ts) declares the NestJS module.
- [memberships.service.ts](./memberships.service.ts) implements membership and authorized-context operations.
- [memberships.schema.ts](./memberships.schema.ts) is reserved for membership-specific request schemas; none are module-owned today.
- [memberships.types.ts](./memberships.types.ts) defines the membership summary contract exposed through [index.ts](./index.ts).
- [memberships.repository.ts](./memberships.repository.ts) is a future persistence boundary; it is not wired yet.
- [index.ts](./index.ts) exposes membership operations to other modules.

## Current boundaries
Membership data is stored through the shared `DarasaDatabase` in [core/db.ts](../../core/db.ts). Cross-module callers should depend on the `index.ts` contract rather than membership internals.
