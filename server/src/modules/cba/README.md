# KNEC CBA Module

Manages School-Based Assessments (SBA) for CBC projects, practicals, written tests, portfolios, and observations, automatically calculating Kenyan CBC performance levels and exporting formula-safe CSV registers ready for `cba.knec.ac.ke`.

## Performance Bands
- **EE** (Exceeding Expectations): `>= 80%`
- **ME** (Meeting Expectations): `>= 60%`
- **AE** (Approaching Expectations): `>= 40%`
- **BE** (Below Expectations): `< 40%`

## Endpoints (`/api/v1/academics/cba`)
- `GET /schools/:schoolId` — List assessments with band distribution stats (supports `gradeLevel`, `academicYear`, `term` filters).
- `POST /schools/:schoolId` (or `POST /`) — Create an assessment (`PROJECT`, `PRACTICAL`, `WRITTEN_TEST`, `PORTFOLIO`, `OBSERVATION`).
- `GET /schools/:schoolId/:assessmentId/scores` — List learner scores for an assessment.
- `POST /schools/:schoolId/:assessmentId/scores` — Upsert learner scores and recompute percentages/bands.
- `GET /schools/:schoolId/:assessmentId/export/knec-csv` — Export RFC-4180 formula-safe CSV register for KNEC upload.

## Security & Persistence
- Guarded by `JwtAuthGuard` and `resolveSchoolScopeAndPermission` (`academic.read` for reads/exports, `academic.manage` for writes).
- Uses explicit `@Inject(...)` NestJS DI and persists atomically via `flushCbaState()` in `DarasaDatabase` (SQL schema reference: `server/docs/0021_additional_features.sql`).

## Files & UI
- Files: `cba.module.ts`, `cba.controller.ts`, `cba.service.ts`, `cba.repository.ts`, `cba.schema.ts`, `cba.types.ts`, `index.ts`.
- Frontend: `/app/academics/cba` (`client/src/pages/CbaAssessmentsPage.tsx`), mounted under **Academics → KNEC CBA**.
- Related modules: [Academics](../academics/README.md), [Exams](../exams/README.md).
