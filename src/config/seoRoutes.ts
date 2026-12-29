import seoRoutesData from "./seoRoutes.json";

export type SeoRouteKind = "home" | "content" | "guide" | "comparison" | "legal";

export interface SeoRoute {
  /** Canonical pathname, leading and trailing slash (except root). */
  path: string;
  title: string;
  description: string;
  h1: string;
  lede: string;
  kind: SeoRouteKind;
  /** For sitemap */
  changefreq: "weekly" | "monthly" | "yearly";
  priority: number;
  /** Primary nav label (null = not in nav) */
  navLabel: string | null;
  /** ISO date (used for sitemap lastmod and visible freshness) */
  lastmod: string;
  /** ISO date for article structured data */
  datePublished?: string;
}

/** Single source of truth for indexable routes (shared with build scripts). */
export const SEO_ROUTES: readonly SeoRoute[] = seoRoutesData.routes.map(
  route => ({
    ...route,
    kind: route.kind as SeoRouteKind,
    changefreq: route.changefreq as SeoRoute["changefreq"],
  })
);

export const NOT_FOUND_PATH = "/404/";

export const INDEXABLE_ROUTES = SEO_ROUTES.filter(r => r.path !== NOT_FOUND_PATH);

export function getSeoRoute(pathname: string): SeoRoute | undefined {
  const normalized = normalizePathname(pathname);
  return SEO_ROUTES.find(route => route.path === normalized);
}

export function normalizePathname(pathname: string): string {
  if (!pathname || pathname === "/") return "/";
  const withLeading = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

export function isArticleRoute(route: SeoRoute): boolean {
  return route.kind === "guide" || route.kind === "comparison";
}
