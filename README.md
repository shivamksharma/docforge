# DocForge

DocForge is a local-first document workbench that turns Markdown, LaTeX, code, and tables into polished, export-ready documents.

## Features

- Markdown editor with live, sanitized preview
- Two-way preview editing (edit the rendered document and sync it back to Markdown)
- LaTeX/math rendering (inline and block) with explicit errors for malformed formulas
- Native DOCX export with tables, merged cells, nested lists, shaded code, and editable Word math (OMML)
- PDF export via the browser print dialog
- DOCX template styles: upload a `.docx` to read its default font and apply it on export
- Built-in and user-saved Markdown templates
- Multi-document library with rename/delete, pagination, and 20-version history with restore
- Debounced autosave (400 ms) with inline error recovery
- Local-first persistence in IndexedDB (Dexie), with realtime cross-tab sync
- Light/dark theme persisted across reloads and tabs

## Tech stack

- React 19 + TypeScript
- Vite 7
- Tailwind CSS 4 + Radix UI primitives
- Dexie (IndexedDB) + Zod (runtime validation)
- `docx`, `marked`, `katex`, `jszip` (loaded on demand)
- Vitest + `happy-dom` for unit and DOM flows; `puppeteer-core` + local Chromium for real-browser E2E and WCAG contrast audits

## Getting started

### Prerequisites

- Node.js 20.19+ (or 22.12+)
- npm
- A Chromium or Chrome binary for `test:e2e` and `test:contrast`. The runner looks at `CHROME_PATH`, `PUPPETEER_EXECUTABLE_PATH`, Playwright's browser cache (`chromium-*`), then common system locations. If none is found, set `CHROME_PATH=/path/to/chrome`.

### Install

```bash
npm install
```

### Development

```bash
npm run dev
```

### Production build

```bash
npm run build
npm run preview
```

## Scripts

| Command                 | Description                                                |
| ----------------------- | ---------------------------------------------------------- |
| `npm run dev`           | Start the Vite development server                          |
| `npm run build`         | Type-check and create a production build in `dist/`        |
| `npm run preview`       | Preview the production build locally                       |
| `npm run lint`          | Run ESLint                                                 |
| `npm run typecheck`     | Run TypeScript type checking                               |
| `npm run test`          | Run unit and DOM-flow tests with Vitest                    |
| `npm run test:watch`    | Run Vitest in watch mode                                   |
| `npm run test:e2e`      | Build, then run 15 real-browser E2E flows in Chromium      |
| `npm run test:contrast` | Build, then audit WCAG 2.1 AA text contrast in both themes |
| `npm run format`        | Format source files with Prettier                          |
| `npm run format:check`  | Check formatting with Prettier                             |

Both real-browser commands serve the production build through `vite preview` on a random free `127.0.0.1` port and stop it afterwards, so they never conflict with a running dev server or another preview. `node scripts/e2e.mjs --filter=history` runs matching flows only; `E2E_TRACE=1` logs step-by-step progress. E2E failures save a screenshot under the OS temp directory. Neither command makes network requests beyond the local preview server.

## Project structure

