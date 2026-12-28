# Settings

## Purpose
Reads and updates configuration that can be scoped to the platform, organization, school, campus, or signed-in user.

## Responsibilities
- Return current and effective settings for the caller's scope.
- Update user preferences and platform, organization, school, campus, finance, and compliance settings.
- Enforce scope-specific permissions and record changes in the audit log.

Settings are configuration values, not the organization/school/campus records themselves; those belong to [Organizations](../organizations/README.md).

## Request flow
`SettingsController` resolves the caller's access context, checks authorization, and applies updates to the settings store.

## Files
- [settings.module.ts](./settings.module.ts) registers the controller.
- [settings.controller.ts](./settings.controller.ts) exposes settings read/update endpoints.
- [settings.schema.ts](./settings.schema.ts) defines validation for preferences and platform, organization, school, campus, finance, and compliance settings.
- [settings.types.ts](./settings.types.ts) defines settings contracts; [settings.defaults.ts](./settings.defaults.ts) supplies their defaults, exported through [index.ts](./index.ts).
- [settings.repository.ts](./settings.repository.ts) is a placeholder; the settings store remains in the shared `DarasaDatabase`.

## Current boundaries
Validation schemas currently re-export shared definitions. The controller uses the audit and authorization contracts for scoped updates.
