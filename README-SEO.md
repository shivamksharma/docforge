# DocForge SEO / AEO / GEO Setup Checklist

DocForge is local-first: no backend, no accounts, no document upload. All SEO/AEO work is static/build-time and client-side only. This checklist covers what is implemented in the repo and what the site owner must configure manually.

## What is implemented

- **Prerendered HTML for every indexable route** (`scripts/prerender.mjs`): `/`, `/features/`, `/templates/`, `/guides/`, `/guides/markdown-to-docx/`, `/guides/markdown-to-word-with-math/`, `/guides/markdown-table-to-word/`, `/guides/local-first-markdown-editor/`, `/compare/`, `/faq/`, `/about/`, `/privacy/` plus `/404/` and `dist/404.html`. Crawlers see real headings, content, metadata, and JSON-LD — not an empty `<div id="root">`.
- **Single route manifest:** `src/config/seoRoutes.json` drives routing metadata, sitemap, `llms.txt`, prerender routes, breadcrumbs, and structured data. `src/config/siteDefaults.json` holds the default origin/brand values.
- **Per-route metadata:** unique title ≤ 60 chars, description ≤ 160 chars, canonical URL, robots meta, Open Graph (title/description/url/image/width/height/alt/type/locale), Twitter card. Canonical URLs are derived from `VITE_SITE_URL` at build time (and via `siteConfig` at runtime); no hardcoded origins in `index.html`.
- **Structured data (JSON-LD only):** `Organization`, `WebSite`, `WebPage`, `BreadcrumbList`, `WebApplication` + `SoftwareApplication` (home/features), `FAQPage` (FAQ + question pages), `HowTo` (Markdown→DOCX + table guide), `Article` + `TechArticle` (guides/comparison), `ItemList` (templates/guides). No ratings, reviews, or fabricated stats; no `SearchAction` promise.
- **AEO/GEO content architecture:** answer-first intros/quick answers, question-targeted pages (Markdown table to Word, local-first/free editor with no account, editable math), honest comparison page (`/compare/`), visible "Last updated" dates from the route manifest, internal links from home/footer/guides, and `llms.txt`.
- **Crawl/index controls:** build-generated `robots.txt` with explicit Googlebot/Bingbot and AI crawler rules (`VITE_ALLOW_AI_CRAWLERS`), `sitemap.xml` with `lastmod` from the manifest, `llms.txt` (`VITE_LLMS_TXT_ENABLED`), noindex 404 page + `dist/404.html`.
- **Real 404 status:** `firebase.json` has no catch-all SPA rewrite, so unknown paths serve `404.html` with HTTP 404 on Firebase Hosting; Netlify/Vercel/Cloudflare Pages also serve `404.html` with 404. Do not add a catch-all rewrite to `index.html`.
- **Performance:** heavy libraries (`docx`, `jszip`, `katex`, `marked`, Firebase) stay lazily loaded; analytics are deferred until after `load` + idle; no render-blocking third-party scripts.
- **Security headers:** `public/_headers` + generated `dist/_headers` + `firebase.json` include `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options`, `Strict-Transport-Security`, and a CSP that expands for analytics/Firebase domains only when those are enabled at build time (Firebase Hosting config carries a compatible allowlist).

## 1) Configure environment (manual)

Copy `.env.example` to `.env.local` (gitignored) or set these in your hosting build environment:

| Variable | Purpose |
|---|---|
| `VITE_SITE_URL` | Canonical origin, no trailing slash (e.g. `https://your-domain.com`). Drives canonical, OG, sitemap, robots, LLM links, JSON-LD. |
| `VITE_GOOGLE_SITE_VERIFICATION` | GSC HTML-tag verification content value. Meta tag emitted only when non-empty. |
| `VITE_BING_SITE_VERIFICATION` | Bing Webmaster `msvalidate.01` content value. Emitted only when non-empty. |
| `VITE_ENABLE_ANALYTICS` | Master analytics toggle (default `false`). Analytics load only in production builds when `true` AND an ID is set. |
| `VITE_CLARITY_PROJECT_ID` | Microsoft Clarity project ID (optional). |
| `VITE_GA_MEASUREMENT_ID` | GA4 measurement ID `G-...` (optional; do not enable alongside Firebase Analytics). |
| `VITE_LLMS_TXT_ENABLED` | `true` (default) emits `/llms.txt`; `false` omits it. |
| `VITE_ALLOW_AI_CRAWLERS` | `true` allows GPTBot, ClaudeBot, PerplexityBot, Google-Extended, etc.; `false` disallows AI crawlers. |
| `VITE_GITHUB_URL` | Real public repository URL for Organization `sameAs` + footer link. Leave blank if none exists. |
| `VITE_GOOGLE_BUSINESS_PROFILE_URL` | Optional real Google Business Profile URL (only with a genuine business entity). |
| `VITE_OG_IMAGE` | Default social image path (default `/og-image.png`, 1200×630). |

Only `VITE_*` variables are exposed to client code. Never put secrets in them.

## 2) Google Search Console (manual)

