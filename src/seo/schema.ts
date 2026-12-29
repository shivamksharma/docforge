import {
  getSeoRoute,
  isArticleRoute,
  normalizePathname,
  SEO_ROUTES,
  type SeoRoute,
} from "@/config/seoRoutes";
import { siteConfig, absoluteUrl } from "@/config/site";
import { BUILT_IN_TEMPLATES } from "@/config/templates";
import {
  COMPARE_FAQS,
  FAQ_ITEMS,
  LOCAL_FIRST_FAQS,
  MARKDOWN_TO_DOCX_FAQS,
  MARKDOWN_TO_DOCX_STEPS,
  MATH_GUIDE_FAQS,
  TABLE_GUIDE_FAQS,
  TABLE_TO_WORD_STEPS,
  type FaqItem,
  type HowToStepContent,
} from "./content";
import { getDocumentTitle } from "./meta";

export interface JsonLdGraph {
  "@context": "https://schema.org";
  "@graph": Record<string, unknown>[];
}

const WEB_APP_FEATURES = [
  "Markdown editor with sanitized live preview",
  "Inline and block LaTeX math preview with KaTeX",
  "Native DOCX export with headings, lists, tables, code blocks, and editable OMML equations",
  "GFM pipe tables exported as native Word tables with shaded header rows",
  "PDF export via the browser print dialog",
  "DOCX style template upload for default font selection",
  "Local-first IndexedDB storage with version history and cross-tab sync",
  "No account required; documents stay in the browser",
];

function organizationNode(site: string): Record<string, unknown> {
  return {
    "@type": "Organization",
    "@id": `${site}/#organization`,
    name: siteConfig.name,
    url: `${site}/`,
    description: siteConfig.defaultDescription,
    logo: {
      "@type": "ImageObject",
      url: siteConfig.logoUrl,
      width: 512,
      height: 512,
    },
    ...(siteConfig.sameAs.length > 0 ? { sameAs: [...siteConfig.sameAs] } : {}),
  };
}

function websiteNode(site: string): Record<string, unknown> {
  return {
    "@type": "WebSite",
    "@id": `${site}/#website`,
    url: `${site}/`,
    name: siteConfig.name,
    description: siteConfig.defaultDescription,
    inLanguage: siteConfig.language,
    publisher: { "@id": `${site}/#organization` },
  };
}

function webPageNode(
  site: string,
  url: string,
  route: SeoRoute | undefined
): Record<string, unknown> {
  return {
    "@type": "WebPage",
    "@id": `${url}#webpage`,
    url,
    name: getDocumentTitle(route),
    description: route?.description ?? siteConfig.defaultDescription,
    isPartOf: { "@id": `${site}/#website` },
    about: { "@id": `${site}/#organization` },
    inLanguage: siteConfig.language,
    ...(route?.path === "/"
      ? { mainEntity: { "@id": `${site}/#webapp` } }
      : {}),
  };
}

function webApplicationNode(site: string): Record<string, unknown> {
  return {
    "@type": "WebApplication",
    "@id": `${site}/#webapp`,
    name: siteConfig.name,
    url: `${site}/`,
    applicationCategory: "ProductivityApplication",
    operatingSystem: "Any (browser)",
    browserRequirements:
      "Requires a modern web browser with JavaScript and IndexedDB support.",
    description: siteConfig.defaultDescription,
    isAccessibleForFree: true,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
    },
    featureList: WEB_APP_FEATURES,
    publisher: { "@id": `${site}/#organization` },
    inLanguage: siteConfig.language,
  };
}

function softwareApplicationNode(site: string): Record<string, unknown> {
  return {
    "@type": "SoftwareApplication",
    "@id": `${site}/#software`,
    name: siteConfig.name,
    url: `${site}/`,
    applicationCategory: "ProductivityApplication",
    operatingSystem: "Any (browser)",
    description: siteConfig.defaultDescription,
    isAccessibleForFree: true,
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
      availability: "https://schema.org/InStock",
    },
    featureList: WEB_APP_FEATURES,
    publisher: { "@id": `${site}/#organization` },
    inLanguage: siteConfig.language,
  };
}

const BREADCRUMB_LABELS: Record<string, string> = {
  "/features/": "Features",
  "/templates/": "Templates",
  "/guides/": "Guides",
  "/guides/markdown-to-docx/": "Markdown to DOCX",
  "/guides/markdown-to-word-with-math/": "Markdown to Word with math",
  "/guides/markdown-table-to-word/": "Markdown Table to Word",
  "/guides/local-first-markdown-editor/": "Local-First Markdown Editor",
  "/compare/": "Compare",
  "/faq/": "FAQ",
  "/about/": "About",
  "/privacy/": "Privacy",
};

