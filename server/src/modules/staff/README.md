# Staff

## Purpose
Manages staff records and teaching assignments within a school.

## Responsibilities
- List staff within the caller's school/campus scope.
- Create, update, archive, and restore staff profiles.
- Assign teachers to classes and subjects and remove assignments.
- Manage HR leave policies, public holidays, leave accruals/transactions, leave requests, and staff self-service leave views.
- Track staff compliance alerts, employment contracts, and offboarding exit clearances.
- Provide sample staff data for development/testing.

Staff profiles are distinct from [Identity](../identity/README.md) user accounts. The service coordinates organizations and audit operations where needed.

## Request flow
`StaffController` checks school scope and permissions; `StaffService` implements staff and assignment operations.

## Files
- [staff.module.ts](./staff.module.ts) registers the controller.
- [staff.controller.ts](./staff.controller.ts) exposes staff and teacher-assignment endpoints.
- [staff.service.ts](./staff.service.ts) implements staff lifecycle and assignment operations.
- [staff.schema.ts](./staff.schema.ts) defines validation for staff profiles and teacher assignments.
- [staff.types.ts](./staff.types.ts) owns staff and teacher-assignment contracts, exported through [index.ts](./index.ts).
- [staff.repository.ts](./staff.repository.ts) is a future persistence boundary; it is not wired yet.

## Current boundaries
Persistence remains in the shared `DarasaDatabase` in [core/db.ts](../../core/db.ts). Other modules should use the staff service contract in `index.ts`.
