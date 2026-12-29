/**
 * DocForge WCAG contrast audit in a real browser.
 *
 * Loads the production build in headless Chromium, walks the visible text in
 * every major UI state (light and dark themes), computes the effective
 * foreground/background colors by compositing computed styles up the DOM
 * tree, and checks WCAG 2.1 AA contrast thresholds:
 *   - normal text: 4.5:1
 *   - large text (>= 24px, or >= 18.66px bold): 3:1
 *
 * States that only appear on failure/edge conditions (save error, section
 * error boundary, reason chips that require destructive history actions) are
 * rendered as real DOM using the app's own CSS classes and audited with the
 * same calculator.
 *
 * Usage:
 *   npm run test:contrast           # builds, then audits
 *   node scripts/contrast-audit.mjs # audits the existing dist/
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { launchBrowser, sleep, startPreviewServer } from "./lib/harness.mjs";

const FIXTURE = [
  "# Contrast fixture",
  "",
  "Paragraph with **strong text**, *emphasis*, `inline code`, and a [link](https://example.com).",
  "",
  "> Quoted passage for contrast.",
  "",
  "## Section heading",
  "",
  "### Sub heading",
  "",
  "- Bullet one",
  "- Bullet two with $E = mc^2$ inline math.",
  "",
  "1. Ordered item",
  "- [x] Task done",
  "- [ ] Task open",
  "",
  "| Metric | Q2 | Q3 |",
  "| --- | --- | --- |",
  "| Revenue | 10 | 12 |",
  "",
  "```js",
  "const answer = 42;",
  "console.log(answer);",
  "```",
  "",
  "Malformed $\\frac{1}{$ here.",
  "",
  "$$",
  "\\frac{1}{2}",
  "$$",
].join("\n");

const PROBES_HTML = `
<div class="paper preview-error">
  <h2>Preview unavailable</h2>
  <p>Probe preview error copy.</p>
</div>
<div class="inline-error"><span>Probe inline error copy.</span><button type="button">Retry</button></div>
<p class="form-error">Probe form error copy.</p>
<p class="form-success">Probe form success copy.</p>
<div class="error-fallback">
  <svg aria-hidden="true"></svg>
  <div class="error-fallback-body">
    <h2>Section failed</h2>
    <p>Probe fallback body copy.</p>
    <pre class="error-fallback-stack">Error: probe stack line</pre>
  </div>
</div>
<div class="error-fallback error-fallback--page">
  <svg aria-hidden="true"></svg>
  <div class="error-fallback-body">
    <h2>Page failed</h2>
    <p>Probe page fallback copy.</p>
  </div>
</div>
<div class="data-error">
  <h2>Probe data error</h2>
  <p>Probe data error copy.</p>
</div>
<div class="saved saved--pending"><span class="saved-dot"></span>Saving…</div>
<div class="saved saved--saved"><span class="saved-dot"></span>Saved locally</div>
<div class="saved saved--error"><span class="saved-dot"></span>Could not save<span class="saved-retry">Retry</span></div>
<div class="chips">
  <span class="chip">Chip</span>
  <span class="chip chip--active">Active</span>
  <span class="reason-chip reason-chip--manual">Manual save</span>
  <span class="reason-chip reason-chip--restore">Restored</span>
  <span class="reason-chip reason-chip--template">Template</span>
  <span class="reason-chip reason-chip--clear">Cleared</span>
</div>
<span class="editing-chip">Editing</span>
<span class="render-chip">Updating…</span>
<div class="paper">
  <p>Probe paper <em>emphasis</em> <code>inline code</code> <span class="math">math</span></p>
  <blockquote>Probe quote</blockquote>
  <table><thead><tr><th>Head</th></tr></thead><tbody><tr><td>Cell</td></tr></tbody></table>
  <div class="empty-state"><h2>Empty</h2><p>Empty copy</p></div>
</div>
`;

// ---------------------------------------------------------------------------
// In-page auditor (must be fully self-contained: it is serialized into the page)
// ---------------------------------------------------------------------------

function auditInPage(rootSelector) {
  const parseColor = value => {
    if (!value) return null;
    const text = value.trim().toLowerCase();
    if (text === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
    let match = text.match(/^rgba?\(([^)]+)\)$/);
    if (match) {
      const parts = match[1]
        .split(/[\s,/]+/)
        .filter(Boolean)
        .map(Number);
      if (parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) {
        return {
          r: parts[0],
          g: parts[1],
          b: parts[2],
          a: parts.length > 3 && Number.isFinite(parts[3]) ? parts[3] : 1,
        };
      }
    }
    match = text.match(/^color\(srgb\s+([^)]+)\)$/);
    if (match) {
      const [rgbPart, alphaPart] = match[1].split("/");
      const parts = rgbPart.trim().split(/\s+/).map(Number);
      if (parts.length === 3 && parts.every(Number.isFinite)) {
        return {
          r: parts[0] * 255,
          g: parts[1] * 255,
          b: parts[2] * 255,
          a: alphaPart !== undefined ? Number(alphaPart) : 1,
        };
      }
    }
    return null;
  };

  const over = (top, bottom) => ({
    r: top.r * top.a + bottom.r * (1 - top.a),
    g: top.g * top.a + bottom.g * (1 - top.a),
    b: top.b * top.a + bottom.b * (1 - top.a),
    a: 1,
  });

  const channel = value => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const luminance = color =>
    0.2126 * channel(color.r) +
    0.7152 * channel(color.g) +
    0.0722 * channel(color.b);
  const contrast = (foreground, background) => {
    const a = luminance(foreground);
    const b = luminance(background);
    const lighter = Math.max(a, b);
    const darker = Math.min(a, b);
    return (lighter + 0.05) / (darker + 0.05);
  };
  const hex = color =>
    `#${[color.r, color.g, color.b]
      .map(value =>
        Math.round(Math.max(0, Math.min(255, value)))
          .toString(16)
          .padStart(2, "0")
      )
      .join("")}`;

  const backgroundFor = element => {
    const chain = [];
    for (let node = element; node; node = node.parentElement) {
      chain.push(node);
    }
    // The canvas is white; every opaque ancestor background composites on top.
    let background = { r: 255, g: 255, b: 255, a: 1 };
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const bg = parseColor(getComputedStyle(chain[index]).backgroundColor);
      if (bg && bg.a > 0) background = over(bg, background);
    }
    return background;
  };

  const opacityFor = element => {
    let opacity = 1;
    for (let node = element; node; node = node.parentElement) {
      const value = Number(getComputedStyle(node).opacity);
      if (Number.isFinite(value)) opacity *= value;
    }
    return opacity;
  };

  const isVisible = element => {
    const rect = element.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const style = getComputedStyle(element);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse"
    ) {
      return false;
    }
    return true;
  };

  const pathOf = element => {
    const parts = [];
    let node = element;
    for (
      let depth = 0;
      depth < 3 && node && node !== document.body;
      depth += 1
    ) {
      let part = node.tagName.toLowerCase();
      if (node.id) part += `#${node.id}`;
      if (typeof node.className === "string") {
        const classes = node.className
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 3);
        if (classes.length) part += `.${classes.join(".")}`;
      }
      parts.unshift(part);
      node = node.parentElement;
    }
    return parts.join(" > ");
  };

  const root = document.querySelector(rootSelector);
  if (!root) {
    return {
      checked: 0,
      failures: [],
      unparsed: [],
      lowest: [],
      disabledSkipped: 0,
    };
  }

  const failures = [];
  const unparsed = [];
  const records = [];
  let disabledSkipped = 0;
  const seen = new Set();

  const evaluate = ({ element, foregroundCss, opacity, text, control }) => {
    const foreground = parseColor(foregroundCss);
    if (!foreground) {
      unparsed.push({ path: pathOf(element), color: foregroundCss, text });
      return;
    }
    const background = backgroundFor(element);
    const effectiveOpacity = opacity * opacityFor(element);
    // Exiting toasts (and other fade-out layers) stay mounted at opacity 0
    // briefly; they are not visible and have no contrast requirement.
    if (foreground.a * effectiveOpacity < 0.02) return;
    const effectiveForeground = over(
      { ...foreground, a: foreground.a * effectiveOpacity },
      background
    );
    const style = getComputedStyle(element);
    const fontSize = parseFloat(style.fontSize) || 16;
    const fontWeight =
      style.fontWeight === "bold" ? 700 : Number(style.fontWeight) || 400;
    const large = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
    const required = large ? 3 : 4.5;
    const ratio = contrast(effectiveForeground, background);
    const record = {
      path: pathOf(element),
      text: (text || "").replace(/\s+/g, " ").trim().slice(0, 44),
      foreground: hex(effectiveForeground),
      background: hex(background),
      declaredForeground: foregroundCss,
      effectiveOpacity: Number(effectiveOpacity.toFixed(3)),
      ratio: Number(ratio.toFixed(2)),
      required,
      fontSize,
      fontWeight,
      control: Boolean(control),
    };
    records.push(record);
    if (ratio + 0.005 < required) failures.push(record);
  };

  const visitElement = element => {
    if (seen.has(element)) return;
    seen.add(element);
    if (!isVisible(element)) return;
    if (element.closest(".sr-only")) return;
    if (element.closest("[disabled], [aria-disabled='true']")) {
      disabledSkipped += 1;
      return;
    }
    const style = getComputedStyle(element);
    evaluate({
      element,
      foregroundCss: style.color,
      opacity: 1,
      text: element.textContent ?? "",
      control: false,
    });
  };

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node.nodeValue && node.nodeValue.trim()) {
      const parent = node.parentElement;
      if (
        parent &&
        !["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "OPTION"].includes(
          parent.tagName
        )
      ) {
        visitElement(parent);
      }
    }
    node = walker.nextNode();
  }

  // Form controls: visible values and placeholders.
  const skippedInputTypes = new Set([
    "hidden",
    "file",
    "checkbox",
    "radio",
    "range",
    "color",
    "button",
    "submit",
    "reset",
  ]);
  const controls = root.querySelectorAll("input, textarea");
  for (const control of controls) {
    const type = (control.getAttribute("type") || "text").toLowerCase();
    if (skippedInputTypes.has(type)) continue;
    if (!isVisible(control)) continue;
    if (control.closest(".sr-only")) continue;
    if (control.disabled || control.getAttribute("aria-disabled") === "true") {
      disabledSkipped += 1;
      continue;
    }
    const style = getComputedStyle(control);
    if ((control.value ?? "").length > 0) {
      evaluate({
        element: control,
        foregroundCss: style.color,
        opacity: 1,
        text: control.value,
        control: true,
      });
    } else if (control.getAttribute("placeholder")) {
      const placeholder = getComputedStyle(control, "::placeholder");
      const placeholderOpacity = Number(placeholder.opacity);
      evaluate({
        element: control,
        foregroundCss: placeholder.color,
        opacity: Number.isFinite(placeholderOpacity) ? placeholderOpacity : 1,
        text: `[placeholder] ${control.getAttribute("placeholder")}`,
        control: true,
      });
    }
  }

  records.sort((a, b) => a.ratio - b.ratio);
  return {
    checked: records.length,
    failures,
    unparsed,
    lowest: records.slice(0, 5),
    disabledSkipped,
  };
}

// ---------------------------------------------------------------------------
// Node-side helpers
// ---------------------------------------------------------------------------

async function waitFor(
  description,
  check,
  { timeout = 10_000, interval = 40 } = {}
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

async function settle(page) {
  const startedAt = Date.now();
  for (;;) {
    const running = await page
      .evaluate(
        () =>
          document
            .getAnimations()
            .filter(animation => animation.playState === "running").length
      )
      .catch(() => 0);
    if (running === 0 || Date.now() - startedAt > 1_500) break;
    await sleep(40);
  }
  await sleep(60);
}

async function findHandle(page, selector, matcher, scope = null) {
  const handle = scope
    ? await scope.evaluateHandle(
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
      )
    : await page.evaluateHandle(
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

async function clickHandle(handle) {
  const element = handle.asElement();
  await element.evaluate(el =>
    el.scrollIntoView({ block: "center", inline: "center" })
  );
  const startedAt = Date.now();
  for (;;) {
    const settled = await element
      .evaluate(el =>
        el
          .getAnimations({ subtree: true })
          .every(animation => animation.playState !== "running")
      )
      .catch(() => true);
    if (settled || Date.now() - startedAt > 1_500) break;
    await sleep(40);
  }
  await sleep(40);
  await element.click();
  await sleep(80);
}

async function clickByText(
  page,
  selector,
  matcher,
  { scope = null, timeout = 10_000 } = {}
) {
  const handle = await waitFor(
    `${selector} matching "${matcher}"`,
    () => findHandle(page, selector, matcher, scope),
    { timeout }
  );
  try {
    await clickHandle(handle);
  } finally {
    await handle.dispose();
  }
}

async function setFieldValue(page, selector, value) {
  await page.waitForSelector(selector);
  await page.$eval(
    selector,
    (element, next) => {
      const prototype =
        element instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
      setter.call(element, next);
      element.dispatchEvent(new Event("input", { bubbles: true }));
    },
    value
  );
  await sleep(80);
}

async function waitForSaved(page) {
  await waitFor(
    "save indicator to show 'Saved locally'",
    () =>
      page.evaluate(() => {
        const element = document.querySelector(".saved");
        return Boolean(
          element && (element.textContent ?? "").includes("Saved locally")
        );
      }),
    { timeout: 12_000 }
  );
}

// ---------------------------------------------------------------------------
// Audit runner
// ---------------------------------------------------------------------------

const summary = [];
let totalFailures = 0;

async function audit(page, theme, state, rootSelector = "body") {
  await settle(page);
  const result = await page.evaluate(auditInPage, rootSelector);
  const failures = result.failures;
  totalFailures += failures.length;
  const lowest = result.lowest[0] ?? null;
  summary.push({
    theme,
    state,
    checked: result.checked,
    failures: failures.length,
    lowest: lowest
      ? `${lowest.ratio.toFixed(2)}:1 (${lowest.text || lowest.path})`
      : "—",
    disabledSkipped: result.disabledSkipped,
  });
  const status = failures.length === 0 ? "PASS" : "FAIL";
  console.log(
    `  [${status}] ${state} — ${result.checked} text checks, ${failures.length} below threshold` +
      (lowest
        ? `, lowest ${lowest.ratio.toFixed(2)}:1 "${lowest.text || lowest.path}"`
        : "")
  );
  for (const failure of failures) {
    console.log(
      `         ${failure.ratio.toFixed(2)}:1 < ${failure.required}:1  ${failure.foreground} on ${failure.background}` +
        `  (${failure.fontSize}px/${failure.fontWeight}, opacity ${failure.effectiveOpacity})` +
        `  "${failure.text}"  @ ${failure.path}`
    );
  }
  if (result.unparsed.length > 0) {
    for (const item of result.unparsed) {
      console.log(
        `         [unparsed color] "${item.color}" for "${item.text}" @ ${item.path}`
      );
    }
    totalFailures += result.unparsed.length;
  }
  return result;
}

async function setTheme(page, theme) {
  const isDark = await page.evaluate(() =>
    document.documentElement.classList.contains("dark")
  );
  if (theme === "dark" && !isDark) {
    await page.click('button[aria-label="Switch to dark theme"]');
    await waitFor("dark theme applied", () =>
      page.evaluate(() => document.documentElement.classList.contains("dark"))
    );
    await waitFor(
      "dark theme stored in IndexedDB",
      () =>
        page.evaluate(
          () =>
            new Promise(resolve => {
              const open = indexedDB.open("docforge-db");
              open.onerror = () => resolve(false);
              open.onsuccess = () => {
                const db = open.result;
                if (!db.objectStoreNames.contains("preferences")) {
                  db.close();
                  resolve(false);
                  return;
                }
                const get = db
                  .transaction("preferences", "readonly")
                  .objectStore("preferences")
                  .get("theme");
                get.onsuccess = () => {
                  const record = get.result;
                  db.close();
                  resolve(Boolean(record && record.value === "dark"));
                };
                get.onerror = () => {
                  db.close();
                  resolve(false);
                };
              };
            })
        ),
      { timeout: 5_000 }
    );
  }
  if (theme === "light" && isDark) {
    await page.click('button[aria-label="Switch to light theme"]');
    await waitFor("light theme applied", () =>
      page.evaluate(() => !document.documentElement.classList.contains("dark"))
    );
  }
}

async function runTheme(browser, baseUrl, theme, brokenDocxPath) {
  console.log(`\n=== Theme: ${theme} ===`);
  const context = await browser.createBrowserContext();
  await context.overridePermissions(baseUrl, [
    "clipboard-read",
    "clipboard-write",
    "clipboard-sanitized-write",
  ]);
  const page = await context.newPage();
  page.setDefaultTimeout(12_000);
  const errors = [];
  page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
  page.on("console", message => {
    if (message.type() === "error")
      errors.push(`console.error: ${message.text()}`);
  });

  try {
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#first-run-heading");
    await setTheme(page, theme);

    // 1) First-run empty state.
    await audit(page, theme, "first-run");

    // 2) Blank document workspace: editor placeholder + empty preview state.
    await clickByText(page, "button", "Create your first document");
    await page.waitForSelector("textarea.editor");
    await page.waitForSelector(".paper.empty-paper .empty-state");
    await waitForSaved(page);
    await audit(page, theme, "blank-workspace");

    // 3) Rich content preview + editor.
    await setFieldValue(page, "textarea.editor", FIXTURE);
    await waitFor("rich preview rendered", () =>
      page.evaluate(() => {
        const paper = document.querySelector(".paper");
        if (!paper) return false;
        return Boolean(
          paper
            .querySelector("h1")
            ?.textContent?.includes("Contrast fixture") &&
          paper.querySelector("table") &&
          paper.querySelector("blockquote") &&
          paper.querySelector("pre") &&
          paper.querySelector("p a") &&
          paper.querySelector("p code") &&
          paper.querySelector(".math-inline .katex") &&
          paper.querySelector(".math-error") &&
          paper.querySelector(".katex")
        );
      })
    );
    await waitForSaved(page);
    await audit(page, theme, "workspace-rich");

    // 4) Each code theme.
    for (const codeTheme of ["paper", "ink", "dusk"]) {
      const trigger = await waitFor("code theme dropdown trigger", () =>
        findHandle(
          page,
          ".preview-pane .pane-tools button[aria-haspopup='menu']",
          ""
        )
      );
      await clickHandle(trigger);
      await trigger.dispose();
      await clickByText(
        page,
        '[role="menuitem"]',
        {
          paper: "Paper",
          ink: "Ink",
          dusk: "Dusk",
        }[codeTheme]
      );
      await waitFor(`code theme ${codeTheme}`, () =>
        page.evaluate(
          name =>
            Boolean(document.querySelector(`.paper pre.code-theme-${name}`)),
          codeTheme
        )
      );
      await audit(page, theme, `workspace-code-${codeTheme}`);
    }

    // 5) Formula compatibility panel.
    await clickByText(
      page,
      ".preview-pane .pane-tools button",
      "Compatibility"
    );
    await page.waitForSelector(".compatibility-panel");
    await waitFor("compatibility formula list", () =>
      page.evaluate(() =>
        Boolean(
          document.querySelector(".compatibility-panel .formula-source pre")
        )
      )
    );
    await audit(page, theme, "compatibility-panel", ".compatibility-panel");
    await clickByText(page, ".preview-pane .pane-tools button", "Document");
    await waitFor("document preview restored", () =>
      page.evaluate(
        () =>
          Boolean(document.querySelector(".paper article, article.paper h1")) ||
          Boolean(document.querySelector("article.paper h1"))
      )
    );

    // 6) Manual snapshot toast + history drawer.
    await page.focus("textarea.editor");
    await page.keyboard.down("Control");
    await page.keyboard.press("Enter");
    await page.keyboard.up("Control");
    await waitFor("version saved toast", () =>
      page.evaluate(() =>
        Array.from(document.querySelectorAll("[data-sonner-toast]")).some(
          element => (element.textContent ?? "").includes("Version saved")
        )
      )
    );
    await audit(page, theme, "toast", "[data-sonner-toaster]");

    // Wait for the toast to leave so it cannot cover the history button.
    await waitFor(
      "toast dismissed",
      () =>
        page.evaluate(
          () => document.querySelectorAll("[data-sonner-toast]").length === 0
        ),
      { timeout: 8_000 }
    );

    await clickByText(page, "header button", "History");
    await page.waitForSelector('[data-slot="sheet-content"]');
    await waitFor("history rows", () =>
      page.evaluate(() => document.querySelectorAll(".history-row").length > 0)
    );
    await audit(page, theme, "history-sheet", '[data-slot="sheet-content"]');
    await clickByText(
      page,
      '[data-slot="sheet-content"] button[aria-label="Close history"]',
      "Close history"
    );
    await waitFor(
      "history sheet closed",
      async () => (await page.$('[data-slot="sheet-content"]')) === null
    );

    // 7) Document actions menu (default + highlighted destructive) and confirm dialog.
    const menuTrigger = await waitFor("document actions button", () =>
      findHandle(page, ".doc-menu-button", "")
    );
    await clickHandle(menuTrigger);
    await menuTrigger.dispose();
    await page.waitForSelector('[data-slot="dropdown-menu-content"]');
    await audit(
      page,
      theme,
      "doc-actions-menu",
      '[data-slot="dropdown-menu-content"]'
    );
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await waitFor("destructive menu item highlighted", () =>
      page.evaluate(() =>
        Boolean(
          document.querySelector(
            '[data-slot="dropdown-menu-content"] .menu-item-danger[data-highlighted]'
          )
        )
      )
    );
    await audit(
      page,
      theme,
      "doc-actions-menu-danger-highlight",
      '[data-slot="dropdown-menu-content"]'
    );
    await page.keyboard.press("Enter");
    await page.waitForSelector(".confirm-dialog");
    await waitFor("delete confirm dialog", () =>
      page.evaluate(() => {
        const dialog = document.querySelector(".confirm-dialog");
        return Boolean(
          dialog &&
          (
            dialog.querySelector('[data-slot="dialog-title"]')?.textContent ??
            ""
          ).includes("Delete")
        );
      })
    );
    await audit(page, theme, "confirm-delete-dialog", ".confirm-dialog");
    await clickByText(page, "button", "Cancel", {
      scope: await page.$(".confirm-dialog"),
    });
    await waitFor(
      "confirm dialog closed",
      async () => (await page.$(".confirm-dialog")) === null
    );

    // Rename prompt: populated value, validation error, empty-input placeholder.
    const renameTrigger = await waitFor("document actions button", () =>
      findHandle(page, ".doc-menu-button", "")
    );
    await clickHandle(renameTrigger);
    await renameTrigger.dispose();
    await clickByText(page, '[role="menuitem"]', "Rename");
    await page.waitForSelector(".confirm-dialog");
    await setFieldValue(page, "#prompt-dialog-input", "");
    await clickByText(page, "button", "Save title", {
      scope: await page.$(".confirm-dialog"),
    });
    await page.waitForSelector(".confirm-dialog .form-error");
    await audit(page, theme, "rename-dialog-validation", ".confirm-dialog");
    await clickByText(page, "button", "Cancel", {
      scope: await page.$(".confirm-dialog"),
    });
    await waitFor(
      "rename dialog closed",
      async () => (await page.$(".confirm-dialog")) === null
    );

    // 8) Export menu + export dialog (initial + upload error).
    const exportTrigger = await waitFor("header export button", () =>
      findHandle(page, "header button", "Export")
    );
    await clickHandle(exportTrigger);
    await exportTrigger.dispose();
    await page.waitForSelector('[data-slot="dropdown-menu-content"]');
    await audit(
      page,
      theme,
      "export-menu",
      '[data-slot="dropdown-menu-content"]'
    );
    await clickByText(page, '[role="menuitem"]', "Export DOCX");
    await page.waitForSelector(".export-dialog");
    await waitFor("export dialog options", () =>
      page.evaluate(
        () =>
          document.querySelectorAll(".export-dialog .radio-option").length > 0
      )
    );
    await audit(page, theme, "export-dialog", ".export-dialog");
    const fileInput = await page.$('.export-dialog input[type="file"]');
    await fileInput.uploadFile(brokenDocxPath);
    await fileInput.dispose();
    await page.waitForSelector(".export-dialog .inline-error");
    await audit(page, theme, "export-dialog-upload-error", ".export-dialog");
    await clickByText(page, "button", "Dismiss", {
      scope: await page.$(".export-dialog"),
    });
    await waitFor(
      "upload error dismissed",
      async () => (await page.$(".export-dialog .inline-error")) === null
    );
    await page.keyboard.press("Escape");
    await waitFor(
      "export dialog closed",
      async () => (await page.$(".export-dialog")) === null
    );

    // 9) Templates dialog: list, validation error, saved template, nested confirm.
    await clickByText(page, "header button", "Templates");
    await page.waitForSelector(".templates-dialog");
    await waitFor("template rows", () =>
      page.evaluate(
        () =>
          document.querySelectorAll(".templates-dialog .template-row").length >=
          4
      )
    );
    await audit(page, theme, "templates-dialog", ".templates-dialog");
    const templatesDialog = await page.$(".templates-dialog");
    await setFieldValue(page, "#template-name-input", "");
    await clickByText(page, "button", "Save template", {
      scope: templatesDialog,
    });
    await page.waitForSelector(".templates-dialog .form-error");
    await audit(
      page,
      theme,
      "templates-dialog-validation",
      ".templates-dialog"
    );
    await templatesDialog.dispose();

    await page.click("#template-name-input");
    await page.type("#template-name-input", "Contrast audit template");
    const templatesDialog2 = await page.$(".templates-dialog");
    await clickByText(page, "button", "Save template", {
      scope: templatesDialog2,
    });
    await templatesDialog2.dispose();
    await page.waitForSelector(".templates-dialog .form-success");
    await waitFor("saved template row", () =>
      page.evaluate(() =>
        Array.from(
          document.querySelectorAll(".templates-dialog .template-row")
        ).some(row =>
          (row.textContent ?? "").includes("Contrast audit template")
        )
      )
    );
    await audit(page, theme, "templates-dialog-saved", ".templates-dialog");

    await page.click(
      'button[aria-label="Delete template Contrast audit template"]'
    );
    await page.waitForSelector(".confirm-dialog");
    await waitFor("nested delete confirmation", () =>
      page.evaluate(
        () => document.querySelectorAll('[role="dialog"]').length >= 2
      )
    );
    await audit(page, theme, "templates-delete-confirm", ".confirm-dialog");
    const confirmDialog = await page.$(".confirm-dialog");
    await clickByText(page, "button", "Cancel", { scope: confirmDialog });
    await confirmDialog.dispose();
    await waitFor(
      "nested confirm closed",
      async () => (await page.$(".confirm-dialog")) === null
    );
    await page.keyboard.press("Escape");
    await waitFor(
      "templates dialog closed",
      async () => (await page.$(".templates-dialog")) === null
    );

    // 10) Edge/failure state probes rendered with the app's real CSS classes.
    await page.evaluate(html => {
      const container = document.createElement("div");
      container.id = "contrast-probes";
      container.innerHTML = html;
      document.body.appendChild(container);
    }, PROBES_HTML);
    await audit(page, theme, "edge-state-probes", "#contrast-probes");
    await page.evaluate(() => {
      document.querySelector("#contrast-probes")?.remove();
    });

    if (errors.length > 0) {
      throw new Error(
        `Browser errors during ${theme} audit:\n${errors.join("\n")}`
      );
    }
  } finally {
    await context.close();
  }
}

async function main() {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "docforge-contrast-"));
  const brokenDocxPath = path.join(tempDir, "broken.docx");
  await writeFile(brokenDocxPath, "this is not a zip archive");
  const server = await startPreviewServer();
  const browser = await launchBrowser();
  try {
    console.log(
      "DocForge contrast audit — WCAG 2.1 AA (normal text 4.5:1, large text 3:1)"
    );
    console.log(
      `Preview: ${server.url}  |  Browser: ${await browser.version()}`
    );
    for (const theme of ["light", "dark"]) {
      await runTheme(browser, server.url, theme, brokenDocxPath);
    }
  } finally {
    await browser.close();
    await server.stop();
    await rm(tempDir, { recursive: true, force: true });
  }

  console.log(
    "\n──────────────────────────────────────────────────────────────────────"
  );
  console.log("Contrast audit summary");
  console.log(
    "──────────────────────────────────────────────────────────────────────"
  );
  for (const row of summary) {
    console.log(
      `${row.failures === 0 ? "PASS" : "FAIL"}  ${row.theme.padEnd(5)}  ${row.state.padEnd(34)}  ` +
        `checks=${String(row.checked).padStart(3)}  failures=${row.failures}  lowest=${row.lowest}`
    );
  }
  const checks = summary.reduce((total, row) => total + row.checked, 0);
  const states = summary.length;
  console.log(
    `\n${states} theme/state audits, ${checks} text checks, ${totalFailures} contrast failures.`
  );
  console.log(
    "Note: disabled controls are exempt under WCAG 1.4.3 and are skipped;"
  );
  console.log(
    "gradient overlays and non-text icon contrast are not part of this audit."
  );
  if (totalFailures > 0) process.exitCode = 1;
}

await main();
