import { useEffect } from "react";
import { siteConfig, absoluteUrl } from "@/config/site";
import { isArticleRoute, type SeoRoute } from "@/config/seoRoutes";
import { getDocumentTitle, getMetaDescription } from "./meta";

function upsertMeta(selector: string, attrs: Record<string, string>) {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = document.createElement("meta");
    document.head.appendChild(el);
  }
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
}

function upsertLink(selector: string, attrs: Record<string, string>) {
  let el = document.head.querySelector<HTMLLinkElement>(selector);
  if (!el) {
    el = document.createElement("link");
    document.head.appendChild(el);
  }
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
}

function removeSelector(selector: string) {
  document.head.querySelector(selector)?.remove();
}

export function applySeo(route: SeoRoute) {
  const url = absoluteUrl(route.path);
  const title = getDocumentTitle(route);
  const description = getMetaDescription(route);
  const image = siteConfig.ogImage;
  const ogType = isArticleRoute(route) ? "article" : "website";

  document.title = title;
  document.documentElement.lang = siteConfig.language;

  upsertMeta('meta[name="description"]', {
    name: "description",
    content: description,
  });
  upsertMeta('meta[name="robots"]', {
    name: "robots",
    content:
      "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1",
  });
  upsertLink('link[rel="canonical"]', { rel: "canonical", href: url });

  const og: Record<string, string> = {
    "og:type": ogType,
    "og:site_name": siteConfig.name,
    "og:title": title,
    "og:description": description,
    "og:url": url,
    "og:image": image,
    "og:image:width": String(siteConfig.ogImageWidth),
    "og:image:height": String(siteConfig.ogImageHeight),
    "og:image:alt": siteConfig.ogImageAlt,
    "og:locale": siteConfig.locale,
  };
  for (const [property, content] of Object.entries(og)) {
    upsertMeta(`meta[property="${property}"]`, { property, content });
  }

  const twitter: Record<string, string> = {
    "twitter:card": siteConfig.twitterCard,
    "twitter:title": title,
    "twitter:description": description,
    "twitter:image": image,
    "twitter:image:alt": siteConfig.ogImageAlt,
  };
  for (const [name, content] of Object.entries(twitter)) {
    upsertMeta(`meta[name="${name}"]`, { name, content });
  }

  // JSON-LD is rendered by React components / prerender per route.
  removeSelector('script[data-seo-runtime="true"]');
}

/** Applies noindex metadata for unknown/404 paths. */
export function applyNotFoundSeo() {
  document.title = `Page not found | ${siteConfig.name}`;
  upsertMeta('meta[name="robots"]', { name: "robots", content: "noindex,follow" });
  removeSelector('link[rel="canonical"]');
  for (const sel of [
    'meta[property="og:url"]',
    'meta[property="og:title"]',
    'meta[property="og:description"]',
    'meta[property="og:image"]',
    'meta[property="og:type"]',
    'meta[name="twitter:title"]',
    'meta[name="twitter:description"]',
    'meta[name="twitter:image"]',
  ]) {
    removeSelector(sel);
  }
}

export function useSeo(route: SeoRoute | undefined) {
  useEffect(() => {
    if (route) applySeo(route);
  }, [route]);
}
