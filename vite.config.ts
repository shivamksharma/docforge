import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig, type Plugin } from "vitest/config";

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

function seoHtmlPlugin(): Plugin {
  let isBuild = false;
  return {
    name: "docforge-seo-html",
    configResolved(config) {
      isBuild = config.command === "build";
    },
    transformIndexHtml(html) {
      const google = (process.env.VITE_GOOGLE_SITE_VERIFICATION || "").trim();
      const bing = (process.env.VITE_BING_SITE_VERIFICATION || "").trim();
      const clarity = (process.env.VITE_CLARITY_PROJECT_ID || "").trim();
      const ga = (process.env.VITE_GA_MEASUREMENT_ID || "").trim();
      const analyticsEnabled = readBool(process.env.VITE_ENABLE_ANALYTICS, false);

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

      // Analytics scripts are injected only for production builds and only when
      // explicitly enabled with an ID. Never load in dev/test.
      if (isBuild && analyticsEnabled && clarity) {
        tags.push(`    <script type="text/javascript">
      (function(c,l,a,r,i,t,y){
        c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
        t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
        y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
      })(window, document, "clarity", "script", ${JSON.stringify(clarity)});
    </script>`);
      }
      if (isBuild && analyticsEnabled && ga) {
        const id = JSON.stringify(ga);
        tags.push(`    <script async src="https://www.googletagmanager.com/gtag/js?id=${escapeAttr(ga)}"></script>
    <script>
      window.dataLayer = window.dataLayer || [];
      function gtag(){dataLayer.push(arguments);}
      gtag('js', new Date());
      gtag('config', ${id}, { anonymize_ip: true });
    </script>`);
      }

      if (tags.length === 0) return html;
      return html.replace("</head>", `${tags.join("\n")}\n  </head>`);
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
