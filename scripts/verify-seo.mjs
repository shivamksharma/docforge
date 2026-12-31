/**
 * Verifies built SEO output: prerendered HTML, metadata lengths, canonical
 * origins, JSON-LD parsing/types, robots/sitemap/llms, 404 noindex, headers.
 * Run after `npm run build`.
 */
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");
const manifest = JSON.parse(
  fs.readFileSync(path.join(root, "src/config/seoRoutes.json"), "utf8")
);
const siteDefaults = JSON.parse(
  fs.readFileSync(path.join(root, "src/config/siteDefaults.json"), "utf8")
);

function loadDotEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const key = m[1];
    let value = m[2] || "";
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}
for (const name of [
  ".env.production.local",
  ".env.production",
  ".env.local",
  ".env",
]) {
  loadDotEnvFile(path.join(root, name));
}

const siteUrl = (process.env.VITE_SITE_URL || siteDefaults.siteUrl)
  .trim()
  .replace(/\/+$/, "");

function envBool(name, fallback) {
  const raw = String(process.env[name] ?? "").trim().toLowerCase();
  if (!raw) return fallback;
  if (["1", "true", "yes", "on"].includes(raw)) return true;
  if (["0", "false", "no", "off"].includes(raw)) return false;
  return fallback;
}
const llmsEnabled = envBool("VITE_LLMS_TXT_ENABLED", true);
const allowAiCrawlers = envBool("VITE_ALLOW_AI_CRAWLERS", true);

const failures = [];
function check(condition, message) {
  if (!condition) failures.push(message);
}

function routeFile(route) {
  if (route === "/") return path.join(dist, "index.html");
  return path.join(dist, route.replace(/^\/+|\/+$/g, ""), "index.html");
}

function extract(html, regex) {
  return html.match(regex)?.[1] ?? "";
}

for (const route of manifest.routes) {
  const file = routeFile(route.path);
  if (!fs.existsSync(file)) {
    failures.push(`${route.path}: missing prerendered file ${path.relative(root, file)}`);
    continue;
  }
  const html = fs.readFileSync(file, "utf8");
  const title = extract(html, /<title>([^<]*)<\/title>/i);
  const canonical = extract(html, /<link[^>]+rel="canonical"[^>]+href="([^"]*)"/i);
  const description = extract(
    html,
    /<meta[^>]+name="description"[^>]+content="([^"]*)"/i
  );
  const robots = extract(
    html,
    /<meta[^>]+name="robots"[^>]+content="([^"]*)"/i
  );
  const ogTitle = extract(html, /<meta[^>]+property="og:title"[^>]+content="([^"]*)"/i);
  const ogImage = extract(html, /<meta[^>]+property="og:image"[^>]+content="([^"]*)"/i);
  const twitterCard = extract(html, /<meta[^>]+name="twitter:card"[^>]+content="([^"]*)"/i);
  const h1Count = (html.match(/<h1[\s>]/gi) || []).length;
  const rootMatch = html.match(/<div id="root">([\s\S]*?)<\/div>\s*<\/body>/);
  const rootHtmlLength = rootMatch?.[1]?.length ?? 0;
  const jsonLdBlocks = [
    ...html.matchAll(
      /<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi
    ),
  ];

  check(title.length > 0 && title.length <= 60, `${route.path}: title length ${title.length} (${title})`);
  check(description.length > 50 && description.length <= 160, `${route.path}: description length ${description.length}`);
  check(canonical === `${siteUrl}${route.path}`, `${route.path}: canonical ${canonical} !== ${siteUrl}${route.path}`);
  check(robots.includes("index") && !robots.includes("noindex"), `${route.path}: robots should be indexable (${robots})`);
  check(ogTitle === title, `${route.path}: og:title mismatch`);
  check(ogImage === `${siteUrl}/og-image.png`, `${route.path}: og:image mismatch (${ogImage})`);
  check(twitterCard === "summary_large_image", `${route.path}: missing twitter card`);
  check(h1Count === 1, `${route.path}: expected exactly 1 <h1>, found ${h1Count}`);
  check(rootHtmlLength > 500, `${route.path}: root HTML looks empty (${rootHtmlLength} bytes)`);
  check(!html.includes("__SITE_URL__"), `${route.path}: unreplaced site placeholder`);
  check(!html.includes("<noscript>"), `${route.path}: prerender still contains noscript fallback`);
  check(jsonLdBlocks.length >= 1, `${route.path}: missing JSON-LD`);

  let types = [];
  for (const block of jsonLdBlocks) {
    try {
      const parsed = JSON.parse(block[1]);
      const graph = parsed["@graph"] || [parsed];
      types.push(
        ...graph.flatMap(node =>
          Array.isArray(node["@type"]) ? node["@type"] : [node["@type"]]
        )
      );
    } catch {
      failures.push(`${route.path}: invalid JSON-LD JSON`);
    }
  }
  for (const required of ["Organization", "WebSite", "WebPage"]) {
    check(types.includes(required), `${route.path}: missing ${required} JSON-LD`);
  }
  check(!JSON.stringify(types).includes("LocalBusiness"), `${route.path}: fabricated LocalBusiness schema`);
  if (route.kind === "guide" || route.kind === "comparison") {
    check(types.includes("Article"), `${route.path}: guide missing Article schema`);
    check(types.includes("BreadcrumbList"), `${route.path}: guide missing BreadcrumbList`);
  }
  if (route.path === "/") {
    check(types.includes("WebApplication"), "/: missing WebApplication");
    check(types.includes("SoftwareApplication"), "/: missing SoftwareApplication");
  }
  if (route.path === "/faq/" || route.path.includes("markdown-table-to-word") || route.path.includes("local-first") || route.path === "/compare/") {
    check(types.includes("FAQPage"), `${route.path}: missing FAQPage`);
  }
}

