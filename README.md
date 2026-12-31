# DocForge

**Turn Markdown, LaTeX math, code, and tables into polished DOCX and PDF documents — entirely in your browser.**

[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-7-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](#license)

![DocForge — local-first Markdown to DOCX editor](public/og-image.png)

DocForge is a local-first document workbench for technical writing and AI-generated Markdown. Write or paste Markdown, preview formulas, code, and tables live, then export to Word (`.docx`) or PDF. Documents, templates, preferences, and version history stay in your browser's IndexedDB — no account and no backend required.

## Table of Contents

- [Features](#features)
- [Tech Stack](#tech-stack)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [Keyboard Shortcuts](#keyboard-shortcuts)
- [Scripts](#scripts)
- [Project Structure](#project-structure)
- [Architecture](#architecture)
- [Testing and Audits](#testing-and-audits)
- [Deployment](#deployment)
- [Privacy and Security](#privacy-and-security)
- [Contributing](#contributing)
- [License](#license)

## Features

### Editor and preview

- Live Markdown editor with a sanitized HTML preview (`marked`)
- Two-way preview editing: edit the rendered document and sync changes back to Markdown
- Inline (`$...$`) and block (`$$...$$`) LaTeX math via KaTeX, with explicit errors for malformed formulas
- Code blocks with paper, ink, and dusk themes; tables, blockquotes, nested lists, and links
- Compatibility panel highlighting unsupported Markdown constructs before export
- Starter sample and built-in Markdown templates (scientific notes, equations, structured documents)

### Export

- Native DOCX export using `docx`, including headings, tables and merged cells, nested lists, shaded code blocks, and editable Word equations (OMML)
- DOCX style templates: upload a `.docx` to read its default font and apply it on export (raw file bytes are not stored)
- PDF export through the browser print dialog with a print-optimized layout
- Heavy export and math libraries (`docx`, `jszip`, `katex`) are lazily loaded only when needed

### Workspace and persistence

- Home route opens directly into the editor workspace with a default “Untitled document”
- Multi-document library with create, switch, rename, delete, and pagination
- 400 ms debounced autosave with inline error recovery and retry
- Version history capped at 20 snapshots per document, including manual snapshots, restore, and autosave coalescing
- Local-first storage in IndexedDB via Dexie, with realtime cross-tab synchronization
- Light and dark theme persisted across reloads and tabs
- One-time idempotent migration from legacy `localStorage` history, templates, and theme
- Responsive layout with mobile Source/Preview tab switching and accessible dialogs

## Tech Stack

| Layer              | Technology                                                                  |
| ------------------ | --------------------------------------------------------------------------- |
| UI                 | React 19, TypeScript 5.6, Tailwind CSS 4, Radix UI primitives, lucide-react |
| Build              | Vite 7, `@vitejs/plugin-react`, `@tailwindcss/vite`                         |
| Storage            | IndexedDB (Dexie 4), Zod runtime validation                                 |
| Documents and math | `docx`, `marked`, `katex`, `jszip`                                          |
| Quality            | ESLint 9, Prettier 3, Vitest 4 + `happy-dom`, `puppeteer-core`              |
| Optional services  | Firebase Hosting, consent-gated Analytics/Performance, read-only public templates (all disabled by default), SEO configuration |

## Quick Start

### Prerequisites

- **Node.js 20.19+** (or 22.12+)
- **npm**
- **Chromium or Chrome** for `npm run build` (static prerendering), `npm run test:e2e`, and `npm run test:contrast`

The browser scripts look for an executable via `CHROME_PATH`, `PUPPETEER_EXECUTABLE_PATH`, Playwright's browser cache (`chromium-*`), then common system paths. If none is found, set it explicitly:

```bash
export CHROME_PATH=/path/to/chrome
```

### Install and run

```bash
git clone <your-repository-url>
cd docforge
npm install
npm run dev
```

Vite starts on [http://localhost:3000](http://localhost:3000).

### Production build

```bash
npm run build
npm run preview
```

`npm run build` runs TypeScript checking, builds the Vite bundle into `dist/`, generates SEO files (`robots.txt`, `sitemap.xml`, `llms.txt`, `_headers`), and prerenders every indexable route plus `404.html`. `npm run verify:seo` validates the built metadata, JSON-LD, sitemap/robots/llms, and headers.

## Configuration

No environment variables are required for default local-first use. Copy `.env.example` to `.env.local` to override settings:

```bash
cp .env.example .env.local
```

Only `VITE_*` variables are exposed to client code and bundled into production output. **Never put secrets in them.**

| Variable                           | Default                | Description                                                   |
| ---------------------------------- | ---------------------- | ------------------------------------------------------------- |
| `VITE_APP_NAME`                    | `docforge`             | Brand name shown in the workspace header                      |
| `VITE_STORAGE_PREFIX`              | `docforge`             | Prefix for IndexedDB name, storage keys, and realtime channel |
| `VITE_SITE_URL`                    | `https://docforge.app` | Canonical origin used for SEO URLs, sitemap, and JSON-LD      |
| `VITE_OG_IMAGE`                    | `/og-image.png`        | Social share image path or full URL                           |
| `VITE_GOOGLE_SITE_VERIFICATION`    | —                      | Google Search Console meta verification value                 |
| `VITE_BING_SITE_VERIFICATION`      | —                      | Bing Webmaster Tools meta verification value                  |
| `VITE_ALLOW_AI_CRAWLERS`           | `true`                 | Allow or disallow major AI crawlers in generated `robots.txt` |
| `VITE_LLMS_TXT_ENABLED`            | `true`                 | Generate `/llms.txt` (set `false` to omit it)                 |
| `VITE_GITHUB_URL`                  | —                      | Public repository URL used in footer and structured data      |
| `VITE_GOOGLE_BUSINESS_PROFILE_URL` | —                      | Optional business profile URL (only if genuinely applicable)  |
| `VITE_ENABLE_ANALYTICS`            | `false`                | Master opt-in for production analytics                        |
| `VITE_CLARITY_PROJECT_ID`          | —                      | Microsoft Clarity project ID                                  |
| `VITE_GA_MEASUREMENT_ID`           | —                      | Optional GA4 measurement ID (`G-XXXXXXXXXX`)                  |
| `VITE_FIREBASE_ENABLED`            | `false`                | Master switch for optional Firebase runtime services          |
| `VITE_FIREBASE_ANALYTICS_ENABLED`  | `false`                | Optional Firebase Analytics (prod-only, opt-in consent)       |
| `VITE_FIREBASE_PERFORMANCE_ENABLED`| `false`                | Optional Performance Monitoring (prod-only, opt-in consent)   |
| `VITE_FIREBASE_TEMPLATES_ENABLED`  | `false`                | Optional read-only public template catalog (Firestore)        |
| `VITE_FIREBASE_APPCHECK_SITE_KEY`  | —                      | Optional App Check reCAPTCHA v3 site key                      |
| `VITE_FIREBASE_USE_EMULATORS`      | `false`                | Point Firestore at the local emulator (127.0.0.1:8080)        |
| `VITE_FIREBASE_HOSTING_ENABLED`    | `false`                | Deploy-time gate for `npm run deploy:hosting`                 |

Public Firebase web config variables (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_MEASUREMENT_ID`) are documented in [`.env.example`](.env.example). Supply them via `.env.local` or deployment env — never hardcode config or secrets in source. All Firebase and analytics features are disabled by default; core editing/export works with no Firebase config or network.

## Keyboard Shortcuts

| Shortcut           | Action                         |
| ------------------ | ------------------------------ |
| `Ctrl/Cmd + D`     | Open the Export DOCX dialog    |
| `Ctrl/Cmd + P`     | Print / save as PDF            |
| `Ctrl/Cmd + Enter` | Save a manual version snapshot |

Shortcuts are ignored while a dialog or drawer is open.

## Scripts

| Command                 | Description                                                   |
| ----------------------- | ------------------------------------------------------------- |
| `npm run dev`           | Start the Vite development server                             |
| `npm run build`         | Type-check, build, generate SEO files, and prerender routes   |
| `npm run preview`       | Preview the production build locally                          |
| `npm run lint`          | Run ESLint                                                    |
| `npm run typecheck`     | Run TypeScript type checking                                  |
| `npm run test`          | Run Vitest unit and DOM-flow tests                            |
| `npm run test:watch`    | Run Vitest in watch mode                                      |
| `npm run test:e2e`      | Build, then run real-browser E2E flows in Chromium            |
| `npm run test:contrast` | Build, then run the WCAG 2.1 AA contrast audit in both themes |
| `npm run verify:bundle` | Assert Firebase SDK code is not in the initial bundle         |
| `npm run verify:seo`    | Validate prerendered metadata, JSON-LD, sitemap, robots, llms, headers |
| `npm run firebase:emulators` | Start the Firestore emulator for local template work    |
| `npm run deploy:hosting`| Build and deploy `dist/` to Firebase Hosting (opt-in)         |
| `npm run format`        | Format source files with Prettier                             |
| `npm run format:check`  | Check formatting with Prettier                                |

Additional verification commands:

```bash
# Run matching E2E flows only
node scripts/e2e.mjs --filter=history

# Log E2E steps
E2E_TRACE=1 npm run test:e2e

# Responsive layout audit against the production build
npm run build && node scripts/responsive-audit.mjs
```

The real-browser scripts serve `dist/` through `vite preview` on a random free `127.0.0.1` port and stop the server afterwards. They make no network requests beyond the local preview server. E2E failures save a screenshot in the OS temp directory.

## Project Structure

```text
public/
  favicon.svg            # App icon
  og-image.png           # Default social preview image (1200×630)
  robots.txt             # Static fallback robots file
  site.webmanifest       # Web app manifest
  _headers               # Static-host security and cache headers
scripts/
  e2e.mjs                # Real-browser end-to-end flows
  contrast-audit.mjs     # WCAG 2.1 AA contrast audit
  responsive-audit.mjs   # Multi-viewport responsive audit
  generate-seo-files.mjs # Generates robots.txt, sitemap.xml, llms.txt
  prerender.mjs          # Prerenders static HTML routes and 404.html
  verify-seo.mjs         # Validates built metadata, JSON-LD, sitemap, robots, headers
  lib/harness.mjs        # Chromium discovery, preview server, Puppeteer launch
src/
  main.tsx               # Application entry point
  App.tsx                # Providers, error boundary, client-side routing
  index.css              # Tailwind entry, design tokens, print/skeleton styles
  components/
    ErrorBoundary.tsx    # Scoped error boundaries with recovery UI
    ui/                  # Reusable primitives (button, dialog, sheet, skeleton, ...)
  config/
    breakpoints.ts       # Responsive media query constants
    constants.ts         # Limits, storage keys, autosave/skeleton timings
    env.ts               # App identity environment configuration
    firebase.ts          # Optional Firebase config validation + service flags
    seoRoutes.json       # Single source of truth for indexable routes/metadata
    seoRoutes.ts         # Typed route accessors (consumed by app + build scripts)
    siteDefaults.json    # Default origin/brand/social values (overridable by env)
    site.ts              # Site/SEO/analytics configuration
    templates.ts         # Built-in template registry
  seo/
    content.ts           # FAQ, HowTo steps, and comparison content shared with JSON-LD
    meta.ts              # Title/description helpers
    schema.ts            # JSON-LD graph builders (Organization, WebSite, WebApplication, FAQPage, HowTo, Article, BreadcrumbList)
    useSeo.ts            # Runtime head metadata updates + 404 noindex
  features/
    docforge/
      DocForgePage.tsx   # Workspace composition root and orchestration
      constants.ts       # Code-block themes
      components/        # Source pane, preview, library, history, dialogs, topbar
      hooks/             # Live data, autosave, preview, DOCX export/templates
      utils/
        conversion.ts    # Markdown/LaTeX to DOCX conversion (lazy loaded)
        markdown.ts      # Sanitized Markdown preview and HTML-to-Markdown
        mathRenderer.ts  # Lazy KaTeX integration
        format.ts        # Timestamps, byte sizes, version labels
    marketing/
      MarketingPage.tsx  # Features, templates, guides, FAQ, about, privacy
      HomeSeoSection.tsx # Homepage SEO content and JSON-LD
      marketing.css      # Marketing page styles
  hooks/                 # Shared hooks (repo query, delayed flag, IME composition)
  seo/
    useSeo.ts            # Document head updates
  services/
    db.ts                # Dexie schema and versioned migrations
    migrations.ts        # Legacy localStorage migration and template seeding
    realtime.ts          # BroadcastChannel + storage-event sync bus
    repositoryService.ts # Repository wiring and bootstrap
    publicTemplatesService.ts # Optional public template adapter selection
    repositories/        # Typed repository interfaces and IndexedDB implementations
    validation.ts        # Zod schemas and repair/normalization helpers
    telemetry.ts         # Consent-gated, prod-only telemetry facade
    docxExport.ts        # DOCX template parsing, validation, and export/download
    firebase/            # Lazy Firebase bootstrap, telemetry, read-only templates
  state/
    RepositoriesContext.tsx # Database bootstrap status and repository injection
    ThemeContext.tsx     # Theme state, persistence, cross-tab sync, rollback
  types/
    docforge.ts          # Shared feature types
  utils/                 # Errors, logger, clipboard, download, text, IDs
```

## Architecture

- **Home workspace bootstrap:** `/` always renders the editor workspace. When no documents exist, the app atomically ensures a blank “Untitled document” so visitors land directly in the editor. Deleting the last document creates a fresh default document instead of showing an empty screen.
- **Single source of truth:** documents, versions, templates, and preferences live in IndexedDB (`docforge-db`) behind typed repository interfaces in `src/services/repositories`. Feature code depends on repository interfaces rather than Dexie directly.
- **Schema and migrations:** `src/services/db.ts` defines the Dexie schema (`documents`, `documentVersions`, `templates`, `preferences`, `meta`) with versioned migrations. A one-time, idempotent migration imports legacy localStorage history, templates, and theme, then removes the legacy keys.
- **Thin localStorage usage:** `localStorage` only stores a `theme` mirror for the pre-paint script in `index.html` and a `${prefix}:storage-version` marker. IndexedDB remains authoritative.
- **Realtime sync:** repositories combine Dexie `liveQuery` with a `BroadcastChannel` bus and a `storage`-event fallback so open tabs converge immediately. Mutations are validated with Zod; corrupt records are repaired or ignored and surfaced safely.
- **Autosave and history:** edits update the UI immediately and persist after a 400 ms debounce. Autosave snapshots coalesce within 10 seconds, history is capped at 20 versions, and pending edits flush on document switch, unmount, `pagehide`, and `visibilitychange`. Save failures keep the draft, show an inline error with retry, and surface a toast.
- **Loading states:** the shell, header, toolbar, and buttons render immediately. Only data-dependent regions use skeleton primitives, delayed by 100 ms and disabled for `prefers-reduced-motion`.
- **Routing and SEO:** `src/features/marketing/MarketingPage.tsx` serves the `/features/`, `/templates/`, `/guides/`, `/guides/...`, `/compare/`, `/faq/`, `/about/`, and `/privacy/` routes from the shared `src/config/seoRoutes.json` manifest. `App.tsx` handles client-side link navigation; `scripts/prerender.mjs` emits static HTML with per-route metadata and JSON-LD for every route plus `404.html`, while `generate-seo-files.mjs` writes `robots.txt`, `sitemap.xml`, `llms.txt`, and `_headers` using `VITE_SITE_URL`. Unknown paths serve `404.html` with a real 404 status on static hosts (no catch-all SPA rewrite). See [`README-SEO.md`](README-SEO.md) for the full GSC/Bing/Clarity/AEO setup checklist.
- **Structured data & AEO:** `src/seo/schema.ts` builds JSON-LD (`Organization`, `WebSite`, `WebPage`, `BreadcrumbList`, `WebApplication` + `SoftwareApplication`, `FAQPage`, `HowTo`, `Article`/`TechArticle`, `ItemList`) that matches visible page content. Guides and the comparison page include answer-first copy, visible "Last updated" dates, FAQ blocks, and internal links; there are no ratings, reviews, or fabricated stats.
- **Bundle splitting:** the DOCX converter (`docx`), `jszip`, KaTeX, and other heavy dependencies are dynamically imported only when needed.
- **Logging and config:** application code logs through `src/utils/logger.ts` (silent in production builds). Environment access is centralized in `src/config/env.ts` and `src/config/site.ts`.
- **Optional Firebase (Spark only):** disabled by default and lazily imported; the initial bundle contains no Firebase SDK code. Hosting is deploy-time config (`firebase.json`, `firestore.rules`). Analytics/Performance load only in production after explicit opt-in consent (default denied) and never receive document content or PII. If `VITE_FIREBASE_TEMPLATES_ENABLED=true`, the Templates dialog shows a read-only curated `publicTemplates` catalog from Firestore: `limit(24)`, `onSnapshot` only while the dialog is open, local cache-first rendering, Zod-validated documents, no client writes, and default-deny rules. Features depend on typed repository interfaces (`PublicTemplatesRepository`), never on Firebase SDKs directly. See [`SECURITY.md`](SECURITY.md).

## Testing and Audits

### Unit and DOM-flow tests

```bash
npm test
```

Vitest with `happy-dom` and `fake-indexeddb` covers:

- repositories (CRUD, default-document bootstrap, autosave coalescing, snapshot promotion, version cap, cascading deletes) and legacy storage migrations
- realtime sync over both `BroadcastChannel` and `storage` events
- DOCX XML generation (tables, merged cells, nested lists, OMML math, template fonts), filename normalization, and template parsing/zip-safety limits
- Markdown sanitization, math extraction, malformed math, and preview editing round-trips
- autosave behavior, skeleton timing, delayed-flag timing, error boundaries, error mapping, formatting helpers, shortcut labels, and full DOM-level app flows (including slow-repository skeleton behavior)
- Firebase config validation (disabled/missing/invalid/valid), lazy repository adapter (query scoping, cache, realtime updates, teardown, errors), public-template Zod validation, consent-gated telemetry activation, consent UI, and shared-template skeleton/error/live-update behavior
- SEO route manifest integrity (unique canonical paths, title ≤ 60 chars, description ≤ 160 chars, valid dates) and JSON-LD builders (required types, visible FAQ/HowTo parity, breadcrumbs, no fake ratings/SearchAction/LocalBusiness)

### Real-browser E2E

```bash
npm run test:e2e
```

Builds `dist/`, serves it with `vite preview`, and drives Chromium through `puppeteer-core`. Each flow runs in a fresh browser context (isolated IndexedDB, localStorage, clipboard permissions, and download directory) with a per-flow watchdog and assertions that no page errors or console errors occur.

Flows cover home workspace bootstrap, autosave and reload persistence, sample template seeding, preview sanitization and KaTeX, preview edit round-trips, clipboard/clear/restore, history snapshots and restore, DOCX ZIP contents, DOCX template upload/apply/remove, template CRUD, two-tab realtime sync, keyboard shortcuts, print CSS, multi-document library behavior, pagination, and accessibility/focus handling.

### Contrast audit

```bash
npm run test:contrast
```

Loads the production build in Chromium for light and dark themes, auditing live UI states plus CSS-class-based probes for error and edge states. It walks visible text nodes, input values, and placeholders, composites foreground/background colors and cumulative opacity, and enforces WCAG 2.1 AA ratios (4.5:1 normal text, 3:1 large text).

### Responsive audit

```bash
npm run build && node scripts/responsive-audit.mjs
```

Runs layout, overflow, hit-target, and accessibility probes across desktop, mobile, zoom/reflow, touch, print, reduced-motion, and realtime-sync scenarios. This suite runs in Chromium; Firefox and Safari are not part of automated coverage.

## Deployment

`npm run build` outputs a static site to `dist/`. No server runtime is required — all processing happens in the browser (IndexedDB for persistence, Clipboard API for copying, and the browser print dialog for PDF export).

### Firebase Hosting (optional, included configuration)

`firebase.json` is configured for Firebase Hosting with `dist` as the public directory, clean URLs, trailing slashes, cache headers, security headers, prerendered route directories, and `404.html` handling. `.firebaserc` targets `docforge-55b95` (change it for your own fork/project). Hosting is optional — generic static hosts still work.

```bash
# 1. One-time CLI auth (skip in CI where FIREBASE_TOKEN is set)
npx firebase-tools login

# 2. Deploy security rules + indexes if you enable the public template catalog
npx firebase-tools deploy --only firestore:rules,firestore:indexes

# 3. Build + deploy Hosting (requires VITE_FIREBASE_HOSTING_ENABLED=true)
VITE_FIREBASE_HOSTING_ENABLED=true npm run deploy:hosting
```

Deep links and unknown paths rewrite to `/index.html` (or prerendered static HTML), and assets get immutable cache headers. To use a custom domain, open Firebase console → Hosting → Add custom domain, follow the DNS instructions, and Firebase provisions managed SSL automatically. Enable App Check enforcement in the Firebase console for Firestore before ever adding a client write path.

### Local Firebase Emulator

```bash
# Start Firestore emulator (rules from firestore.rules, project docforge-55b95)
npx firebase-tools emulators:start --only firestore

# In .env.local:
# VITE_FIREBASE_ENABLED=true
# VITE_FIREBASE_TEMPLATES_ENABLED=true
# VITE_FIREBASE_USE_EMULATORS=true
# ...plus the public web config values
```

Seed `publicTemplates` documents with the admin/console (or emulator REST/UI); the client only reads them. If your Java runtime is older than 21, use `npx firebase-tools@13.35.1` for local emulator runs.

### Vercel (included configuration)

`vercel.json` configures the Vite framework preset, `outputDirectory: "dist"`, `buildCommand: "npm run build"`, and an install command that installs Chromium’s shared libraries (Vercel’s build image is Amazon Linux 2023, so it uses `dnf`, not `apt-get`/Playwright `--with-deps`) and downloads Chromium for the prerender step:

```bash
dnf install -y nss nspr atk at-spi2-atk at-spi2-core cups-libs dbus-libs libdrm mesa-libgbm glib2 pango cairo alsa-lib libX11 libxcb libXcomposite libXdamage libXext libXfixes libXrandr libxkbcommon fontconfig dejavu-sans-fonts && npm install && npx playwright install chromium
```

The repo must keep `scripts/` and `playwright` (devDependency) tracked, because `npm run build` runs `scripts/generate-seo-files.mjs` and `scripts/prerender.mjs` (Puppeteer/Playwright Chromium renders the static routes). `docs/` remains gitignored/local. Set the `VITE_*` environment variables from `.env.example` in Vercel Project Settings → Environment Variables (at minimum `VITE_SITE_URL`; verification/analytics IDs as needed).

### Generic static hosting

Deploy the contents of `dist/` to Netlify, Vercel, GitHub Pages, Cloudflare Pages, S3/CloudFront, Nginx, or any static host. On GitHub-connected hosts the build requires the tracked `scripts/` directory and Chromium for prerendering.

- Serve `404.html` with a real HTTP 404 status for unknown paths (Firebase config has no catch-all rewrite; Netlify/Vercel/Cloudflare Pages do this automatically). Do not add an SPA fallback to `/index.html` for unknown routes.
- Set `VITE_SITE_URL` to your real production origin before building so canonical URLs, Open Graph tags, sitemap, robots, and JSON-LD point to the correct domain.
- `public/_headers` is copied into the build output for hosts that support `_headers` files.

## Privacy and Security

- **Local-first:** documents, versions, templates, and preferences are stored in IndexedDB on the user's device. Core editing/export works without an account or backend.
- **No uploads for core flows:** Markdown, math, DOCX generation, and PDF printing run in the browser.
- **Safe preview:** Markdown preview escapes raw HTML, rejects unsafe link/image protocols (`javascript:`, `data:`, `vbscript:`), and shows malformed math as explicit errors.
- **DOCX template validation:** uploads are size/type checked and inspected with ZIP entry, compression-ratio, and expanded-size limits before parsing. Only validated metadata (name, default font, filename, size) is stored.
- **Optional services off by default:** Firebase and analytics require explicit opt-in environment flags; Firebase SDK modules are dynamically imported and are never in the initial bundle. Analytics/Performance load only in production builds, only after explicit user consent (default denied), and never receive document content or PII.
- **Loginless security model:** no auth and no client writes to Firebase. `firestore.rules` allows public reads only on the exact `publicTemplates` collection, denies all writes, and default-denies every other path. Client Zod validation rejects malformed remote template documents and cache entries. See [`SECURITY.md`](SECURITY.md) for the full rationale and quota analysis.

## Contributing

Contributions are welcome.

1. Fork the repository and create a feature branch.
2. Install dependencies with `npm install`.
3. Make your change and add or update tests where appropriate.
4. Run the checks:

   ```bash
   npm run lint
   npm run typecheck
   npm run test
   npm run build
   ```

5. Open a pull request describing the change and any verification performed.

Please keep changes consistent with the existing TypeScript, repository-interface, validation, and testing patterns.

## License

Released under the [MIT License](https://opensource.org/licenses/MIT).
