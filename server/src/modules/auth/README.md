# Authentication

## Purpose
Establishes and maintains a user's authenticated session.

## Responsibilities
- Register accounts and handle email verification.
- Authenticate credentials, issue and refresh tokens, log out, and change passwords.
- Manage two-factor enrollment, challenges, recovery, and related email notifications.
- Verify access tokens and coordinate session-related work with Identity.

Authentication answers **who is making the request**. Permission and organization-scope decisions belong to [Authorization](../authz/README.md); user profile and session data are managed by [Identity](../identity/README.md).

## Request flow
`AuthController` validates the HTTP request and delegates the workflow to `AuthService`. The service coordinates identity, memberships, organizations, audit, mail, and event contracts.

## Files
- [auth.module.ts](./auth.module.ts) registers the HTTP controller.
- [auth.controller.ts](./auth.controller.ts) exposes registration, verification, login, session, password, and two-factor endpoints.
- [auth.service.ts](./auth.service.ts) orchestrates authentication workflows.
- [auth.schema.ts](./auth.schema.ts) defines registration, login, password, token, email-verification, and two-factor request validation.
- [auth.repository.ts](./auth.repository.ts) is a future persistence boundary; it is not wired yet.

## Current boundaries
Cross-module service APIs are exported from `index.ts`. Session and account persistence still use the shared `DarasaDatabase` in [core/db.ts](../../core/db.ts).
