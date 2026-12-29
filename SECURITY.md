# Security Model (DocForge)

DocForge is a **loginless, local-first** browser workbench. There are no user accounts, no sign-in, no anonymous auth, and no backend or Cloud Functions.

## Core security guarantees

- **Local data stays local:** documents, version history, preferences, and personal templates live in IndexedDB on the user's device. They are never uploaded to Firebase or any API.
- **Core flows work offline:** Markdown editing, KaTeX preview, DOCX export, PDF print, and local templates do not depend on Firebase or any network request.
- **No secrets in the client:** only public Firebase web config values may be provided via `VITE_*` env vars. Never commit service-account keys, admin credentials, App Check debug tokens, or `.env.local`.
- **Typed boundaries:** repository interfaces in `src/services/repositories/types.ts` isolate persistence. Features never import Firebase SDKs; all Firebase access goes through `src/services/firebase/*` and is lazy-loaded with dynamic `import()`.

## Firebase posture (Spark/free tier, optional, disabled by default)

Firebase is off unless `VITE_FIREBASE_ENABLED=true` **and** a complete, format-validated web config is present (`src/config/firebase.ts`). Missing/invalid config, SDK load failure, offline mode, quota exhaustion, permission denial, or App Check failure never crash the app; core editing continues and Firebase-backed UI degrades inline.

### Selected services and why

| Service | Usage | Security rationale |
|---|---|---|
| **Hosting** | Optional static deploy of `dist/` (`firebase.json`, SPA rewrites, cache headers). `VITE_FIREBASE_HOSTING_ENABLED` gates the deploy script only. | No runtime access; serves public static assets. |
| **Analytics** | Optional, lazy-loaded after explicit opt-in consent, production-only. Sends minimal non-PII events (`document_created`, `template_applied`, `docx_export_completed`, `docx_export_failed`, `pdf_export_requested`) and GA4 page views. | Consent defaults to denied. No document content, titles, filenames, emails, or identifiers are sent. Uses `setConsent` to deny ads/personalization. |
| **Performance Monitoring** | Optional, lazy-loaded after the same opt-in consent, production-only. Default page traces plus a `docx_export` trace. | Same consent gate; no custom PII attributes; collection can be stopped immediately when consent is withdrawn. |
| **App Check** | Optional initialization when `VITE_FIREBASE_APPCHECK_SITE_KEY` is set (reCAPTCHA v3), skipped under emulators. | Attests app instances for any future writable service. Enforce it in the Firebase console (Firestore > App Check) before enabling client writes. Debug tokens are local-only and never committed. |
| **Firestore** | Optional additive **read-only** public template catalog (`publicTemplates`). | No client writes; no user documents; default-deny rules; listener scoped with `limit(24)` and only active while the Templates dialog is open. |

Rejected: Remote Config (no confirmed need), Realtime Database (no use case beyond Firestore), Cloud Storage (no uploads), FCM (no push use case), Cloud Functions/Cloud Run/Pub/Sub/BigQuery (not available on Spark / disallowed).

## Firestore rules (`firestore.rules`)

- `publicTemplates/{templateId}`: `allow read: if true` — public, read-only curated templates. No wildcard `read, write` rule exists anywhere.
- `allow write: if false` — no loginless client write path. Templates are curated via Firebase console or Admin SDK (which bypasses rules). This prevents anonymous write abuse and quota burn.
- `match /{document=**} { allow read, write: if false }` — default deny for every other path; no user documents or PII can be stored.
- The schema contract is mirrored client-side with Zod (`parsePublicTemplateRecord` in `src/services/validation.ts`): id pattern/size, title ≤ 80 chars, description ≤ 240, content ≤ 50,000 chars, allowed category enum, numeric `sortOrder` 0–9999, control-character rejection. Invalid remote documents are ignored on read and invalid cache entries rejected. `firestore.rules` documents the exact field validation required if a controlled write path is ever enabled.

### Quota safety (Spark)

- Public template listener: `orderBy("sortOrder")` + `limit(24)`, only while the Templates dialog is open, torn down on close/unmount, with persistent local cache and a validated `localStorage` snapshot for instant repeat opens. Initial open costs at most 24 document reads; changes cost 1 read per changed document. Avoids listening to unbounded collections or in the background.
- No client writes to Firestore. Analytics/Performance are zero-cost Spark services, loaded only after consent in production.
- If the daily read cap is reached, Firestore is disabled for the rest of the day by Firebase; the dialog shows an inline non-blocking unavailable state and local templates continue to work.

## Consent and privacy

- Telemetry consent is stored under `<storage-prefix>:telemetry-consent` in localStorage; absent/denied means nothing loads.
- The consent banner/control only appears in production builds when Firebase telemetry is configured. It is not a full-screen spinner/modal.
- Declining or withdrawing stops Analytics/Performance collection; no Firebase SDK is requested before consent.
- `VITE_ENABLE_ANALYTICS` (existing Clarity/GA4 HTML injection) is a separate owner-level opt-in; do not enable both generic GA4 and Firebase Analytics together.

## Operational checklist

1. Copy `.env.example` to `.env.local` and fill public Firebase web config. Keep `VITE_FIREBASE_ENABLED=false` for local-only builds.
2. Deploy rules + indexes: `npx firebase-tools deploy --only firestore:rules,firestore:indexes` (create the default database first if the project has none).
3. Enable App Check (reCAPTCHA v3) in Firebase console for Firestore before any future client write path; provide the site key via `VITE_FIREBASE_APPCHECK_SITE_KEY`.
4. Hosting: `VITE_FIREBASE_HOSTING_ENABLED=true npm run deploy:hosting` (after `npx firebase-tools login`). Add the custom domain in Firebase Hosting; managed SSL is provisioned automatically.
5. Local emulator: `npx firebase-tools emulators:start --only firestore` plus `VITE_FIREBASE_ENABLED=true`, `VITE_FIREBASE_TEMPLATES_ENABLED=true`, `VITE_FIREBASE_USE_EMULATORS=true`.