// 404 page checks
const notFound = path.join(dist, "404.html");
check(fs.existsSync(notFound), "missing dist/404.html");
const notFoundDir = path.join(dist, "404", "index.html");
check(fs.existsSync(notFoundDir), "missing dist/404/index.html");
for (const file of [notFound, notFoundDir]) {
  if (!fs.existsSync(file)) continue;
  const html = fs.readFileSync(file, "utf8");
  const robots = extract(html, /<meta[^>]+name="robots"[^>]+content="([^"]*)"/i);
  check(robots.includes("noindex"), `${path.relative(root, file)}: 404 missing noindex`);
  check(!html.includes('rel="canonical"'), `${path.relative(root, file)}: 404 must not have canonical`);
  check((html.match(/<h1[\s>]/gi) || []).length === 1, `${path.relative(root, file)}: 404 must have one h1`);
}

// robots.txt
const robotsFile = path.join(dist, "robots.txt");
check(fs.existsSync(robotsFile), "missing dist/robots.txt");
if (fs.existsSync(robotsFile)) {
  const robots = fs.readFileSync(robotsFile, "utf8");
  check(robots.includes(`Sitemap: ${siteUrl}/sitemap.xml`), "robots.txt sitemap origin mismatch");
  for (const bot of ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "Bingbot", "Googlebot"]) {
    check(robots.includes(`User-agent: ${bot}`), `robots.txt missing ${bot}`);
  }
  const aiSection = robots.slice(robots.indexOf("User-agent: GPTBot"));
  check(
    aiSection.includes(allowAiCrawlers ? "Allow: /" : "Disallow: /"),
    `robots.txt AI crawler policy mismatch (expected ${allowAiCrawlers ? "allow" : "disallow"})`
  );
}

// sitemap.xml
const sitemapFile = path.join(dist, "sitemap.xml");
check(fs.existsSync(sitemapFile), "missing dist/sitemap.xml");
if (fs.existsSync(sitemapFile)) {
  const sitemap = fs.readFileSync(sitemapFile, "utf8");
  check(sitemap.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), "sitemap missing XML declaration");
  for (const route of manifest.routes) {
    check(sitemap.includes(`<loc>${siteUrl}${route.path}</loc>`), `sitemap missing ${route.path}`);
  }
  check(!sitemap.includes("/404/"), "sitemap must not include 404");
}

// llms.txt (exists unless disabled for this build)
const llmsFile = path.join(dist, "llms.txt");
if (llmsEnabled) {
  check(fs.existsSync(llmsFile), "missing dist/llms.txt");
  if (fs.existsSync(llmsFile)) {
    const llms = fs.readFileSync(llmsFile, "utf8");
    check(llms.includes("# DocForge"), "llms.txt missing heading");
    check(llms.includes(`${siteUrl}/guides/markdown-to-docx/`), "llms.txt missing guide link");
    check(llms.includes(`${siteUrl}/compare/`), "llms.txt missing compare link");
  }
} else {
  check(!fs.existsSync(llmsFile), "llms.txt should be omitted when VITE_LLMS_TXT_ENABLED=false");
}

// headers
const headersFile = path.join(dist, "_headers");
check(fs.existsSync(headersFile), "missing dist/_headers");
if (fs.existsSync(headersFile)) {
  const headers = fs.readFileSync(headersFile, "utf8");
  for (const marker of [
    "Strict-Transport-Security",
    "Content-Security-Policy",
    "X-Content-Type-Options",
    "Referrer-Policy",
    "Permissions-Policy",
  ]) {
    check(headers.includes(marker), `_headers missing ${marker}`);
  }
  check(headers.includes("Cache-Control: public, max-age=31536000, immutable"), "_headers missing immutable asset cache");
}

// no placeholder origin anywhere in built text/html/rules
if (failures.length > 0) {
  console.error(`SEO verification failed (${failures.length}):`);
  for (const failure of failures) console.error(` - ${failure}`);
  process.exit(1);
}
console.log(
  `SEO verification passed: ${manifest.routes.length} indexable routes, 404, robots, sitemap, llms, headers (origin ${siteUrl}).`
);
