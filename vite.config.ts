import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { loadEnv } from "vite";
import { defineConfig, type Plugin } from "vitest/config";
import siteDefaults from "./src/config/siteDefaults.json";

function readBool(value: string | undefined, fallback: boolean): boolean {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return fallback;
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function normalizeSiteUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");
  return trimmed || siteDefaults.siteUrl;
}

function absoluteAssetUrl(siteUrl: string, value: string): string {
  if (!value) return `${siteUrl}/og-image.png`;
  if (value.startsWith("http://") || value.startsWith("https://")) return value;
  return `${siteUrl}${value.startsWith("/") ? "" : "/"}${value}`;
}

/**
 * Injects site-origin placeholders, verification meta tags (only when
 * configured), and deferred production-only analytics loaders (only when
 * explicitly enabled with an ID) into index.html.
 *
 * Reads real `.env*` files through Vite's loadEnv so `.env.local` works.
 */
function seoHtmlPlugin(): Plugin {
  let isBuild = false;
  let mode = "production";
  return {
    name: "docforge-seo-html",
    configResolved(config) {
      isBuild = config.command === "build";
      mode = config.mode;
    },
    transformIndexHtml(html) {
      const fileEnv = loadEnv(mode, process.cwd(), "VITE_");
      const readEnv = (key: string): string => {
        const raw = process.env[key] ?? fileEnv[key] ?? "";
        return typeof raw === "string" ? raw.trim() : "";
      };

      const siteUrl = normalizeSiteUrl(readEnv("VITE_SITE_URL"));
      const ogImage = absoluteAssetUrl(
        siteUrl,
        readEnv("VITE_OG_IMAGE") || "/og-image.png"
      );
      const defaultTitle = siteDefaults.defaultTitle;
      const defaultDescription = siteDefaults.defaultDescription;

      let output = html
        .replaceAll("__SITE_URL__", escapeAttr(siteUrl))
        .replaceAll("__OG_IMAGE_URL__", escapeAttr(ogImage))
        .replaceAll("__OG_IMAGE_ALT__", escapeAttr(siteDefaults.ogImageAlt))
        .replaceAll("__SITE_NAME__", escapeAttr(siteDefaults.name))
        .replaceAll("__DEFAULT_TITLE__", escapeAttr(defaultTitle))
        .replaceAll("__DEFAULT_DESCRIPTION__", escapeAttr(defaultDescription))
        .replaceAll("__THEME_COLOR__", escapeAttr(siteDefaults.themeColor));

      const google = readEnv("VITE_GOOGLE_SITE_VERIFICATION");
      const bing = readEnv("VITE_BING_SITE_VERIFICATION");
      const clarity = readEnv("VITE_CLARITY_PROJECT_ID");
      const ga = readEnv("VITE_GA_MEASUREMENT_ID");
      const analyticsEnabled = readBool(
        readEnv("VITE_ENABLE_ANALYTICS"),
        false
      );

      const tags: string[] = [];
      if (google) {
        tags.push(
          `    <meta name="google-site-verification" content="${escapeAttr(google)}" />`
        );
      }
      if (bing) {
        tags.push(
          `    <meta name="msvalidate.01" content="${escapeAttr(bing)}" />`
        );
      }

      // Analytics are strictly production-only and require the master opt-in
      // plus a non-empty ID. They are injected after page load + idle so they
      // never compete with LCP or block first paint.
      if (isBuild && analyticsEnabled && (clarity || ga)) {
        const ids = JSON.stringify({
          clarity: clarity || null,
          ga: ga || null,
        }).replace(/</g, "\\u003c");
        tags.push(`    <script data-analytics-loader="true">
      (function () {
        var ids = ${ids};
        function load() {
          if (ids.clarity) {
            (function (c, l, a, r, i, t, y) {
              c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
              t = l.createElement(r); t.async = 1;
              t.src = "https://www.clarity.ms/tag/" + encodeURIComponent(i);
              y = l.getElementsByTagName(r)[0]; y.parentNode.insertBefore(t, y);
            })(window, document, "clarity", "script", ids.clarity);
          }
          if (ids.ga) {
            var s = document.createElement("script");
            s.async = true;
            s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(ids.ga);
            document.head.appendChild(s);
            window.dataLayer = window.dataLayer || [];
            window.gtag = function () { window.dataLayer.push(arguments); };
            window.gtag("js", new Date());
            window.gtag("config", ids.ga, { anonymize_ip: true });
          }
        }
        function schedule() {
          if (typeof window.requestIdleCallback === "function") {
            window.requestIdleCallback(function () { load(); }, { timeout: 3000 });
          } else {
            window.setTimeout(load, 0);
          }
        }
        if (document.readyState === "complete") {
          schedule();
        } else {
          window.addEventListener("load", schedule, { once: true });
        }
      })();
    </script>`);
      }

      if (tags.length > 0) {
        output = output.replace("</head>", `${tags.join("\n")}\n  </head>`);
      }
      return output;
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), seoHtmlPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          // Heavy, lazily-imported toolchains get their own chunks so they are
          // only fetched when an export, template upload, or math formula needs them.
          if (id.includes("/katex/")) return "katex";
          if (id.includes("/marked/")) return "markdown";
          if (id.includes("/docx/")) return "docx";
          if (id.includes("/jszip/")) return "jszip";
          if (
            id.includes("/react/") ||
            id.includes("/react-dom/") ||
            id.includes("/scheduler/")
          ) {
            return "react-vendor";
          }
          if (id.includes("/dexie/")) return "dexie";
          if (id.includes("/zod/")) return "zod";
          if (id.includes("/@radix-ui/")) return "radix";
          if (id.includes("/lucide-react/")) return "icons";
          return undefined;
        },
      },
    },
  },
  server: {
    port: 3000,
    strictPort: false,
    host: true,
  },
  preview: {
    port: 4173,
    strictPort: false,
    host: true,
  },
  test: {
    environment: "node",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    testTimeout: 20_000,
  },
});
