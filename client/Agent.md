# Client Agent Guidelines (`client/`)

Instructions for AI coding agents and contributors modifying the Darasa360° frontend.

## Tech Stack & Entry Points

- **Framework**: React 19 + TypeScript + Vite (`vite.config.ts`)
- **Styling**: Tailwind CSS v4 (`@import "tailwindcss";` in `src/index.css`) with `@custom-variant dark (&:where(.dark, .dark *));`
- **Data Fetching**: `@tanstack/react-query` + typed helper `apiFetch` / `apiFetchBlob` in `src/lib/api.ts`
- **Routing**: Custom SPA router in `src/lib/router.tsx` and route guards/rendering in `src/App.tsx`
- **Icons**: `lucide-react`
- **PDF / QR**: `pdfjs-dist` (preview), `qrcode`

## Core Rules

1. **Reuse Existing Primitives First**
   - Wrap authenticated pages in `AppShell` (`title` prop is **required**).
   - Use `PageHeader`, `PAGE_HEADER_PRIMARY_BTN`, `PAGE_HEADER_SECONDARY_BTN`, `DataTable`, `SearchField`, `FormModal`, `ConfirmDialog`, `LoadingState`, and `ToastProvider` instead of duplicating chrome or modals.
   - Use `BrandLogo` with `tone="auto" | "light"` (never invent unsupported props).
2. **Respect Authentication & Tenant Headers**
   - Always call the API through `apiFetch` / `apiFetchBlob` in `src/lib/api.ts` so `Authorization: Bearer`, `x-darasa-context` (`orgId|schoolId|campusId`), and `x-darasa-active-role` are attached automatically from memory.
   - Never store access tokens or secrets in `localStorage` or `sessionStorage`.
   - Public routes (like `/verify-report/:verificationHash`, `/login`, `/register`, `/verify-email`, `/2fa`) must be added to `isAuthRoute` and handled **before** the `if (!user)` guard in `src/App.tsx`.
3. **Never Use Native Browser Dialogs or Unsafe Rendering**
   - Do **not** use `window.alert`, `window.confirm`, `window.prompt`, or `window.open` for in-app flows (the app runs inside an iframe).
   - Never render untrusted strings with `dangerouslySetInnerHTML`.
   - Always sanitize/encode URL path segments (`encodeURIComponent`) when building links or API URLs.
4. **Styling Discipline**
   - Use Tailwind utility classes and the theme tokens defined in `src/index.css`. Do not add inline `<style>` blocks or separate CSS files.
   - Always support both light and dark modes (`dark:*`).
   - Follow `client/Design.md` for color, typography, spacing, and motion tokens.
   - Check every UI change against the UI Laws checklist in `client/README.md`.
5. **Forms & Error Handling**
   - Wire validation errors through `aria-invalid="true"` and `lib/formErrors.ts` (`.darasa-field-error` styles apply globally).
   - Show clear, human-readable messages via `useToast().notify(...)`.
   - Surface domain-specific error codes cleanly (e.g., `FEE_CLEARANCE_REQUIRED` with formatted `outstandingBalance`).
6. **Role & Permission Alignment**
   - Hide admin-only navigation items in `AppShell.tsx` using `permission` / `anyPermissions` and enforce route access in `canAccessRoute()` inside `src/App.tsx`.
   - Keep in mind UI checks are for UX only — true authorization is enforced on the server.
7. **Minimal, Focused Changes**
   - Do not rewrite unrelated pages or alter working navigation structure unless requested.
   - Keep TypeScript imports explicit (`.ts` / `.tsx` extensions match existing project config `allowImportingTsExtensions: true`).

## Verification Before Finishing

```bash
npm --prefix client run lint     # tsc --noEmit -p tsconfig.json
npm --prefix client run build    # vite build --config vite.config.ts
```

When adding a route, verify:
- Direct load / refresh works via SPA fallback.
- Unauthorized roles redirect cleanly (and public routes load signed-out).
- Both light and dark modes look clean at mobile (`375px`) and desktop (`1280px+`).
