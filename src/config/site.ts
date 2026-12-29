import { appConfig } from "./env";

function readEnv(value: string | undefined): string {
  return value?.trim() ?? "";
}

function readBool(value: string | undefined, fallback: boolean): boolean {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return fallback;
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function normalizeSiteUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed) return "https://docforge.app";
  return trimmed;
}

const siteUrl = normalizeSiteUrl(
  readEnv(import.meta.env.VITE_SITE_URL) || "https://docforge.app"
);

const ogImagePath = readEnv(import.meta.env.VITE_OG_IMAGE) || "/og-image.png";

export const siteConfig = {
  name: "DocForge",
  productName: readEnv(import.meta.env.VITE_APP_NAME) || appConfig.name || "DocForge",
  siteUrl,
  defaultTitle: "DocForge — Markdown to DOCX editor with LaTeX math",
  titleTemplate: "%s | DocForge",
  defaultDescription:
    "DocForge is a local-first, browser-based Markdown editor that turns Markdown, LaTeX math, code, and tables into export-ready DOCX and PDF documents. No account. No backend.",
  ogImage: ogImagePath.startsWith("http")
    ? ogImagePath
    : `${siteUrl}${ogImagePath.startsWith("/") ? "" : "/"}${ogImagePath}`,
  ogImagePath,
  locale: "en_US",
  language: "en",
  themeColor: "#f4f4f2",
  twitterCard: "summary_large_image" as const,
  githubUrl: readEnv(import.meta.env.VITE_GITHUB_URL),
  googleBusinessProfileUrl: readEnv(import.meta.env.VITE_GOOGLE_BUSINESS_PROFILE_URL),
  verification: {
    google: readEnv(import.meta.env.VITE_GOOGLE_SITE_VERIFICATION),
    bing: readEnv(import.meta.env.VITE_BING_SITE_VERIFICATION),
  },
  analytics: {
    enabled: readBool(import.meta.env.VITE_ENABLE_ANALYTICS, false),
    clarityProjectId: readEnv(import.meta.env.VITE_CLARITY_PROJECT_ID),
    gaMeasurementId: readEnv(import.meta.env.VITE_GA_MEASUREMENT_ID),
  },
  allowAiCrawlers: readBool(import.meta.env.VITE_ALLOW_AI_CRAWLERS, true),
} as const;

export type SiteConfig = typeof siteConfig;

export function absoluteUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${siteConfig.siteUrl}${normalized}`;
}
