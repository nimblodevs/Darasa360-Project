# Organizations

## Purpose
Owns the organization hierarchy: organizations, schools, and campuses.

## Responsibilities
- Check field availability and create/update organization, school, and campus records.
- List and export organizations, schools, and branches within authorized scopes.
- Support onboarding, sample-data seeding, and school email/phone verification workflows.
- Resolve school and campus records for other domain modules.

Memberships and user roles are managed by [Memberships](../memberships/README.md) and [RBAC](../rbac/README.md); organizations owns the organization records themselves.

## Request flow
`OrganizationsController` validates requests and coordinates contact verification and access checks. `OrganizationsService` owns organization, school, and campus operations.

## Files
- [organizations.module.ts](./organizations.module.ts) registers the controller.
- [organizations.controller.ts](./organizations.controller.ts) exposes organization and onboarding endpoints.
- [organizations.service.ts](./organizations.service.ts) implements hierarchy and availability operations.
- [organizations.schema.ts](./organizations.schema.ts) defines validation for organization records, contact verification, availability checks, and exports.
- [organizations.types.ts](./organizations.types.ts) owns organization, school, campus, and document contracts, exported through [index.ts](./index.ts).
- [organizations.repository.ts](./organizations.repository.ts) is a future persistence boundary; it is not wired yet.

## Current boundaries
Persistence remains in the shared `DarasaDatabase` in [core/db.ts](../../core/db.ts). Other modules should use the organizations contract in `index.ts`.
