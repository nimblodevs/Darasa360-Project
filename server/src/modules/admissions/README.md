# Admissions Module

Manages student slot applications (Applicants) for both `STANDALONE` schools (auto-routed to the school's single default campus) and `MULTI_CAMPUS` schools (routed to a chosen target branch with optional alternate branch preference and branch reassignment).

## Workflow States
`SUBMITTED` → `UNDER_REVIEW` → `INTERVIEW_SCHEDULED` / `WAITLISTED` → `APPROVED` | `REJECTED` | `WITHDRAWN` → `ENROLLED`

## Atomic Conversion
Approved applicants are converted into enrolled `Student` records via `POST /applicants/:applicantId/enroll`, preserving full guardian links, medical notes, and cross-linked audit history (`sourceApplicationId` / `sourceApplicationNumber`).
