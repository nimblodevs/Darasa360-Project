# Darasa360° Client

Frontend SPA built with **React 19**, **Vite**, **TypeScript**, **Tailwind CSS v4**, **React Router DOM**, **TanStack Query**, **lucide-react**, **qrcode**, and **pdfjs-dist**.

## Commands

```bash
npm --prefix client run dev       # Vite dev server on port 3000 (proxies /api)
npm --prefix client run build     # Production build -> client/dist (--bypass-lock)
npm --prefix client run preview   # Preview built dist
npm --prefix client run lint      # TypeScript type-check (tsc --noEmit)
```

## Directory Structure

```text
client/
├── public/                 # Static assets (logo, brand files)
├── src/
│   ├── assets/             # Bundled & copied media assets
│   ├── components/         # Shared UI primitives, modals, AppShell, domain panels
│   ├── lib/                # API client, AuthContext, BrowserRouter wrapper, form helpers
│   ├── pages/              # Route-level pages (admin, staff, parent, student, public)
│   ├── shared/             # Shared client types & Kenya location data
│   ├── App.tsx             # Route table & role/permission gating
│   ├── index.css           # Tailwind v4 theme tokens, keyframes, base styles
│   └── main.tsx            # Entry point + global form error handler
├── Agent.md                # Agent coding guidelines for client/
└── Design.md               # Visual design system & token reference
```

## Key Routes & Navigation (`App.tsx` / `AppShell.tsx`)

- **Core & Access**: `/app/dashboard`, `/app/organization/*`, `/app/schools/*`, `/app/branches`, `/app/users/*`, `/app/roles/*`, `/app/permissions`, `/app/audit`, `/app/settings`, `/app/profile`
- **Academics & Assessments**: `/app/academics/*`, `/app/academics/cba` (**KNEC CBA Assessments**), `/app/assignments/*`, `/app/attendance/*`, `/app/exams`, `/app/report-cards`
- **Students & Admissions**: `/app/applicants/*`, `/app/students/*`, `/app/students/clearance` (**Student Clearance & Leaving Certificates**), `/app/parents/*`, `/app/guardians/*`
- **Finance, Ledger & Payroll**: `/app/finance/*`, `/app/finance/promissory-notes` (**Promissory Notes**), `/app/ledger/*`, `/app/payroll/*`, `/app/my-staff`, `/app/my-payslips`
- **Campus Operations**: `/app/transport`, `/app/visitors`, `/app/library`, `/app/inventory`, `/app/procurement` (**Internal Purchase Requisitions**, RFQs, KYC suppliers with searchable selectors, LPOs, GRNs, eTIMS matching)
- **Self-Service Portals**: `/app/family/*`, `/app/my-profile`, `/app/my-fees`, `/app/my-assignments`, `/app/my-attendance`, `/app/my-applications`, `/app/apply`
- **Public Verification**: `/verify-report/:hash`, `/verify-payslip/:hash`, `/verify-lpo/:hash`

---

## UI Laws & Final Verification Checklist

Use these established UX & UI laws as the final quality gate before signing off any page, modal, workflow, or responsive layout in Darasa360°.

### 1. Core UX Laws