```text
index.html                   # Vite HTML entry point (pre-paint theme mirror read)
public/
  favicon.svg
scripts/
  e2e.mjs                    # 15 real-browser end-to-end flows
  contrast-audit.mjs         # Real-browser WCAG AA contrast audit
  lib/harness.mjs            # Chromium discovery, preview server, Puppeteer launch
src/
  main.tsx                   # Application entry point
  App.tsx                    # Error boundary + providers + page
  index.css                  # Tailwind entry, design tokens, print/skeleton styles
  components/
    ErrorBoundary.tsx        # Scoped error boundaries with recovery UI
    ui/                      # Reusable primitives (button, dialog, sheet, skeleton, ...)
  config/
    constants.ts             # Limits, storage keys, autosave/skeleton timings
    env.ts                   # Typed Vite environment configuration
    templates.ts             # Built-in template registry
  features/
    docforge/
      DocForgePage.tsx       # Feature composition root / orchestration
      constants.ts           # Code-block themes
      components/            # Source pane, preview, library, history, dialogs, topbar
      hooks/                 # Live data, autosave, preview, DOCX export/templates
      utils/
        conversion.ts        # Markdown/LaTeX to DOCX conversion (lazy loaded)
        markdown.ts          # Sanitized Markdown preview + HTML to Markdown
        mathRenderer.ts      # Lazy KaTeX integration
        format.ts            # Timestamps, byte sizes, version labels
  hooks/                     # Shared hooks (repo query, delayed flag, IME composition)
  services/
    db.ts                    # Dexie schema + versioned migrations
    migrations.ts            # Legacy localStorage migration + built-in template seeding
    realtime.ts              # BroadcastChannel + storage-event sync bus
    repositoryService.ts     # Repository wiring/bootstrap
    repositories/            # Typed repository interfaces + IndexedDB implementations
    validation.ts            # Zod schemas + repair/normalization helpers
    docxExport.ts            # Template parsing/validation + DOCX export/download
  state/
    RepositoriesContext.tsx  # Database bootstrap status + repository injection
    ThemeContext.tsx         # Theme state, persistence, cross-tab sync, rollback
  types/
    docforge.ts              # Shared feature types
  utils/                     # Errors, logger, clipboard, download, text, ids
```

## Architecture notes

- **Single source of truth:** all documents, versions, templates, and preferences live in IndexedDB (`docforge` database) behind typed repository interfaces in `src/services/repositories`. Feature code never touches Dexie directly, so a remote adapter can be added later without changing UI code.
- **IndexedDB schema** (`documents`, `documentVersions`, `templates`, `preferences`, `meta`) is versioned and migrated in `src/services/db.ts` / `migrations.ts`. A one-time, idempotent migration imports legacy `localStorage` history/templates/theme, then removes the legacy keys.
- **`localStorage` is intentionally thin:** it only stores a `theme` mirror for the pre-paint script in `index.html` and a `${prefix}:storage-version` marker. IndexedDB remains authoritative.
- **Realtime:** repositories combine Dexie `liveQuery` with a `BroadcastChannel` bus (and a `storage`-event fallback) so tabs converge immediately. Mutations are validated with Zod; corrupted records are ignored/repaired and surfaced instead of crashing the app.
- **Autosave:** 400 ms debounce with instant local UI updates. Autosave snapshots coalesce within 10 s, history is capped at 20 versions, and pending edits flush on document switch, unmount, `pagehide`, and `visibilitychange`. Save failures keep the draft, show an inline error with retry, and surface a toast.
- **Loading UX:** the shell, header, toolbar, and buttons render immediately. Only data-dependent regions use the reusable `Skeleton` primitives in `src/components/ui/skeleton.tsx`, delayed by 100 ms and animated unless `prefers-reduced-motion` is set.
- **Security:** Markdown preview escapes raw HTML, rejects unsafe link/image protocols (`javascript:`, `data:`, `vbscript:`), and renders malformed math as explicit errors. DOCX template uploads are size/type checked and inspected with zip-entry, compression-ratio, and expanded-size limits before parsing. Nothing is rendered through `dangerouslySetInnerHTML` without sanitization.
- **Bundle splitting:** the DOCX converter (`docx`), `jszip`, and KaTeX are dynamically imported only when needed (export/upload, or when formulas are present).
- **Logging:** application code logs through `src/utils/logger.ts`, which is silent in production builds.
- `src/config/env.ts` is the single place that reads Vite environment variables.

## Environment variables

No environment variables are required for the default local-first setup.

For production SEO/search-console/analytics setup (canonical site URL, GSC/Bing verification, optional Clarity/GA), see [`README-SEO.md`](./README-SEO.md) and [`.env.example`](./.env.example).

