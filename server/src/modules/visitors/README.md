# Visitor & Gate Management Module (`server/src/modules/visitors/`)

Campus-scoped visitor check-in, pre-invited passes, evacuation roll-calls, and unified student gate releases.

## Capabilities
- **Pre-Invited Guests**: Generates 6-digit single-use OTPs and pass codes (`VIS-YYYY-NNNN`).
- **Walk-In Check-In**: Captures masked National ID/Passport and phone values (`12****89`) per Kenya Data Protection Act (2019).
- **Mandatory Checkout & Overstay Alerts**: Tracks active on-campus visitors (`CHECKED_IN`) and flags overstays past configurable hours.
- **Student Gate Releases**: Issues time-bound gate passes (`GP-YYYY-NNNN`) with optional delegated PINs, verified against `parent_student_links.isAuthorizedPickup` and `authorized_pickups`.
- **Privacy Retention Purge**: Anonymizes expired walk-in ID/phone details past the retention window (default 90 days).
