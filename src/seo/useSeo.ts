import { useEffect } from "react";
import { siteConfig, absoluteUrl } from "@/config/site";
import type { SeoRoute } from "@/config/seoRoutes";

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
  const title =
    route.path === "/"
      ? siteConfig.defaultTitle
      : siteConfig.titleTemplate.replace("%s", route.title);
  const description = route.description;
  const image = siteConfig.ogImage;

  document.title = title;
  document.documentElement.lang = siteConfig.language;

  upsertMeta('meta[name="description"]', { name: "description", content: description });
  upsertMeta('meta[name="robots"]', {
    name: "robots",
    content: "index,follow,max-image-preview:large,max-snippet:-1,max-video-preview:-1",
  });
  upsertLink('link[rel="canonical"]', { rel: "canonical", href: url });

  const og: Record<string, string> = {
    "og:type": route.path === "/" ? "website" : "article",
    "og:site_name": siteConfig.name,
    "og:title": title,
    "og:description": description,
    "og:url": url,
    "og:image": image,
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
  };
  for (const [name, content] of Object.entries(twitter)) {
    upsertMeta(`meta[name="${name}"]`, { name, content });
  }

  // Per-page JSON-LD is managed by React components / prerender; remove stale runtime tag.
  removeSelector('script[data-seo-runtime="true"]');
}

export function useSeo(route: SeoRoute | undefined) {
  useEffect(() => {
    if (route) applySeo(route);
  }, [route]);
}
