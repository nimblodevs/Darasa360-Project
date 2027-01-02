# Students

## Purpose
Manages student records and guardian relationships within a school.

## Responsibilities
- List and retrieve students within authorized school/campus scopes.
- Create and update profiles; archive, restore, and filter archived records.
- Link and unlink guardians and provide sample student data for development/testing.

Academic years, classes, subjects, and enrollment transitions belong to [Academics](../academics/README.md); department exit checklists and leaving certificates live in [Student Clearance](../clearance/README.md). This module owns the student profile and guardian relationship.

## Request flow
`StudentsController` validates inputs and checks the requested school scope and permissions. `StudentsService` performs the student operations and coordinates organizations and audit behavior.

## Files
- [students.module.ts](./students.module.ts) registers the controller.
- [students.controller.ts](./students.controller.ts) exposes student and guardian endpoints.
- [students.service.ts](./students.service.ts) implements student lifecycle operations.
- [students.schema.ts](./students.schema.ts) defines validation for student profiles, lists, and guardian links.
- [students.types.ts](./students.types.ts) owns student, guardian, and summary contracts, exported through [index.ts](./index.ts).
- [students.repository.ts](./students.repository.ts) is a future persistence boundary; it is not wired yet.

## Current boundaries
Persistence remains in the shared `DarasaDatabase` in [core/db.ts](../../core/db.ts). Cross-module callers use the service contract in `index.ts`.
