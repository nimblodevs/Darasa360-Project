# RBAC

## Purpose
Defines role-based access-control data and operations.

## Responsibilities
- List permissions and roles, including effective permissions for roles.
- Create, update, delete, and reset custom role permissions.
- Assign and remove roles from memberships and evaluate permission keys.
- Expose administrative user/membership, audit-log, and isolation-verification endpoints currently hosted by this controller.

RBAC owns role/permission definitions. [Memberships](../memberships/README.md) own user-to-organization relationships; [Authorization](../authz/README.md) resolves those relationships and applies permission checks to requests.

## Request flow
`RbacController` applies authentication and authorization checks before calling `RbacService` or collaborating services.

## Files
- [rbac.module.ts](./rbac.module.ts) registers the controller.
- [rbac.controller.ts](./rbac.controller.ts) exposes role, permission, and related admin endpoints.
- [rbac.service.ts](./rbac.service.ts) implements role and permission operations.
- [rbac.schema.ts](./rbac.schema.ts) defines role, permission, membership-administration, audit-query, and user-management request validation.
- [rbac.types.ts](./rbac.types.ts) owns role and permission contracts and built-in role definitions, exported through [index.ts](./index.ts).
- [rbac.repository.ts](./rbac.repository.ts) is a future persistence boundary; it is not wired yet.

## Current boundaries
Other modules use the RBAC service through `index.ts`. Role data still uses the shared `DarasaDatabase` in [core/db.ts](../../core/db.ts).
