# Timetable Module

> **Implementation Status:** Backend starter scaffold (`0018_timetable.sql` defines the target PostgreSQL schema). Runtime endpoints currently require explicit `@Inject(...)` DI decorators, auth guards, and persistence wiring against `DarasaDatabase` before production use.

Designed to manage campus-scoped bell schedules, room allocations, conflict-free slot placement, and daily substitute teacher cover.

## Current Endpoints (`/api/v1/timetable`)
- `POST /timetables/:id/auto-generate` — Placeholder endpoint returning an auto-generation status message.
- `GET /my-schedule` — Placeholder endpoint returning an empty schedule array.

## Files
- `timetable.module.ts` — NestJS module registration.
- `timetable.controller.ts` — `/v1/timetable` REST controller scaffold.
- `timetable.service.ts` — Slot validation wrapper and auto-generation stub.
- `conflict-detector.engine.ts` — Conflict detection engine (`ConflictDetectorEngine.validatePlacement`).
- `timetable.repository.ts` — Repository placeholder.
- `timetable.schema.ts` — Validation schema definitions.
- `timetable.types.ts` — Timetable slot and scheduling types.
- `index.ts` — Module barrel exports.

## Related Modules
- [Academics](../academics/README.md), [Staff](../staff/README.md).