1. Create/open a Domain or URL-prefix property for your production origin.
2. Choose **HTML tag** verification, copy only the `content` value into `VITE_GOOGLE_SITE_VERIFICATION`.
3. Rebuild + deploy. Confirm the tag exists in `dist/index.html` (only appears when the value is set).
4. Click **Verify** in GSC.
5. Submit sitemap: `https://your-domain.com/sitemap.xml`.
6. Use URL Inspection → **Request indexing** for `/`, `/guides/markdown-to-docx/`, `/guides/markdown-table-to-word/`, `/guides/local-first-markdown-editor/`, `/compare/`, `/faq/`.
7. Monitor Performance / Pages / Core Web Vitals and AI Overviews/citation visibility for target queries.

**HTML-file fallback:** instead of the meta tag you can drop the Google-provided `googleXXXX.html` file into `public/` and redeploy — it will be served at the site root.

## 3) Bing Webmaster Tools (manual)

1. Add your site in Bing Webmaster Tools.
2. Choose **Meta tag** verification, copy the `msvalidate.01` content value into `VITE_BING_SITE_VERIFICATION`.
3. Rebuild + deploy, then verify.
4. Submit sitemap: `https://your-domain.com/sitemap.xml`.
5. Use URL Submission / IndexNow if available for faster discovery.
6. Review Bing Webmaster **citation / topics and AI performance reporting** (where available in your account) to track how Bing Copilot and AI answers surface DocForge, alongside search performance reports.

**HTML-file fallback:** place the Bing-provided `BingSiteAuth.xml` in `public/` and redeploy.

## 4) Microsoft Clarity (manual)

1. Create a Clarity project and copy its project ID into `VITE_CLARITY_PROJECT_ID`.
2. Set `VITE_ENABLE_ANALYTICS=true`.
3. Deploy a **production** build. Clarity is injected only for production builds, only when both values are set, and only after page load + idle (deferred, non-blocking).
4. Verify: dev server HTML and dev/test builds contain no Clarity snippet; production HTML contains the loader, and the script request appears only after load.

## 5) Google Analytics 4 (optional)

1. Create a GA4 web stream and copy the `G-...` ID into `VITE_GA_MEASUREMENT_ID`.
2. Set `VITE_ENABLE_ANALYTICS=true`.
3. Deploy a production build. GA loads after load + idle; blank ID disables it.
4. If you use Firebase Analytics instead (consent-gated, default denied), do not also enable `VITE_ENABLE_ANALYTICS` with a GA ID to avoid double counting.

## 6) Google Business Profile (GMB) — only if a real business exists

DocForge is a web app, not a physical local business. **Do not create a fake local listing and do not add LocalBusiness schema without a genuine business entity.** Only if there is a real business name/address should you create a profile and set `VITE_GOOGLE_BUSINESS_PROFILE_URL`; it is added to Organization `sameAs` (no fabricated address schema is generated automatically).

## 7) Build, preview, verify

```bash
npm run typecheck
npm run lint
npm test
npm run build        # vite build + SEO files + prerender (Chromium required)
npm run preview      # serve dist/ locally
```

Crawler checks against the preview:

```bash
curl -s http://localhost:4173/ | grep -E '<title>|meta name="description"|rel="canonical"|og:title|application/ld\+json|<h1'
curl -s http://localhost:4173/guides/markdown-to-docx/ | grep -E '<title>|rel="canonical"|<h1'
curl -s http://localhost:4173/robots.txt
curl -s http://localhost:4173/sitemap.xml
curl -s http://localhost:4173/llms.txt
```

Verify with env vars both empty and populated:
- Empty: no `google-site-verification`, no `msvalidate.01`, no `data-analytics-loader` in built HTML.
- Populated: exact meta tags appear; analytics loader appears only in production builds.

Validate JSON-LD:
- Schema Markup Validator: https://validator.schema.org/
- Google Rich Results Test: https://search.google.com/test/rich-results (note: FAQ/HowTo rich results are retired; schema is kept for AI parsing and completeness, not a Google rich-result promise).

Lighthouse mobile (built preview): run against `/` and `/guides/markdown-to-docx/` and check SEO/Performance/Best Practices/Accessibility.

## 8) Deployment notes

- Deploy `dist/` to any static host (Firebase Hosting config included).
- Ensure `404.html` is served with HTTP **404** for unknown paths. Firebase config deliberately has no catch-all rewrite; Netlify/Vercel/Cloudflare Pages serve `404.html` with 404 automatically.
- Keep HTML uncached / short-cached; hashed `/assets/*` immutable (handled in `public/_headers`, generated `dist/_headers`, and `firebase.json`).
- Rebuild after changing `VITE_SITE_URL` so sitemap/robots/canonical/OG/JSON-LD all update together.
- HTTPS is required; Firebase Hosting provisions managed SSL for custom domains. HSTS is sent by the configured headers.

## 9) Off-site / third-party corroboration (manual)

AI citations are reinforced by consistent third-party mentions. Use the same name, one-liner, and canonical URL everywhere:

> DocForge — free, local-first, browser-based Markdown to DOCX/PDF editor with LaTeX math, tables, and code. No account, no backend document upload.

Places to submit manually (only where genuine/appropriate):
- GitHub repository (set `VITE_GITHUB_URL` once it exists)
- AlternativeTo
- Product Hunt launch
- Hacker News / relevant communities (honest launch post, no fake reviews)
- Awesome lists for local-first, open-source, Markdown, or privacy tools
- OSS/local-first directories

Do not fabricate reviews, ratings, user counts, or awards. Keep guide freshness dates current when features change (update `lastmod` in `src/config/seoRoutes.json`).
