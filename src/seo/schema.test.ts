import { describe, expect, it } from "vitest";
import { buildJsonLd } from "@/seo/schema";
import { siteConfig } from "@/config/site";
import {
  COMPARE_FAQS,
  FAQ_ITEMS,
  LOCAL_FIRST_FAQS,
  MARKDOWN_TO_DOCX_FAQS,
  MARKDOWN_TO_DOCX_STEPS,
  TABLE_GUIDE_FAQS,
  TABLE_TO_WORD_STEPS,
} from "@/seo/content";

function graph(pathname: string): Record<string, unknown>[] {
  const jsonLd = buildJsonLd(pathname);
  expect(jsonLd["@context"]).toBe("https://schema.org");
  return jsonLd["@graph"];
}

function nodesOfType(
  nodes: Record<string, unknown>[],
  type: string
): Record<string, unknown>[] {
  return nodes.filter(node => {
    const nodeType = node["@type"];
    return Array.isArray(nodeType) ? nodeType.includes(type) : nodeType === type;
  });
}

function serialized(pathname: string): string {
  return JSON.stringify(buildJsonLd(pathname));
}

describe("buildJsonLd", () => {
  it("builds consistent Organization, WebSite, WebPage on every route", () => {
    for (const path of ["/", "/features/", "/faq/", "/guides/", "/compare/", "/privacy/"]) {
      const nodes = graph(path);
      expect(nodesOfType(nodes, "Organization")).toHaveLength(1);
      expect(nodesOfType(nodes, "WebSite")).toHaveLength(1);
      expect(nodesOfType(nodes, "WebPage")).toHaveLength(1);
    }
  });

  it("includes WebApplication and SoftwareApplication on home and features, without fake ratings", () => {
    for (const path of ["/", "/features/"]) {
      const nodes = graph(path);
      const webApp = nodesOfType(nodes, "WebApplication")[0];
      const software = nodesOfType(nodes, "SoftwareApplication")[0];
      expect(webApp).toBeDefined();
      expect(software).toBeDefined();
      expect(webApp.operatingSystem).toBe("Any (browser)");
      expect(webApp.offers).toMatchObject({ price: "0", priceCurrency: "USD" });
      expect(software.offers).toMatchObject({ price: "0", priceCurrency: "USD" });
      expect(Array.isArray(webApp.featureList)).toBe(true);
      expect(Array.isArray(software.featureList)).toBe(true);
    }
    for (const path of ["/", "/features/", "/faq/", "/compare/"]) {
      const raw = serialized(path);
      expect(raw).not.toContain("aggregateRating");
      expect(raw).not.toMatch(/"review"\s*:|"reviews"\s*:/);
      expect(raw).not.toContain("SearchAction");
    }
  });

  it("includes Organization logo and only real configured sameAs links", () => {
    const org = nodesOfType(graph("/"), "Organization")[0];
    expect(org.logo).toMatchObject({
      "@type": "ImageObject",
      url: `${siteConfig.siteUrl}/logo.png`,
    });
    if (siteConfig.sameAs.length === 0) {
      expect(org.sameAs).toBeUndefined();
    } else {
      expect(org.sameAs).toEqual(siteConfig.sameAs);
    }
  });

  it("adds BreadcrumbList on non-home pages with guide hierarchy", () => {
    expect(nodesOfType(graph("/"), "BreadcrumbList")).toHaveLength(0);
    const guideBreadcrumb = nodesOfType(
      graph("/guides/markdown-table-to-word/"),
      "BreadcrumbList"
    )[0];
    const items = guideBreadcrumb.itemListElement as {
      name: string;
      item: string;
    }[];
    expect(items.map(item => item.name)).toEqual([
      "Home",
      "Guides",
      "Markdown Table to Word",
    ]);
    expect(items[0].item).toBe(`${siteConfig.siteUrl}/`);
    expect(items[1].item).toBe(`${siteConfig.siteUrl}/guides/`);
  });

  it("adds FAQPage matching visible FAQ content", () => {
    expect(
      (nodesOfType(graph("/faq/"), "FAQPage")[0].mainEntity as unknown[]).length
    ).toBe(FAQ_ITEMS.length);
    expect(
      (nodesOfType(graph("/guides/markdown-to-docx/"), "FAQPage")[0]
        .mainEntity as unknown[]).length
    ).toBe(MARKDOWN_TO_DOCX_FAQS.length);
    expect(
      (nodesOfType(graph("/guides/markdown-table-to-word/"), "FAQPage")[0]
        .mainEntity as unknown[]).length
    ).toBe(TABLE_GUIDE_FAQS.length);
    expect(
      (nodesOfType(graph("/guides/local-first-markdown-editor/"), "FAQPage")[0]
        .mainEntity as unknown[]).length
    ).toBe(LOCAL_FIRST_FAQS.length);
    expect(
      (nodesOfType(graph("/compare/"), "FAQPage")[0].mainEntity as unknown[])
        .length
    ).toBe(COMPARE_FAQS.length);
  });

  it("adds HowTo with matching steps on conversion guides", () => {
    const docxHowTo = nodesOfType(graph("/guides/markdown-to-docx/"), "HowTo")[0];
    expect((docxHowTo.step as unknown[]).length).toBe(
      MARKDOWN_TO_DOCX_STEPS.length
    );
    const tableHowTo = nodesOfType(
      graph("/guides/markdown-table-to-word/"),
      "HowTo"
    )[0];
    expect((tableHowTo.step as unknown[]).length).toBe(
      TABLE_TO_WORD_STEPS.length
    );
  });

  it("adds Article + TechArticle with required fields on guides/comparison", () => {
    for (const path of [
      "/guides/markdown-to-docx/",
      "/guides/markdown-to-word-with-math/",
      "/guides/markdown-table-to-word/",
      "/guides/local-first-markdown-editor/",
      "/compare/",
    ]) {
      const nodes = graph(path);
      const article = nodesOfType(nodes, "Article");
      expect(article, path).toHaveLength(1);
      expect(article[0]).toMatchObject({
        headline: expect.any(String),
        description: expect.any(String),
        image: siteConfig.ogImage,
        datePublished: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        dateModified: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        author: { "@id": `${siteConfig.siteUrl}/#organization` },
        publisher: { "@id": `${siteConfig.siteUrl}/#organization` },
        mainEntityOfPage: { "@id": expect.stringContaining("#webpage") },
      });
    }
    expect(
      nodesOfType(graph("/guides/markdown-to-docx/"), "TechArticle")
    ).toHaveLength(1);
  });

  it("adds ItemList for templates and guides hub", () => {
    const templates = nodesOfType(graph("/templates/"), "ItemList")[0];
    expect((templates.itemListElement as unknown[]).length).toBeGreaterThan(0);
    const guides = nodesOfType(graph("/guides/"), "ItemList")[0];
    expect((guides.itemListElement as unknown[]).length).toBeGreaterThanOrEqual(5);
  });

  it("returns valid serializable JSON-LD for every route and the 404 path", () => {
    for (const path of [
      "/",
      "/features/",
      "/templates/",
      "/guides/",
      "/guides/markdown-to-docx/",
      "/guides/markdown-to-word-with-math/",
      "/guides/markdown-table-to-word/",
      "/guides/local-first-markdown-editor/",
      "/compare/",
      "/faq/",
      "/about/",
      "/privacy/",
      "/404/",
    ]) {
      const raw = serialized(path);
      expect(() => JSON.parse(raw)).not.toThrow();
      expect(raw).not.toContain("undefined");
      expect(raw).not.toContain("LocalBusiness");
      expect(raw).not.toContain("your-org");
    }
  });
});
