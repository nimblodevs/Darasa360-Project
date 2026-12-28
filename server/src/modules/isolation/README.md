# Isolation

## Purpose
Runs verification scenarios that check organization data isolation and important architecture/security invariants.

## Responsibilities
- Exercise positive and negative isolation cases using an ephemeral in-memory database.
- Verify that the module-boundary rules are still satisfied.
- Return a structured report for the verification endpoint and UI.

The suite does not use or modify the live persistent database. It is a verification tool, not a production data service.

## Files
- [isolation.module.ts](./isolation.module.ts) declares the NestJS module.
- [isolation.service.ts](./isolation.service.ts) builds isolated fixtures and runs the verification cases.
- [isolation.schema.ts](./isolation.schema.ts) is reserved for future request schemas; the runner currently accepts no module-specific input.
- [isolation.repository.ts](./isolation.repository.ts) is present for layout consistency; this module does not currently persist data.
- [isolation.types.ts](./isolation.types.ts) defines the suite report and test-result contracts.
- [index.ts](./index.ts) exposes the suite to the administrative verification endpoint.

## Current boundaries
The RBAC controller invokes the suite through `index.ts`. Test state is created inside the runner and discarded after execution.
