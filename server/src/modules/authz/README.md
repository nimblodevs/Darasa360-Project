# Authorization

## Purpose
Determines what an authenticated user may do and which organization, school, or campus context applies to a request.

## Responsibilities
- Resolve the request's authorized context from the user, memberships, and requested context headers.
- Build the user's effective roles and permissions for that context.
- Enforce platform-admin, organization, school, campus, and permission checks.

This module does not authenticate credentials or issue tokens; those are handled by [Authentication](../auth/README.md). Role and permission definitions are managed by [RBAC](../rbac/README.md).

## Request flow
The shared JWT guard verifies the access token, then asks the authorization context resolver to attach the resolved access context to the request. Controllers use `AuthzService` for policy checks.

## Files
- [authz.module.ts](./authz.module.ts) declares the NestJS module.
- [authz.service.ts](./authz.service.ts) resolves contexts and enforces access rules.
- [authz.schema.ts](./authz.schema.ts) is reserved for authorization-specific input schemas; none are module-owned today.
- [authz.repository.ts](./authz.repository.ts) is a placeholder; authorization reads currently come through Identity, Memberships, RBAC, and Organizations.

## Current boundaries
The service is exposed through `index.ts`. Its collaborating services are wired by the central runtime composition in [core/core.module.ts](../../core/core.module.ts).
