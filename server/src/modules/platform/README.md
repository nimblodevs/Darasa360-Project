# Platform

## Purpose
Provides the platform-administrator API for managing and inspecting data across organizations.

## Responsibilities
- Present platform-wide overview, schools, branches, staff, students, roles, memberships, and users.
- Support platform-admin user, membership, status, and role-permission operations.
- Export platform-level lists where supported.

This is an administrative API over other domains, not the owner of their underlying records. It relies on authorization, organizations, identity, memberships, RBAC, audit, and mail contracts.

## Request flow
`PlatformController` currently coordinates these operations directly; there is no separate platform service yet. Access is protected by the shared JWT guard and platform-admin checks.

## Files
- [platform.module.ts](./platform.module.ts) registers the controller.
- [platform.controller.ts](./platform.controller.ts) exposes platform administration endpoints.
- [platform.schema.ts](./platform.schema.ts) defines validation for platform user management and platform-level exports.
- [platform.types.ts](./platform.types.ts) defines platform-facing summaries and overview records, exposed through [index.ts](./index.ts).
- [platform.repository.ts](./platform.repository.ts) is a placeholder; records remain in their owning domains and the shared database.

## Current boundaries
Avoid moving domain ownership here: use the owning module's public contract for cross-domain operations. Request validation is defined within this module.
