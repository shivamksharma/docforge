import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");

function loadDotEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const key = m[1];
    let value = m[2] || "";
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
// Load env like Vite (simple subset): .env, .env.local, .env.production, .env.production.local
for (const name of [".env", ".env.local", ".env.production", ".env.production.local"]) {
  loadDotEnvFile(path.join(root, name));
}

function readEnv(name, fallback = "") {
  const v = process.env[name];
  return typeof v === "string" && v.trim() ? v.trim() : fallback;
}
function readBool(name, fallback) {
  const v = readEnv(name, "").toLowerCase();
  if (!v) return fallback;
  if (["1", "true", "yes", "on"].includes(v)) return true;
  if (["0", "false", "no", "off"].includes(v)) return false;
  return fallback;
}

const siteUrl = readEnv("VITE_SITE_URL", "https://docforge.app").replace(/\/+$/, "");
const allowAi = readBool("VITE_ALLOW_AI_CRAWLERS", true);

const routes = [
  { path: "/", changefreq: "weekly", priority: "1.0", lastmod: "2026-12-27" },
  { path: "/features/", changefreq: "monthly", priority: "0.9", lastmod: "2026-12-27" },
  { path: "/templates/", changefreq: "monthly", priority: "0.8", lastmod: "2026-12-27" },
  { path: "/guides/markdown-to-docx/", changefreq: "monthly", priority: "0.8", lastmod: "2026-12-27" },
  { path: "/guides/markdown-to-word-with-math/", changefreq: "monthly", priority: "0.8", lastmod: "2026-12-27" },
  { path: "/faq/", changefreq: "monthly", priority: "0.7", lastmod: "2026-12-27" },
  { path: "/about/", changefreq: "yearly", priority: "0.6", lastmod: "2026-12-27" },
  { path: "/privacy/", changefreq: "yearly", priority: "0.5", lastmod: "2026-12-27" },
];

function ensureDist() {
  if (!fs.existsSync(path.join(dist, "index.html"))) {
    throw new Error("dist/index.html not found. Run vite build first.");
  }
}

function writeRobots() {
  const lines = [
    "User-agent: *",
    "Allow: /",
    "",
    "# AI crawlers (AEO/GEO visibility). Controlled by VITE_ALLOW_AI_CRAWLERS.",
  ];
  const aiBots = ["GPTBot", "ChatGPT-User", "OAI-SearchBot", "ClaudeBot", "anthropic-ai", "PerplexityBot", "Google-Extended", "Applebot-Extended", "CCBot"];
  for (const bot of aiBots) {
    lines.push(`User-agent: ${bot}`);
    lines.push(allowAi ? "Allow: /" : "Disallow: /");
  }
  lines.push("", `Sitemap: ${siteUrl}/sitemap.xml`, "");
  fs.writeFileSync(path.join(dist, "robots.txt"), lines.join("\n"));
}

function writeSitemap() {
  const urls = routes.map((r) => `  <url>
    <loc>${siteUrl}${r.path}</loc>
    <lastmod>${r.lastmod}</lastmod>
    <changefreq>${r.changefreq}</changefreq>
    <priority>${r.priority}</priority>
  </url>`).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
  fs.writeFileSync(path.join(dist, "sitemap.xml"), xml);
}

function writeLlms() {
  const txt = `# DocForge

> DocForge is a local-first, browser-based Markdown editor that turns Markdown, LaTeX math, code, and tables into export-ready DOCX and PDF documents. No account. No backend. Documents stay in the browser (IndexedDB).

## What DocForge does
- Converts Markdown to DOCX (Word) with native tables, nested lists, code blocks, and editable math equations (OMML).
- Renders LaTeX math inline and as block equations in a live preview.
- Exports PDF via the browser print dialog.
- Stores documents locally in IndexedDB; supports templates, version history, and cross-tab sync.
- Runs entirely in the browser; core document content is not uploaded to a server.

## Key pages
- Home / editor: ${siteUrl}/
- Features: ${siteUrl}/features/
- Templates: ${siteUrl}/templates/
- Guide: Convert Markdown to DOCX: ${siteUrl}/guides/markdown-to-docx/
- Guide: Markdown to Word with LaTeX math: ${siteUrl}/guides/markdown-to-word-with-math/
- FAQ: ${siteUrl}/faq/
- About: ${siteUrl}/about/
- Privacy / local-first storage: ${siteUrl}/privacy/

## Canonical facts
- Product name: DocForge
- Category: Browser-based Markdown to DOCX / document editor
- Pricing: Free (no account required)
- Platform: Any modern browser
- Primary formats: Markdown input; DOCX and PDF export
- Math: LaTeX rendered in preview; exported to Word as editable OMML equations
- Privacy model: Local-first; documents stored in browser IndexedDB
`;
  fs.writeFileSync(path.join(dist, "llms.txt"), txt);
}

function patchIndexHtml() {
  const file = path.join(dist, "index.html");
  let html = fs.readFileSync(file, "utf8");
  // Replace the placeholder domain with the configured site URL.
  html = html.replaceAll("https://docforge.app", siteUrl);
  fs.writeFileSync(file, html);
}

function main() {
  ensureDist();
  patchIndexHtml();
  writeRobots();
  writeSitemap();
  writeLlms();
  console.log(`SEO files generated for ${siteUrl}`);
}

main();
