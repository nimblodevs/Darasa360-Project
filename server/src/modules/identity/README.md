# Identity

## Purpose
Owns user-account data and operations that describe or maintain a user's identity.

## Responsibilities
- Create users, verify email addresses, and retrieve safe user profiles.
- Update profile and password data and verify stored credentials.
- Manage sessions, refresh-token records, and two-factor enrollment state.
- List and revoke the signed-in user's sessions and support active-context switching endpoints.

This module owns account/profile data, while [Authentication](../auth/README.md) orchestrates login and token workflows.

## Request flow
`UsersController` exposes current-user, session, and context endpoints. `IdentityService` provides user and session operations to other modules through its public contract.

## Files
- [identity.module.ts](./identity.module.ts) registers the controller.
- [identity.controller.ts](./identity.controller.ts) exposes user-facing identity endpoints.
- [identity.service.ts](./identity.service.ts) implements account, profile, and session operations.
- [identity.schema.ts](./identity.schema.ts) defines profile updates and active-context switching validation.
- [identity.types.ts](./identity.types.ts) owns safe-user, session, and two-factor contracts, exported through [index.ts](./index.ts).
- [identity.repository.ts](./identity.repository.ts) is a future persistence boundary; it is not wired yet.

## Current boundaries
Cross-module callers use `index.ts`. User and session persistence still uses the shared `DarasaDatabase` in [core/db.ts](../../core/db.ts).
