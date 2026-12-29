import { describe, expect, it } from "vitest";
import {
  getSeoRoute,
  INDEXABLE_ROUTES,
  normalizePathname,
  NOT_FOUND_PATH,
  SEO_ROUTES,
} from "./seoRoutes";
import { getDocumentTitle, getMetaDescription } from "@/seo/meta";

describe("SEO route manifest", () => {
  it("has unique canonical paths with trailing slashes", () => {
    const paths = SEO_ROUTES.map(route => route.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) {
      if (path === "/") continue;
      expect(path.startsWith("/")).toBe(true);
      expect(path.endsWith("/")).toBe(true);
      expect(path.endsWith("//")).toBe(false);
    }
    expect(INDEXABLE_ROUTES.some(r => r.path === NOT_FOUND_PATH)).toBe(false);
    expect(INDEXABLE_ROUTES.length).toBeGreaterThanOrEqual(12);
  });

  it("includes the required core and question-targeted routes", () => {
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
    ]) {
      expect(getSeoRoute(path), path).toBeDefined();
    }
  });

  it("keeps titles <= 60 chars and descriptions <= 160 chars", () => {
    for (const route of SEO_ROUTES) {
      const title = getDocumentTitle(route);
      const description = getMetaDescription(route);
      expect(title.length, `${route.path} title: ${title}`).toBeLessThanOrEqual(60);
      expect(title.length, `${route.path} title too short`).toBeGreaterThan(10);
      expect(
        description.length,
        `${route.path} description: ${description.length}`
      ).toBeLessThanOrEqual(160);
      expect(description.length).toBeGreaterThan(60);
    }
  });

  it("has valid ISO dates and published dates not after lastmod", () => {
    const isoDate = /^\d{4}-\d{2}-\d{2}$/;
    for (const route of SEO_ROUTES) {
      expect(route.lastmod).toMatch(isoDate);
      expect(Number.isNaN(Date.parse(route.lastmod))).toBe(false);
      if (route.datePublished) {
        expect(route.datePublished).toMatch(isoDate);
        expect(route.datePublished <= route.lastmod).toBe(true);
      }
      expect(route.changefreq === "weekly" || route.changefreq === "monthly" || route.changefreq === "yearly").toBe(true);
      expect(route.priority).toBeGreaterThanOrEqual(0);
      expect(route.priority).toBeLessThanOrEqual(1);
    }
  });

  it("normalizes legacy paths to canonical trailing-slash routes", () => {
    expect(normalizePathname("")).toBe("/");
    expect(normalizePathname("/features")).toBe("/features/");
    expect(normalizePathname("/guides/markdown-to-docx")).toBe(
      "/guides/markdown-to-docx/"
    );
    expect(getSeoRoute("/guides/markdown-to-docx")?.path).toBe(
      "/guides/markdown-to-docx/"
    );
    expect(getSeoRoute("/does-not-exist/")).toBeUndefined();
  });

  it("does not use hash routes or duplicate nav labels", () => {
    for (const route of SEO_ROUTES) {
      expect(route.path.includes("#")).toBe(false);
    }
    const labels = SEO_ROUTES.map(r => r.navLabel).filter(Boolean);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
