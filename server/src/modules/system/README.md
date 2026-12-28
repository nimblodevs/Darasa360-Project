# System

## Purpose
Provides operational endpoints and read-only access to migration SQL bundled with the server.

## Responsibilities
- Export a requested data table through the system export endpoint.
- Serve the available SQL migration files for inspection/download.

This module is for system operations and migration documentation, not business-domain CRUD.

## Files
- [system.module.ts](./system.module.ts) registers the controller.
- [system.controller.ts](./system.controller.ts) exposes export and migration endpoints.
- [system.schema.ts](./system.schema.ts) is reserved for system-specific validation schemas; none are module-owned today.
- [system.repository.ts](./system.repository.ts) is present for layout consistency; these endpoints do not currently use a module-owned repository.

## Current boundaries
The controller reads from the shared database and migration files. Keep operational endpoints here rather than adding domain-specific behavior.