| Law | Principle | Darasa360° Final Check |
| :--- | :--- | :--- |
| **Fitts's Law** | Target acquisition speed depends on size and distance. | Primary actions (Save, Submit, Download PDF, Enqueue Bundle) are prominent, generously sized (min `40px` touch target on mobile), and placed consistently in `PageHeader` or modal footers. Destructive actions are separated from primary actions. |
| **Hick's Law** | Decision time grows with the number and complexity of choices. | Keep top-level forms, navigation groups, and action bars concise. Group secondary settings into tabs, drawers, or collapsible sections. Avoid cluttering tables with excessive inline buttons. |
| **Jakob's Law** | Users prefer your interface to work like familiar tools they already use. | Standard school portal conventions: sidebar navigation in `AppShell`, searchable data tables, top-right user menu, clear breadcrumbs, standard back links, and predictable modal Confirm/Cancel placement. |
| **Miller's Law** | Working memory holds roughly 7 ± 2 chunks. | Chunk long admissions, fee structure, and student forms into stepped wizards (`StepWizardNav`) or labeled cards with clear section titles. Paginate dense lists rather than dumping hundreds of rows at once. |
| **Law of Proximity** | Elements placed close together are perceived as related. | Form labels sit tightly above their inputs; related metadata pairs align inside the same card or `<dl>` row; distinct page sections maintain clear vertical spacing (`space-y-6`). |
| **Law of Common Region** | Elements inside a shared boundary are grouped together. | Related controls, filters, summaries, and status banners share clean rounded bordered surfaces (`rounded-2xl border`) without excessive nested boxes inside boxes. |
| **Law of Similarity** | Visually similar items are perceived to share function. | All primary buttons use the Darasa forest green style (`#228B22` / `#1B6E1B`), all secondary actions use bordered neutral buttons, all links behave consistently, and status tones (emerald = success/verified, amber = pending/restricted, rose = error/blocked) stay uniform app-wide. |
| **Law of Prägnanz (Simplicity)** | Users interpret complex layouts in the simplest possible form. | Remove ornamental clutter, avoid redundant badges/pills, maintain clear alignment grids, and let real data lead the layout. |
| **Law of Continuity** | The eye follows smooth horizontal and vertical alignment lines. | Table columns align cleanly (text left, numeric scores/currency right with `tabular-nums`), form fields share consistent column grids, and sidebar icons align vertically. |
| **Aesthetic-Usability Effect** | Polished, cohesive interfaces feel easier to use and build trust. | Consistent typography (`Plus Jakarta Sans` headings, `Public Sans` body, `JetBrains Mono` codes/hashes/currency), balanced whitespace, crisp dark mode contrast, and high-trust official styling on verification pages and reports. |
| **Doherty Threshold (< 400 ms)** | Productivity soars when feedback feels immediate. | Provide instant loading feedback: button spinners, shimmer skeletons (`.darasa-skeleton`), optimistic UI where safe, and clear progress polling for async bulk print jobs. |
| **Von Restorff Effect (Isolation)** | A visually distinct element stands out and is remembered. | Reserve brand green `#228B22` for one clear primary CTA per view; highlight critical warnings (e.g., `FEE_CLEARANCE_REQUIRED` or verification failure) distinctly without overusing red across normal UI. |
| **Tesler's Law (Conservation of Complexity)** | Inherent complexity cannot be removed — only shifted from user to system. | Pre-select sensible defaults (active school context, current academic term, duplex-safe printing enabled), auto-derive stream keys, and surface clear human-readable summaries instead of raw IDs or JSON errors. |
| **Postel's Law (Robustness)** | Be liberal in what you accept and conservative in what you display. | Normalize phone numbers, admission numbers, and verification hashes gracefully; format dates, currency, and file sizes cleanly for humans. |
| **Peak-End Rule** | Users judge an experience by its most intense moment and its ending. | Ensure key end states — successful enrollment, verified report card shield, completed bulk bundle ready with download buttons — feel crisp, reassuring, and complete. |
| **Zeigarnik Effect** | Incomplete tasks stay top-of-mind when progress is visible. | Show clear step indicators in multi-step forms (`StepWizardNav`), pending verification counts, and live status for queued/active print bundle jobs. |

### 2. Final UI Implementation Checklist

Run through this checklist on every new or modified screen:

- [ ] **Layout & Responsiveness**: Clean at `375px` mobile, `768px` tablet, `1280px` desktop, and `1440px+` widescreen with no horizontal overflow or clipped actions.
- [ ] **Typography & Hierarchy**: Display headings use `Plus Jakarta Sans`, body uses `Public Sans`, IDs/hashes/codes/amounts use `JetBrains Mono` + `tabular-nums`. Clear contrast between page title, section heading, body, and helper text.
- [ ] **Light & Dark Mode**: Verified in both light and dark themes (`dark:*` classes) with readable contrast (`>= 4.5:1` for body text, `>= 3:1` for large text and UI icons).
- [ ] **States Covered**: Loading (skeleton/spinner), empty (helpful next step), error (inline field errors + clear banner/toast), and success states all implemented.
- [ ] **Forms & Validation**: Every input has a clear visible `<label>`, required cues, inline validation (`aria-invalid="true"` + `.darasa-field-error`), and disabled submit state during pending requests to prevent double submission.
- [ ] **Accessibility**: Semantic HTML (`<main>`, `<nav>`, `<section>`, `<dl>`, `<button type="button">`), keyboard focus visibility, `aria-label` on icon-only buttons, and respect for `prefers-reduced-motion`.
- [ ] **Role & Permission Consistency**: Restricted navigation links and action buttons are hidden or clearly explained for unauthorized roles (`student`, `parent`, `campus_admin`, `school_admin`, `gate_security`).
- [ ] **No Browser Popups**: Zero `window.alert`, `window.confirm`, or `window.prompt` — use `ConfirmDialog`, `FormModal`, and `ToastProvider`.
- [ ] **Zero Console & Type Errors**: `npm --prefix client run lint` and `npm --prefix client run build` pass cleanly.