| Variable              | Default    | Description                              |
| --------------------- | ---------- | ---------------------------------------- |
| `VITE_APP_NAME`       | `docforge` | Brand name shown in the workspace header |
| `VITE_STORAGE_PREFIX` | `docforge` | Prefix for storage keys and channels     |

Copy `.env.example` to `.env.local` to override locally. Only `VITE_*` variables are exposed to client code, and they are included in the production bundle — never put secrets in them.

## Testing

```bash
npm run test           # Vitest + happy-dom: 16 files, 159 tests
npm run test:e2e       # Build + 15 real-browser flows in headless Chromium
npm run test:contrast  # Build + WCAG 2.1 AA contrast audit (light and dark)
```

**Unit and DOM-flow tests (`npm run test`, 159 tests in 16 files)** cover:

- repositories (CRUD, autosave coalescing, promotion, version cap, cascading deletes) and migrations from legacy storage;
- realtime sync over both `BroadcastChannel` and `storage` events;
- DOCX XML generation (tables, merged cells, nested lists, OMML math, template fonts), filename normalization, and template parsing/zip-safety limits;
- Markdown sanitization, math extraction, malformed math, and round-tripping;
- autosave behavior, skeleton timing, delayed-flag timing, error boundaries, error mapping, formatting helpers, platform shortcut labels, and the 16 DOM-level app flows (including slow-repository skeleton behavior).

**Real-browser E2E (`npm run test:e2e`)** serves `dist/` with `vite preview` and drives headless Chromium through `puppeteer-core`. Each flow gets a fresh browser context (isolated IndexedDB, localStorage, clipboard permissions, and download directory), a 75 s watchdog, and assertions that no page errors or console errors occurred. The 15 flows cover: first-run → create → autosave → reload; sample template seeding; preview sanitization/KaTeX/malformed math/compatibility/code themes; preview edit round-trip; clipboard copy/clear/restore; history snapshots, promotion, no-op notice, restore and reload; DOCX ZIP inspection; DOCX template upload/reject/apply/remove; template save/apply/delete; two-tab realtime sync (content, history, library, theme) and reload; keyboard shortcuts with modal guards; print media emulation; multi-document library switching/rename/delete fallback; pagination; and accessibility names, labelled fields, dialog focus trap and focus restore.

**Contrast audit (`npm run test:contrast`)** loads the production build in Chromium once per theme and audits 21 states (42 theme/state audits) with the app's real CSS. It walks visible text nodes, input values and placeholders, composites computed foreground/background colors and cumulative opacity up the DOM tree, and requires WCAG 2.1 AA ratios: 4.5:1 for normal text and 3:1 for large text (≥ 24px, or ≥ 18.66px bold). Latest result: **1,096 text checks, 0 failures** (lowest light ratio 4.85:1, lowest dark 5.69:1). Failure-only states (section/page error fallbacks, data error, save states, reason chips, etc.) are rendered as probes using the app's own CSS classes because they are not reachable in a healthy run.

Audit scope and caveats: disabled controls are exempt under WCAG 1.4.3 and are skipped; fully transparent exiting toast layers are ignored; gradient overlays, non-text icon contrast, focus-ring contrast, and image contrast are not measured. The E2E suite runs in Chromium (latest Playwright Chromium cache here) at a 1440×1000 viewport; Firefox/Safari and mobile viewports are not part of automated coverage. See `IMPLEMENTATION_REPORT.md` §6 for the complete limitations list and §7 for the follow-up audit log.

## Deployment

`npm run build` outputs a static site to `dist/`. Deploy that folder to any static host (Netlify, Vercel, GitHub Pages, S3/CloudFront, Nginx, etc.). No server runtime is required. All processing happens in the browser: IndexedDB for persistence, the Clipboard API for copying, and the browser print dialog for PDF export.

## Notes

- Documents are stored locally in this browser (IndexedDB).
- DOCX template uploads persist validated metadata (name, default font, file name, size); raw template bytes are not stored.
- DOCX export runs entirely in the browser.
