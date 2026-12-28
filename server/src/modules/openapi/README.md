# OpenAPI

## Purpose
Builds the OpenAPI document used by Swagger UI and the API documentation page.

## Responsibilities
- Describe API paths, tags, request/response shapes, and bearer authentication.
- Keep the advertised API base path and endpoint summaries aligned with the server.

This module describes the API; it does not implement or route requests.

## Files
- [openapi.module.ts](./openapi.module.ts) declares the NestJS module.
- [openapi.service.ts](./openapi.service.ts) builds the OpenAPI document.
- [openapi.schema.ts](./openapi.schema.ts) is reserved for future module-specific validation schemas.
- [openapi.repository.ts](./openapi.repository.ts) is present for layout consistency; this module does not persist data.
- [index.ts](./index.ts) exports the document builder to Swagger setup.

## Current boundaries
Swagger setup consumes the document through `index.ts`; keep the spec's API paths consistent with the controllers and global API prefix.
