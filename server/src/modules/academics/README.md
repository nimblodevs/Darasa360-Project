# Academics

## Purpose
Manages the academic structure within a school and the placement of students into it.

## Responsibilities
- Create and activate academic years; create terms and manage their status.
- Configure curricula, grade levels, classes, and subjects.
- Enroll students, transition enrollment status, and provide school academic overviews.
- Provide sample academic data for development/testing.

Student profiles and guardian links belong to [Students](../students/README.md); this module owns academic placement and enrollment. School-Based Assessments live in [KNEC CBA](../cba/README.md), and scheduling scaffolding lives in [Timetable](../timetable/README.md).

## Request flow
`AcademicsController` handles school-scoped HTTP requests. `AcademicsService` applies the academic operations and uses organizations, audit, and domain-event contracts where needed.

## Files
- [academics.module.ts](./academics.module.ts) registers the NestJS module.
- [academics.controller.ts](./academics.controller.ts) exposes academic endpoints.
- [academics.service.ts](./academics.service.ts) implements academic operations.
- [academics.schema.ts](./academics.schema.ts) defines validation for curricula, years, terms, classes, subjects, and enrollment requests.
- [academics.types.ts](./academics.types.ts) owns the module's academic records and status types, exported through [index.ts](./index.ts).
- [academics.repository.ts](./academics.repository.ts) is a placeholder for a future module-owned repository.

## Current boundaries
Persistence still uses the shared `DarasaDatabase` in [core/db.ts](../../core/db.ts); the repository file is not wired yet. Cross-module service contracts are exported through `index.ts`.
