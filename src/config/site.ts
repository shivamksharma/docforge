import { appConfig } from "./env";
import siteDefaults from "./siteDefaults.json";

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
  if (!trimmed) return siteDefaults.siteUrl;
  return trimmed;
}

function isHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

const siteUrl = normalizeSiteUrl(readEnv(import.meta.env.VITE_SITE_URL));

const ogImagePath = readEnv(import.meta.env.VITE_OG_IMAGE) || "/og-image.png";

const githubUrl = readEnv(import.meta.env.VITE_GITHUB_URL);
const googleBusinessProfileUrl = readEnv(
  import.meta.env.VITE_GOOGLE_BUSINESS_PROFILE_URL
);
const sameAs = [githubUrl, googleBusinessProfileUrl].filter(isHttpUrl);

export const siteConfig = {
  name: siteDefaults.name,
  productName:
    readEnv(import.meta.env.VITE_APP_NAME) || appConfig.name || siteDefaults.name,
  siteUrl,
  defaultTitle: siteDefaults.defaultTitle,
  titleTemplate: `%s | ${siteDefaults.name}`,
  defaultDescription: siteDefaults.defaultDescription,
  ogImage: ogImagePath.startsWith("http")
    ? ogImagePath
    : `${siteUrl}${ogImagePath.startsWith("/") ? "" : "/"}${ogImagePath}`,
  ogImagePath,
  ogImageWidth: siteDefaults.ogImageWidth,
  ogImageHeight: siteDefaults.ogImageHeight,
  ogImageAlt: siteDefaults.ogImageAlt,
  logoUrl: `${siteUrl}/logo.png`,
  locale: siteDefaults.locale,
  language: siteDefaults.language,
  themeColor: siteDefaults.themeColor,
  twitterCard: "summary_large_image" as const,
  githubUrl: isHttpUrl(githubUrl) ? githubUrl : "",
  googleBusinessProfileUrl: isHttpUrl(googleBusinessProfileUrl)
    ? googleBusinessProfileUrl
    : "",
  sameAs,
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
  llmsTxtEnabled: readBool(import.meta.env.VITE_LLMS_TXT_ENABLED, true),
} as const;

export type SiteConfig = typeof siteConfig;

export function absoluteUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${siteConfig.siteUrl}${normalized}`;
}
