# Darasa360° Client Design System (`client/Design.md`)

Visual design specification grounded in `client/index.html` and `client/src/index.css`.

## 1. Brand Personality

Trustworthy, academic, structured, and calm — built for Kenyan & multi-tenant K–12 institutions where principals, bursars, teachers, gate officers, parents, and learners perform high-stakes daily workflows quickly and accurately.

## 2. Color Tokens

Defined in `client/src/index.css` (`@theme`):

| Token | Hex | Usage |
| :--- | :--- | :--- |
| `--color-brand-primary` / `forest` | `#228B22` | Primary CTAs, header bands on official verification & PDFs, active highlights, brand wordmark accent. |
| `--color-brand-primary-dark` / `forest-dark` | `#1B6E1B` | Hover/active state for primary actions, text accents on light backgrounds (`#14532d` for deep selection/verified headings). |
| `--color-brand-orange` | `#FF8C00` | Secondary brand emblem quadrant, warm highlights. |
| `--color-brand-teal` | `#00A8A8` | Secondary brand emblem quadrant, supporting data visualization accent. |
| `--color-brand-tomato` | `#FF6347` | Warm alert accent. |

### Surface & Neutral Palette (Tailwind Slate)
- **Light Mode**: App background `bg-slate-50`, cards `bg-white`, subtle inset panels `bg-slate-50/60`, borders `border-slate-200`, primary text `text-slate-900`, secondary text `text-slate-500` / `text-slate-600`.
- **Dark Mode**: App background `dark:bg-slate-950`, cards `dark:bg-slate-900`, subtle inset panels `dark:bg-slate-950/40`, borders `dark:border-slate-800`, primary text `dark:text-slate-100`, secondary text `dark:text-slate-400`.

### Semantic Status Tones
- **Verified / Active / Ready**: `emerald-50` / `emerald-700` / `border-emerald-200` (dark: `emerald-950/30` / `emerald-400` / `emerald-800`)
- **Pending / Restricted / Late**: `amber-50` / `amber-700` / `border-amber-200` (dark: `amber-950/30` / `amber-300` / `amber-800`)
- **Error / Blocked / Revoked**: `rose-50` / `rose-700` / `border-rose-200` (dark: `rose-950/30` / `rose-400` / `rose-900`)
- **Neutral / Informational**: `slate-100` / `slate-700` / `border-slate-200` (dark: `slate-800` / `slate-300` / `slate-700`)

## 3. Typography

Loaded via Google Fonts in `client/index.html`:

- **Display / Headings (`--font-display`)**: `"Plus Jakarta Sans"` (`500`, `600`, `700`) — applied to `h1`–`h4` with `text-wrap: balance`.
- **Body / UI (`--font-sans`)**: `"Public Sans"` (`400`, `500`, `600`) — default `html` font.
- **Monospace (`--font-mono`)**: `"JetBrains Mono"` (`400`, `500`, `600`) — used for admission numbers, verification hashes, currency amounts, counts, queue specs, and codes. Always pair aligned numbers with `.tabular-nums`.

## 4. Layout, Spacing & Elevation

- **Cards & Panels**: `rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900` with `p-5` (compact) or `p-6` (roomy).
- **Inner Summary Boxes / Callouts**: `rounded-xl border` with subtle tinted fill (`bg-slate-50/60`, `bg-emerald-50/70`, `bg-amber-50/70`, `bg-rose-50/70`).
- **Inputs & Selects**: `rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm`. Invalid state uses `aria-invalid="true"` with red border/ring and `.darasa-field-error` helper (`0.6875rem`).
- **Page Rhythm**: `space-y-6` between major sections, `gap-4` to `gap-6` in responsive grids (`grid-cols-1 sm:grid-cols-2`, `grid-cols-1 xl:grid-cols-3`).
- **Shell**: Persistent responsive sidebar + header via `AppShell` with breadcrumb context.
- **Elevation**: Prefer crisp hairline borders (`border`) and light `shadow-xs` / `shadow-sm` over heavy drop shadows.

## 5. Actions & Hierarchy

- **One Primary CTA per View**: `PAGE_HEADER_PRIMARY_BTN` (forest green `#228B22`, white label, crisp icon).
- **Secondary Actions**: `PAGE_HEADER_SECONDARY_BTN` (neutral bordered surface).
- **Links**: Inline forest accent (`text-[#1B6E1B] hover:underline`) — e.g., clickable report card verification hashes opening `/verify-report/:hash`.
- **Button Labels**: Clear verb-noun labels (`Enqueue Bulk Print Bundle`, `Save Gate Policy`, `Download Signed PDF`, `Bump Template Version`).

## 6. Motion & Feedback

Defined in `client/src/index.css`:

- **Modal entrance**: `.animate-modal-in` (`180ms cubic-bezier(0.16, 1, 0.3, 1)`).
- **Loading shimmer**: `.darasa-skeleton` (`1.45s` horizontal sheen, light & dark variants).
- **Indeterminate progress**: `.animate-darasa-progress` (`1.4s`).
- **Fade-in**: `.animate-darasa-fade-in` (`160ms`).
- **Accessibility**: `@media (prefers-reduced-motion: reduce)` collapses all animations and transitions globally.

## 7. Official & Print Alignment

Official public verification screens (`/verify-report/:verificationHash`) mirror the printed PDF report card branding:
- `#228B22` banner with `BrandLogo tone="light"` and monospace `Official Verification` label.
- Clean two-column `<dl>` authenticity table showing only essential confirmation details (school, student, admission number, exam cycle, term, overall grade, published date, verification hash).
- Matching QR code verification URL printed inside every individual report card PDF.