function breadcrumbNode(route: SeoRoute): Record<string, unknown> {
  const items = [{ name: "Home", path: "/" }];
  if (route.path.startsWith("/guides/") && route.path !== "/guides/") {
    items.push({ name: "Guides", path: "/guides/" });
  }
  if (route.path !== "/") {
    items.push({
      name: BREADCRUMB_LABELS[route.path] || route.navLabel || route.title,
      path: route.path,
    });
  }
  return {
    "@type": "BreadcrumbList",
    "@id": `${absoluteUrl(route.path)}#breadcrumb`,
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

function faqNode(url: string, items: readonly FaqItem[]): Record<string, unknown> {
  return {
    "@type": "FAQPage",
    "@id": `${url}#faq`,
    mainEntity: items.map(item => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

function howToNode(
  url: string,
  name: string,
  description: string,
  steps: readonly HowToStepContent[]
): Record<string, unknown> {
  return {
    "@type": "HowTo",
    "@id": `${url}#howto`,
    name,
    description,
    tool: [{ "@type": "HowToTool", name: "DocForge (browser editor)" }],
    step: steps.map(step => ({
      "@type": "HowToStep",
      name: step.name,
      text: step.text,
    })),
  };
}

function articleNode(
  site: string,
  url: string,
  route: SeoRoute
): Record<string, unknown> {
  const articleTypes =
    route.kind === "guide" ? ["Article", "TechArticle"] : ["Article"];
  return {
    "@type": articleTypes,
    "@id": `${url}#article`,
    headline: route.h1,
    name: route.title,
    description: route.description,
    image: siteConfig.ogImage,
    datePublished: route.datePublished ?? route.lastmod,
    dateModified: route.lastmod,
    inLanguage: siteConfig.language,
    articleSection: route.kind === "guide" ? "Guide" : "Comparison",
    author: { "@id": `${site}/#organization` },
    publisher: { "@id": `${site}/#organization` },
    isPartOf: { "@id": `${site}/#website` },
    mainEntityOfPage: { "@id": `${url}#webpage` },
  };
}

function templatesItemListNode(url: string): Record<string, unknown> {
  return {
    "@type": "ItemList",
    "@id": `${url}#templates`,
    name: "Built-in DocForge Markdown templates",
    itemListElement: BUILT_IN_TEMPLATES.map((template, index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: {
        "@type": "CreativeWork",
        name: template.name,
        description: template.description,
        genre: template.category,
      },
    })),
  };
}

function guidesItemListNode(url: string): Record<string, unknown> {
  const guides = SEO_ROUTES.filter(
    route => route.kind === "guide" || route.kind === "comparison"
  );
  return {
    "@type": "ItemList",
    "@id": `${url}#guides`,
    name: "DocForge guides and comparisons",
    itemListElement: guides.map((guide, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: guide.title,
      url: absoluteUrl(guide.path),
    })),
  };
}

function faqItemsForRoute(route: SeoRoute): readonly FaqItem[] | null {
  switch (route.path) {
    case "/faq/":
      return FAQ_ITEMS;
    case "/guides/markdown-to-docx/":
      return MARKDOWN_TO_DOCX_FAQS;
    case "/guides/markdown-to-word-with-math/":
      return MATH_GUIDE_FAQS;
    case "/guides/markdown-table-to-word/":
      return TABLE_GUIDE_FAQS;
    case "/guides/local-first-markdown-editor/":
      return LOCAL_FIRST_FAQS;
    case "/compare/":
      return COMPARE_FAQS;
    default:
      return null;
  }
}

/**
 * Builds the complete JSON-LD graph for a route. All content matches visible
 * page copy; there are deliberately no ratings, reviews, or fabricated stats.
 */
export function buildJsonLd(pathname: string): JsonLdGraph {
  const path = normalizePathname(pathname);
  const route = getSeoRoute(path);
  const url = absoluteUrl(path);
  const site = siteConfig.siteUrl;
  const graph: Record<string, unknown>[] = [
    organizationNode(site),
    websiteNode(site),
    webPageNode(site, url, route),
  ];

  if (!route) {
    return { "@context": "https://schema.org", "@graph": graph };
  }

  if (route.path !== "/") {
    graph.push(breadcrumbNode(route));
  }

  if (route.path === "/" || route.path === "/features/") {
    graph.push(webApplicationNode(site));
    graph.push(softwareApplicationNode(site));
  }

  if (route.path === "/templates/") {
    graph.push(templatesItemListNode(url));
  }

  if (route.path === "/guides/") {
    graph.push(guidesItemListNode(url));
  }

  const faqItems = faqItemsForRoute(route);
  if (faqItems) {
    graph.push(faqNode(url, faqItems));
  }

  if (route.path === "/guides/markdown-to-docx/") {
    graph.push(
      howToNode(
        url,
        "How to convert Markdown to DOCX",
        "Convert Markdown into an editable Word document in the browser with DocForge.",
        MARKDOWN_TO_DOCX_STEPS
      )
    );
  }
  if (route.path === "/guides/markdown-table-to-word/") {
    graph.push(
      howToNode(
        url,
        "How to convert a Markdown table to Word",
        "Turn GFM pipe tables into native Word tables in an exported DOCX file.",
        TABLE_TO_WORD_STEPS
      )
    );
  }

  if (isArticleRoute(route)) {
    graph.push(articleNode(site, url, route));
  }

  return { "@context": "https://schema.org", "@graph": graph };
}
