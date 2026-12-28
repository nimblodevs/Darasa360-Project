# Mail

## Purpose
Provides optional outbound email delivery for account and school workflows.

## Responsibilities
- Render and send verification, welcome, organization-ready, sign-in alert, and two-factor messages.
- Report whether SMTP delivery is configured and construct links using the configured application URL.
- Keep message rendering in reusable templates.

Mail delivery is an integration, not an account or authentication store. Callers use `MailService` through `index.ts`; if SMTP is not configured, sends report that they were not sent.

## Files
- [mail.module.ts](./mail.module.ts) declares the NestJS module.
- [mail.service.ts](./mail.service.ts) configures transport and sends messages.
- [mail.templates.ts](./mail.templates.ts) renders message subjects and bodies.
- [mail.schema.ts](./mail.schema.ts) is reserved for future mail request schemas.
- [mail.repository.ts](./mail.repository.ts) is present for layout consistency; this module does not currently persist data.

## Current boundaries
SMTP credentials and sender settings come from server configuration. The module is exposed to other features through `index.ts`.
