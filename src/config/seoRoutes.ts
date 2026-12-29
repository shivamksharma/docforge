export type SeoRouteKind = "home" | "content" | "guide" | "legal";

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
  /** ISO date */
  lastmod: string;
}

export const SEO_ROUTES: readonly SeoRoute[] = [
  {
    path: "/",
    title: "Markdown to DOCX Editor with LaTeX Math",
    description:
      "Turn Markdown, LaTeX math, code, and tables into export-ready DOCX and PDF documents in your browser. Local-first, private, no account required.",
    h1: "Turn Markdown, LaTeX, and AI output into finished documents.",
    lede: "DocForge is a local-first browser workbench for converting Markdown to polished DOCX and PDF files — with real tables, code blocks, and editable math equations.",
    kind: "home",
    changefreq: "weekly",
    priority: 1.0,
    navLabel: "Home",
    lastmod: "2026-12-27",
  },
  {
    path: "/features/",
    title: "Features — Markdown, LaTeX Math, DOCX Export",
    description:
      "See what DocForge can do: live Markdown preview, LaTeX math, code and tables, native DOCX export with editable OMML equations, PDF print, and local-first storage.",
    h1: "Features built for real Markdown-to-document work.",
    lede: "DocForge focuses on the hard parts of exporting AI and technical writing: math, tables, code, and document-ready Word output.",
    kind: "content",
    changefreq: "monthly",
    priority: 0.9,
    navLabel: "Features",
    lastmod: "2026-12-27",
  },
  {
    path: "/templates/",
    title: "Templates — Scientific and Starter Markdown Templates",
    description:
      "Start faster with built-in Markdown templates for scientific notes, equations, and structured documents. Save your own templates locally in the browser.",
    h1: "Templates for technical and structured writing.",
    lede: "Use built-in starter and scientific Markdown templates, then save your own. Templates stay in your browser.",
    kind: "content",
    changefreq: "monthly",
    priority: 0.8,
    navLabel: "Templates",
    lastmod: "2026-12-27",
  },
  {
    path: "/guides/markdown-to-docx/",
    title: "How to Convert Markdown to DOCX",
    description:
      "Convert Markdown to DOCX with headings, tables, code blocks, and editable math equations. A practical guide using DocForge's browser-based, local-first workflow.",
    h1: "How to convert Markdown to DOCX.",
    lede: "Use DocForge to turn Markdown into a Word document with native tables, lists, code styling, and editable equations — without uploading your content to a server.",
    kind: "guide",
    changefreq: "monthly",
    priority: 0.8,
    navLabel: "Guides",
    lastmod: "2026-12-27",
  },
  {
    path: "/guides/markdown-to-word-with-math/",
    title: "Markdown to Word with LaTeX Math Equations",
    description:
      "Export Markdown with LaTeX math to Word as editable equations (OMML). Learn how DocForge handles inline math, block equations, tables, and code.",
    h1: "Markdown to Word with editable LaTeX math.",
    lede: "DocForge renders LaTeX in the browser and exports equations to DOCX as editable Word math (OMML), not flat images.",
    kind: "guide",
    changefreq: "monthly",
    priority: 0.8,
    navLabel: null,
    lastmod: "2026-12-27",
  },
  {
    path: "/faq/",
    title: "FAQ — DocForge Markdown to DOCX Editor",
    description:
      "Answers to common questions about DocForge: privacy, local storage, Markdown support, LaTeX math, DOCX/PDF export, templates, and browser compatibility.",
    h1: "Frequently asked questions.",
    lede: "Clear answers about how DocForge works, what it supports, and how your documents are stored.",
    kind: "content",
    changefreq: "monthly",
    priority: 0.7,
    navLabel: "FAQ",
    lastmod: "2026-12-27",
  },
  {
    path: "/about/",
    title: "About DocForge",
    description:
      "DocForge is a local-first document workbench for turning Markdown, math, code, and tables into export-ready documents. Learn the product principles and scope.",
    h1: "About DocForge.",
    lede: "DocForge is built for people who need AI-generated or technical Markdown to become a clean, export-ready document without giving up privacy.",
    kind: "content",
    changefreq: "yearly",
    priority: 0.6,
    navLabel: "About",
    lastmod: "2026-12-27",
  },
  {
    path: "/privacy/",
    title: "Privacy & Local-First Storage",
    description:
      "DocForge stores documents locally in your browser (IndexedDB). No account, no backend document upload. Learn what stays on your device and what optional analytics mean.",
    h1: "Privacy and local-first storage.",
    lede: "DocForge is designed so your documents stay in your browser by default. Core editing and export run locally.",
    kind: "legal",
    changefreq: "yearly",
    priority: 0.5,
    navLabel: "Privacy",
    lastmod: "2026-12-27",
  },
] as const;

export const INDEXABLE_ROUTES = SEO_ROUTES.filter(r => r.path !== "/404");

export function getSeoRoute(pathname: string): SeoRoute | undefined {
  const normalized = normalizePathname(pathname);
  return SEO_ROUTES.find(route => route.path === normalized);
}

export function normalizePathname(pathname: string): string {
  if (!pathname || pathname === "/") return "/";
  const withLeading = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}
