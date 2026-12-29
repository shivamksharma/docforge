#!/usr/bin/env node
/**
 * DocForge real-browser responsive audit.
 *
 * Runs against the production build (`dist/`) served by `vite preview`, using
 * headless Chromium over the Chrome DevTools Protocol (puppeteer-core).
 * Every viewport runs in its own browser context (isolated IndexedDB /
 * localStorage), so measurements cannot leak between viewports.
 *
 * Covers the required viewports (phones portrait + landscape, tablets, laptop,
 * desktop, ultrawide), 200% / 400% reflow-zoom equivalents, initial workspace and
 * workspace layout probes, topbar compact/full modes, pane tab accessibility,
 * preview render + scroll wrappers, touch edit, History sheet, Templates and
 * Export DOCX dialogs (geometry, targets, text, inputs, focus trap, scroll
 * lock, Escape + focus restore), idle skeletons, print PDFs, static CSS rules,
 * mobile realtime two-page sync, and reduced-motion behavior.
 *
 * Usage:
 *   npm run build && node scripts/responsive-audit.mjs
 *   node scripts/responsive-audit.mjs --filter=375
 *   node scripts/responsive-audit.mjs --no-print
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { launchBrowser, sleep, startPreviewServer } from "./lib/harness.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARTIFACT_DIR = "/tmp/opencode";
const RESULT_FILE = path.join(ARTIFACT_DIR, "responsive-audit-result.json");
const PRINT_MARKER = "Tail paragraph after the math block";
const SEED_MARKDOWN = [
  "# Responsive audit",
  "",
  "Intro paragraph with inline math $E = mc^2$ and a [reference link](https://example.com/docs) for wrapping checks.",
  "",
  "| Column one | Column two | Column three | Column four | Column five | Column six |",
  "| --- | --- | --- | --- | --- | --- |",
  "| Alpha value | Bravo value | Charlie value | Delta value | Echo value | Foxtrot value |",
  "| Second row | More text | 1234567890 | Another cell | Nearly done | Final cell |",
  "",
  "```ts",
  "const responsiveAuditResult = computeSomethingVeryLongForHorizontalOverflow({ alpha: 1, bravo: 2, charlie: 3, delta: 4, echo: 5, foxtrot: 6 });",
  "```",
  "",
  "$$",
  "\\frac{\\sum_{i=1}^{n} \\left( x_i - \\bar{x} \\right)^2 \\cdot \\prod_{j=1}^{m} \\alpha_j}{\\sqrt{\\sum_{k=1}^{p} \\beta_k^2 + \\gamma_k^2 + \\delta_k^2}}",
  "$$",
  "",
  `${PRINT_MARKER} to confirm the preview finishes rendering.`,
].join("\n");

const VIEWPORTS = [
  { id: "phone-320x568", width: 320, height: 568, touch: true },
  { id: "phone-360x640", width: 360, height: 640, touch: true },
  { id: "phone-375x667", width: 375, height: 667, touch: true, print: true },
  { id: "phone-390x844", width: 390, height: 844, touch: true },
  { id: "phone-414x896", width: 414, height: 896, touch: true },
  { id: "phone-430x932", width: 430, height: 932, touch: true },
  { id: "landscape-568x320", width: 568, height: 320, touch: true },
  { id: "landscape-667x375", width: 667, height: 375, touch: true },
  { id: "landscape-844x390", width: 844, height: 390, touch: true, print: true },
  { id: "tablet-768x1024", width: 768, height: 1024, touch: true, print: true },
  { id: "tablet-820x1180", width: 820, height: 1180, touch: true },
  { id: "laptop-1024x768", width: 1024, height: 768 },
  { id: "laptop-1180x820", width: 1180, height: 820 },
  { id: "desktop-1280x800", width: 1280, height: 800 },
  { id: "desktop-1440x900", width: 1440, height: 900, print: true },
  { id: "desktop-1920x1080", width: 1920, height: 1080 },
  { id: "ultrawide-2560x1440", width: 2560, height: 1440 },
  { id: "zoom-200-640x400", width: 640, height: 400 },
  { id: "zoom-400-320x200", width: 320, height: 200 },
];

const args = process.argv.slice(2);
const filterArg = args.find(arg => arg.startsWith("--filter="));
const FILTER = filterArg ? filterArg.slice("--filter=".length) : "";
const NO_PRINT = args.includes("--no-print");

function expectationsFor(spec) {
  const compact = spec.width < 768;
  const tabbed = spec.width < 1024;
  const shortLandscape = spec.height <= 480 && spec.width > spec.height;
  return {
    compact,
    tabbed,
    shortLandscape,
    headerHeight: shortLandscape ? 48 : compact ? 56 : 64,
    sheetFullScreen: spec.width < 768,
    dialogFullScreen: spec.width < 640,
  };
}

// ---------------------------------------------------------------------------
// In-page probes (serialized by puppeteer; must be self-contained)
// ---------------------------------------------------------------------------

function pageLayoutProbe() {
  const doc = document.documentElement;
  const body = document.body;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rootStyle = getComputedStyle(doc);
  const metaEl = document.querySelector('meta[name="viewport"]');
  const meta = metaEl ? metaEl.getAttribute("content") || "" : "";
  const safe = ["--safe-top", "--safe-right", "--safe-bottom", "--safe-left"].map(
    name => ({ name, value: rootStyle.getPropertyValue(name).trim() })
  );
  const skipSelector =
    "[data-sonner-toaster], .katex, .katex-mathml, .sr-only, script, style, noscript, link, meta, template";
  const offenders = [];
  const all = body ? body.querySelectorAll("*") : [];
  for (const el of all) {
    if (el.closest(skipSelector)) continue;
    const cs = getComputedStyle(el);
    if (
      cs.display === "none" ||
      cs.visibility === "hidden" ||
      cs.visibility === "collapse"
    ) {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width <= 1.5 || rect.height <= 1.5) continue;
    if (rect.right <= vw + 1 && rect.left >= -1) continue;
    let contained = false;
    let p = el.parentElement;
    while (p && p !== doc) {
      const pcs = getComputedStyle(p);
      const ox = pcs.overflowX;
      if (
        ox === "auto" ||
        ox === "scroll" ||
        ox === "hidden" ||
        ox === "clip"
      ) {
        const pr = p.getBoundingClientRect();
        if (pr.width > 1.5 && pr.left >= -1 && pr.right <= vw + 1) {
          contained = true;
          break;
        }
      }
      p = p.parentElement;
    }
    if (contained) continue;
    offenders.push({
      tag: el.tagName.toLowerCase(),
      cls:
        typeof el.className === "string"
          ? el.className.trim().slice(0, 60)
          : "",
      id: el.id || "",
      left: Math.round(rect.left * 10) / 10,
      right: Math.round(rect.right * 10) / 10,
      width: Math.round(rect.width * 10) / 10,
      text: (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40),
    });
    if (offenders.length >= 15) break;
  }
  const vv = window.visualViewport;
  return {
    vw,
    vh,
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    htmlScrollWidth: doc.scrollWidth,
    htmlClientWidth: doc.clientWidth,
    bodyScrollWidth: body ? body.scrollWidth : 0,
    bodyClientWidth: body ? body.clientWidth : 0,
    meta,
    safe,
    appHeight: rootStyle.getPropertyValue("--app-height").trim(),
    keyboardInset: rootStyle.getPropertyValue("--keyboard-inset").trim(),
    visualViewport: vv
      ? {
          width: Math.round(vv.width),
          height: Math.round(vv.height),
          scale: Math.round(vv.scale * 1000) / 1000,
        }
      : null,
    offenders,
  };
}

function pageAuditInteractives(scopeSel) {
  const root = document.querySelector(scopeSel || "body");
  if (!root) return { error: "scope not found: " + scopeSel };
  const selector =
    'button,[role="button"],[role="tab"],[role="menuitem"],[role="radio"],a[href],select,input:not([type="hidden"]),label.template-upload,label.radio-option,label.radio-option-label,.doc-select';
  const seen = new Set();
  const failures = [];
  let checked = 0;
  let minW = Infinity;
  let minH = Infinity;
  const describe = el => {
    const tag = el.tagName.toLowerCase();
    const cls =
      typeof el.className === "string" && el.className.trim()
        ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".")
        : "";
    const label =
      el.getAttribute("aria-label") ||
      (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 28);
    return (
      tag + (el.id ? "#" + el.id : "") + cls + (label ? ' "' + label + '"' : "")
    );
  };
  for (const el of root.querySelectorAll(selector)) {
    if (seen.has(el)) continue;
    seen.add(el);
    // Inline links inside rendered Markdown prose are document content, not
    // UI controls; WCAG 2.5.8 exempts inline links constrained by line-height.
    if (el.tagName === "A" && el.closest(".paper")) continue;
    if (el.closest("[hidden], .sr-only, [data-sonner-toaster]")) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) continue;
    checked += 1;
    minW = Math.min(minW, rect.width);
    minH = Math.min(minH, rect.height);
    if (rect.width < 43.5 || rect.height < 43.5) {
      failures.push({
        el: describe(el),
        w: Math.round(rect.width * 10) / 10,
        h: Math.round(rect.height * 10) / 10,
      });
    }
  }
  return {
    checked,
    minW: checked ? Math.round(minW * 10) / 10 : null,
    minH: checked ? Math.round(minH * 10) / 10 : null,
    failures: failures.slice(0, 15),
    failureCount: failures.length,
  };
}

function pageAuditText(scopeSel) {
  const root = document.querySelector(scopeSel || "body");
  if (!root) return { error: "scope not found: " + scopeSel };
  const skipSel =
    ".katex, .katex-mathml, .sr-only, script, style, noscript, template, [data-sonner-toaster]";
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.trim()) {
        return NodeFilter.FILTER_REJECT;
      }
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest(skipSel)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let checked = 0;
  let minFont = Infinity;
  const failures = [];
  let node;
  while ((node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = Array.from(range.getClientRects()).filter(
      r => r.width > 0 && r.height > 0
    );
    if (typeof range.detach === "function") range.detach();
    if (rects.length === 0) continue;
    const cs = getComputedStyle(parent);
    if (cs.visibility === "hidden" || cs.display === "none") continue;
    const fontSize = parseFloat(cs.fontSize);
    if (!Number.isFinite(fontSize)) continue;
    checked += 1;
    if (fontSize < minFont) minFont = fontSize;
    if (fontSize < 11.95) {
      const cls =
        typeof parent.className === "string" && parent.className.trim()
          ? "." + parent.className.trim().split(/\s+/).slice(0, 2).join(".")
          : "";
      failures.push({
        text: node.nodeValue.replace(/\s+/g, " ").trim().slice(0, 40),
        fontSize: Math.round(fontSize * 100) / 100,
        el: parent.tagName.toLowerCase() + cls,
      });
    }
  }
  return {
    checked,
    minFontSize: checked ? Math.round(minFont * 100) / 100 : null,
    failures: failures.slice(0, 15),
    failureCount: failures.length,
  };
}

function pageProbeInputs(scopeSel) {
  const root = document.querySelector(scopeSel || "body");
  if (!root) return { error: "scope not found: " + scopeSel };
  const skipTypes = new Set([
    "checkbox",
    "radio",
    "range",
    "color",
    "hidden",
    "button",
    "submit",
    "reset",
    "image",
  ]);
  const inputs = [];
  const failures = [];
  for (const el of root.querySelectorAll("input, textarea, select")) {
    const tag = el.tagName.toLowerCase();
    const type =
      tag === "input" ? (el.getAttribute("type") || "text").toLowerCase() : tag;
    if (tag === "input" && skipTypes.has(type)) continue;
    if (el.closest("[hidden]")) continue;
    const cs = getComputedStyle(el);
    if (cs.display === "none") continue;
    const rect = el.getBoundingClientRect();
    const visible =
      rect.width > 0 && rect.height > 0 && cs.visibility !== "hidden";
    const fontSize = parseFloat(cs.fontSize);
    const entry = {
      tag,
      id: el.id || "",
      type,
      fontSize: Math.round(fontSize * 100) / 100,
      w: Math.round(rect.width * 10) / 10,
      h: Math.round(rect.height * 10) / 10,
      visible,
      cls: typeof el.className === "string" ? el.className.slice(0, 60) : "",
    };
    inputs.push(entry);
    if (!visible) continue;
    if (
      type === "file" ||
      type === "text" ||
      type === "textarea" ||
      type === "search" ||
      type === "email" ||
      type === "url" ||
      type === "tel" ||
      type === "password" ||
      type === "number"
    ) {
      if (!(fontSize >= 15.95)) {
        failures.push({ ...entry, reason: "font-size < 16px" });
      }
      if (!(rect.height >= 43.5)) {
        failures.push({ ...entry, reason: "height < 44px" });
      }
    }
  }
  return { inputs, failures };
}

function pageProbeTopbar() {
  const header = document.querySelector("header.topbar");
  if (!header) return { found: false };
  const rect = header.getBoundingClientRect();
  const cs = getComputedStyle(header);
  const buttons = Array.from(header.querySelectorAll("button")).map(el => {
    const r = el.getBoundingClientRect();
    const c = getComputedStyle(el);
    return {
      label: (el.getAttribute("aria-label") || el.textContent || "")
        .replace(/\s+/g, " ")
        .trim(),
      w: Math.round(r.width * 10) / 10,
      h: Math.round(r.height * 10) / 10,
      left: Math.round(r.left * 10) / 10,
      right: Math.round(r.right * 10) / 10,
      top: Math.round(r.top * 10) / 10,
      bottom: Math.round(r.bottom * 10) / 10,
      visible:
        r.width > 0 &&
        r.height > 0 &&
        c.display !== "none" &&
        c.visibility !== "hidden",
      disabled: Boolean(el.disabled),
    };
  });
  const r = el => {
    if (!el) return null;
    const b = el.getBoundingClientRect();
    const c = getComputedStyle(el);
    return {
      left: Math.round(b.left * 10) / 10,
      right: Math.round(b.right * 10) / 10,
      top: Math.round(b.top * 10) / 10,
      bottom: Math.round(b.bottom * 10) / 10,
      width: Math.round(b.width * 10) / 10,
      height: Math.round(b.height * 10) / 10,
      display: c.display,
      overflow: c.overflow,
    };
  };
  const savedEl = header.querySelector(".saved");
  return {
    found: true,
    vw: window.innerWidth,
    mode: header.getAttribute("data-header-mode") || "",
    position: cs.position,
    rect: {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    },
    scrollWidth: header.scrollWidth,
    clientWidth: header.clientWidth,
    buttons,
    brand: r(header.querySelector(".brand")),
    brandName: r(header.querySelector(".brand-name")),
    brandMark: r(header.querySelector(".brand-mark")),
    dock: r(header.querySelector(".top-actions")),
    savedText: savedEl
      ? savedEl.textContent.replace(/\s+/g, " ").trim()
      : "",
  };
}

function pageProbePanes() {
  const grid = document.querySelector(".pane-grid");
  const r = el => {
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return {
      left: Math.round(b.left * 10) / 10,
      right: Math.round(b.right * 10) / 10,
      top: Math.round(b.top * 10) / 10,
      bottom: Math.round(b.bottom * 10) / 10,
      width: Math.round(b.width * 10) / 10,
      height: Math.round(b.height * 10) / 10,
    };
  };
  const tabs = Array.from(
    document.querySelectorAll('.pane-tabs [role="tab"]')
  ).map(el => ({
    id: el.id,
    text: el.textContent.replace(/\s+/g, " ").trim(),
    selected: el.getAttribute("aria-selected"),
    tabIndex: el.tabIndex,
    controls: el.getAttribute("aria-controls"),
    rect: r(el),
  }));
  const tablist = document.querySelector('[role="tablist"]');
  const describePane = el =>
    el
      ? {
          hiddenAttr: el.hasAttribute("hidden") || el.hidden,
          role: el.getAttribute("role"),
          labelledby: el.getAttribute("aria-labelledby"),
          ariaLabel: el.getAttribute("aria-label"),
          rect: r(el),
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        }
      : null;
  const textarea = document.querySelector("textarea.editor");
  return {
    layout: grid ? grid.getAttribute("data-layout") : null,
    gridTemplateColumns: grid ? getComputedStyle(grid).gridTemplateColumns : "",
    gridRect: r(grid),
    gridScrollWidth: grid ? grid.scrollWidth : 0,
    gridClientWidth: grid ? grid.clientWidth : 0,
    tablist: tablist
      ? { ariaLabel: tablist.getAttribute("aria-label"), rect: r(tablist) }
      : null,
    tabs,
    source: describePane(document.getElementById("pane-source")),
    preview: describePane(document.getElementById("pane-preview")),
    textarea: textarea
      ? {
          rect: r(textarea),
          valueLength: textarea.value.length,
          hasHeading: textarea.value.includes("# Responsive audit"),
        }
      : null,
  };
}

function pageProbePreview() {
  const pane = document.querySelector(".preview-pane");
  const wrap = pane ? pane.querySelector(".paper-wrap") : null;
  const paper = pane ? pane.querySelector(".paper") : null;
  if (!pane || !wrap || !paper) return { found: false };
  const r = el => {
    const b = el.getBoundingClientRect();
    return {
      left: Math.round(b.left * 10) / 10,
      right: Math.round(b.right * 10) / 10,
      width: Math.round(b.width * 10) / 10,
      top: Math.round(b.top * 10) / 10,
      bottom: Math.round(b.bottom * 10) / 10,
      height: Math.round(b.height * 10) / 10,
    };
  };
  const probeWrap = (sel, key, step) =>
    Array.from(paper.querySelectorAll(sel)).map((el, index) => {
      const cs = getComputedStyle(el);
      const scrollWidth = el.scrollWidth;
      const clientWidth = el.clientWidth;
      const overflowing = scrollWidth > clientWidth + 1;
      let scrollWorks = null;
      let scrollTried = false;
      if (overflowing && scrollWidth > 0) {
        scrollTried = true;
        const prev = el.scrollLeft;
        el.scrollLeft = step;
        scrollWorks = el.scrollLeft > 0;
        el.scrollLeft = prev;
      }
      return {
        key,
        index,
        found: true,
        overflowX: cs.overflowX,
        scrollWidth,
        clientWidth,
        overflowing,
        scrollTried,
        scrollWorks,
        rect: r(el),
        insidePaper: paper.contains(el),
      };
    });
  const h1 = paper.querySelector("h1");
  const paragraphs = Array.from(paper.querySelectorAll("p")).map(
    p => p.textContent || ""
  );
  const visible = sel => {
    const el = pane.querySelector(sel);
    if (!el) return false;
    const b = el.getBoundingClientRect();
    return b.width > 0 && b.height > 0;
  };
  return {
    found: true,
    h1Text: h1 ? h1.textContent.replace(/\s+/g, " ").trim() : null,
    katexCount: paper.querySelectorAll(".katex").length,
    contentEditable: paper.getAttribute("contenteditable"),
    isContentEditable: Boolean(paper.isContentEditable),
    ariaLabel: paper.getAttribute("aria-label") || "",
    paperClass: paper.className,
    previewError: paper.classList.contains("preview-error"),
    emptyPaper: paper.classList.contains("empty-paper"),
    paperSkeleton: paper.classList.contains("paper-skeleton"),
    hasTail: paragraphs.some(p => p.includes("Tail paragraph")),
    paperRect: r(paper),
    wrapRect: r(wrap),
    paperOverflowX: paper.scrollWidth - paper.clientWidth,
    wrapOverflowX: wrap.scrollWidth - wrap.clientWidth,
    table: probeWrap(".table-scroll", "table", 60),
    code: probeWrap(".code-scroll", "code", 80),
    math: probeWrap(".math-block", "math", 40),
    editButtonVisible: visible('button[aria-label="Edit preview"]'),
    doneButtonVisible: visible('button[aria-label="Done"]'),
    cancelButtonVisible: visible('button[aria-label="Cancel"]'),
    paneScrollWidth: pane.scrollWidth,
    paneClientWidth: pane.clientWidth,
    vw: window.innerWidth,
  };
}

function pageProbeOverlay(scopeSel) {
  const el = document.querySelector(scopeSel);
  if (!el) return { found: false };
  const cs = getComputedStyle(el);
  const b = el.getBoundingClientRect();
  const title = el.querySelector('[data-slot="dialog-title"]');
  return {
    found: true,
    tag: el.tagName.toLowerCase(),
    cls: typeof el.className === "string" ? el.className : "",
    role: el.getAttribute("role"),
    dataState: el.getAttribute("data-state"),
    rect: {
      left: Math.round(b.left * 10) / 10,
      top: Math.round(b.top * 10) / 10,
      right: Math.round(b.right * 10) / 10,
      bottom: Math.round(b.bottom * 10) / 10,
      width: Math.round(b.width * 10) / 10,
      height: Math.round(b.height * 10) / 10,
    },
    viewport: { width: window.innerWidth, height: window.innerHeight },
    borderRadius: cs.borderRadius,
    overflowX: cs.overflowX,
    overflowY: cs.overflowY,
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    title: title ? title.textContent.trim() : "",
  };
}

function pageProbeScroller(containerSel, scrollerSel) {
  const container = document.querySelector(containerSel);
  const el = container
    ? container.querySelector(scrollerSel) || document.querySelector(scrollerSel)
    : document.querySelector(scrollerSel);
  const r = node => {
    const b = node.getBoundingClientRect();
    return {
      left: Math.round(b.left * 10) / 10,
      top: Math.round(b.top * 10) / 10,
      right: Math.round(b.right * 10) / 10,
      bottom: Math.round(b.bottom * 10) / 10,
      width: Math.round(b.width * 10) / 10,
      height: Math.round(b.height * 10) / 10,
    };
  };
  if (!container || !el) {
    return {
      found: false,
      container: Boolean(container),
      scroller: Boolean(el),
    };
  }
  const cs = getComputedStyle(el);
  const canScroll = el.scrollHeight > el.clientHeight + 1;
  let scrollWorks = null;
  if (canScroll) {
    const prev = el.scrollTop;
    el.scrollTop = Math.min(60, el.scrollHeight - el.clientHeight);
    scrollWorks = el.scrollTop > 0;
    el.scrollTop = prev;
  }
  return {
    found: true,
    rect: r(el),
    containerRect: r(container),
    overflowX: cs.overflowX,
    overflowY: cs.overflowY,
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
    canScroll,
    scrollWorks,
    horizontalOverflow: el.scrollWidth - el.clientWidth,
  };
}

function pageProbeMenu(scopeSel) {
  const menu = document.querySelector(scopeSel);
  if (!menu) return { found: false };
  const b = menu.getBoundingClientRect();
  const cs = getComputedStyle(menu);
  const r = el => {
    const q = el.getBoundingClientRect();
    return {
      left: Math.round(q.left * 10) / 10,
      top: Math.round(q.top * 10) / 10,
      right: Math.round(q.right * 10) / 10,
      bottom: Math.round(q.bottom * 10) / 10,
      width: Math.round(q.width * 10) / 10,
      height: Math.round(q.height * 10) / 10,
    };
  };
  return {
    found: true,
    rect: r(menu),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    overflowY: cs.overflowY,
    maxHeight: cs.maxHeight,
    scrollHeight: menu.scrollHeight,
    clientHeight: menu.clientHeight,
    scrollWidth: menu.scrollWidth,
    clientWidth: menu.clientWidth,
    items: Array.from(menu.querySelectorAll('[role="menuitem"]')).map(el => ({
      text: (el.textContent || "").replace(/\s+/g, " ").trim(),
      ariaLabel: el.getAttribute("aria-label") || "",
      disabled:
        el.getAttribute("data-disabled") !== null ||
        el.getAttribute("aria-disabled") === "true" ||
        Boolean(el.disabled),
      rect: r(el),
    })),
  };
}

async function pageHitTestAll(selector) {
  const els = Array.from(document.querySelectorAll(selector));
  const results = [];
  const raf = () =>
    new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    );
  for (const el of els) {
    const cs = getComputedStyle(el);
    const initial = el.getBoundingClientRect();
    if (
      cs.display === "none" ||
      cs.visibility === "hidden" ||
      (initial.width <= 0 && initial.height <= 0)
    ) {
      continue;
    }
    const desc = (
      el.tagName.toLowerCase() +
      (el.id ? "#" + el.id : "") +
      " " +
      (el.getAttribute("aria-label") ||
        (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 32))
    ).trim();
    const overlay = el.closest(
      '[role="dialog"], [data-slot="sheet-content"], [role="menu"]'
    );
    el.scrollIntoView({ block: "center", inline: "center" });
    await raf();
    let rect = el.getBoundingClientRect();
    if (!overlay) {
      const header = document.querySelector("header.topbar");
      const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
      if (rect.top < headerBottom + 6) {
        window.scrollBy(0, rect.top - (headerBottom + 12));
        await raf();
        rect = el.getBoundingClientRect();
      }
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const visLeft = Math.max(rect.left, 0);
    const visRight = Math.min(rect.right, vw);
    const visTop = Math.max(rect.top, 0);
    const visBottom = Math.min(rect.bottom, vh);
    const visibleWidth = Math.max(0, visRight - visLeft);
    const visibleHeight = Math.max(0, visBottom - visTop);
    // Tall controls (e.g. the editor textarea) can extend beyond the viewport;
    // they are reachable as long as a meaningful part of them is on screen and
    // the centre of that visible portion hits the element.
    const inViewport = visibleWidth >= 8 && visibleHeight >= 8;
    const cx = inViewport ? (visLeft + visRight) / 2 : 0;
    const cy = inViewport ? (visTop + visBottom) / 2 : 0;
    const hit = inViewport ? document.elementFromPoint(cx, cy) : null;
    let ok = false;
    if (hit) {
      if (hit === el || el.contains(hit)) ok = true;
      else {
        const label = el.closest("label") || (hit.closest ? hit.closest("label") : null);
        if (label && label === el) ok = true;
        else if (
          el.tagName === "INPUT" &&
          el.type === "file" &&
          hit.closest &&
          hit.closest("label") &&
          hit.closest("label").contains(el)
        ) {
          ok = true;
        }
      }
    }
    const describeHit = node =>
      node
        ? node.tagName.toLowerCase() +
          (node.id ? "#" + node.id : "") +
          (typeof node.className === "string" && node.className.trim()
            ? "." + node.className.trim().split(/\s+/).slice(0, 3).join(".")
            : "") +
          (node.getAttribute && node.getAttribute("aria-label")
            ? `[aria-label="${node.getAttribute("aria-label")}"]`
            : "")
        : "none";
    const stack =
      inViewport && typeof document.elementsFromPoint === "function"
        ? document.elementsFromPoint(cx, cy).slice(0, 4).map(describeHit)
        : [];
    results.push({
      desc,
      ok,
      inViewport,
      visibleWidth: Math.round(visibleWidth * 10) / 10,
      visibleHeight: Math.round(visibleHeight * 10) / 10,
      overlay: Boolean(overlay),
      rect: {
        left: Math.round(rect.left * 10) / 10,
        top: Math.round(rect.top * 10) / 10,
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
      },
      hit: describeHit(hit),
      stack,
    });
  }
  return results;
}

function pageActiveElementInfo() {
  const el = document.activeElement;
  if (!el) return { exists: false };
  return {
    exists: true,
    tag: el.tagName.toLowerCase(),
    id: el.id || "",
    text: (el.getAttribute("aria-label") || el.textContent || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60),
    ariaLabel: el.getAttribute("aria-label") || "",
    inHeader: Boolean(el.closest && el.closest("header.topbar")),
    insideDialog: Boolean(el.closest && el.closest('[role="dialog"]')),
    insideSheet: Boolean(
      el.closest && el.closest('[data-slot="sheet-content"]')
    ),
    insideMenu: Boolean(el.closest && el.closest('[role="menu"]')),
    isBody: el === document.body,
  };
}

function pageScrollLockState() {
  const body = document.body;
  const html = document.documentElement;
  const bcs = getComputedStyle(body);
  return {
    bodyLockedAttr: body.hasAttribute("data-scroll-locked"),
    bodyOverflowY: bcs.overflowY,
    bodyOverflowX: bcs.overflowX,
    htmlOverflowY: getComputedStyle(html).overflowY,
    bodyStyleOverflow: body.style.overflow,
    scrollY: window.scrollY,
  };
}

function pageSkeletonCount() {
  return {
    count: document.querySelectorAll(
      '[data-slot="skeleton"], [data-slot="skeleton-region"]'
    ).length,
    regionLabels: Array.from(
      document.querySelectorAll('[data-slot="skeleton-region"]')
    ).map(el => el.getAttribute("aria-label") || ""),
    editors: document.querySelectorAll("textarea.editor").length,
    topbar: Boolean(document.querySelector("header.topbar")),
  };
}

function pageReducedMotionProbe(scopeSel) {
  const el = document.querySelector(scopeSel);
  if (!el) return { found: false };
  const cs = getComputedStyle(el);
  return {
    found: true,
    animationName: cs.animationName,
    animationDuration: cs.animationDuration,
    transitionDuration: cs.transitionDuration,
  };
}

// ---------------------------------------------------------------------------
// Node-side helpers
// ---------------------------------------------------------------------------

async function waitFor(
  description,
  check,
  { timeout = 8000, interval = 40 } = {}
) {
  const startedAt = Date.now();
  let lastError;
  for (;;) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() - startedAt >= timeout) {
      throw new Error(
        `Timed out after ${timeout}ms waiting for ${description}${
          lastError ? ` (${lastError.message})` : ""
        }`
      );
    }
    await sleep(interval);
  }
}

async function waitForEval(page, description, fn, arg, opts) {
  return waitFor(description, () => page.evaluate(fn, arg), opts);
}

async function findHandle(page, selector, matcher) {
  const handle = await page.evaluateHandle(
    (sel, needle) => {
      const norm = value => (value ?? "").replace(/\s+/g, " ").trim();
      return (
        Array.from(document.querySelectorAll(sel)).find(
          el =>
            norm(el.textContent).includes(needle) ||
            norm(el.getAttribute("aria-label")).includes(needle)
        ) ?? null
      );
    },
    selector,
    matcher
  );
  if (!handle.asElement()) {
    await handle.dispose();
    return null;
  }
  return handle;
}

async function waitForHandle(page, selector, matcher, options = {}) {
  return waitFor(
    `${selector} matching "${matcher}"`,
    () => findHandle(page, selector, matcher),
    options
  );
}

async function clickHandle(handle) {
  const element = handle.asElement();
  await element.evaluate(el =>
    el.scrollIntoView({ block: "center", inline: "center" })
  );
  const startedAt = Date.now();
  for (;;) {
    const settled = await element
      .evaluate(el =>
        el.getAnimations({ subtree: true }).every(animation => {
          if (animation.playState !== "running") return true;
          const timing =
            animation.effect && animation.effect.getComputedTiming
              ? animation.effect.getComputedTiming()
              : null;
          return Boolean(timing && timing.iterations === Infinity);
        })
      )
      .catch(() => true);
    if (settled || Date.now() - startedAt > 1500) break;
    await sleep(40);
  }
  await sleep(40);
  await element.click();
  await sleep(60);
}

async function clickByText(page, selector, matcher, options = {}) {
  const handle = await waitForHandle(page, selector, matcher, options);
  try {
    await clickHandle(handle);
  } finally {
    await handle.dispose();
  }
}

async function findInScope(scopeHandle, selector, matcher) {
  const handle = await scopeHandle.evaluateHandle(
    (root, sel, needle) => {
      const norm = value => (value ?? "").replace(/\s+/g, " ").trim();
      return (
        Array.from(root.querySelectorAll(sel)).find(
          el =>
            norm(el.textContent).includes(needle) ||
            norm(el.getAttribute("aria-label")).includes(needle)
        ) ?? null
      );
    },
    selector,
    matcher
  );
  if (!handle.asElement()) {
    await handle.dispose();
    return null;
  }
  return handle;
}

async function clickInScope(scopeHandle, selector, matcher) {
  const target = await waitFor(`${selector} "${matcher}" inside scope`, () =>
    findInScope(scopeHandle, selector, matcher)
  );
  try {
    await clickHandle(target);
  } finally {
    await target.dispose();
  }
}

async function waitAnimations(page) {
  await page.evaluate(async () => {
    const finite = [];
    for (const animation of document.getAnimations()) {
      const timing =
        animation.effect && animation.effect.getComputedTiming
          ? animation.effect.getComputedTiming()
          : null;
      if (
        animation.playState === "running" &&
        (!timing || timing.iterations !== Infinity)
      ) {
        finite.push(animation.finished.catch(() => {}));
      }
    }
    await Promise.race([
      Promise.all(finite),
      new Promise(resolve => setTimeout(resolve, 700)),
    ]);
    await new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    );
  });
}

async function dismissToasts(page) {
  // Sonner toasts can transiently overlap controls (especially in short
  // landscape / 320x200 reflow). Dismiss them before hit-testing so we measure
  // the real UI, not a transient notification overlay.
  await page.evaluate(() => {
    for (const btn of document.querySelectorAll(
      '[data-sonner-toast] [data-close-button], [data-sonner-toast] button[aria-label="Close toast"]'
    )) {
      if (btn instanceof HTMLElement) btn.click();
    }
  });
  await sleep(120);
  const remaining = await page
    .evaluate(() => document.querySelectorAll("[data-sonner-toast]").length)
    .catch(() => 0);
  if (remaining === 0) return;
  // If close buttons weren't available, wait briefly for auto-dismiss.
  try {
    await waitForEval(
      page,
      "toasts to clear",
      () => document.querySelectorAll("[data-sonner-toast]").length === 0,
      undefined,
      { timeout: 4500 }
    );
  } catch {
    // Last resort: hide transient toasts so the audit can measure the
    // underlying UI without breaking React-managed DOM nodes. Toast
    // presence/content is covered by E2E flows.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll(
        "[data-sonner-toaster], [data-sonner-toast]"
      )) {
        if (el instanceof HTMLElement) {
          el.style.pointerEvents = "none";
          el.style.visibility = "hidden";
        }
      }
    });
    await sleep(60);
  }
}

async function setEditorValue(page, value) {
  await page.evaluate(nextValue => {
    const textarea = document.querySelector("textarea.editor");
    if (!textarea) throw new Error("editor textarea missing");
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value"
    ).set;
    setter.call(textarea, nextValue);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
}

async function waitForSaved(page) {
  await waitForEval(page, "save indicator 'Saved locally'", () => {
    const el = document.querySelector("header .saved");
    return Boolean(
      el &&
        el.classList.contains("saved--saved") &&
        (el.textContent || "").includes("Saved locally")
    );
  });
}

async function waitPreviewReady(page, heading = "Responsive audit") {
  await waitForEval(
    page,
    `preview rendered (${heading} + KaTeX + tail paragraph)`,
    expectedHeading => {
      const paper = document.querySelector(".preview-pane .paper");
      if (!paper) return false;
      const h1 = paper.querySelector("h1");
      return Boolean(
        h1 &&
          (h1.textContent || "").includes(expectedHeading) &&
          paper.querySelectorAll(".katex").length >= 2 &&
          Array.from(paper.querySelectorAll("p")).some(p =>
            (p.textContent || "").includes("Tail paragraph")
          )
      );
    },
    heading,
    { timeout: 12000 }
  );
}

async function createFirstDocument(page) {
  await page.waitForSelector("textarea.editor", { timeout: 10000 });
  await waitForSaved(page);
}

async function openHeaderAction(page, compact, action) {
  if (compact) {
    await clickByText(page, "header.topbar button", "More actions");
    await page.waitForSelector('[role="menu"]', { timeout: 5000 });
    if (action === "menu") return;
    await clickByText(page, '[role="menu"] [role="menuitem"]', action);
    return;
  }
  if (action === "History" || action === "Templates") {
    await clickByText(page, "header.topbar button", action);
    return;
  }
  await clickByText(page, "header.topbar button", "Export");
  await page.waitForSelector('[role="menu"]', { timeout: 5000 });
  if (action === "menu") return;
  await clickByText(page, '[role="menu"] [role="menuitem"]', action);
}

async function recoverPage(page) {
  for (let i = 0; i < 4; i += 1) {
    const hasOverlay = await page
      .evaluate(() =>
        Boolean(
          document.querySelector(
            '[role="dialog"], [data-slot="sheet-content"], [role="menu"]'
          )
        )
      )
      .catch(() => false);
    if (!hasOverlay) break;
    await page.keyboard.press("Escape").catch(() => {});
    await sleep(250);
  }
}

async function runSection(fails, name, fn, page) {
  try {
    await fn();
  } catch (error) {
    fails.push(`${name}: ${error.message}`);
    if (page) {
      await recoverPage(page).catch(() => {});
      await waitAnimations(page).catch(() => {});
    }
  }
}

function failList(fails, prefix, items, format) {
  if (!items || items.length === 0) return;
  fails.push(
    `${prefix}: ${items.length} issue(s) — ${items.map(format).join("; ")}`
  );
}

function checkLayoutProbe(fails, label, probe, spec, exp) {
  if (probe.htmlScrollWidth > probe.htmlClientWidth + 1) {
    fails.push(
      `${label}: html scrollWidth ${probe.htmlScrollWidth} > clientWidth ${probe.htmlClientWidth}`
    );
  }
  if (probe.bodyScrollWidth > probe.bodyClientWidth + 1) {
    fails.push(
      `${label}: body scrollWidth ${probe.bodyScrollWidth} > clientWidth ${probe.bodyClientWidth}`
    );
  }
  for (const item of probe.offenders) {
    fails.push(
      `${label}: horizontal overflow offender <${item.tag}${
        item.id ? "#" + item.id : ""
      }${item.cls ? "." + item.cls.split(/\s+/).join(".") : ""}> left=${
        item.left
      } right=${item.right} width=${item.width} "${item.text}"`
    );
  }
  const meta = probe.meta.toLowerCase();
  check(
    fails,
    meta.includes("width=device-width"),
    `${label}: viewport meta missing width=device-width (got "${probe.meta}")`
  );
  check(
    fails,
    /initial-scale=1(\.0+)?\b/.test(meta),
    `${label}: viewport meta missing initial-scale=1 (got "${probe.meta}")`
  );
  check(
    fails,
    !/user-scalable\s*=\s*(no|0)/.test(meta) &&
      !/maximum-scale\s*=\s*1(\.0+)?\b/.test(meta),
    `${label}: viewport meta disables pinch zoom (got "${probe.meta}")`
  );
  const appHeight = parseFloat(probe.appHeight);
  check(
    fails,
    Number.isFinite(appHeight) && Math.abs(appHeight - probe.vh) <= 2,
    `${label}: --app-height "${probe.appHeight}" does not match viewport height ${probe.vh}`
  );
  check(
    fails,
    probe.keyboardInset === "0px" || probe.keyboardInset === "0",
    `${label}: --keyboard-inset expected 0px at rest, got "${probe.keyboardInset}"`
  );
  for (const item of probe.safe) {
    check(
      fails,
      item.value !== "",
      `${label}: ${item.name} is not defined`
    );
  }
  check(
    fails,
    probe.visualViewport &&
      Math.abs(probe.visualViewport.height - probe.vh) <= 2,
    `${label}: visualViewport height ${probe.visualViewport && probe.visualViewport.height} != ${probe.vh}`
  );
  void spec;
  void exp;
}

function check(fails, condition, message) {
  if (!condition) fails.push(message);
  return condition;
}

function checkInteractiveAudit(fails, label, audit) {
  if (audit.error) {
    fails.push(`${label}: ${audit.error}`);
    return;
  }
  if (audit.failureCount > 0) {
    fails.push(
      `${label}: ${audit.failureCount} tap target(s) < 44×44 — ${audit.failures
        .map(f => `${f.el} (${f.w}×${f.h})`)
        .join("; ")}`
    );
  }
}

function checkTextAudit(fails, label, audit) {
  if (audit.error) {
    fails.push(`${label}: ${audit.error}`);
    return;
  }
  if (audit.failureCount > 0) {
    fails.push(
      `${label}: ${audit.failureCount} text run(s) < 12px — ${audit.failures
        .map(f => `"${f.text}" ${f.fontSize}px <${f.el}>`)
        .join("; ")}`
    );
  }
}

function checkInputsAudit(fails, label, audit) {
  if (audit.error) {
    fails.push(`${label}: ${audit.error}`);
    return;
  }
  if (audit.failures.length > 0) {
    fails.push(
      `${label}: input issues — ${audit.failures
        .map(
          f =>
            `${f.tag}${f.id ? "#" + f.id : ""}${
              f.type ? "[" + f.type + "]" : ""
            } ${f.reason} (font ${f.fontSize}px, h ${f.h}px)`
        )
        .join("; ")}`
    );
  }
}

function checkHitTests(fails, label, results, { minCount = 1 } = {}) {
  if (results.length < minCount) {
    fails.push(
      `${label}: expected at least ${minCount} hit-testable element(s), found ${results.length}`
    );
  }
  const bad = results.filter(r => !r.ok || !r.inViewport);
  if (bad.length > 0) {
    fails.push(
      `${label}: ${bad.length} unreachable — ${bad
        .map(
          r =>
            `${r.desc} (visible=${r.visibleWidth}×${r.visibleHeight}, hit=${
              r.hit || "none"
            }, stack=${(r.stack || []).join(" > ") || "none"}, rect ${
              r.rect.left
            },${r.rect.top} ${r.rect.width}×${r.rect.height})`
        )
        .join("; ")}`
    );
  }
}

// ---------------------------------------------------------------------------
// Audit sections
// ---------------------------------------------------------------------------

async function expectFocusRestored(page, fails, label, expected) {
  try {
    await waitFor(
      `${label} focus restore`,
      async () => {
        const info = await page.evaluate(pageActiveElementInfo);
        if (!info.exists) return false;
        if (expected.kind === "compact-more") {
          return (
            info.inHeader &&
            (info.ariaLabel === "More actions" ||
              info.text.includes("More actions"))
          );
        }
        return info.inHeader && info.text.includes(expected.text);
      },
      { timeout: 2000 }
    );
  } catch {
    const info = await page.evaluate(pageActiveElementInfo).catch(() => null);
    fails.push(
      `${label}: focus not restored to ${
        expected.kind === "header-text" ? `"${expected.text}"` : '"More actions"'
      } header trigger (active: ${
        info
          ? `<${info.tag}${info.id ? "#" + info.id : ""}> "${info.text}" inHeader=${
              info.inHeader
            } isBody=${info.isBody}`
          : "unknown"
      })`
    );
  }
}

function checkHeaderGeometry(fails, label, topbar, spec, exp) {
  if (!topbar.found) {
    fails.push(`${label}: header.topbar missing`);
    return;
  }
  check(
    fails,
    topbar.mode === (exp.compact ? "compact" : "full"),
    `${label}: data-header-mode="${topbar.mode}", expected "${
      exp.compact ? "compact" : "full"
    }"`
  );
  check(
    fails,
    topbar.position === "sticky" || topbar.position === "fixed",
    `${label}: position is "${topbar.position}", expected sticky/fixed`
  );
  check(
    fails,
    Math.abs(topbar.rect.height - exp.headerHeight) <= 2.5,
    `${label}: header height ${Math.round(topbar.rect.height * 10) / 10}px, expected ~${exp.headerHeight}px`
  );
  check(
    fails,
    topbar.scrollWidth <= topbar.clientWidth + 1,
    `${label}: header scrollWidth ${topbar.scrollWidth} > clientWidth ${topbar.clientWidth}`
  );
  const outside = topbar.buttons.filter(
    b =>
      b.visible &&
      (b.top < topbar.rect.top - 1 || b.bottom > topbar.rect.bottom + 1)
  );
  check(
    fails,
    outside.length === 0,
    `${label}: button(s) outside single header row — ${outside
      .map(b => `${b.label} (${b.top}-${b.bottom})`)
      .join("; ")}`
  );
  check(
    fails,
    !topbar.brand ||
      !topbar.dock ||
      topbar.brand.right <= topbar.dock.left + 1,
    `${label}: brand overlaps actions (brand right ${
      topbar.brand && topbar.brand.right
    }, actions left ${topbar.dock && topbar.dock.left})`
  );
  const labels = topbar.buttons.filter(b => b.visible).map(b => b.label);
  if (exp.compact) {
    check(
      fails,
      labels.some(l => l === "More actions"),
      `${label}: compact header missing "More actions" overflow button (buttons: ${labels.join(" | ")})`
    );
    check(
      fails,
      !labels.includes("History"),
      `${label}: compact header should not render inline History button`
    );
    check(
      fails,
      !labels.includes("Templates"),
      `${label}: compact header should not render inline Templates button`
    );
    check(
      fails,
      !labels.includes("Export"),
      `${label}: compact header should not render inline Export button`
    );
  } else {
    check(
      fails,
      labels.includes("History"),
      `${label}: full header missing inline History button (buttons: ${labels.join(" | ")})`
    );
    check(
      fails,
      labels.includes("Templates"),
      `${label}: full header missing inline Templates button`
    );
    check(
      fails,
      labels.some(l => l.startsWith("Export")),
      `${label}: full header missing Export button`
    );
  }
  for (const b of topbar.buttons.filter(b => b.visible)) {
    if (b.w < 43.5 || b.h < 43.5) {
      fails.push(`${label}: header button "${b.label}" is ${b.w}×${b.h} (<44×44)`);
    }
  }
  if (spec.width < 360) {
    check(
      fails,
      topbar.brandName && topbar.brandName.width <= 2,
      `${label}: brand wordmark should collapse below 360px (width ${
        topbar.brandName && topbar.brandName.width
      })`
    );
  } else {
    check(
      fails,
      topbar.brandName && topbar.brandName.width > 20,
      `${label}: brand wordmark not visible at ${spec.width}px (width ${
        topbar.brandName && topbar.brandName.width
      })`
    );
  }
}

async function auditInitialWorkspace(page, fails, spec, exp) {
  await page.waitForSelector("textarea.editor", { timeout: 10000 });
  await waitForSaved(page);
  await waitAnimations(page);
  const layout = await page.evaluate(pageLayoutProbe);
  checkLayoutProbe(fails, "initial workspace layout", layout, spec, exp);
  const hit = await page.evaluate(
    pageHitTestAll,
    ".workspace button:not([disabled]), header.topbar button:not([disabled])"
  );
  checkHitTests(fails, "initial workspace buttons reachable", hit, {
    minCount: 3,
  });
  checkInteractiveAudit(
    fails,
    "initial workspace targets",
    await page.evaluate(pageAuditInteractives, "body")
  );
  checkTextAudit(
    fails,
    "initial workspace text",
    await page.evaluate(pageAuditText, "body")
  );
  checkInputsAudit(
    fails,
    "initial workspace inputs",
    await page.evaluate(pageProbeInputs, "body")
  );
  checkHeaderGeometry(
    fails,
    "initial workspace topbar",
    await page.evaluate(pageProbeTopbar),
    spec,
    exp
  );
  const skel = await page.evaluate(pageSkeletonCount);
  check(
    fails,
    skel.count === 0,
    `initial workspace idle: expected 0 skeletons, found ${skel.count} (${skel.regionLabels.join(", ")})`
  );
  check(fails, skel.topbar, "initial workspace: static topbar missing");
}

async function auditWorkspace(page, fails, spec, exp) {
  await page.waitForSelector("textarea.editor", { timeout: 10000 });
  await waitAnimations(page);
  const layout = await page.evaluate(pageLayoutProbe);
  checkLayoutProbe(fails, "workspace layout", layout, spec, exp);
  const topbar = await page.evaluate(pageProbeTopbar);
  check(
    fails,
    topbar.savedText.includes("Saved locally"),
    `workspace topbar: save status "${topbar.savedText}" missing "Saved locally"`
  );
  checkHeaderGeometry(fails, "workspace topbar", topbar, spec, exp);
  checkInteractiveAudit(
    fails,
    "workspace targets (initial)",
    await page.evaluate(pageAuditInteractives, "body")
  );
  checkTextAudit(
    fails,
    "workspace text (initial)",
    await page.evaluate(pageAuditText, "body")
  );
  checkInputsAudit(
    fails,
    "workspace inputs (initial)",
    await page.evaluate(pageProbeInputs, "body")
  );

  await runSection(
    fails,
    "pane layout & tabs",
    () => auditPanes(page, fails, spec, exp),
    page
  );
  await runSection(
    fails,
    "preview & touch edit",
    () => auditPreviewAndEdit(page, fails, spec, exp),
    page
  );
  await runSection(
    fails,
    "header menu",
    () => auditHeaderMenu(page, fails, exp),
    page
  );
  await runSection(
    fails,
    "idle skeletons",
    async () => {
      await waitForEval(
        page,
        "idle skeleton count zero",
        () =>
          document.querySelectorAll(
            '[data-slot="skeleton"], [data-slot="skeleton-region"]'
          ).length === 0
      );
      const skel = await page.evaluate(pageSkeletonCount);
      check(
        fails,
        skel.count === 0,
        `workspace idle: expected 0 skeletons, found ${skel.count} (${skel.regionLabels.join(", ")})`
      );
      check(
        fails,
        skel.editors === 1,
        `workspace idle: expected 1 mounted editor textarea, found ${skel.editors}`
      );
      check(fails, skel.topbar, "workspace idle: static topbar missing");
    },
    page
  );
}

async function auditPanes(page, fails, spec, exp) {
  const panes = await page.evaluate(pageProbePanes);
  check(
    fails,
    panes.layout === (exp.tabbed ? "tabbed" : "split"),
    `pane-grid data-layout="${panes.layout}", expected "${
      exp.tabbed ? "tabbed" : "split"
    }"`
  );
  check(
    fails,
    panes.gridScrollWidth <= panes.gridClientWidth + 1,
    `pane-grid horizontal overflow ${panes.gridScrollWidth} > ${panes.gridClientWidth}`
  );
  check(
    fails,
    panes.textarea &&
      panes.textarea.valueLength > 100 &&
      panes.textarea.hasHeading,
    "source textarea missing seeded markdown"
  );
  if (exp.tabbed) {
    check(
      fails,
      panes.tablist && panes.tablist.ariaLabel === "Editor view",
      `tablist aria-label expected "Editor view", got "${
        panes.tablist && panes.tablist.ariaLabel
      }"`
    );
    check(
      fails,
      panes.tabs.length === 2,
      `expected 2 pane tabs, found ${panes.tabs.length}`
    );
    if (panes.tabs.length === 2) {
      const [sourceTab, previewTab] = panes.tabs;
      check(
        fails,
        sourceTab.text === "Source" &&
          sourceTab.id === "pane-tab-source" &&
          sourceTab.controls === "pane-source",
        `Source tab attributes wrong: ${JSON.stringify({
          id: sourceTab.id,
          text: sourceTab.text,
          controls: sourceTab.controls,
        })}`
      );
      check(
        fails,
        previewTab.text === "Preview" &&
          previewTab.id === "pane-tab-preview" &&
          previewTab.controls === "pane-preview",
        `Preview tab attributes wrong: ${JSON.stringify({
          id: previewTab.id,
          text: previewTab.text,
          controls: previewTab.controls,
        })}`
      );
      check(
        fails,
        sourceTab.selected === "true" && previewTab.selected === "false",
        `initial active tab should be Source (selected: ${sourceTab.selected}, ${previewTab.selected})`
      );
      check(
        fails,
        sourceTab.tabIndex === 0 && previewTab.tabIndex === -1,
        `roving tabindex wrong (${sourceTab.tabIndex}, ${previewTab.tabIndex})`
      );
      for (const tab of panes.tabs) {
        check(
          fails,
          tab.rect && tab.rect.width >= 44 && tab.rect.height >= 44,
          `pane tab "${tab.text}" is ${tab.rect && tab.rect.width}×${
            tab.rect && tab.rect.height
          } (<44)`
        );
      }
    }
    check(
      fails,
      panes.source &&
        panes.source.role === "tabpanel" &&
        panes.source.labelledby === "pane-tab-source",
      `source pane tabpanel attrs wrong: role=${panes.source && panes.source.role}, labelledby=${panes.source && panes.source.labelledby}`
    );
    check(
      fails,
      panes.preview &&
        panes.preview.role === "tabpanel" &&
        panes.preview.labelledby === "pane-tab-preview",
      `preview pane tabpanel attrs wrong: role=${panes.preview && panes.preview.role}, labelledby=${panes.preview && panes.preview.labelledby}`
    );
    check(
      fails,
      panes.source && !panes.source.hiddenAttr,
      "source pane should be visible initially in tabbed mode"
    );
    check(
      fails,
      panes.preview && panes.preview.hiddenAttr,
      "preview pane should be hidden initially in tabbed mode"
    );
    check(
      fails,
      panes.source && panes.source.rect.width > 250,
      "source pane too narrow in tabbed mode"
    );
    check(
      fails,
      panes.gridTemplateColumns.trim().split(/\s+/).length === 1,
      `tabbed pane-grid should be single column, got "${panes.gridTemplateColumns}"`
    );
    await dismissToasts(page);
    const sourceHit = await page.evaluate(
      pageHitTestAll,
      ".editor-pane .pane-tools button:not([disabled]), .editor-pane .pane-foot button:not([disabled]), .editor-pane textarea.editor"
    );
    checkHitTests(fails, "source pane tools reachable", sourceHit, {
      minCount: 5,
    });

    // Pointer switch to Preview, then verify keyboard navigation.
    await dismissToasts(page);
    await clickByText(page, '.pane-tabs [role="tab"]', "Preview");
    await waitForEval(
      page,
      "Preview tab selected via pointer",
      () => {
        const tab = document.getElementById("pane-tab-preview");
        const source = document.getElementById("pane-source");
        const preview = document.getElementById("pane-preview");
        return Boolean(
          tab &&
            tab.getAttribute("aria-selected") === "true" &&
            source &&
            source.hidden &&
            preview &&
            !preview.hidden
        );
      }
    );
    await page.focus("#pane-tab-preview");
    await page.keyboard.press("ArrowLeft");
    await waitForEval(
      page,
      "ArrowLeft selects Source tab and moves focus",
      () => {
        const active = document.activeElement;
        const tab = document.getElementById("pane-tab-source");
        const previewTab = document.getElementById("pane-tab-preview");
        return Boolean(
          active &&
            active.id === "pane-tab-source" &&
            tab &&
            tab.getAttribute("aria-selected") === "true" &&
            tab.tabIndex === 0 &&
            previewTab &&
            previewTab.tabIndex === -1
        );
      }
    );
    const afterLeft = await page.evaluate(pageProbePanes);
    check(
      fails,
      afterLeft.source &&
        !afterLeft.source.hiddenAttr &&
        afterLeft.preview &&
        afterLeft.preview.hiddenAttr,
      "ArrowLeft should reveal Source pane and hide Preview pane"
    );
    checkTextAudit(
      fails,
      "source pane text (tabbed)",
      await page.evaluate(pageAuditText, ".editor-pane")
    );
    checkInteractiveAudit(
      fails,
      "source pane targets (tabbed)",
      await page.evaluate(pageAuditInteractives, ".editor-pane")
    );
    checkInputsAudit(
      fails,
      "source pane inputs (tabbed)",
      await page.evaluate(pageProbeInputs, ".editor-pane")
    );
    const sourceHit2 = await page.evaluate(
      pageHitTestAll,
      ".editor-pane .pane-tools button:not([disabled]), .editor-pane .pane-foot button:not([disabled]), .editor-pane textarea.editor"
    );
    checkHitTests(
      fails,
      "source pane tools reachable (Source active)",
      sourceHit2,
      { minCount: 5 }
    );
    await page.keyboard.press("End");
    await waitForEval(
      page,
      "End selects Preview tab",
      () => {
        const active = document.activeElement;
        const tab = document.getElementById("pane-tab-preview");
        const source = document.getElementById("pane-source");
        const preview = document.getElementById("pane-preview");
        return Boolean(
          active &&
            active.id === "pane-tab-preview" &&
            tab &&
            tab.getAttribute("aria-selected") === "true" &&
            source &&
            source.hidden &&
            preview &&
            !preview.hidden
        );
      }
    );
    await page.keyboard.press("Home");
    await waitForEval(
      page,
      "Home selects Source tab",
      () => {
        const active = document.activeElement;
        const tab = document.getElementById("pane-tab-source");
        const source = document.getElementById("pane-source");
        return Boolean(
          active &&
            active.id === "pane-tab-source" &&
            tab &&
            tab.getAttribute("aria-selected") === "true" &&
            source &&
            !source.hidden
        );
      }
    );
    await page.keyboard.press("ArrowRight");
    await waitForEval(
      page,
      "ArrowRight returns to Preview tab",
      () => {
        const active = document.activeElement;
        const tab = document.getElementById("pane-tab-preview");
        const preview = document.getElementById("pane-preview");
        return Boolean(
          active &&
            active.id === "pane-tab-preview" &&
            tab &&
            tab.getAttribute("aria-selected") === "true" &&
            preview &&
            !preview.hidden
        );
      }
    );
    await waitAnimations(page);
  } else {
    check(fails, panes.tablist === null, "split layout should not render pane tabs");
    check(fails, panes.tabs.length === 0, "split layout should not render role=tab");
    check(
      fails,
      panes.source &&
        !panes.source.hiddenAttr &&
        panes.preview &&
        !panes.preview.hiddenAttr,
      "split layout: both panes should be visible"
    );
    check(
      fails,
      panes.source &&
        panes.preview &&
        panes.source.rect.width >= 300 &&
        panes.preview.rect.width >= 300,
      `split panes too narrow (${panes.source && panes.source.rect.width}, ${
        panes.preview && panes.preview.rect.width
      })`
    );
    check(
      fails,
      panes.source &&
        panes.preview &&
        panes.source.rect.right <= panes.preview.rect.left + 1 &&
        Math.abs(panes.source.rect.top - panes.preview.rect.top) <= 2,
      "split panes are not side by side"
    );
    check(
      fails,
      panes.gridTemplateColumns.trim().split(/\s+/).length === 2,
      `split pane-grid should have 2 columns, got "${panes.gridTemplateColumns}"`
    );
    await dismissToasts(page);
    const sourceHit = await page.evaluate(
      pageHitTestAll,
      ".editor-pane .pane-tools button:not([disabled]), .editor-pane .pane-foot button:not([disabled]), .editor-pane textarea.editor"
    );
    checkHitTests(fails, "source pane tools reachable", sourceHit, {
      minCount: 5,
    });
  }
}

async function auditPreviewAndEdit(page, fails, spec, exp) {
  await waitPreviewReady(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await waitAnimations(page);
  const probe = await page.evaluate(pageProbePreview);
  if (!probe.found) {
    fails.push("preview probe: .preview-pane/.paper-wrap/.paper not found");
    return;
  }
  check(
    fails,
    probe.h1Text === "Responsive audit",
    `preview h1 expected "Responsive audit", got ${JSON.stringify(
      probe.h1Text
    )}`
  );
  check(
    fails,
    probe.katexCount >= 2,
    `preview KaTeX count ${probe.katexCount} < 2`
  );
  check(fails, probe.hasTail, "preview tail paragraph missing");
  check(
    fails,
    !probe.previewError && !probe.emptyPaper && !probe.paperSkeleton,
    `preview in wrong state (previewError=${probe.previewError}, empty=${probe.emptyPaper}, skeleton=${probe.paperSkeleton})`
  );
  check(
    fails,
    probe.paperOverflowX <= 1,
    `.paper horizontal overflow ${probe.paperOverflowX}px`
  );
  check(
    fails,
    probe.wrapOverflowX <= 1,
    `.paper-wrap horizontal overflow ${probe.wrapOverflowX}px`
  );
  check(
    fails,
    probe.paneScrollWidth <= probe.paneClientWidth + 1,
    `.preview-pane horizontal overflow ${probe.paneScrollWidth} > ${probe.paneClientWidth}`
  );
  check(
    fails,
    probe.paperRect.left >= probe.wrapRect.left - 1 &&
      probe.paperRect.right <= probe.wrapRect.right + 1,
    `.paper rect [${probe.paperRect.left}, ${probe.paperRect.right}] escapes .paper-wrap [${probe.wrapRect.left}, ${probe.wrapRect.right}]`
  );
  check(
    fails,
    probe.paperRect.left >= -1 && probe.paperRect.right <= probe.vw + 1,
    `.paper [${probe.paperRect.left}, ${probe.paperRect.right}] escapes viewport ${probe.vw}`
  );
  for (const [label, list] of [
    ["table", probe.table],
    ["code", probe.code],
    ["math", probe.math],
  ]) {
    check(
      fails,
      list.length >= 1,
      `preview ${label} horizontal-scroll wrapper missing`
    );
    for (const item of list) {
      check(fails, item.insidePaper, `preview ${label} wrapper outside .paper`);
      check(
        fails,
        item.overflowX === "auto" || item.overflowX === "scroll",
        `preview ${label} wrapper overflow-x is "${item.overflowX}", expected auto`
      );
      check(
        fails,
        item.rect.left >= probe.paperRect.left - 1 &&
          item.rect.right <= probe.paperRect.right + 1,
        `preview ${label} wrapper [${item.rect.left}, ${item.rect.right}] escapes paper [${probe.paperRect.left}, ${probe.paperRect.right}]`
      );
      if (item.overflowing) {
        check(
          fails,
          item.scrollWorks === true,
          `preview ${label} wrapper overflows (${item.scrollWidth} > ${item.clientWidth}) but does not scroll horizontally`
        );
      }
    }
  }
  if (spec.width <= 430) {
    const table = probe.table[0];
    const code = probe.code[0];
    check(
      fails,
      table && table.overflowing,
      `preview table should overflow horizontally at ${spec.width}px (scrollWidth ${
        table && table.scrollWidth
      } <= clientWidth ${table && table.clientWidth})`
    );
    check(
      fails,
      code && code.overflowing,
      `preview code block should overflow horizontally at ${spec.width}px (scrollWidth ${
        code && code.scrollWidth
      } <= clientWidth ${code && code.clientWidth})`
    );
  }
  checkTextAudit(
    fails,
    "preview text",
    await page.evaluate(pageAuditText, ".preview-pane")
  );
  checkInteractiveAudit(
    fails,
    "preview targets",
    await page.evaluate(pageAuditInteractives, ".preview-pane")
  );
  checkInputsAudit(
    fails,
    "preview inputs",
    await page.evaluate(pageProbeInputs, ".preview-pane")
  );
  await dismissToasts(page);
  const previewTools = await page.evaluate(
    pageHitTestAll,
    ".preview-pane .pane-tools button:not([disabled])"
  );
  checkHitTests(fails, "preview tools reachable", previewTools, {
    minCount: 3,
  });

  await clickByText(page, ".preview-pane button", "Edit preview");
  await waitForEval(page, "preview enters edit mode", () => {
    const paper = document.querySelector(".preview-pane .paper");
    return Boolean(
      paper &&
        paper.getAttribute("contenteditable") === "true" &&
        paper.isContentEditable
    );
  });
  await waitAnimations(page);
  const editProbe = await page.evaluate(pageProbePreview);
  check(
    fails,
    editProbe.isContentEditable === true &&
      editProbe.contentEditable === "true",
    `preview edit: contentEditable=${editProbe.contentEditable}`
  );
  check(
    fails,
    editProbe.ariaLabel.includes("Editable document preview"),
    `preview edit: aria-label missing "Editable document preview" (got "${editProbe.ariaLabel}")`
  );
  check(
    fails,
    /paper-editing/.test(editProbe.paperClass),
    `preview edit: .paper missing paper-editing class (${editProbe.paperClass})`
  );
  check(
    fails,
    editProbe.doneButtonVisible && editProbe.cancelButtonVisible,
    `preview edit: Done/Cancel not visible (done=${editProbe.doneButtonVisible}, cancel=${editProbe.cancelButtonVisible})`
  );
  check(
    fails,
    !editProbe.editButtonVisible,
    "preview edit: Edit preview button should be replaced by Done/Cancel"
  );
  checkTextAudit(
    fails,
    "preview text (editing)",
    await page.evaluate(pageAuditText, ".preview-pane")
  );
  checkInteractiveAudit(
    fails,
    "preview targets (editing)",
    await page.evaluate(pageAuditInteractives, ".preview-pane")
  );
  const editTools = await page.evaluate(
    pageHitTestAll,
    ".preview-pane .pane-tools button:not([disabled])"
  );
  checkHitTests(fails, "preview edit tools reachable", editTools, {
    minCount: 2,
  });
  await clickByText(page, ".preview-pane button", "Cancel");
  await waitForEval(page, "preview leaves edit mode after Cancel", () => {
    const paper = document.querySelector(".preview-pane .paper");
    return Boolean(
      paper &&
        !paper.classList.contains("paper-editing") &&
        paper.getAttribute("contenteditable") !== "true"
    );
  });
  await waitAnimations(page);
  const afterCancel = await page.evaluate(pageProbePreview);
  check(
    fails,
    afterCancel.h1Text === "Responsive audit" &&
      !afterCancel.isContentEditable,
    "preview: Cancel did not restore the static preview"
  );
  check(
    fails,
    afterCancel.editButtonVisible && !afterCancel.doneButtonVisible,
    "preview: Edit preview button not restored after Cancel"
  );
  void exp;
}

async function auditHeaderMenu(page, fails, exp) {
  await openHeaderAction(page, exp.compact, "menu");
  await waitForEval(page, "header menu open", () =>
    Boolean(document.querySelector('[role="menu"]'))
  );
  await waitAnimations(page);
  const menu = await page.evaluate(pageProbeMenu, '[role="menu"]');
  if (!menu.found) {
    fails.push("header menu: [role=menu] not found");
    return;
  }
  const expectedItems = exp.compact
    ? ["History", "Templates", "Export DOCX", "Export PDF"]
    : ["Export DOCX", "Export PDF"];
  check(
    fails,
    menu.items.length === expectedItems.length,
    `header menu: expected ${expectedItems.length} items, found ${menu.items.length} (${menu.items
      .map(i => i.text)
      .join(" | ")})`
  );
  for (const expected of expectedItems) {
    const item = menu.items.find(i => i.text.includes(expected));
    check(
      fails,
      Boolean(item),
      `header menu missing item "${expected}" (have: ${menu.items
        .map(i => i.text)
        .join(" | ")})`
    );
    if (item) {
      check(fails, !item.disabled, `header menu item "${expected}" disabled`);
      check(
        fails,
        item.rect.height >= 43.5 && item.rect.width >= 43.5,
        `header menu item "${expected}" is ${item.rect.width}×${item.rect.height} (<44×44)`
      );
    }
  }
  const r = menu.rect;
  check(
    fails,
    r.left >= -1 &&
      r.right <= menu.viewport.width + 1 &&
      r.top >= -1 &&
      r.bottom <= menu.viewport.height + 1,
    `header menu rect [${r.left},${r.top} → ${r.right},${r.bottom}] outside viewport ${menu.viewport.width}×${menu.viewport.height}`
  );
  check(
    fails,
    menu.scrollWidth <= menu.clientWidth + 1,
    `header menu horizontal overflow ${menu.scrollWidth} > ${menu.clientWidth}`
  );
  const hits = await page.evaluate(
    pageHitTestAll,
    '[role="menu"] [role="menuitem"]'
  );
  checkHitTests(fails, "header menu items reachable", hits, {
    minCount: expectedItems.length,
  });
  await page.keyboard.press("Escape");
  await waitForEval(page, "header menu closed on Escape", () =>
    !document.querySelector('[role="menu"]')
  );
  await waitAnimations(page);
  await expectFocusRestored(
    page,
    fails,
    "header menu Escape",
    exp.compact
      ? { kind: "compact-more" }
      : { kind: "header-text", text: "Export" }
  );
}

function checkDialogGeometry(fails, label, overlay, exp, baseRem) {
  if (!overlay.found) {
    fails.push(`${label}: overlay not found`);
    return;
  }
  const vw = overlay.viewport.width;
  const vh = overlay.viewport.height;
  const r = overlay.rect;
  if (exp.dialogFullScreen) {
    check(
      fails,
      Math.abs(r.left) <= 1.5 &&
        Math.abs(r.top) <= 1.5 &&
        Math.abs(r.width - vw) <= 1.5 &&
        Math.abs(r.height - vh) <= 1.5,
      `${label}: should be a full-screen sheet <640 (rect ${r.left},${r.top} ${r.width}×${r.height} vs viewport ${vw}×${vh})`
    );
    check(
      fails,
      parseFloat(overlay.borderRadius) === 0,
      `${label}: full-screen sheet border-radius should be 0, got ${overlay.borderRadius}`
    );
  } else {
    const expectedW = Math.min(baseRem * 16, vw - 32);
    check(
      fails,
      Math.abs(r.width - expectedW) <= 2,
      `${label}: width ${r.width}px, expected ${expectedW}px`
    );
    check(
      fails,
      Math.abs(r.left + r.width / 2 - vw / 2) <= 2,
      `${label}: not horizontally centered (center ${r.left + r.width / 2} vs ${
        vw / 2
      })`
    );
    check(
      fails,
      Math.abs(r.top + r.height / 2 - vh / 2) <= 3,
      `${label}: not vertically centered (center ${r.top + r.height / 2} vs ${
        vh / 2
      })`
    );
    check(
      fails,
      r.height <= Math.min(0.88 * vh, vh) + 1.5,
      `${label}: height ${r.height}px exceeds 88dvh (${Math.round(0.88 * vh)}px)`
    );
    check(
      fails,
      Math.abs(parseFloat(overlay.borderRadius) - 14) <= 0.6,
      `${label}: radius ${overlay.borderRadius}, expected 14px`
    );
  }
  check(
    fails,
    r.left >= -1 && r.right <= vw + 1 && r.top >= -1 && r.bottom <= vh + 1,
    `${label}: rect [${r.left},${r.top} → ${r.right},${r.bottom}] outside viewport ${vw}×${vh}`
  );
  check(
    fails,
    overlay.overflowY === "hidden" || overlay.overflowY === "clip",
    `${label}: dialog container overflow-y "${overlay.overflowY}", expected hidden`
  );
  check(
    fails,
    overlay.scrollWidth <= overlay.clientWidth + 1,
    `${label}: dialog horizontal overflow ${overlay.scrollWidth} > ${overlay.clientWidth}`
  );
}

async function auditDialogChrome(page, fails, label, scopeSel) {
  const hit = await page.evaluate(
    pageHitTestAll,
    `${scopeSel} .app-dialog-close`
  );
  checkHitTests(fails, `${label} close button reachable`, hit, { minCount: 1 });
  const closeSize = await page.evaluate(sel => {
    const el = document.querySelector(sel + " .app-dialog-close");
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { w: b.width, h: b.height };
  }, scopeSel);
  check(
    fails,
    closeSize && closeSize.w >= 43.5 && closeSize.h >= 43.5,
    `${label}: close button ${closeSize && closeSize.w}×${
      closeSize && closeSize.h
    } (<44×44)`
  );
  const scroller = await page.evaluate(
    pageProbeScroller,
    scopeSel,
    ".app-dialog-scroll"
  );
  check(fails, scroller.found, `${label}: .app-dialog-scroll not found`);
  if (scroller.found) {
    check(
      fails,
      scroller.overflowY === "auto" || scroller.overflowY === "scroll",
      `${label}: .app-dialog-scroll overflow-y "${scroller.overflowY}", expected auto`
    );
    check(
      fails,
      scroller.horizontalOverflow <= 1,
      `${label}: .app-dialog-scroll horizontal overflow ${scroller.horizontalOverflow}px`
    );
    if (scroller.canScroll) {
      check(
        fails,
        scroller.scrollWorks === true,
        `${label}: .app-dialog-scroll cannot scroll (${scroller.scrollHeight} > ${scroller.clientHeight})`
      );
    }
    const vw = await page.evaluate(() => window.innerWidth);
    check(
      fails,
      scroller.rect.left >= -1 && scroller.rect.right <= vw + 1,
      `${label}: .app-dialog-scroll rect [${scroller.rect.left}, ${scroller.rect.right}] outside viewport ${vw}`
    );
  }
  return scroller;
}

async function auditOverlayScrollLock(page, fails, label) {
  const lock = await page.evaluate(pageScrollLockState);
  check(
    fails,
    lock.bodyLockedAttr || lock.bodyOverflowY === "hidden",
    `${label}: scroll lock missing (data-scroll-locked=${lock.bodyLockedAttr}, body overflow-y=${lock.bodyOverflowY})`
  );
  const { vw, vh } = await page.evaluate(() => ({
    vw: window.innerWidth,
    vh: window.innerHeight,
  }));
  const before = await page.evaluate(() => window.scrollY);
  await page.mouse.move(vw / 2, vh / 2);
  await page.mouse.wheel({ deltaY: 400 });
  await sleep(120);
  const after = await page.evaluate(() => window.scrollY);
  check(
    fails,
    after === before,
    `${label}: wheel scrolled page behind overlay (${before} → ${after})`
  );
}

async function auditScrollUnlocked(page, fails, label) {
  await waitForEval(
    page,
    `${label} scroll lock released`,
    () => {
      const body = document.body;
      return (
        !body.hasAttribute("data-scroll-locked") &&
        getComputedStyle(body).overflowY !== "hidden"
      );
    },
    undefined,
    { timeout: 2000 }
  ).catch(() => {});
  const state = await page.evaluate(pageScrollLockState);
  check(
    fails,
    !state.bodyLockedAttr && state.bodyOverflowY !== "hidden",
    `${label}: scroll lock not released after close (data-scroll-locked=${state.bodyLockedAttr}, body overflow-y=${state.bodyOverflowY})`
  );
}

async function auditDialogFocusTrap(
  page,
  fails,
  label,
  scopeSel,
  tabCount,
  shiftTabCount
) {
  void scopeSel;
  let active = await page.evaluate(pageActiveElementInfo);
  check(
    fails,
    active.insideDialog,
    `${label}: initial focus not inside dialog (active: <${active.tag}> "${active.text}" isBody=${active.isBody})`
  );
  let escaped = null;
  for (let i = 0; i < tabCount; i += 1) {
    await page.keyboard.press("Tab");
    active = await page.evaluate(pageActiveElementInfo);
    if (!active.insideDialog) {
      escaped = `Tab #${i + 1} → <${active.tag}> "${active.text}" inHeader=${
        active.inHeader
      }`;
      break;
    }
  }
  for (let i = 0; i < shiftTabCount && !escaped; i += 1) {
    await page.keyboard.down("Shift");
    await page.keyboard.press("Tab");
    await page.keyboard.up("Shift");
    active = await page.evaluate(pageActiveElementInfo);
    if (!active.insideDialog) {
      escaped = `Shift+Tab #${i + 1} → <${active.tag}> "${
        active.text
      }" inHeader=${active.inHeader}`;
      break;
    }
  }
  check(fails, !escaped, `${label}: focus trap leaked (${escaped})`);
}

async function auditHistory(page, fails, spec, exp) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(60);
  await openHeaderAction(page, exp.compact, "History");
  await waitForEval(page, "History sheet open", () =>
    Boolean(document.querySelector('[data-slot="sheet-content"]'))
  );
  await waitAnimations(page);
  const overlay = await page.evaluate(
    pageProbeOverlay,
    '[data-slot="sheet-content"]'
  );
  if (!overlay.found) {
    fails.push("History sheet: [data-slot=sheet-content] not found");
    return;
  }
  const vw = overlay.viewport.width;
  const vh = overlay.viewport.height;
  const r = overlay.rect;
  if (exp.sheetFullScreen) {
    check(
      fails,
      Math.abs(r.left) <= 1.5 &&
        Math.abs(r.top) <= 1.5 &&
        Math.abs(r.width - vw) <= 1.5 &&
        Math.abs(r.height - vh) <= 1.5,
      `History sheet should be full-screen <768 (rect ${r.left},${r.top} ${r.width}×${r.height} vs viewport ${vw}×${vh})`
    );
  } else {
    check(
      fails,
      Math.abs(r.width - 440) <= 1.5,
      `History sheet width ${r.width}px, expected 440px at ≥768`
    );
    check(
      fails,
      Math.abs(r.right - vw) <= 1.5 &&
        Math.abs(r.top) <= 1.5 &&
        Math.abs(r.height - vh) <= 1.5,
      `History sheet should be a right-aligned 440px drawer at ≥768 (rect ${r.left},${r.top} → ${r.right},${r.bottom} vs ${vw}×${vh})`
    );
  }
  check(
    fails,
    overlay.overflowY === "hidden" || overlay.overflowY === "clip",
    `History sheet container overflow-y "${overlay.overflowY}", expected hidden (internal scroll only)`
  );
  check(
    fails,
    overlay.scrollWidth <= overlay.clientWidth + 1,
    `History sheet horizontal overflow ${overlay.scrollWidth} > ${overlay.clientWidth}`
  );
  const closeHit = await page.evaluate(
    pageHitTestAll,
    '[data-slot="sheet-content"] .sheet-close'
  );
  checkHitTests(fails, "History close button reachable", closeHit, {
    minCount: 1,
  });
  const closeSize = await page.evaluate(() => {
    const el = document.querySelector('[data-slot="sheet-content"] .sheet-close');
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { w: b.width, h: b.height };
  });
  check(
    fails,
    closeSize && closeSize.w >= 43.5 && closeSize.h >= 43.5,
    `History close button ${closeSize && closeSize.w}×${
      closeSize && closeSize.h
    } (<44×44)`
  );
  const scroller = await page.evaluate(
    pageProbeScroller,
    '[data-slot="sheet-content"]',
    ".history-scroll"
  );
  check(fails, scroller.found, "History .history-scroll not found inside sheet");
  if (scroller.found) {
    check(
      fails,
      scroller.overflowY === "auto" || scroller.overflowY === "scroll",
      `.history-scroll overflow-y is "${scroller.overflowY}", expected auto`
    );
    check(
      fails,
      scroller.horizontalOverflow <= 1,
      `.history-scroll horizontal overflow ${scroller.horizontalOverflow}px`
    );
    if (scroller.canScroll) {
      check(
        fails,
        scroller.scrollWorks === true,
        `.history-scroll cannot scroll (${scroller.scrollHeight} > ${scroller.clientHeight})`
      );
    }
    check(
      fails,
      scroller.rect.left >= -1 && scroller.rect.right <= vw + 1,
      `.history-scroll rect [${scroller.rect.left}, ${scroller.rect.right}] outside viewport`
    );
  }
  checkTextAudit(
    fails,
    "History sheet text",
    await page.evaluate(pageAuditText, '[data-slot="sheet-content"]')
  );
  checkInteractiveAudit(
    fails,
    "History sheet targets",
    await page.evaluate(pageAuditInteractives, '[data-slot="sheet-content"]')
  );
  checkInputsAudit(
    fails,
    "History sheet inputs",
    await page.evaluate(pageProbeInputs, '[data-slot="sheet-content"]')
  );
  await auditOverlayScrollLock(page, fails, "History sheet");
  let active = await page.evaluate(pageActiveElementInfo);
  check(
    fails,
    active.insideSheet,
    `History sheet: initial focus not inside sheet (active: <${active.tag}> "${active.text}" inHeader=${active.inHeader})`
  );
  let escaped = null;
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Tab");
    active = await page.evaluate(pageActiveElementInfo);
    if (!active.insideSheet) {
      escaped = `Tab #${i + 1} → <${active.tag}> "${active.text}" inHeader=${
        active.inHeader
      }`;
      break;
    }
  }
  for (let i = 0; i < 3 && !escaped; i += 1) {
    await page.keyboard.down("Shift");
    await page.keyboard.press("Tab");
    await page.keyboard.up("Shift");
    active = await page.evaluate(pageActiveElementInfo);
    if (!active.insideSheet) {
      escaped = `Shift+Tab #${i + 1} → <${active.tag}> "${
        active.text
      }" inHeader=${active.inHeader}`;
      break;
    }
  }
  check(fails, !escaped, `History sheet focus trap leaked (${escaped})`);
  await page.keyboard.press("Escape");
  await waitForEval(
    page,
    "History sheet closed on Escape",
    () => !document.querySelector('[data-slot="sheet-content"]')
  );
  await waitAnimations(page);
  await expectFocusRestored(
    page,
    fails,
    "History sheet Escape",
    exp.compact
      ? { kind: "compact-more" }
      : { kind: "header-text", text: "History" }
  );
  await auditScrollUnlocked(page, fails, "History sheet");
  void spec;
}

async function auditTemplates(page, fails, spec, exp) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await openHeaderAction(page, exp.compact, "Templates");
  await waitForEval(page, "Templates dialog open", () => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return false;
    const title = dialog.querySelector('[data-slot="dialog-title"]');
    return Boolean(title && /Templates/.test(title.textContent || ""));
  });
  await waitForEval(
    page,
    "four built-in template rows loaded",
    () =>
      document.querySelectorAll(".template-row:not(.template-row--skeleton)")
        .length >= 4,
    undefined,
    { timeout: 8000 }
  );
  await waitForEval(
    page,
    "Templates dialog skeletons settled",
    () =>
      document.querySelectorAll(
        '[role="dialog"] [data-slot="skeleton"], [role="dialog"] [data-slot="skeleton-region"]'
      ).length === 0
  );
  await waitAnimations(page);
  const overlay = await page.evaluate(pageProbeOverlay, '[role="dialog"]');
  checkDialogGeometry(fails, "Templates dialog", overlay, exp, 42);
  await auditDialogChrome(page, fails, "Templates dialog", '[role="dialog"]');
  const inputAudit = await page.evaluate(pageProbeInputs, '[role="dialog"]');
  checkInputsAudit(fails, "Templates dialog inputs", inputAudit);
  const nameInput = inputAudit.inputs.find(
    i => i.id === "template-name-input"
  );
  check(
    fails,
    Boolean(nameInput) && nameInput.visible,
    "Templates dialog: #template-name-input missing or invisible"
  );
  if (nameInput) {
    check(
      fails,
      nameInput.fontSize >= 15.95,
      `Templates dialog: #template-name-input font-size ${nameInput.fontSize}px (<16px)`
    );
    check(
      fails,
      nameInput.h >= 43.5,
      `Templates dialog: #template-name-input height ${nameInput.h}px (<44px)`
    );
  }
  const fileInput = inputAudit.inputs.find(i => i.type === "file");
  check(
    fails,
    Boolean(fileInput) && fileInput.visible,
    "Templates dialog: file input missing or invisible"
  );
  if (fileInput) {
    check(
      fails,
      fileInput.fontSize >= 15.95,
      `Templates dialog: file input font-size ${fileInput.fontSize}px (<16px)`
    );
    check(
      fails,
      fileInput.h >= 43.5,
      `Templates dialog: file input height ${fileInput.h}px (<44px)`
    );
  }
  const uploadLabel = await page.evaluate(() => {
    const el = document.querySelector('[role="dialog"] label.template-upload');
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return { w: b.width, h: b.height };
  });
  check(
    fails,
    uploadLabel && uploadLabel.w >= 43.5 && uploadLabel.h >= 43.5,
    `Templates dialog: upload label target ${uploadLabel && uploadLabel.w}×${
      uploadLabel && uploadLabel.h
    } (<44×44)`
  );
  const rowCount = await page.evaluate(
    () =>
      document.querySelectorAll(
        '[role="dialog"] .template-row:not(.template-row--skeleton)'
      ).length
  );
  check(
    fails,
    rowCount >= 4,
    `Templates dialog: expected ≥4 template rows, found ${rowCount}`
  );
  const radioCount = await page.evaluate(
    () =>
      document.querySelectorAll('[role="dialog"] .docx-options .radio-option')
        .length
  );
  check(
    fails,
    radioCount >= 1,
    `Templates dialog: expected ≥1 DOCX style radio option, found ${radioCount}`
  );
  checkTextAudit(
    fails,
    "Templates dialog text",
    await page.evaluate(pageAuditText, '[role="dialog"]')
  );
  checkInteractiveAudit(
    fails,
    "Templates dialog targets",
    await page.evaluate(pageAuditInteractives, '[role="dialog"]')
  );
  const hits = await page.evaluate(
    pageHitTestAll,
    '[role="dialog"] label.template-upload, [role="dialog"] .template-upload input[type="file"], [role="dialog"] .save-template-form button:not([disabled]), [role="dialog"] .template-row:not(.template-row--skeleton) button:not([disabled])'
  );
  checkHitTests(fails, "Templates dialog actions reachable", hits, {
    minCount: 6,
  });
  await auditOverlayScrollLock(page, fails, "Templates dialog");
  await auditDialogFocusTrap(
    page,
    fails,
    "Templates dialog",
    '[role="dialog"]',
    14,
    3
  );
  await page.keyboard.press("Escape");
  await waitForEval(
    page,
    "Templates dialog closed on Escape",
    () => !document.querySelector('[role="dialog"]')
  );
  await waitAnimations(page);
  await expectFocusRestored(
    page,
    fails,
    "Templates dialog Escape",
    exp.compact
      ? { kind: "compact-more" }
      : { kind: "header-text", text: "Templates" }
  );
  await auditScrollUnlocked(page, fails, "Templates dialog");
  void spec;
}

async function auditExport(page, fails, spec, exp) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await openHeaderAction(page, exp.compact, "Export DOCX");
  await waitForEval(page, "Export DOCX dialog open", () => {
    const dialog = document.querySelector('[role="dialog"]');
    if (!dialog) return false;
    const title = dialog.querySelector('[data-slot="dialog-title"]');
    return Boolean(title && /Export DOCX/.test(title.textContent || ""));
  });
  await waitForEval(
    page,
    "export DOCX options loaded",
    () => {
      const dialog = document.querySelector('[role="dialog"]');
      return Boolean(
        dialog &&
          dialog.querySelector("#export-filename") &&
          dialog.querySelectorAll(".docx-options .radio-option").length >= 1
      );
    },
    undefined,
    { timeout: 8000 }
  );
  await waitForEval(
    page,
    "Export dialog skeletons settled",
    () =>
      document.querySelectorAll(
        '[role="dialog"] [data-slot="skeleton"], [role="dialog"] [data-slot="skeleton-region"]'
      ).length === 0
  );
  await waitAnimations(page);
  const overlay = await page.evaluate(pageProbeOverlay, '[role="dialog"]');
  checkDialogGeometry(fails, "Export dialog", overlay, exp, 32);
  await auditDialogChrome(page, fails, "Export dialog", '[role="dialog"]');
  const inputAudit = await page.evaluate(pageProbeInputs, '[role="dialog"]');
  checkInputsAudit(fails, "Export dialog inputs", inputAudit);
  const filename = inputAudit.inputs.find(i => i.id === "export-filename");
  check(
    fails,
    Boolean(filename) && filename.visible,
    "Export dialog: #export-filename missing or invisible"
  );
  if (filename) {
    check(
      fails,
      filename.fontSize >= 15.95,
      `Export dialog: #export-filename font-size ${filename.fontSize}px (<16px)`
    );
    check(
      fails,
      filename.h >= 43.5,
      `Export dialog: #export-filename height ${filename.h}px (<44px)`
    );
  }
  const fileInput = inputAudit.inputs.find(i => i.type === "file");
  check(
    fails,
    Boolean(fileInput) && fileInput.visible,
    "Export dialog: file input missing or invisible"
  );
  if (fileInput) {
    check(
      fails,
      fileInput.fontSize >= 15.95,
      `Export dialog: file input font-size ${fileInput.fontSize}px (<16px)`
    );
    check(
      fails,
      fileInput.h >= 43.5,
      `Export dialog: file input height ${fileInput.h}px (<44px)`
    );
  }
  const radioCount = await page.evaluate(
    () =>
      document.querySelectorAll('[role="dialog"] .docx-options .radio-option')
        .length
  );
  check(
    fails,
    radioCount >= 1,
    `Export dialog: expected ≥1 DOCX style radio option, found ${radioCount}`
  );
  checkTextAudit(
    fails,
    "Export dialog text",
    await page.evaluate(pageAuditText, '[role="dialog"]')
  );
  checkInteractiveAudit(
    fails,
    "Export dialog targets",
    await page.evaluate(pageAuditInteractives, '[role="dialog"]')
  );
  await dismissToasts(page);
  const hits = await page.evaluate(
    pageHitTestAll,
    '[role="dialog"] #export-filename, [role="dialog"] label.template-upload, [role="dialog"] .template-upload input[type="file"], [role="dialog"] .docx-options .radio-option, [role="dialog"] [data-slot="dialog-footer"] button:not([disabled])'
  );
  checkHitTests(fails, "Export dialog actions reachable", hits, {
    minCount: 6,
  });
  await auditOverlayScrollLock(page, fails, "Export dialog");
  await auditDialogFocusTrap(
    page,
    fails,
    "Export dialog",
    '[role="dialog"]',
    10,
    3
  );
  await page.keyboard.press("Escape");
  await waitForEval(
    page,
    "Export dialog closed on Escape",
    () => !document.querySelector('[role="dialog"]')
  );
  await waitAnimations(page);
  await expectFocusRestored(
    page,
    fails,
    "Export dialog Escape",
    exp.compact
      ? { kind: "compact-more" }
      : { kind: "header-text", text: "Export" }
  );
  await auditScrollUnlocked(page, fails, "Export dialog");
  void spec;
}

async function auditPrint(page, fails, spec, exp, artifacts) {
  if (exp.tabbed) {
    await clickByText(page, '.pane-tabs [role="tab"]', "Preview");
    await waitForEval(
      page,
      "Preview tab active before print",
      () => {
        const tab = document.getElementById("pane-tab-preview");
        const preview = document.getElementById("pane-preview");
        return Boolean(
          tab &&
            tab.getAttribute("aria-selected") === "true" &&
            preview &&
            !preview.hidden
        );
      }
    );
  }
  await waitPreviewReady(page);
  await waitAnimations(page);
  const pdfPath = path.join(
    ARTIFACT_DIR,
    `responsive-audit-print-${spec.id}.pdf`
  );
  const client = await page.createCDPSession();
  let pdf;
  try {
    const result = await client.send("Page.printToPDF", {
      preferCSSPageSize: true,
      printBackground: true,
    });
    pdf = Buffer.from(result.data, "base64");
  } finally {
    await client.detach().catch(() => {});
  }
  writeFileSync(pdfPath, pdf);
  artifacts.printPdfs.push(pdfPath);
  check(fails, pdf.length > 8000, `print: PDF too small (${pdf.length} bytes)`);
  let text = "";
  try {
    text = execFileSync("pdftotext", [pdfPath, "-"], {
      encoding: "utf8",
      timeout: 15000,
    });
  } catch (error) {
    fails.push(`print: pdftotext failed (${error.message})`);
  }
  check(
    fails,
    /Responsive audit/.test(text),
    `print: PDF text missing "Responsive audit" (extracted ${text.length} chars)`
  );
  check(
    fails,
    text.includes(PRINT_MARKER),
    `print: PDF text missing "${PRINT_MARKER}" (extracted ${text.length} chars)`
  );
  await sleep(160);
  try {
    await waitForEval(
      page,
      "pane layout restored after print",
      expected => {
        const grid = document.querySelector(".pane-grid");
        return Boolean(grid && grid.getAttribute("data-layout") === expected);
      },
      exp.tabbed ? "tabbed" : "split",
      { timeout: 3000 }
    );
  } catch (error) {
    fails.push(`print: layout restore timed out (${error.message})`);
  }
  const state = await page.evaluate(() => {
    const grid = document.querySelector(".pane-grid");
    const source = document.getElementById("pane-source");
    const preview = document.getElementById("pane-preview");
    return {
      layout: grid ? grid.getAttribute("data-layout") : null,
      tablist: Boolean(document.querySelector(".pane-tabs")),
      sourceHidden: source
        ? source.hasAttribute("hidden") || source.hidden
        : null,
      previewHidden: preview
        ? preview.hasAttribute("hidden") || preview.hidden
        : null,
      dialogs: document.querySelectorAll(
        '[role="dialog"], [data-slot="sheet-content"]'
      ).length,
    };
  });
  check(
    fails,
    state.layout === (exp.tabbed ? "tabbed" : "split"),
    `print: layout not restored after print (data-layout="${state.layout}")`
  );
  check(
    fails,
    state.tablist === exp.tabbed,
    `print: tab switcher presence after print = ${state.tablist}, expected ${exp.tabbed}`
  );
  check(
    fails,
    state.dialogs === 0,
    `print: overlay left open after print (${state.dialogs})`
  );
  if (exp.tabbed) {
    check(
      fails,
      state.sourceHidden === true && state.previewHidden === false,
      `print: active Preview pane not restored after print (sourceHidden=${state.sourceHidden}, previewHidden=${state.previewHidden})`
    );
  }
  artifacts.printTextLengths[spec.id] = text.length;
  artifacts.printBytes[spec.id] = pdf.length;
}

async function waitPreviewHeading(page, heading) {
  await waitForEval(
    page,
    `preview heading "${heading}"`,
    expected => {
      const el = document.querySelector(".preview-pane .paper h1");
      return Boolean(el && (el.textContent || "").includes(expected));
    },
    heading,
    { timeout: 10000 }
  );
}

function isNearZeroDuration(value) {
  const first = String(value || "")
    .split(",")[0]
    .trim();
  const n = parseFloat(first);
  if (!Number.isFinite(n)) return false;
  if (first.endsWith("ms")) return n <= 0.011;
  if (first.endsWith("s")) return n <= 0.0001;
  return n === 0;
}

function auditStaticCss(fails, artifacts) {
  const assetsDir = path.join(ROOT, "dist", "assets");
  const cssFiles = existsSync(assetsDir)
    ? readdirSync(assetsDir).filter(f => f.endsWith(".css"))
    : [];
  check(
    fails,
    cssFiles.length > 0,
    "static CSS: no built .css files in dist/assets"
  );
  const css = cssFiles
    .map(file => readFileSync(path.join(assetsDir, file), "utf8"))
    .join("\n");
  artifacts.cssFileCount = cssFiles.length;
  artifacts.cssBytes = css.length;
  check(fails, css.includes("100dvh"), "static CSS: missing 100dvh");
  let idx = 0;
  let vhCount = 0;
  let badVh = 0;
  while ((idx = css.indexOf("100vh", idx)) !== -1) {
    vhCount += 1;
    const windowText = css.slice(idx, idx + 100);
    if (!/100(d|s)vh/.test(windowText)) {
      badVh += 1;
      if (badVh <= 3) {
        fails.push(
          `static CSS: 100vh without dvh/svh fallback near "${css.slice(
            Math.max(0, idx - 40),
            idx + 50
          )}"`
        );
      }
    }
    idx += 5;
  }
  artifacts.vhOccurrences = vhCount;
  check(
    fails,
    badVh === 0,
    `static CSS: ${badVh} bare 100vh occurrence(s) without dvh/svh fallback`
  );
  check(
    fails,
    /prefers-reduced-motion\s*:\s*reduce/.test(css),
    "static CSS: missing prefers-reduced-motion block"
  );
  check(
    fails,
    css.includes("env(safe-area-inset"),
    "static CSS: missing env(safe-area-inset-*)"
  );
  check(fails, /@media\s+print/.test(css), "static CSS: missing @media print");
  check(
    fails,
    /hover\s*:\s*hover/.test(css),
    "static CSS: missing @media (hover: hover) guards"
  );
  check(fails, css.includes("@container"), "static CSS: missing @container queries");
  check(
    fails,
    /max-height\s*:\s*480px/.test(css) &&
      /orientation\s*:\s*landscape/.test(css),
    "static CSS: missing short-landscape media query"
  );
  const indexHtml = readFileSync(path.join(ROOT, "dist", "index.html"), "utf8");
  const metaMatch = indexHtml.match(/<meta[^>]+name="viewport"[^>]*>/);
  check(fails, Boolean(metaMatch), "static HTML: viewport meta tag not found");
  const meta = metaMatch ? metaMatch[0] : "";
  check(
    fails,
    /width=device-width/.test(meta) && /initial-scale=1/.test(meta),
    `static HTML: viewport meta missing width=device-width/initial-scale=1 (${meta})`
  );
  check(
    fails,
    /viewport-fit=cover/.test(meta),
    `static HTML: viewport meta missing viewport-fit=cover (${meta})`
  );
  check(
    fails,
    !/user-scalable\s*=\s*(no|0)/.test(indexHtml) &&
      !/maximum-scale\s*=\s*1(\.0+)?\b/.test(indexHtml),
    "static HTML: viewport meta disables pinch zoom"
  );
  artifacts.viewportMeta = meta;
}

async function auditRealtimeSync(browser, baseUrl, artifacts) {
  const fails = [];
  const errors = [];
  const context = await browser.createBrowserContext();
  try {
    const attach = (page, label) => {
      page.on("pageerror", error =>
        errors.push(`${label} pageerror: ${error.message}`)
      );
      page.on("console", message => {
        if (message.type() === "error") {
          errors.push(`${label} console.error: ${message.text()}`);
        }
      });
    };
    const pageA = await context.newPage();
    attach(pageA, "tab A");
    await pageA.setViewport({
      width: 375,
      height: 667,
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    await pageA.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await pageA.waitForSelector("textarea.editor", { timeout: 12000 });
    await createFirstDocument(pageA);
    await setEditorValue(pageA, "# Realtime A\n\nInitial body");
    await waitForSaved(pageA);
    await waitPreviewHeading(pageA, "Realtime A");

    const pageB = await context.newPage();
    attach(pageB, "tab B");
    await pageB.setViewport({
      width: 375,
      height: 667,
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    await pageB.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await pageB.waitForSelector("textarea.editor", { timeout: 12000 });
    await waitForEval(
      pageB,
      "tab B loads the shared document",
      () => {
        const ta = document.querySelector("textarea.editor");
        return Boolean(ta && ta.value.includes("# Realtime A"));
      }
    );
    await setEditorValue(pageB, "# Realtime B\n\nUpdated from tab two");
    await waitForSaved(pageB);
    await waitPreviewHeading(pageB, "Realtime B");
    await waitForEval(
      pageA,
      "tab A receives live content + preview update (no reload)",
      () => {
        const h1 = document.querySelector(".paper h1");
        const ta = document.querySelector("textarea.editor");
        const paper = document.querySelector(".paper");
        return Boolean(
          h1 &&
            h1.textContent.includes("Realtime B") &&
            ta &&
            ta.value.includes("Updated from tab two") &&
            paper &&
            Array.from(paper.querySelectorAll("p")).some(p =>
              (p.textContent || "").includes("Updated from tab two")
            )
        );
      },
      undefined,
      { timeout: 6000 }
    );
    for (const [label, page] of [
      ["tab A", pageA],
      ["tab B", pageB],
    ]) {
      const layout = await page.evaluate(pageLayoutProbe);
      check(
        fails,
        layout.htmlScrollWidth <= layout.htmlClientWidth + 1 &&
          layout.bodyScrollWidth <= layout.bodyClientWidth + 1,
        `realtime ${label}: horizontal overflow after sync (html ${layout.htmlScrollWidth}/${layout.htmlClientWidth}, body ${layout.bodyScrollWidth}/${layout.bodyClientWidth})`
      );
    }
    artifacts.realtime = { ok: fails.length === 0, errors };
  } catch (error) {
    fails.push(`realtime sync: ${error.message}`);
    artifacts.realtime = { ok: false, error: error.message, errors };
  } finally {
    await context.close().catch(() => {});
  }
  if (errors.length > 0) {
    fails.push(`realtime page errors: ${errors.slice(0, 4).join(" | ")}`);
  }
  return fails;
}

async function auditReducedMotion(browser, baseUrl, artifacts) {
  const fails = [];
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    await page.setViewport({
      width: 375,
      height: 667,
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    await page.emulateMediaFeatures([
      { name: "prefers-reduced-motion", value: "reduce" },
    ]);
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("textarea.editor", { timeout: 12000 });
    const matches = await page.evaluate(() =>
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
    check(
      fails,
      matches === true,
      "reduced motion: matchMedia(prefers-reduced-motion: reduce) is false"
    );
    await createFirstDocument(page);
    await setEditorValue(page, "# Motion check\n\nBody for reduced motion.");
    await waitForSaved(page);
    await waitPreviewHeading(page, "Motion check");
    await page.evaluate(() => window.scrollTo(0, 0));
    await openHeaderAction(page, true, "History");
    await page.waitForSelector('[data-slot="sheet-content"]', {
      timeout: 5000,
    });
    const sheet = await page.evaluate(
      pageReducedMotionProbe,
      '[data-slot="sheet-content"]'
    );
    check(fails, sheet.found, "reduced motion: history sheet not found");
    if (sheet.found) {
      check(
        fails,
        sheet.animationName === "none",
        `reduced motion: sheet animation-name is "${sheet.animationName}", expected "none"`
      );
    }
    const overlay = await page.evaluate(
      pageReducedMotionProbe,
      '[data-slot="sheet-overlay"]'
    );
    if (overlay.found) {
      check(
        fails,
        isNearZeroDuration(overlay.animationDuration),
        `reduced motion: overlay animation-duration ${overlay.animationDuration}, expected ≤ 0.01ms`
      );
    }
    const btn = await page.evaluate(
      pageReducedMotionProbe,
      '[data-slot="sheet-content"] button'
    );
    if (btn.found) {
      check(
        fails,
        isNearZeroDuration(btn.transitionDuration),
        `reduced motion: button transition-duration ${btn.transitionDuration}, expected ≤ 0.01ms`
      );
    }
    await page.keyboard.press("Escape");
    await waitForEval(
      page,
      "reduced motion sheet closes",
      () => !document.querySelector('[data-slot="sheet-content"]'),
      undefined,
      { timeout: 3000 }
    );
    const shimmer = await page.evaluate(() => {
      const el = document.createElement("div");
      el.className = "skeleton";
      el.style.width = "40px";
      el.style.height = "10px";
      document.body.appendChild(el);
      const name = getComputedStyle(el).animationName;
      el.remove();
      return name;
    });
    check(
      fails,
      shimmer === "none",
      `reduced motion: .skeleton animation-name is "${shimmer}", expected "none"`
    );
    artifacts.reducedMotion = {
      ok: fails.length === 0,
      sheetAnimationName: sheet.animationName,
      sheetAnimationDuration: sheet.animationDuration,
      overlayAnimationDuration: overlay.found ? overlay.animationDuration : null,
      buttonTransitionDuration: btn.found ? btn.transitionDuration : null,
      skeletonAnimationName: shimmer,
    };
  } catch (error) {
    fails.push(`reduced motion: ${error.message}`);
    artifacts.reducedMotion = { ok: false, error: error.message };
  } finally {
    await context.close().catch(() => {});
  }
  return fails;
}

async function auditViewport(browser, baseUrl, spec, artifacts) {
  const exp = expectationsFor(spec);
  const fails = [];
  const metrics = {
    id: spec.id,
    width: spec.width,
    height: spec.height,
    touch: Boolean(spec.touch),
  };
  const pageErrors = [];
  const context = await browser.createBrowserContext();
  let page;
  try {
    page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on("pageerror", error =>
      pageErrors.push(`pageerror: ${error.message}`)
    );
    page.on("console", message => {
      if (message.type() === "error") {
        pageErrors.push(`console.error: ${message.text()}`);
      }
    });
    await page.setViewport({
      width: spec.width,
      height: spec.height,
      deviceScaleFactor: spec.touch ? 2 : 1,
      isMobile: Boolean(spec.touch),
      hasTouch: Boolean(spec.touch),
    });
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("textarea.editor", { timeout: 12000 });

    await runSection(
      fails,
      "initial workspace",
      () => auditInitialWorkspace(page, fails, spec, exp),
      page
    );
    await runSection(
      fails,
      "seed document",
      async () => {
        await page.evaluate(() => window.scrollTo(0, 0));
        await createFirstDocument(page);
        await setEditorValue(page, SEED_MARKDOWN);
        await waitForSaved(page);
        await waitPreviewReady(page);
        await waitAnimations(page);
      },
      page
    );
    await runSection(
      fails,
      "workspace",
      () => auditWorkspace(page, fails, spec, exp),
      page
    );
    await runSection(
      fails,
      "history sheet",
      () => auditHistory(page, fails, spec, exp),
      page
    );
    await runSection(
      fails,
      "templates dialog",
      () => auditTemplates(page, fails, spec, exp),
      page
    );
    await runSection(
      fails,
      "export dialog",
      () => auditExport(page, fails, spec, exp),
      page
    );
    if (spec.print && !NO_PRINT) {
      await runSection(
        fails,
        "print PDF",
        () => auditPrint(page, fails, spec, exp, artifacts),
        page
      );
    }
    if (pageErrors.length > 0) {
      fails.push(`page errors: ${pageErrors.slice(0, 5).join(" | ")}`);
    }
    const topbar = await page.evaluate(pageProbeTopbar).catch(() => null);
    const interactives = await page
      .evaluate(pageAuditInteractives, "body")
      .catch(() => null);
    const texts = await page.evaluate(pageAuditText, "body").catch(() => null);
    metrics.mode = topbar ? topbar.mode : "unknown";
    metrics.headerHeight = topbar
      ? Math.round(topbar.rect.height * 10) / 10
      : null;
    metrics.layout = exp.tabbed ? "tabbed" : "split";
    metrics.minTargetW = interactives ? interactives.minW : null;
    metrics.minTargetH = interactives ? interactives.minH : null;
    metrics.minText = texts ? texts.minFontSize : null;
    metrics.sheet = exp.sheetFullScreen ? "full" : "drawer-440";
    metrics.dialog = exp.dialogFullScreen ? "full" : "centered";
    metrics.print = Boolean(spec.print && !NO_PRINT);
    metrics.spec = exp;
  } catch (error) {
    fails.push(`viewport fatal: ${error.message}`);
  } finally {
    await context.close().catch(() => {});
  }
  return {
    id: spec.id,
    viewport: `${spec.width}x${spec.height}`,
    fails,
    metrics,
    pageErrors,
  };
}

async function main() {
  if (!existsSync(ARTIFACT_DIR)) mkdirSync(ARTIFACT_DIR, { recursive: true });
  const specs = VIEWPORTS.filter(
    v =>
      !FILTER ||
      v.id.includes(FILTER) ||
      `${v.width}x${v.height}`.includes(FILTER)
  );
  if (specs.length === 0) {
    console.error(`No viewports match --filter=${FILTER}`);
    process.exit(2);
  }
  console.log("DocForge responsive audit — Chromium via puppeteer-core");
  console.log(
    `Mode: ${
      NO_PRINT ? "print checks skipped (--no-print)" : "full (print PDFs for marked viewports)"
    }`
  );
  const server = await startPreviewServer();
  console.log(`Preview ready at ${server.url}`);
  const browser = await launchBrowser();
  const results = [];
  const extraFails = [];
  const artifacts = {
    generatedAt: new Date().toISOString(),
    printPdfs: [],
    printTextLengths: {},
    printBytes: {},
  };
  try {
    for (let i = 0; i < specs.length; i += 1) {
      const spec = specs[i];
      process.stdout.write(
        `[${String(i + 1).padStart(2)}/${specs.length}] ${spec.id} (${spec.width}×${spec.height}${
          spec.touch ? ", touch" : ""
        }) ... `
      );
      const result = await auditViewport(browser, server.url, spec, artifacts);
      results.push(result);
      if (result.fails.length === 0) {
        console.log("PASS");
      } else {
        console.log(`FAIL (${result.fails.length})`);
        for (const fail of result.fails) console.log(`        ✘ ${fail}`);
      }
      const m = result.metrics;
      console.log(
        `        header ${m.mode} ${m.headerHeight}px · layout ${m.layout} · minTarget ${m.minTargetW}×${m.minTargetH} · minText ${m.minText}px · sheet ${m.sheet} · dialog ${m.dialog}`
      );
    }
    if (!FILTER) {
      console.log(
        "\nExtra checks: static CSS/HTML, mobile realtime two-tab sync, reduced motion"
      );
      await runSection(extraFails, "static CSS/HTML", async () =>
        auditStaticCss(extraFails, artifacts)
      );
      const realtimeFails = await auditRealtimeSync(
        browser,
        server.url,
        artifacts
      );
      extraFails.push(...realtimeFails);
      const reducedFails = await auditReducedMotion(
        browser,
        server.url,
        artifacts
      );
      extraFails.push(...reducedFails);
      for (const fail of extraFails) console.log(`   ✘ ${fail}`);
      if (extraFails.length === 0) {
        console.log(
          `   ✔ static CSS (${artifacts.cssFileCount} file(s), 100vh occurrences=${
            artifacts.vhOccurrences
          }) + viewport meta: ${artifacts.viewportMeta}`
        );
        console.log(
          `   ✔ realtime two-tab sync at 375×667 (live content + preview, zero errors)`
        );
        console.log(
          `   ✔ reduced motion: sheet animation-name=${
            artifacts.reducedMotion && artifacts.reducedMotion.sheetAnimationName
          }, overlay duration=${
            artifacts.reducedMotion &&
            artifacts.reducedMotion.overlayAnimationDuration
          }, skeleton animation=${
            artifacts.reducedMotion &&
            artifacts.reducedMotion.skeletonAnimationName
          }`
        );
      }
    } else {
      console.log("\n(--filter set: extra checks skipped)");
    }
  } finally {
    await browser.close().catch(() => {});
    await server.stop().catch(() => {});
  }
  const viewportFails = results.reduce((n, r) => n + r.fails.length, 0);
  const totalFails = viewportFails + extraFails.length;
  const passed = results.filter(r => r.fails.length === 0).length;
  console.log(`\n${"─".repeat(72)}`);
  console.log(`Viewports passed: ${passed}/${results.length}`);
  if (!FILTER) {
    console.log(`Extra checks: ${extraFails.length === 0 ? "PASS" : "FAIL"}`);
  }
  if (artifacts.printPdfs.length > 0) {
    console.log(
      `Print PDFs: ${artifacts.printPdfs
        .map(p => {
          const id = path
            .basename(p)
            .replace("responsive-audit-print-", "")
            .replace(".pdf", "");
          return `${id} (${artifacts.printBytes[id]} bytes, ${artifacts.printTextLengths[id]} text chars)`;
        })
        .join("; ")}`
    );
  }
  console.log(`Total failures: ${totalFails}`);
  console.log(`${"─".repeat(72)}`);
  writeFileSync(
    RESULT_FILE,
    JSON.stringify(
      {
        generatedAt: artifacts.generatedAt,
        filter: FILTER || null,
        results,
        extraFails,
        artifacts,
        totalFailures: totalFails,
      },
      null,
      2
    )
  );
  console.log(`JSON report: ${RESULT_FILE}`);
  process.exit(totalFails === 0 ? 0 : 1);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
