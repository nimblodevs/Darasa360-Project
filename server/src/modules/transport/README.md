# Transport Management Module (`server/src/modules/transport/`)

Campus-scoped school transport management for Kenyan multi-campus schools.

## Capabilities
- **Fleet & Compliance**: Vehicles (`registrationNumber`, capacity, driver/minder staff links) and 30-day renewal alerts for PSV Insurance, NTSA Inspection, Speed Governor certificates, and TLB licenses.
- **Routes & Ordered Stops**: Pickup/drop-off routes with GPS coordinates, scheduled times, and termly fee votehead codes.
- **Student Subscriptions**: Per-term subscriptions (`ONE_WAY_MORNING`, `ONE_WAY_EVENING`, `TWO_WAY`). Emits `transport.subscription_activated` on `DomainEventBus` for automatic finance invoice billing.
- **Daily Trips & Chain-of-Custody**: Boarding roll-call (`BOARDED`, `ALIGHTED`, `ABSENT`, `HANDED_OVER`) with authorized pickup verification against `parent_student_links.isAuthorizedPickup` and delegated pickups.
- **Gate Movement Logging**: `gate_security` arrival/departure timestamps at campus gates.
