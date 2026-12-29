import { siteConfig } from "@/config/site";
import type { SeoRoute } from "@/config/seoRoutes";

/** Unique document title for a route (home uses the default title as-is). */
export function getDocumentTitle(route: SeoRoute | undefined): string {
  if (!route) return `Page not found | ${siteConfig.name}`;
  if (route.path === "/") return siteConfig.defaultTitle;
  return siteConfig.titleTemplate.replace("%s", route.title);
}

export function getMetaDescription(route: SeoRoute | undefined): string {
  return route?.description ?? siteConfig.defaultDescription;
}
