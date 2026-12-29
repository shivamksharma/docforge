import fs from "node:fs";
import path from "node:path";
import { launchBrowser, sleep, startPreviewServer } from "./lib/harness.mjs";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");

const routeManifest = JSON.parse(
  fs.readFileSync(path.join(root, "src/config/seoRoutes.json"), "utf8")
);
const routes = [
  ...routeManifest.routes.map(route => route.path),
  "/404/",
];

function routeToFile(route) {
  if (route === "/") return path.join(dist, "index.html");
  const clean = route.replace(/^\/+|\/+$/g, "");
  return path.join(dist, clean, "index.html");
}

function cleanPrerenderedHtml(html) {
  return (
    html
      // Noscript fallback is redundant once real route HTML is present, and its
      // heading would create a duplicate <h1> in raw crawler HTML.
      .replace(/<noscript>[\s\S]*?<\/noscript>/gi, "")
      // Remove runtime-injected Sonner toast CSS (React re-injects it on load).
      .replace(
        /<style type="text\/css">[^<]*\[data-sonner-toaster\][\s\S]*?<\/style>/gi,
        ""
      )
      // Remove viewport-specific inline style set by the live viewport hook.
      .replace(/<html([^>]*)\sstyle="[^"]*"/i, "<html$1")
  );
}

async function prerender() {
  if (!fs.existsSync(path.join(dist, "index.html"))) {
    throw new Error("dist/index.html not found. Run vite build first.");
  }

  const server = await startPreviewServer();
  const browser = await launchBrowser();
  const results = [];

  try {
    for (const route of routes) {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
      const url = `${server.url}${route === "/" ? "/" : route}`;
      try {
        await page.goto(url, { waitUntil: "networkidle0", timeout: 20000 });
      } catch {
        // networkidle0 can be flaky if a font lingers; fall back to domcontentloaded + settle.
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
      }
      // Allow React to render and effects (SEO head) to apply.
      await sleep(800);
      await page.waitForFunction(
        () => {
          const root = document.getElementById("root");
          return Boolean(root && root.innerHTML.trim().length > 50);
        },
        { timeout: 10000 }
      ).catch(() => {});
      await sleep(200);

      const html = cleanPrerenderedHtml(await page.content());
      const file = routeToFile(route);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, html, "utf8");

      const hasH1 = html.includes("<h1");
      const h1Count = (html.match(/<h1[\s>]/gi) || []).length;
      const hasCanonical = html.includes('rel="canonical"');
      const hasOg = html.includes('property="og:title"');
      const hasJsonLd = html.includes('application/ld+json');
      const hasNoindex = html.includes('name="robots" content="noindex');
      const title = (html.match(/<title>([^<]*)<\/title>/i) || [])[1] || "";
      results.push({
        route,
        file: path.relative(dist, file),
        title,
        hasH1,
        h1Count,
        hasCanonical,
        hasOg,
        hasJsonLd,
        hasNoindex,
        bytes: html.length,
      });
      await context.close().catch(() => {});
    }
  } finally {
    await browser.close().catch(() => {});
    await server.stop().catch(() => {});
  }

  // Also write 404.html for static hosts.
  const notFoundSrc = routeToFile("/404/");
  if (fs.existsSync(notFoundSrc)) {
    fs.copyFileSync(notFoundSrc, path.join(dist, "404.html"));
  }

  const failures = results.filter(r => {
    if (r.route === "/404/") return !r.hasNoindex || r.hasCanonical;
    return (
      !r.hasH1 ||
      r.h1Count !== 1 ||
      !r.hasCanonical ||
      !r.hasOg ||
      !r.hasJsonLd ||
      r.hasNoindex
    );
  });

  console.log("Prerender complete:\n");
  for (const r of results) {
    console.log(
      `${r.route.padEnd(38)} ${String(r.bytes).padStart(7)}B  h1=${r.h1Count} canon=${r.hasCanonical} og=${r.hasOg} ld=${r.hasJsonLd} noindex=${r.hasNoindex}  ${r.title}`
    );
  }
  if (failures.length > 0) {
    throw new Error(
      `Prerender validation failed for: ${failures.map(r => r.route).join(", ")}`
    );
  }
}

prerender().catch(err => {
  console.error(err);
  process.exit(1);
});
