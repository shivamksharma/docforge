/**
 * DocForge real-browser end-to-end verification.
 *
 * Runs against the production build (`dist/`) served by `vite preview`, using
 * headless Chromium over the Chrome DevTools Protocol (puppeteer-core). Every
 * flow runs in its own browser context (isolated IndexedDB/localStorage), so
 * flows cannot leak state into each other.
 *
 * Usage:
 *   npm run test:e2e                 # builds, then runs every flow
 *   node scripts/e2e.mjs             # runs against the existing dist/
 *   node scripts/e2e.mjs --filter=export
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { launchBrowser, sleep, startPreviewServer } from "./lib/harness.mjs";

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

let baseUrl = "";
let downloadsRoot = "";
let fixtures = { validTemplate: "", brokenDocx: "" };

// ---------------------------------------------------------------------------
// Assertions & polling helpers
// ---------------------------------------------------------------------------

const E2E_TRACE = process.env.E2E_TRACE === "1";
function trace(label) {
  if (E2E_TRACE) console.log(`        · ${label}`);
}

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

function attachErrorCollectors(page, errors, label) {
  page.on("pageerror", error => {
    errors.push(`[${label}] pageerror: ${error.message}`);
  });
  page.on("console", message => {
    if (message.type() === "error") {
      errors.push(`[${label}] console.error: ${message.text()}`);
    }
  });
}

async function openPage(
  context,
  errors,
  { label = "page", url = baseUrl } = {}
) {
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  attachErrorCollectors(page, errors, label);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  return page;
}

// ---------------------------------------------------------------------------
// DOM interaction helpers (real mouse/keyboard events where it matters)
// ---------------------------------------------------------------------------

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

async function waitForHandle(
  page,
  selector,
  matcher,
  { timeout = 10_000 } = {}
) {
  return waitFor(
    `${selector} matching "${matcher}"`,
    () => findHandle(page, selector, matcher),
    { timeout }
  );
}

async function clickHandle(handle) {
  const element = handle.asElement();
  await element.evaluate(el =>
    el.scrollIntoView({ block: "center", inline: "center" })
  );
  // Wait for enter/exit animations (dialogs, sheets, menus) to settle so the
  // element's clickable point is stable and inside the viewport.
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

async function clickInScope(scopeHandle, selector, matcher, description) {
  const target = await waitFor(
    description ?? `${selector} "${matcher}" inside scope`,
    () => findInScope(scopeHandle, selector, matcher)
  );
  try {
    await clickHandle(target);
  } finally {
    await target.dispose();
  }
}

async function pageEvaluate(page, fn, ...args) {
  return page.evaluate(fn, ...args);
}

async function textOf(page, selector) {
  return page
    .$eval(selector, el => (el.innerText ?? el.textContent ?? "").trim())
    .catch(() => "");
}

async function waitForText(
  page,
  selector,
  substring,
  { timeout = 10_000 } = {}
) {
  await waitFor(
    `${selector} text to include "${substring}"`,
    async () => {
      // innerText reflects CSS text-transform (e.g. uppercase chips), so compare
      // case-insensitively against the substring as authored in the UI copy.
      const value = await page
        .$eval(selector, el => el.innerText ?? el.textContent ?? "")
        .catch(() => "");
      return value.toLowerCase().includes(substring.toLowerCase());
    },
    { timeout }
  );
}

async function waitForFunction(
  page,
  fn,
  args = [],
  { timeout = 10_000, description = "page condition" } = {}
) {
  await waitFor(
    description,
    async () => Boolean(await page.evaluate(fn, ...args)),
    { timeout }
  );
}

async function waitForAbsent(page, selector, { timeout = 10_000 } = {}) {
  await waitFor(
    `${selector} to be absent`,
    async () => (await page.$(selector)) === null,
    { timeout }
  );
}

async function waitForToast(page, text, timeout = 8_000) {
  await waitFor(
    `toast "${text}"`,
    () =>
      page.evaluate(
        needle =>
          Array.from(document.querySelectorAll("[data-sonner-toast]")).some(
            el => (el.textContent ?? "").includes(needle)
          ),
        text
      ),
    { timeout }
  );
}

async function waitForSaved(page, timeout = 10_000) {
  await waitFor(
    "save indicator to show 'Saved locally'",
    () =>
      page.evaluate(() => {
        const el = document.querySelector(".saved");
        return Boolean(el && (el.textContent ?? "").includes("Saved locally"));
      }),
    { timeout }
  );
}

async function savedLabel(page) {
  return page
    .$eval(".saved", el => (el.textContent ?? "").replace(/\s+/g, " ").trim())
    .catch(() => "");
}

async function setFieldValue(page, selector, value) {
  await page.waitForSelector(selector);
  await page.$eval(
    selector,
    (el, val) => {
      const proto =
        el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      setter.call(el, val);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    },
    value
  );
  await sleep(60);
}

async function setEditor(page, value) {
  await page.waitForSelector("textarea.editor");
  await setFieldValue(page, "textarea.editor", value);
}

async function editorValue(page) {
  return page.$eval("textarea.editor", el => el.value);
}

async function waitForEditorValue(page, expected, timeout = 10_000) {
  await waitFor(
    `editor value to equal ${JSON.stringify(expected.slice(0, 40))}…`,
    async () => (await editorValue(page)) === expected,
    { timeout }
  );
}

async function waitForEditorContains(page, substring, timeout = 10_000) {
  await waitFor(
    `editor value to include "${substring}"`,
    async () => (await editorValue(page)).includes(substring),
    { timeout }
  );
}

async function waitForPreviewHeading(page, expected, timeout = 10_000) {
  await waitFor(
    `preview h1 to be "${expected}"`,
    async () =>
      (await page
        .$eval(".paper h1", el => el.textContent?.trim())
        .catch(() => "")) === expected,
    { timeout }
  );
}

async function dialogOpen(page, title) {
  return page.evaluate(
    needle =>
      Array.from(document.querySelectorAll('[role="dialog"]')).some(el => {
        const rect = el.getBoundingClientRect();
        const heading =
          el.querySelector('[data-slot="dialog-title"]')?.textContent ?? "";
        return rect.width > 0 && rect.height > 0 && heading.includes(needle);
      }),
    title
  );
}

async function waitForDialog(page, title, { timeout = 10_000 } = {}) {
  await waitFor(`dialog "${title}"`, () => dialogOpen(page, title), {
    timeout,
  });
  const dialogs = await page.$$('[role="dialog"]');
  for (const dialog of dialogs) {
    const matches = await dialog.evaluate(
      (el, needle) =>
        (
          el.querySelector('[data-slot="dialog-title"]')?.textContent ?? ""
        ).includes(needle),
      title
    );
    if (matches) return dialog;
    await dialog.dispose();
  }
  throw new Error(`Dialog "${title}" handle not found`);
}

async function waitForDialogClosed(page, title, { timeout = 10_000 } = {}) {
  await waitFor(
    `dialog "${title}" to close`,
    async () => !(await dialogOpen(page, title)),
    { timeout }
  );
}

async function clickDialogButton(page, dialogTitle, buttonText, options = {}) {
  const dialog = await waitForDialog(page, dialogTitle);
  try {
    await clickInScope(
      dialog,
      "button",
      buttonText,
      `button "${buttonText}" in dialog "${dialogTitle}"`
    );
  } finally {
    await dialog.dispose();
  }
  await sleep(options.settle ?? 40);
}

async function sheetHandle(page, { timeout = 10_000 } = {}) {
  await waitFor(
    "history sheet",
    async () => (await page.$('[data-slot="sheet-content"]')) !== null,
    { timeout }
  );
  return page.$('[data-slot="sheet-content"]');
}

async function waitForSheetClosed(page, { timeout = 10_000 } = {}) {
  await waitForAbsent(page, '[data-slot="sheet-content"]', { timeout });
}

async function closeHistorySheet(page) {
  await clickByText(
    page,
    '[data-slot="sheet-content"] button[aria-label="Close history"]',
    "Close history",
    { timeout: 5_000 }
  );
  await waitForSheetClosed(page);
}

async function openHeaderMenu(page, itemLabel) {
  const trigger = await waitForHandle(page, "header button", "Export");
  try {
    await clickHandle(trigger);
  } finally {
    await trigger.dispose();
  }
  await clickByText(page, '[role="menuitem"]', itemLabel, {
    timeout: 5_000,
  });
}

async function createFirstDocument(page) {
  await page.waitForSelector("#first-run-heading");
  await clickByText(page, "button", "Create your first document");
  await page.waitForSelector("textarea.editor");
  await waitFor("library to list the created document", () =>
    page.evaluate(
      () =>
        document.querySelectorAll(".doc-item").length === 1 &&
        document.querySelector(".saved")?.textContent?.includes("Saved locally")
    )
  );
}

async function readStoredThemePreference(page) {
  return page.evaluate(
    () =>
      new Promise(resolve => {
        const request = indexedDB.open("docforge-db");
        request.onerror = () => resolve(null);
        request.onsuccess = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains("preferences")) {
            db.close();
            resolve(null);
            return;
          }
          const get = db
            .transaction("preferences", "readonly")
            .objectStore("preferences")
            .get("theme");
          get.onerror = () => {
            db.close();
            resolve(null);
          };
          get.onsuccess = () => {
            const record = get.result;
            db.close();
            resolve(
              record && typeof record === "object"
                ? (record.value ?? null)
                : null
            );
          };
        };
      })
  );
}

async function pressMod(page, key) {
  await page.keyboard.down("Control");
  await page.keyboard.press(key);
  await page.keyboard.up("Control");
  await sleep(60);
}

// ---------------------------------------------------------------------------
// Download + fixture helpers
// ---------------------------------------------------------------------------

async function waitForDownload(dir, { timeout = 15_000, minBytes = 400 } = {}) {
  return waitFor(
    `downloaded file in ${dir}`,
    async () => {
      let names;
      try {
        names = await readdir(dir);
      } catch {
        return null;
      }
      for (const name of names) {
        if (name.endsWith(".crdownload") || name.endsWith(".tmp")) continue;
        const filePath = path.join(dir, name);
        const data = await readFile(filePath).catch(() => null);
        if (data && data.length >= minBytes) return { name, filePath, data };
      }
      return null;
    },
    { timeout, interval: 100 }
  );
}

const CONTENT_TYPES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
const DOCUMENT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>`;
const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" />
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
</w:styles>`;

async function createFixtures(dir) {
  await mkdir(dir, { recursive: true });
  const zip = new JSZip();
  zip.file("[Content_Types].xml", CONTENT_TYPES_XML);
  zip.file("word/document.xml", DOCUMENT_XML);
  zip.file("word/styles.xml", STYLES_XML);
  const validBuffer = await zip.generateAsync({ type: "nodebuffer" });
  const validTemplate = path.join(dir, "Thesis Template.docx");
  const brokenDocx = path.join(dir, "broken.docx");
  await writeFile(validTemplate, validBuffer);
  await writeFile(brokenDocx, "this is definitely not a DOCX archive");
  return { validTemplate, brokenDocx };
}

async function resourceNames(page) {
  return page.evaluate(() =>
    performance.getEntriesByType("resource").map(entry => entry.name)
  );
}

function assertNoResource(resources, pattern, label) {
  const offending = resources.filter(name => pattern.test(name));
  assert.deepEqual(
    offending,
    [],
    `${label} should not have been loaded yet, found: ${offending.join(", ")}`
  );
}

function assertHasResource(resources, pattern, label) {
  assert.ok(
    resources.some(name => pattern.test(name)),
    `${label} should have been loaded; loaded: ${resources
      .map(name => name.split("/").pop())
      .join(", ")}`
  );
}

// ---------------------------------------------------------------------------
// Flows
// ---------------------------------------------------------------------------

const flows = [];
function flow(name, fn) {
  flows.push({ name, fn });
}

flow(
  "first-run empty state → create → keyboard typing, 400ms autosave debounce → reload persists IndexedDB doc",
  async ({ page }) => {
    await page.waitForSelector("#first-run-heading");
    assert.equal(
      await textOf(page, "#first-run-heading"),
      "Turn Markdown into a finished document"
    );
    // Shell chrome renders immediately; no skeleton regions remain once idle.
    assert.equal(await page.$$eval(".topbar", els => els.length), 1);
    assert.equal(
      await page.$$eval('[data-slot="skeleton-region"]', els => els.length),
      0
    );
    // First-run actions are real buttons.
    const actionLabels = await page.$$eval(".first-run button", els =>
      els.map(el => (el.textContent ?? "").replace(/\s+/g, " ").trim())
    );
    assert.ok(
      actionLabels.some(label => label.includes("Create your first document"))
    );
    assert.ok(
      actionLabels.some(label => label.includes("Start from the sample"))
    );
    assert.ok(
      actionLabels.some(label => label.includes("Or start from a template"))
    );
    assert.equal(await page.$("textarea.editor"), null);

    // Header buttons: History/Export disabled without a document, Templates enabled.
    const headerButtons = await page.$$eval("header button", els =>
      els.map(el => ({
        label: `${(el.textContent ?? "").trim()} ${el.getAttribute("aria-label") ?? ""}`,
        disabled: el.disabled,
      }))
    );
    assert.equal(
      headerButtons.find(b => b.label.includes("History"))?.disabled,
      true
    );
    assert.equal(
      headerButtons.find(b => b.label.includes("Export"))?.disabled,
      true
    );
    assert.equal(
      headerButtons.find(b => b.label.includes("Templates"))?.disabled,
      false
    );

    // No legacy storage keys; migration flag in localStorage, data in IndexedDB.
    const storageState = await page.evaluate(async () => ({
      version: localStorage.getItem("docforge:storage-version"),
      legacyHistory: localStorage.getItem("docforge-history"),
      legacyTemplates: localStorage.getItem("docforge-scientific-templates"),
      databases: (await indexedDB.databases()).map(db => db.name),
    }));
    assert.equal(storageState.version, "2");
    assert.equal(storageState.legacyHistory, null);
    assert.equal(storageState.legacyTemplates, null);
    assert.ok(
      storageState.databases.includes("docforge-db"),
      `expected IndexedDB "docforge-db", found ${storageState.databases.join(", ")}`
    );

    // Create the first document.
    await clickByText(page, "button", "Create your first document");
    await page.waitForSelector("textarea.editor");
    await waitForSaved(page);
    assert.equal(await page.$$eval(".doc-item", els => els.length), 1);
    assert.equal(await textOf(page, ".doc-title"), "Untitled document");
    assert.equal(await editorValue(page), "");
    await waitForText(page, ".paper", "Your document will appear here");

    // Real keyboard typing: UI updates instantly, status turns pending, and the
    // write lands only after the 400ms debounce window.
    await page.click("textarea.editor");
    await page.keyboard.type("Hello world");
    assert.equal(await editorValue(page), "Hello world");
    await waitForText(page, ".paper", "Hello world");
    const pendingLabel = await savedLabel(page);
    assert.ok(
      pendingLabel.includes("Saving"),
      `expected pending indicator right after typing, got "${pendingLabel}"`
    );
    const saveStartedAt = Date.now();
    await waitForSaved(page);
    const debounceMs = Date.now() - saveStartedAt;
    assert.ok(
      debounceMs >= 250,
      `expected autosave to wait for the ~400ms debounce, saved after ${debounceMs}ms`
    );

    // Reload: the same document reopens with its content and preview.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("textarea.editor");
    await waitForEditorValue(page, "Hello world");
    await waitForSaved(page);
    await waitForText(page, ".paper", "Hello world");
    assert.equal(await page.$$eval(".doc-item", els => els.length), 1);
    assert.equal(await textOf(page, ".doc-title"), "Untitled document");
    assert.equal(await page.evaluate(() => indexedDB !== undefined), true);
  }
);

flow(
  "first-run sample button creates a real template-backed document",
  async ({ page }) => {
    await page.waitForSelector("#first-run-heading");
    await clickByText(page, "button", "Start from the sample");
    await page.waitForSelector("textarea.editor");
    await waitForEditorContains(page, "# The hidden cost of context switching");
    await waitForPreviewHeading(page, "The hidden cost of context switching");
    await waitForText(page, ".paper", "Three signals worth watching");
    await waitFor(
      "sample math rendered by KaTeX",
      async () => (await page.$$eval(".paper .katex", els => els.length)) > 0,
      { timeout: 10_000 }
    );
    assert.equal(
      await textOf(page, ".doc-title"),
      "The hidden cost of context switching"
    );

    // History shows the template snapshot as current.
    await clickByText(page, "header button", "History");
    const sheet = await sheetHandle(page);
    await waitForText(page, '[data-slot="sheet-content"]', "Template applied");
    const currentRow = await sheet.evaluate(el => {
      const row = el.querySelector(".history-row");
      return {
        text: (row?.textContent ?? "").replace(/\s+/g, " ").trim(),
        restoreDisabled: row?.querySelector("button")?.disabled ?? null,
      };
    });
    assert.ok(currentRow.text.includes("Current"));
    assert.equal(currentRow.restoreDisabled, true);
    await sheet.dispose();
    await closeHistorySheet(page);

    // Built-in templates are seeded once and protected from deletion.
    await clickByText(page, "header button", "Templates");
    const dialog = await waitForDialog(page, "Templates");
    await waitFor("four built-in templates", () =>
      dialog.evaluate(el => el.querySelectorAll(".template-row").length >= 4)
    );
    const builtIns = await dialog.evaluate(el =>
      Array.from(
        el.querySelectorAll(".template-row .template-row-title strong")
      ).map(node => node.textContent.trim())
    );
    assert.deepEqual(builtIns, [
      "Starter sample",
      "Hydrogen atom",
      "Maxwell equations",
      "Fourier analysis",
    ]);
    const deleteButtons = await dialog.evaluate(
      el => el.querySelectorAll('button[aria-label^="Delete template"]').length
    );
    assert.equal(deleteButtons, 0, "built-in templates must not expose delete");
    await dialog.dispose();
    await page.keyboard.press("Escape");
    await waitForDialogClosed(page, "Templates");
  }
);

flow(
  "preview sanitization, KaTeX lazy-load + malformed math errors, compatibility panel, code theme persistence",
  async ({ page }) => {
    await createFirstDocument(page);
    const initialResources = await resourceNames(page);
    assertNoResource(
      initialResources,
      /\/assets\/(katex|docx|jszip)-/,
      "heavy chunks on initial load"
    );
    assertHasResource(
      initialResources,
      /\/assets\/index-.*\.js/,
      "eager app chunk"
    );

    const content = [
      "# Safe preview",
      "",
      'Paragraph with **bold** and <img src=x onerror="window.__xss=1"> and <script>window.__xss=2</script>.',
      "",
      "[Safe link](https://example.com/docs) and [Bad link](javascript:alert(1)).",
      "",
      "Inline math $E = mc^2$ and a block:",
      "",
      "$$\\int_0^1 x^2 \\, dx$$",
      "",
      "Malformed $\\frac{1}{$ here.",
      "",
      "```js",
      "const value = 42;",
      "```",
    ].join("\n");
    await setEditor(page, content);
    await waitForSaved(page);
    await waitForPreviewHeading(page, "Safe preview");
    await waitFor(
      "KaTeX render + explicit math error",
      () =>
        page.evaluate(() => {
          const paper = document.querySelector(".paper");
          return Boolean(
            paper &&
            paper.querySelectorAll(".katex").length >= 2 &&
            paper
              .querySelector(".math-error")
              ?.textContent?.includes("Invalid math") &&
            paper
              .querySelector(".math-error")
              ?.textContent?.includes("\\frac{1}{")
          );
        }),
      { timeout: 10_000 }
    );

    // Raw HTML is escaped, no script/img from the document executes or mounts.
    const safety = await page.evaluate(() => {
      const paper = document.querySelector(".paper");
      const anchors = Array.from(paper.querySelectorAll("a"));
      return {
        xssFlag: window.__xss ?? null,
        scripts: paper.querySelectorAll("script").length,
        imgs: paper.querySelectorAll("img").length,
        escapedHtml:
          paper.innerHTML.includes("&lt;script&gt;") &&
          paper.innerHTML.includes("&lt;img"),
        anchorCount: anchors.length,
        unsafeAnchors: anchors.filter(a =>
          /^\s*javascript:/i.test(a.getAttribute("href") ?? "")
        ).length,
        safeAnchor: anchors[0]
          ? {
              href: anchors[0].getAttribute("href"),
              target: anchors[0].getAttribute("target"),
              rel: anchors[0].getAttribute("rel"),
              text: anchors[0].textContent,
            }
          : null,
      };
    });
    assert.equal(safety.xssFlag, null);
    assert.equal(safety.scripts, 0);
    assert.equal(safety.imgs, 0);
    assert.equal(safety.escapedHtml, true);
    assert.equal(safety.unsafeAnchors, 0);
    assert.equal(safety.anchorCount, 1);
    assert.deepEqual(safety.safeAnchor, {
      href: "https://example.com/docs",
      target: "_blank",
      rel: "noopener noreferrer",
      text: "Safe link",
    });
    assert.equal(
      await page.evaluate(() =>
        document.querySelector(".paper")?.textContent?.includes("Bad link")
      ),
      true
    );

    // KaTeX chunk + CSS were fetched on demand only after formulas appeared.
    const afterMath = await resourceNames(page);
    assertHasResource(afterMath, /\/assets\/katex-.*\.js/, "KaTeX JS chunk");
    assertHasResource(afterMath, /\/assets\/katex-.*\.css/, "KaTeX CSS chunk");
    assertNoResource(
      afterMath,
      /\/assets\/(docx|jszip)-/,
      "DOCX/JSZip chunks before export/upload"
    );

    // Compatibility panel reuses the shared extractor and toggles back.
    await clickByText(page, ".preview-pane button", "Compatibility");
    await waitForText(
      page,
      ".compatibility-panel",
      "Formula compatibility preview"
    );
    await waitForText(page, ".compatibility-panel", "Source formulas (3)");
    assert.ok(
      (await textOf(page, ".compatibility-panel")).includes("$E = mc^2$")
    );
    await clickByText(page, ".preview-pane button", "Document");
    await waitForText(page, ".paper", "Safe preview");

    // Code theme dropdown: change to Paper, reload, preference persists.
    assert.ok(
      (await page.$eval(".paper pre", el => el.className)).includes(
        "code-theme-dusk"
      )
    );
    await clickByText(page, ".preview-pane .pane-tools button", "Dusk");
    await clickByText(page, '[role="menuitem"]', "Paper", { timeout: 5_000 });
    await waitFor("preview code block to switch to the Paper theme", () =>
      page.evaluate(() =>
        (document.querySelector(".paper pre")?.className ?? "").includes(
          "code-theme-paper"
        )
      )
    );
    await sleep(150);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("textarea.editor");
    await waitForPreviewHeading(page, "Safe preview");
    assert.ok(
      (await page.$eval(".paper pre", el => el.className)).includes(
        "code-theme-paper"
      ),
      "code theme preference should persist across reload"
    );
    await waitFor(
      "math error to render again after reload",
      async () => (await page.$(".paper .math-error")) !== null
    );
  }
);

flow(
  "preview edit round-trip: Done commits, Escape cancels, blur commits, survives reload",
  async ({ page }) => {
    await createFirstDocument(page);
    await setEditor(page, "# Original\n\nBody text");
    await waitForSaved(page);
    await waitForPreviewHeading(page, "Original");

    // Edit + Done.
    await clickByText(page, ".preview-pane button", "Edit preview");
    await page.waitForSelector("article.paper-editing[contenteditable='true']");
    await waitFor("Done/Cancel editing controls", () =>
      page.evaluate(() => {
        const labels = Array.from(
          document.querySelectorAll(".preview-pane button")
        ).map(b => b.textContent.trim());
        return labels.includes("Done") && labels.includes("Cancel");
      })
    );
    await page.$eval("article.paper-editing h1", el => {
      el.textContent = "Edited heading";
    });
    await clickByText(page, ".preview-pane button", "Done");
    await waitForAbsent(page, "article.paper-editing");
    await waitForEditorContains(page, "# Edited heading");
    const afterDone = await editorValue(page);
    assert.ok(afterDone.includes("Body text"));
    await waitForSaved(page);
    await waitForPreviewHeading(page, "Edited heading");
    await waitForToast(page, "Preview changes synced to Markdown");

    // Edit + Escape cancels without touching Markdown.
    await clickByText(page, ".preview-pane button", "Edit preview");
    await page.waitForSelector("article.paper-editing[contenteditable='true']");
    await page.$eval("article.paper-editing h1", el => {
      el.textContent = "Should not persist";
    });
    await page.keyboard.press("Escape");
    await waitForAbsent(page, "article.paper-editing");
    await waitForToast(page, "Editing cancelled");
    assert.equal(await editorValue(page), afterDone);
    await waitForPreviewHeading(page, "Edited heading");

    // Edit + click outside (blur) commits.
    await clickByText(page, ".preview-pane button", "Edit preview");
    await page.waitForSelector("article.paper-editing[contenteditable='true']");
    await page.$eval("article.paper-editing h1", el => {
      el.textContent = "Blurred heading";
    });
    await page.click(".brand");
    await waitForAbsent(page, "article.paper-editing");
    await waitForEditorContains(page, "# Blurred heading");
    await waitForSaved(page);
    await waitForPreviewHeading(page, "Blurred heading");

    // Reload keeps the committed Markdown.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("textarea.editor");
    await waitForEditorContains(page, "# Blurred heading");
    await waitForPreviewHeading(page, "Blurred heading");
  }
);

flow(
  "copy to clipboard, clear with confirm/cancel, and restore cleared content from history",
  async ({ page, context }) => {
    await context.overridePermissions(baseUrl, [
      "clipboard-read",
      "clipboard-write",
      // Chromium maps the async Clipboard API write grant to this permission
      // when permissions are overridden; without it writeText is denied.
      "clipboard-sanitized-write",
    ]);
    await createFirstDocument(page);
    const original = "# Keep safe\n\nImportant text";
    await setEditor(page, original);
    await waitForSaved(page);
    await waitForPreviewHeading(page, "Keep safe");

    // Copy → real clipboard contents.
    await page.click('button[aria-label="Copy Markdown"]');
    await waitForToast(page, "Markdown copied to clipboard");
    const clipboardText = await page.evaluate(() =>
      navigator.clipboard.readText()
    );
    assert.equal(clipboardText, original);

    // Clear → Cancel keeps the document intact.
    await page.click('button[aria-label="Clear document"]');
    await waitForDialog(page, "Clear this document?");
    await clickDialogButton(page, "Clear this document?", "Cancel");
    await waitForDialogClosed(page, "Clear this document?");
    assert.equal(await editorValue(page), original);

    // Clear → Confirm empties the editor, preview, and records a snapshot.
    await page.click('button[aria-label="Clear document"]');
    await waitForDialog(page, "Clear this document?");
    await clickDialogButton(page, "Clear this document?", "Clear document");
    await waitForDialogClosed(page, "Clear this document?");
    await waitForEditorValue(page, "");
    await waitForText(page, ".paper", "Your document will appear here");
    await waitForToast(
      page,
      "Document cleared — the previous content is in History"
    );

    // Restore the previous content from the live history drawer.
    await clickByText(page, "header button", "History");
    const sheet = await sheetHandle(page);
    await waitFor("cleared + initial history rows", () =>
      sheet.evaluate(el => el.querySelectorAll(".history-row").length >= 2)
    );
    const rowInfo = await sheet.evaluate(el =>
      Array.from(el.querySelectorAll(".history-row")).map(row => ({
        text: (row.textContent ?? "").replace(/\s+/g, " ").trim(),
        reason: row.querySelector(".reason-chip")?.textContent?.trim(),
        summary: row.querySelector(".history-summary")?.textContent?.trim(),
        current: Boolean(row.querySelector(".chip--active")),
      }))
    );
    assert.ok(rowInfo[0].text.includes("Current"));
    assert.equal(rowInfo[0].reason, "Cleared");
    assert.equal(rowInfo[0].summary, "Empty document");
    // The document was created blank (no initial snapshot), so the content
    // snapshot before clearing is an autosave row.
    assert.equal(rowInfo[1].reason, "Autosave");
    assert.equal(rowInfo[1].summary, "Keep safe");

    const createdRow = await findInScope(sheet, ".history-row", "Keep safe");
    assert.ok(createdRow, "initial snapshot row should be present");
    await clickInScope(
      createdRow,
      "button",
      "Restore",
      "Restore button on initial row"
    );
    await createdRow.dispose();
    await waitForToast(page, "Version restored");
    await waitForEditorValue(page, original);
    await waitForPreviewHeading(page, "Keep safe");
    await waitFor("restored row at top of history", () =>
      sheet.evaluate(el => {
        const row = el.querySelector(".history-row");
        return Boolean(
          row &&
          row.textContent.includes("Restored") &&
          row.querySelector(".chip--active") &&
          row
            .querySelector(".history-summary")
            ?.textContent?.includes("Keep safe")
        );
      })
    );
    await sheet.dispose();
    await closeHistorySheet(page);

    await waitForSaved(page);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("textarea.editor");
    await waitForEditorValue(page, original);
    await waitForPreviewHeading(page, "Keep safe");
  }
);

flow(
  "history: autosave snapshot, manual promotion, no-op notice, live restore and reload",
  async ({ page }) => {
    await createFirstDocument(page);
    await setEditor(page, "# Draft one\n\nAlpha");
    await waitForSaved(page);

    await clickByText(page, "header button", "History");
    const sheet = await sheetHandle(page);
    await waitFor("one autosave row", () =>
      sheet.evaluate(el => {
        const rows = el.querySelectorAll(".history-row");
        return (
          rows.length === 1 &&
          rows[0].textContent.includes("Autosave") &&
          rows[0].textContent.includes("Draft one") &&
          rows[0].textContent.includes("Current") &&
          rows[0].querySelector("button")?.disabled === true
        );
      })
    );

    // Manual snapshot of the same content promotes the autosave row.
    await clickInScope(
      sheet,
      "button",
      "Save version now",
      "Save version now button"
    );
    await waitForToast(page, "Version saved");
    await waitFor("autosave row promoted to Manual save", () =>
      sheet.evaluate(el => {
        const rows = el.querySelectorAll(".history-row");
        return (
          rows.length === 1 &&
          rows[0].textContent.includes("Manual save") &&
          rows[0].querySelector(".chip--active") !== null
        );
      })
    );

    // Saving again with no changes reports a no-op.
    await clickInScope(
      sheet,
      "button",
      "Save version now",
      "Save version now button"
    );
    await waitForToast(page, "No changes since the last saved version");
    assert.equal(
      await sheet.evaluate(el => el.querySelectorAll(".history-row").length),
      1
    );

    // Close, edit, wait for autosave, reopen: new autosave row on top.
    await closeHistorySheet(page);
    await setEditor(page, "# Draft two\n\nBeta");
    await waitForSaved(page);
    await clickByText(page, "header button", "History");
    const sheet2 = await sheetHandle(page);
    await waitFor("autosave Draft two above manual Draft one", () =>
      sheet2.evaluate(el => {
        const rows = Array.from(el.querySelectorAll(".history-row"));
        return (
          rows.length === 2 &&
          rows[0].textContent.includes("Autosave") &&
          rows[0].textContent.includes("Draft two") &&
          rows[0].textContent.includes("Current") &&
          rows[1].textContent.includes("Manual save") &&
          rows[1].textContent.includes("Draft one")
        );
      })
    );

    // Restore the manual snapshot; history streams a new Restored row live.
    const manualRow = await findInScope(sheet2, ".history-row", "Draft one");
    await clickInScope(
      manualRow,
      "button",
      "Restore",
      "Restore button on manual row"
    );
    await manualRow.dispose();
    await waitForToast(page, "Version restored");
    await waitForEditorValue(page, "# Draft one\n\nAlpha");
    await waitForPreviewHeading(page, "Draft one");
    await waitFor("restored row on top with three rows total", () =>
      sheet2.evaluate(el => {
        const rows = Array.from(el.querySelectorAll(".history-row"));
        return (
          rows.length === 3 &&
          rows[0].textContent.includes("Restored") &&
          rows[0].textContent.includes("Current") &&
          rows[0].textContent.includes("Draft one") &&
          rows[1].textContent.includes("Autosave") &&
          rows[1].textContent.includes("Draft two") &&
          rows[2].textContent.includes("Manual save")
        );
      })
    );
    await sheet2.dispose();
    await closeHistorySheet(page);

    // Reload: restored content + history persist.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("textarea.editor");
    await waitForEditorValue(page, "# Draft one\n\nAlpha");
    await waitForPreviewHeading(page, "Draft one");
    await clickByText(page, "header button", "History");
    const sheet3 = await sheetHandle(page);
    await waitFor("three history rows after reload", () =>
      sheet3.evaluate(el => el.querySelectorAll(".history-row").length === 3)
    );
    await sheet3.dispose();
    await closeHistorySheet(page);
  }
);

flow(
  "DOCX export: lazy chunks, sanitized filename, real ZIP with table/merged cell/OMML/styles",
  async ({ page, downloadsDir }) => {
    await createFirstDocument(page);
    await mkdir(downloadsDir, { recursive: true });
    const content = [
      "# Quarterly report",
      "",
      "Intro with **bold** and inline math $x^2 + y^2$.",
      "",
      "| Metric |  | Q2 |",
      "| --- | --- | --- |",
      "| Revenue | 10 | 12 |",
      "| Cost | 11 | 13 |",
      "",
      "- Item one",
      "  - Nested item",
      "- Item two",
      "",
      "```js",
      "const answer = 42;",
      "```",
    ].join("\n");
    await setEditor(page, content);
    await waitForSaved(page);
    await waitForPreviewHeading(page, "Quarterly report");
    await waitFor(
      "KaTeX inline math in preview",
      async () => (await page.$(".paper .katex")) !== null,
      { timeout: 10_000 }
    );

    const beforeExport = await resourceNames(page);
    assertHasResource(beforeExport, /\/assets\/katex-.*\.js/, "KaTeX chunk");
    assertNoResource(
      beforeExport,
      /\/assets\/(docx|jszip|conversion)-/,
      "DOCX/JSZip chunks before export"
    );

    // Export DOCX through the header menu.
    await openHeaderMenu(page, "Export DOCX");
    const dialog = await waitForDialog(page, "Export DOCX");
    // The default file name follows the editable document title (rename via the
    // library card); the H1 in the Markdown does not rename the document.
    const defaultName = await page.$eval("#export-filename", el => el.value);
    assert.equal(defaultName, "Untitled document");

    // Filename sanitization is live in the hint.
    await setFieldValue(page, "#export-filename", "Quarterly: notes* 2026?");
    await waitForText(
      page,
      "#export-filename-hint",
      "Quarterly notes 2026.docx"
    );

    await clickDialogButton(page, "Export DOCX", "Download DOCX");
    const download = await waitForDownload(downloadsDir);
    assert.equal(download.name, "Quarterly notes 2026.docx");

    const zip = await JSZip.loadAsync(download.data);
    const documentXml = await zip.file("word/document.xml")?.async("string");
    const stylesXml = await zip.file("word/styles.xml")?.async("string");
    assert.ok(documentXml, "exported DOCX should contain word/document.xml");
    assert.ok(stylesXml, "exported DOCX should contain word/styles.xml");
    assert.ok(documentXml.includes("Quarterly report"));
    assert.ok(documentXml.includes("Revenue"));
    assert.ok(documentXml.includes("<w:tbl>"));
    assert.match(
      documentXml,
      /<w:gridSpan\b[^>]*w:val="2"/,
      "empty header cell should merge via gridSpan"
    );
    assert.ok(documentXml.includes("Cost"), "all body rows should export");
    assert.match(
      documentXml,
      /<m:oMath[ >]/,
      "inline math should export as OMML"
    );
    assert.ok(
      documentXml.includes("Nested item"),
      "nested list text should export"
    );
    assert.ok(documentXml.includes("answer"), "code block text should export");
    assert.ok(
      stylesXml.includes("w:style"),
      "styles.xml should define Word styles"
    );

    await waitForDialogClosed(page, "Export DOCX");
    await waitForToast(page, "DOCX downloaded");

    // Export pulled the lazy DOCX converter, but not JSZip (that's upload-only).
    const afterExport = await resourceNames(page);
    assertHasResource(
      afterExport,
      /\/assets\/conversion-.*\.js/,
      "conversion chunk"
    );
    assertHasResource(
      afterExport,
      /\/assets\/docx-.*\.js/,
      "docx vendor chunk"
    );
    assertNoResource(
      afterExport,
      /\/assets\/jszip-/,
      "JSZip chunk must stay unloaded on export"
    );
    await dialog.dispose().catch(() => {});
  }
);

flow(
  "DOCX template upload: reject invalid, parse font, persist across reload, apply font on export, remove",
  async ({ page, context, downloadsDir }) => {
    await createFirstDocument(page);
    await mkdir(downloadsDir, { recursive: true });
    await setEditor(page, "# Styled document\n\nBody with **bold** text.");
    await waitForSaved(page);

    const beforeUpload = await resourceNames(page);
    assertNoResource(
      beforeUpload,
      /\/assets\/jszip-/,
      "JSZip chunk before upload"
    );

    await clickByText(page, "header button", "Templates");
    let dialog = await waitForDialog(page, "Templates");
    await waitFor("default DOCX style option", () =>
      dialog.evaluate(
        el => el.querySelectorAll(".docx-options .radio-option").length === 1
      )
    );

    // 1) Invalid DOCX archive → inline error, no template added.
    const invalidInput = await dialog.$('input[type="file"]');
    await invalidInput.uploadFile(fixtures.brokenDocx);
    await invalidInput.dispose();
    await waitFor(
      "inline DOCX parse error",
      () =>
        dialog.evaluate(el => {
          const error = el.querySelector(".inline-error");
          return Boolean(
            error && error.textContent.includes("valid DOCX archive")
          );
        }),
      { timeout: 10_000 }
    );
    assert.equal(
      await dialog.evaluate(
        el => el.querySelectorAll(".radio-option--row").length
      ),
      0
    );
    await clickInScope(dialog, "button", "Dismiss", "Dismiss parse error");
    await waitFor("inline error to clear", () =>
      dialog.evaluate(el => el.querySelector(".inline-error") === null)
    );

    // 2) Valid DOCX → default font extracted, stored, and selected.
    const validInput = await dialog.$('input[type="file"]');
    await validInput.uploadFile(fixtures.validTemplate);
    await validInput.dispose();
    await waitFor(
      "uploaded DOCX template row",
      () =>
        dialog.evaluate(el => {
          const rows = el.querySelectorAll(".radio-option--row");
          if (rows.length !== 1) return false;
          const text = rows[0].textContent ?? "";
          const radio = rows[0].querySelector('input[type="radio"]');
          return (
            text.includes("Thesis Template") &&
            text.includes("Georgia") &&
            text.includes("In use") &&
            radio?.checked === true
          );
        }),
      { timeout: 12_000 }
    );
    const afterUpload = await resourceNames(page);
    assertHasResource(
      afterUpload,
      /\/assets\/jszip-/,
      "JSZip chunk loaded for template inspection"
    );

    // Close, reload: template + active selection persist in IndexedDB.
    await dialog.dispose();
    await page.keyboard.press("Escape");
    await waitForDialogClosed(page, "Templates");
    await waitForText(page, ".intro-meta", "WORD STYLE: THESIS TEMPLATE");
    await waitForSaved(page);

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("textarea.editor");
    await waitForEditorContains(page, "# Styled document");
    await waitForText(page, ".intro-meta", "WORD STYLE: THESIS TEMPLATE");

    // 3) Export reuses the persisted template and the DOCX uses Georgia.
    await waitForSaved(page);
    await openHeaderMenu(page, "Export DOCX");
    const exportDialog = await waitForDialog(page, "Export DOCX");
    await waitFor("persisted template selected in export dialog", () =>
      exportDialog.evaluate(el => {
        const rows = el.querySelectorAll(".radio-option--row");
        return (
          rows.length === 1 &&
          (rows[0].textContent ?? "").includes("Thesis Template") &&
          (rows[0].textContent ?? "").includes("In use")
        );
      })
    );
    await clickDialogButton(page, "Export DOCX", "Download DOCX");
    const download = await waitForDownload(downloadsDir);
    const zip = await JSZip.loadAsync(download.data);
    const stylesXml = await zip.file("word/styles.xml")?.async("string");
    assert.ok(
      stylesXml?.includes("Georgia"),
      "exported styles.xml should use the template font"
    );
    await waitForDialogClosed(page, "Export DOCX");
    await waitForToast(page, "DOCX downloaded");
    await exportDialog.dispose().catch(() => {});

    // 4) Remove the template; selection falls back to default and stays removed.
    await clickByText(page, "header button", "Templates");
    dialog = await waitForDialog(page, "Templates");
    await waitFor("uploaded template present in manager", () =>
      dialog.evaluate(
        el => el.querySelectorAll(".radio-option--row").length === 1
      )
    );
    await clickInScope(
      dialog,
      'button[aria-label="Remove Word template Thesis Template"]',
      "Remove Word template Thesis Template",
      "remove Word template button"
    );
    await waitFor("template removed and default selected", () =>
      dialog.evaluate(el => {
        const rows = el.querySelectorAll(".radio-option--row");
        const defaultRadio = el.querySelector(
          ".docx-options .radio-option input[type=radio]"
        );
        return rows.length === 0 && defaultRadio?.checked === true;
      })
    );
    await dialog.dispose();
    await page.keyboard.press("Escape");
    await waitForDialogClosed(page, "Templates");
    await waitForFunction(
      page,
      () =>
        !document
          .querySelector(".intro-meta")
          ?.textContent?.includes("THESIS TEMPLATE"),
      [],
      { description: "workspace word-style badge to clear" }
    );

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("textarea.editor");
    await waitForEditorContains(page, "# Styled document");
    assert.ok(
      !(await textOf(page, ".intro-meta")).includes("THESIS TEMPLATE"),
      "removed template should stay removed after reload"
    );
    await openHeaderMenu(page, "Export DOCX");
    const exportDialog2 = await waitForDialog(page, "Export DOCX");
    await waitFor("no persisted DOCX templates after reload", () =>
      exportDialog2.evaluate(el => {
        const defaultRadio = el.querySelector(
          ".docx-options .radio-option input[type=radio]"
        );
        return (
          el.querySelectorAll(".radio-option--row").length === 0 &&
          defaultRadio?.checked === true
        );
      })
    );
    await exportDialog2.dispose();
    await page.keyboard.press("Escape");
    await waitForDialogClosed(page, "Export DOCX");
  }
);

flow(
  "templates: validation, save current doc, persist across reload, apply, delete with confirm",
  async ({ page }) => {
    await createFirstDocument(page);
    await setEditor(page, "# Saved source\n\nTemplate body");
    await waitForSaved(page);
    await waitForPreviewHeading(page, "Saved source");

    // Opened from the editor's "Save template" button → name field focused.
    await page.click('button[aria-label="Save current document as template"]');
    let dialog = await waitForDialog(page, "Templates");
    await waitFor("save-template input focused", () =>
      page.evaluate(
        () =>
          document.activeElement?.id === "template-name-input" &&
          document.activeElement?.closest('[role="dialog"]') !== null
      )
    );
    await waitFor("four built-in template rows", () =>
      dialog.evaluate(
        el =>
          el.querySelectorAll(".template-row:not(.template-row--skeleton)")
            .length >= 4
      )
    );

    // Empty name → inline validation error.
    await clickInScope(
      dialog,
      "button",
      "Save template",
      "Save template button"
    );
    await waitFor("empty-name validation error", () =>
      dialog.evaluate(el =>
        (el.querySelector(".form-error")?.textContent ?? "").includes(
          "Enter a template name."
        )
      )
    );

    // Save with a name.
    await setFieldValue(page, "#template-name-input", "My Outline");
    await clickInScope(
      dialog,
      "button",
      "Save template",
      "Save template button"
    );
    await waitFor(
      "saved-template notice and row",
      () =>
        dialog.evaluate(el => {
          const success = el.querySelector(".form-success")?.textContent ?? "";
          const rows = Array.from(el.querySelectorAll(".template-row"));
          const mine = rows.find(row => row.textContent.includes("My Outline"));
          return (
            success.includes("Saved “My Outline” as a template") &&
            Boolean(mine) &&
            mine.textContent.includes("Saved") &&
            Boolean(
              mine.querySelector(
                'button[aria-label="Delete template My Outline"]'
              )
            )
          );
        }),
      { timeout: 10_000 }
    );
    const builtInHasDelete = await dialog.evaluate(el => {
      const sample = Array.from(el.querySelectorAll(".template-row")).find(
        row => row.textContent.includes("Starter sample")
      );
      return Boolean(
        sample?.querySelector('button[aria-label^="Delete template"]')
      );
    });
    assert.equal(builtInHasDelete, false);

    // Reload → template persists.
    await dialog.dispose();
    await page.keyboard.press("Escape");
    await waitForDialogClosed(page, "Templates");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("textarea.editor");
    await waitForEditorContains(page, "# Saved source");
    await clickByText(page, "header button", "Templates");
    dialog = await waitForDialog(page, "Templates");
    await waitFor("saved template after reload", () =>
      dialog.evaluate(el =>
        Array.from(el.querySelectorAll(".template-row")).some(row =>
          row.textContent.includes("My Outline")
        )
      )
    );
    await dialog.dispose();
    await page.keyboard.press("Escape");
    await waitForDialogClosed(page, "Templates");

    // Change the document, then apply the saved template.
    await setEditor(page, "# Changed\n\nDifferent body");
    await waitForSaved(page);
    await waitForPreviewHeading(page, "Changed");
    await clickByText(page, "header button", "Templates");
    dialog = await waitForDialog(page, "Templates");
    await clickInScope(
      dialog,
      'button[aria-label="Use template My Outline"]',
      "Use template My Outline",
      "Use template button"
    );
    await dialog.dispose().catch(() => {});
    await waitForDialogClosed(page, "Templates");
    await waitForEditorValue(page, "# Saved source\n\nTemplate body");
    await waitForPreviewHeading(page, "Saved source");
    await waitForToast(page, "Applied “My Outline”");

    // Delete the saved template via nested confirmation.
    await clickByText(page, "header button", "Templates");
    dialog = await waitForDialog(page, "Templates");
    await clickInScope(
      dialog,
      'button[aria-label="Delete template My Outline"]',
      "Delete template My Outline",
      "Delete template button"
    );
    await waitForDialog(page, "Delete “My Outline”?");
    await clickDialogButton(page, "Delete “My Outline”?", "Delete template");
    await waitForDialogClosed(page, "Delete “My Outline”?");
    await waitFor(
      "template row removed while built-ins remain",
      () =>
        dialog.evaluate(el => {
          const rows = Array.from(el.querySelectorAll(".template-row"));
          return (
            !rows.some(row => row.textContent.includes("My Outline")) &&
            rows.some(row => row.textContent.includes("Starter sample")) &&
            rows.length === 4
          );
        }),
      { timeout: 10_000 }
    );
    // The nested confirmation plays its exit animation after the title resets,
    // so its layer is still top-most briefly. Wait until only Templates remains.
    await waitFor(
      "nested delete confirmation layer to finish closing",
      async () =>
        (await page.$$eval('[role="dialog"]', els => els.length)) === 1
    );
    await dialog.dispose();
    await page.keyboard.press("Escape");
    await waitForDialogClosed(page, "Templates");

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("textarea.editor");
    await clickByText(page, "header button", "Templates");
    const dialogAfter = await waitForDialog(page, "Templates");
    await waitFor("four built-ins, no deleted template after reload", () =>
      dialogAfter.evaluate(el => {
        const rows = Array.from(
          el.querySelectorAll(".template-row:not(.template-row--skeleton)")
        );
        return (
          rows.length === 4 &&
          !rows.some(row => row.textContent.includes("My Outline"))
        );
      })
    );
    await dialogAfter.dispose();
    await page.keyboard.press("Escape");
    await waitForDialogClosed(page, "Templates");
  }
);

flow(
  "realtime across two real tabs: live content, live history, live library, theme sync + reload persistence",
  async ({ context, page: pageA, errors }) => {
    await createFirstDocument(pageA);
    trace("doc created in tab A");
    await setEditor(pageA, "# Shared draft\n\nFrom tab A");
    await waitForSaved(pageA);
    trace("first draft saved");

    // Tab B opens the same origin/profile → same IndexedDB + active document.
    const pageB = await openPage(context, errors, { label: "tabB" });
    trace("tab B opened");
    await pageB.waitForSelector("textarea.editor");
    await waitForEditorValue(pageB, "# Shared draft\n\nFrom tab A");
    await waitForPreviewHeading(pageB, "Shared draft");
    trace("tab B loaded the shared draft");

    // Tab B opens live history; tab A edits + saves a manual snapshot.
    await pageB.bringToFront();
    await clickByText(pageB, "header button", "History");
    const sheetB = await sheetHandle(pageB);
    trace("tab B history open");
    await waitFor(
      "tab B to show the live autosave row",
      () =>
        sheetB.evaluate(el =>
          Array.from(el.querySelectorAll(".history-row")).some(row =>
            row.textContent.includes("Shared draft")
          )
        ),
      { timeout: 10_000 }
    );
    trace("tab B saw autosave row");

    await pageA.bringToFront();
    await setEditor(pageA, "# Shared draft v2\n\nFrom tab A");
    await waitForSaved(pageA);
    await pressMod(pageA, "Enter");
    await waitForToast(pageA, "Version saved");
    trace("tab A manual snapshot saved");

    // Tab B's open history drawer updates live (BroadcastChannel + liveQuery).
    // The edit and the manual save land inside the autosave coalesce window, so
    // the single row is promoted from Autosave to Manual save in place.
    await waitFor(
      "tab B history to receive the manual snapshot live",
      () =>
        sheetB.evaluate(el => {
          const rows = Array.from(el.querySelectorAll(".history-row"));
          return (
            rows.length === 1 &&
            rows[0].textContent.includes("Manual save") &&
            rows[0].textContent.includes("Shared draft v2") &&
            rows[0].querySelector(".chip--active") !== null
          );
        }),
      { timeout: 10_000 }
    );
    trace("tab B history reflected manual save");
    await sheetB.dispose();
    await pageB.bringToFront();
    await closeHistorySheet(pageB);
    trace("tab B history closed");

    // Tab B receives the edited content live as well.
    await waitForEditorValue(pageB, "# Shared draft v2\n\nFrom tab A");
    trace("tab B editor updated live");

    // Tab B creates a document → both libraries update live.
    await pageB.bringToFront();
    await clickByText(pageB, ".library-head button", "New document");
    trace("tab B clicked new document");
    await waitFor(
      "both tabs to list two documents",
      async () => {
        const [a, b] = await Promise.all([
          pageA.evaluate(() => ({
            count: document.querySelectorAll(".doc-item").length,
            label: document
              .querySelector(".library-count")
              ?.textContent?.trim(),
          })),
          pageB.evaluate(() => ({
            count: document.querySelectorAll(".doc-item").length,
            label: document
              .querySelector(".library-count")
              ?.textContent?.trim(),
          })),
        ]);
        return (
          a.count === 2 &&
          b.count === 2 &&
          a.label === "2 documents" &&
          b.label === "2 documents"
        );
      },
      { timeout: 10_000 }
    );
    trace("both libraries list two documents");
    await waitForEditorValue(pageB, "");
    await waitForSaved(pageB);
    // The active-document preference is shared live: tab A opens the same new
    // blank document without a reload.
    await waitForEditorValue(pageA, "");
    await waitForPreviewHeading(pageA, "");
    trace("tab B new blank doc saved");

    // Theme toggle in tab A propagates to tab B and the localStorage mirror.
    await pageA.bringToFront();
    await pageA.click('button[aria-label="Switch to dark theme"]');
    trace("clicked dark theme in tab A");
    await waitFor(
      "dark theme in both tabs + mirror",
      async () => {
        const [a, b] = await Promise.all([
          pageA.evaluate(() => ({
            dark: document.documentElement.classList.contains("dark"),
            mirror: localStorage.getItem("theme"),
          })),
          pageB.evaluate(() => ({
            dark: document.documentElement.classList.contains("dark"),
            mirror: localStorage.getItem("theme"),
          })),
        ]);
        return a.dark && b.dark && a.mirror === "dark" && b.mirror === "dark";
      },
      { timeout: 10_000 }
    );

    // Toggle back to light from tab B, then dark again from tab B.
    await pageB.bringToFront();
    await pageB.click('button[aria-label="Switch to light theme"]');
    await waitFor(
      "light theme in both tabs",
      async () => {
        const [a, b] = await Promise.all([
          pageA.evaluate(() =>
            document.documentElement.classList.contains("dark")
          ),
          pageB.evaluate(() =>
            document.documentElement.classList.contains("dark")
          ),
        ]);
        return a === false && b === false;
      },
      { timeout: 10_000 }
    );
    await pageB.click('button[aria-label="Switch to dark theme"]');
    await waitFor(
      "dark theme restored in both tabs",
      async () => {
        const [a, b] = await Promise.all([
          pageA.evaluate(() =>
            document.documentElement.classList.contains("dark")
          ),
          pageB.evaluate(() =>
            document.documentElement.classList.contains("dark")
          ),
        ]);
        return a === true && b === true;
      },
      { timeout: 10_000 }
    );
    // The DOM toggles optimistically before the IndexedDB write commits; wait
    // for the persisted preference so the reload exercises stored state.
    await waitFor(
      "dark theme preference persisted to IndexedDB",
      async () => (await readStoredThemePreference(pageB)) === "dark",
      { timeout: 10_000 }
    );

    // Reload tab B: theme + 2-document library persist.
    trace("theme toggles propagated");
    await pageB.reload({ waitUntil: "domcontentloaded" });
    trace("tab B reloaded");
    await pageB.waitForSelector("textarea.editor");
    assert.equal(
      await pageB.evaluate(() =>
        document.documentElement.classList.contains("dark")
      ),
      true,
      "theme should apply on reload"
    );
    await waitForText(pageB, ".library-count", "2 documents");
    trace("tab B library count after reload ok");

    // Reload tab A: dark theme persists, the active blank document survives,
    // and selecting the earlier draft still restores its saved content.
    await pageA.bringToFront();
    trace("tab A brought to front");
    await pageA.reload({ waitUntil: "domcontentloaded" });
    trace("tab A reloaded");
    await pageA.waitForSelector("textarea.editor");
    await waitForEditorValue(pageA, "");
    assert.equal(
      await pageA.evaluate(() =>
        document.documentElement.classList.contains("dark")
      ),
      true
    );
    await waitForText(pageA, ".library-count", "2 documents");
    const draftCard = await waitForHandle(pageA, ".doc-item", "7 words");
    await clickHandle(draftCard);
    await draftCard.dispose();
    await waitForEditorValue(pageA, "# Shared draft v2\n\nFrom tab A");
    await waitForPreviewHeading(pageA, "Shared draft v2");
    trace("tab A reload checks ok");
  }
);

flow(
  "keyboard shortcuts: Ctrl+D export, Ctrl+P print, Ctrl+Enter manual version, ignored behind modals",
  async ({ page }) => {
    await createFirstDocument(page);
    await setEditor(page, "# Shortcut doc\n\nBody");
    await waitForSaved(page);
    await page.evaluate(() => {
      window.__printCalls = 0;
      window.print = () => {
        window.__printCalls += 1;
      };
    });

    // Ctrl+D opens the DOCX export dialog.
    await pressMod(page, "d");
    await waitForDialog(page, "Export DOCX");

    // Ctrl+P is ignored while a modal is open.
    await pressMod(page, "p");
    await sleep(200);
    assert.equal(await page.evaluate(() => window.__printCalls), 0);
    assert.equal(await dialogOpen(page, "Export DOCX"), true);

    await page.keyboard.press("Escape");
    await waitForDialogClosed(page, "Export DOCX");

    // Ctrl+P calls window.print and shows guidance.
    await pressMod(page, "p");
    await waitFor(
      "window.print to be called",
      async () => (await page.evaluate(() => window.__printCalls)) === 1
    );
    await waitForToast(page, "Print dialog opened — choose Save as PDF");

    // Ctrl+Enter saves a manual version of the latest edit.
    await setEditor(page, "# Shortcut doc\n\nBody edited");
    await waitForSaved(page);
    await pressMod(page, "Enter");
    await waitForToast(page, "Version saved");
    await clickByText(page, "header button", "History");
    const sheet = await sheetHandle(page);
    await waitFor("manual snapshot row from Ctrl+Enter", () =>
      sheet.evaluate(el => {
        const row = el.querySelector(".history-row");
        return Boolean(
          row &&
          row.textContent.includes("Manual save") &&
          row.textContent.includes("Shortcut doc") &&
          row.querySelector(".chip--active") !== null
        );
      })
    );
    await sheet.dispose();
    await closeHistorySheet(page);
  }
);

flow(
  "PDF/print: hides app chrome, forces light paper palette in dark mode, obeys A4 @page",
  async ({ page, downloadsDir }) => {
    await createFirstDocument(page);
    await mkdir(downloadsDir, { recursive: true });
    const content = [
      "# Print check",
      "",
      "A paragraph with **bold** text and a table.",
      "",
      "| Column A | Column B |",
      "| --- | --- |",
      "| 1 | 2 |",
      "",
      "```js",
      "const printed = true;",
      "```",
    ].join("\n");
    await setEditor(page, content);
    await waitForSaved(page);
    await waitForPreviewHeading(page, "Print check");

    // Enable dark mode to prove print still uses the light paper palette.
    await page.click('button[aria-label="Switch to dark theme"]');
    await waitForFunction(
      page,
      () => document.documentElement.classList.contains("dark"),
      [],
      { description: "dark theme enabled" }
    );

    // Export → Export PDF calls window.print() and shows a toast.
    await page.evaluate(() => {
      window.__printCalls = 0;
      window.print = () => {
        window.__printCalls += 1;
      };
    });
    await openHeaderMenu(page, "Export PDF");
    await waitFor(
      "window.print to be called by Export PDF",
      async () => (await page.evaluate(() => window.__printCalls)) === 1
    );
    await waitForToast(page, "Print dialog opened — choose Save as PDF");

    // Emulate print media and inspect the actual computed layout.
    await page.emulateMediaType("print");
    await sleep(150);
    const printStyles = await page.evaluate(() => {
      const style = selector => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const cs = getComputedStyle(el);
        return {
          display: cs.display,
          visibility: cs.visibility,
          color: cs.color,
          backgroundColor: cs.backgroundColor,
          backgroundImage: cs.backgroundImage,
          boxShadow: cs.boxShadow,
          padding: cs.padding,
          borderTopWidth: cs.borderTopWidth,
        };
      };
      return {
        darkClass: document.documentElement.classList.contains("dark"),
        topbar: style(".topbar"),
        library: style(".library"),
        editorPane: style(".editor-pane"),
        workspaceIntro: style(".workspace-intro"),
        workspaceFooter: style(".workspace-footer"),
        paneHead: style(".preview-pane .pane-head"),
        appShell: style(".app-shell"),
        previewPane: style(".preview-pane"),
        paper: style(".paper"),
        paperHeading: style(".paper h1"),
        paperTableHead: style(".paper th"),
        paperPre: style(".paper pre"),
      };
    });
    assert.equal(printStyles.darkClass, true);
    for (const hidden of [
      "topbar",
      "library",
      "editorPane",
      "workspaceIntro",
      "workspaceFooter",
      "paneHead",
    ]) {
      assert.equal(
        printStyles[hidden]?.display,
        "none",
        `${hidden} must be hidden in print media`
      );
    }
    assert.equal(printStyles.appShell?.backgroundColor, "rgb(255, 255, 255)");
    assert.equal(printStyles.appShell?.backgroundImage, "none");
    assert.equal(printStyles.paper?.display, "block");
    assert.equal(printStyles.paper?.color, "rgb(23, 23, 23)");
    assert.equal(printStyles.paper?.backgroundColor, "rgb(255, 255, 255)");
    assert.equal(printStyles.paper?.boxShadow, "none");
    assert.equal(printStyles.paper?.padding, "0px");
    assert.equal(printStyles.paperHeading?.color, "rgb(23, 23, 23)");
    assert.equal(
      printStyles.paperTableHead?.backgroundColor,
      "rgb(243, 243, 241)"
    );
    assert.equal(printStyles.paperTableHead?.color, "rgb(23, 23, 23)");
    assert.equal(printStyles.paperPre?.backgroundColor, "rgb(243, 243, 241)");
    assert.equal(printStyles.paperPre?.color, "rgb(23, 23, 23)");
    assert.equal(printStyles.paperPre?.backgroundImage, "none");
    assert.equal(printStyles.previewPane?.borderTopWidth, "0px");
    assert.equal(printStyles.previewPane?.boxShadow, "none");

    // Produce a real PDF via CDP with CSS page size → A4 MediaBox.
    const cdp = await page.createCDPSession();
    const printed = await cdp.send("Page.printToPDF", {
      preferCSSPageSize: true,
      printBackground: true,
    });
    await cdp.detach();
    const pdf = Buffer.from(printed.data, "base64");
    assert.equal(pdf.subarray(0, 5).toString("latin1"), "%PDF-");
    assert.ok(pdf.length > 5_000, `PDF too small (${pdf.length} bytes)`);
    const mediaBox = pdf
      .toString("latin1")
      .match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
    assert.ok(mediaBox, "PDF should contain a MediaBox");
    const width = Number(mediaBox[1]);
    const height = Number(mediaBox[2]);
    assert.ok(
      Math.abs(width - 595.28) < 2.5 && Math.abs(height - 841.89) < 2.5,
      `expected A4 MediaBox 595.28x841.89, got ${width}x${height}`
    );
    const pageCount = (pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? [])
      .length;
    assert.ok(
      pageCount >= 1 && pageCount <= 3,
      `unexpected PDF page count ${pageCount}`
    );
    const pdfPath = path.join(downloadsDir, "print-check.pdf");
    await writeFile(pdfPath, pdf);

    // Leaving print media restores the dark screen workspace.
    await page.emulateMediaType("screen");
    await sleep(100);
    const screenState = await page.evaluate(() => {
      const paper = document.querySelector(".paper");
      const topbar = document.querySelector(".topbar");
      return {
        topbarDisplay: getComputedStyle(topbar).display,
        paperColor: getComputedStyle(paper).color,
        paperBackground: getComputedStyle(paper).backgroundColor,
      };
    });
    assert.equal(screenState.topbarDisplay, "flex");
    assert.equal(screenState.paperColor, "rgb(245, 245, 245)");
    assert.equal(screenState.paperBackground, "rgb(37, 37, 37)");
  }
);

flow(
  "multi-document library: flush pending edit on switch, rename, delete cascade, active fallback",
  async ({ page }) => {
    await createFirstDocument(page);
    await setEditor(page, "# Project plan\n\nAlpha");
    await waitForSaved(page);
    await waitForPreviewHeading(page, "Project plan");

    // Rename the first document through its actions menu.
    await clickInScope(
      await page.$(".library"),
      'button[aria-label="Actions for Untitled document"]',
      "Actions for Untitled document",
      "document actions button"
    );
    await clickByText(page, '[role="menuitem"]', "Rename", { timeout: 5_000 });
    await waitForDialog(page, "Rename document");
    assert.equal(
      await page.$eval("#prompt-dialog-input", el => el.value),
      "Untitled document"
    );
    await setFieldValue(page, "#prompt-dialog-input", "Project plan");
    await clickDialogButton(page, "Rename document", "Save title");
    await waitForDialogClosed(page, "Rename document");
    await waitForToast(page, "Document renamed");
    await waitForText(page, ".doc-title", "Project plan");

    // Create a second blank document.
    await clickByText(page, ".library-head button", "New document");
    await waitForText(page, ".library-count", "2 documents");
    await waitForEditorValue(page, "");
    await waitForText(page, ".paper", "Your document will appear here");

    // Pending edit on doc 2 + immediate switch back to doc 1 flushes doc 2.
    await setEditor(page, "# Second draft\n\nBeta");
    await clickByText(page, ".library-list .doc-select", "Project plan");
    await waitForEditorValue(page, "# Project plan\n\nAlpha");
    await waitForPreviewHeading(page, "Project plan");
    await sleep(700); // allow the background flush write to settle

    // Switch back to doc 2: the flushed edit is there.
    await clickByText(page, ".library-list .doc-select", "Untitled document");
    await waitForEditorValue(page, "# Second draft\n\nBeta");
    await waitForPreviewHeading(page, "Second draft");

    // Delete doc 2 (active): active falls back to "Project plan".
    await page.click('button[aria-label="Actions for Untitled document"]');
    await clickByText(page, '[role="menuitem"]', "Delete", { timeout: 5_000 });
    await waitForDialog(page, "Delete “Untitled document”?");
    await clickDialogButton(
      page,
      "Delete “Untitled document”?",
      "Delete document"
    );
    await waitForDialogClosed(page, "Delete “Untitled document”?");
    await waitForToast(page, "Deleted “Untitled document”");
    await waitForText(page, ".library-count", "1 document");
    assert.equal(await page.$$eval(".doc-item", els => els.length), 1);
    await waitForEditorValue(page, "# Project plan\n\nAlpha");
    await waitForPreviewHeading(page, "Project plan");
    assert.equal(await textOf(page, ".doc-title"), "Project plan");

    // Reload confirms delete + fallback persisted.
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("textarea.editor");
    await waitForEditorValue(page, "# Project plan\n\nAlpha");
    await waitForText(page, ".library-count", "1 document");
  }
);

flow(
  "library pagination: 23 documents show 20 then 'Show more (3)'",
  async ({ page }) => {
    await createFirstDocument(page);
    for (let count = 2; count <= 23; count += 1) {
      await clickByText(page, ".library-head button", "New document");
      await waitFor(
        `library count ${count}`,
        () =>
          page.evaluate(
            expected =>
              document.querySelector(".library-count")?.textContent?.trim() ===
                `${expected} documents` &&
              document
                .querySelector(".saved")
                ?.textContent?.includes("Saved locally"),
            count
          ),
        { timeout: 10_000 }
      );
    }
    assert.equal(await page.$$eval(".doc-item", els => els.length), 20);
    assert.equal(await textOf(page, ".library-count"), "23 documents");
    const showMore = await findHandle(
      page,
      ".library-list button",
      "Show more (3)"
    );
    assert.ok(showMore, "Show more (3) button should be visible");
    await clickHandle(showMore);
    await showMore.dispose();
    await waitFor("all 23 documents after Show more", () =>
      page.evaluate(() => document.querySelectorAll(".doc-item").length === 23)
    );
    assert.equal(
      await page.$$eval(
        ".library-list button",
        els => els.filter(el => el.textContent.includes("Show more")).length
      ),
      0
    );
  }
);

flow(
  "accessibility: accessible names, labelled fields, dialog focus trap + focus restore",
  async ({ page }) => {
    await createFirstDocument(page);
    await setEditor(
      page,
      "# Accessible doc\n\n[Safe link](https://example.com)"
    );
    await waitForSaved(page);
    await waitForPreviewHeading(page, "Accessible doc");

    const audit = await page.evaluate(() => {
      const visible = el => {
        const rect = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return rect.width > 0 && rect.height > 0 && cs.visibility !== "hidden";
      };
      const norm = value => (value ?? "").replace(/\s+/g, " ").trim();
      const accessibleName = el => {
        const labelledBy = el.getAttribute("aria-labelledby");
        const fromIds = labelledBy
          ? labelledBy
              .split(/\s+/)
              .map(id => document.getElementById(id)?.textContent ?? "")
              .join(" ")
          : "";
        return norm(
          el.getAttribute("aria-label") ||
            fromIds ||
            el.textContent ||
            el.getAttribute("title") ||
            ""
        );
      };
      const buttons = Array.from(document.querySelectorAll("button")).filter(
        visible
      );
      const unnamedButtons = buttons.filter(btn => !accessibleName(btn)).length;
      const fields = Array.from(
        document.querySelectorAll("input:not([type=hidden]), textarea, select")
      ).filter(visible);
      const unlabelledFields = fields.filter(field => {
        const labels = field.labels ? Array.from(field.labels) : [];
        return !(
          labels.some(label => norm(label.textContent)) ||
          norm(field.getAttribute("aria-label")) ||
          field.getAttribute("aria-labelledby")
        );
      }).length;
      const links = Array.from(document.querySelectorAll("a")).filter(visible);
      return {
        buttonCount: buttons.length,
        unnamedButtons,
        fieldCount: fields.length,
        unlabelledFields,
        linksWithoutText: links.filter(
          link => !norm(link.textContent) && !link.getAttribute("aria-label")
        ).length,
        landmarks: {
          header: document.querySelectorAll("header").length,
          main: document.querySelectorAll("main").length,
          sections: document.querySelectorAll(
            "section[aria-label], section[aria-labelledby]"
          ).length,
        },
        liveRegions: document.querySelectorAll(
          '[aria-live], [role="status"], [role="alert"]'
        ).length,
        editorAria: document
          .querySelector("textarea.editor")
          ?.getAttribute("aria-label"),
        libraryLabelled: Boolean(
          document.querySelector("section.library[aria-labelledby]")
        ),
        htmlLang: document.documentElement.lang,
        imgWithoutAlt: Array.from(document.querySelectorAll("img")).filter(
          img => !img.hasAttribute("alt")
        ).length,
      };
    });
    assert.ok(audit.buttonCount > 0);
    assert.equal(
      audit.unnamedButtons,
      0,
      "every visible button needs an accessible name"
    );
    assert.ok(audit.fieldCount > 0);
    assert.equal(
      audit.unlabelledFields,
      0,
      "every visible field needs a label"
    );
    assert.equal(audit.linksWithoutText, 0);
    assert.equal(audit.landmarks.header, 1);
    assert.equal(audit.landmarks.main, 1);
    assert.ok(audit.landmarks.sections >= 3);
    assert.ok(audit.liveRegions >= 1);
    assert.equal(audit.editorAria, "Markdown source");
    assert.equal(audit.libraryLabelled, true);
    assert.equal(audit.htmlLang, "en");
    assert.equal(audit.imgWithoutAlt, 0);

    // Dialog: focus moves inside, is trapped, Escape closes, focus returns to trigger.
    const templatesTrigger = await findHandle(
      page,
      "header button",
      "Templates"
    );
    await clickHandle(templatesTrigger);
    await waitForDialog(page, "Templates");
    const dialogFocus = await page.evaluate(() => {
      const content = document.querySelector('[role="dialog"]');
      const active = document.activeElement;
      return {
        inside: Boolean(content && active && content.contains(active)),
        ariaModal: content?.getAttribute("aria-modal"),
        labelled: Boolean(content?.getAttribute("aria-labelledby")),
        described: Boolean(content?.getAttribute("aria-describedby")),
        role: content?.getAttribute("role"),
      };
    });
    assert.deepEqual(dialogFocus, {
      inside: true,
      ariaModal: "true",
      labelled: true,
      described: true,
      role: "dialog",
    });

    // Tab cycles within the dialog (focus trap).
    const seenInDialog = [];
    for (let index = 0; index < 6; index += 1) {
      await page.keyboard.press("Tab");
      seenInDialog.push(
        await page.evaluate(() => {
          const content = document.querySelector('[role="dialog"]');
          return Boolean(
            content &&
            document.activeElement &&
            content.contains(document.activeElement)
          );
        })
      );
    }
    assert.ok(
      seenInDialog.every(Boolean),
      "Tab focus must stay inside the modal dialog"
    );

    await page.keyboard.press("Escape");
    await waitForDialogClosed(page, "Templates");
    await waitFor(
      "focus to return to the Templates trigger",
      () =>
        page.evaluate(() => {
          const active = document.activeElement;
          return Boolean(
            active &&
            active.closest("header") &&
            (active.textContent ?? "").includes("Templates")
          );
        }),
      { timeout: 5_000 }
    );
    await templatesTrigger.dispose();

    // History sheet: focus moves inside, close button has a label, Escape closes.
    await clickByText(page, "header button", "History");
    const sheet = await sheetHandle(page);
    const sheetFocus = await page.evaluate(() => {
      const content = document.querySelector('[data-slot="sheet-content"]');
      return {
        inside: Boolean(
          content &&
          document.activeElement &&
          content.contains(document.activeElement)
        ),
        closeLabel: content
          ?.querySelector('[data-slot="sheet-close"]')
          ?.getAttribute("aria-label"),
        ariaModal: content?.getAttribute("aria-modal"),
      };
    });
    assert.deepEqual(sheetFocus, {
      inside: true,
      closeLabel: "Close history",
      ariaModal: "true",
    });
    await sheet.dispose();
    await page.keyboard.press("Escape");
    await waitForSheetClosed(page);
  }
);

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const options = { filter: null };
  for (const arg of argv) {
    if (arg.startsWith("--filter="))
      options.filter = arg.slice("--filter=".length);
  }
  return options;
}

async function main() {
  const { filter } = parseArgs(process.argv.slice(2));
  const selected = flows.filter(
    f => !filter || f.name.toLowerCase().includes(filter.toLowerCase())
  );
  if (selected.length === 0) {
    throw new Error(`No flows match filter "${filter}"`);
  }

  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "docforge-e2e-"));
  downloadsRoot = path.join(tempRoot, "downloads");
  fixtures = await createFixtures(path.join(tempRoot, "fixtures"));

  let server;
  let browser;
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    try {
      if (browser) await browser.close();
    } catch {
      // Ignore.
    }
    try {
      if (server) await server.stop();
    } catch {
      // Ignore.
    }
  };
  process.once("SIGINT", async () => {
    await shutdown();
    process.exit(130);
  });

  console.log(`DocForge real-browser E2E — Chromium via puppeteer-core`);
  console.log(`Build preview: starting…`);
  server = await startPreviewServer();
  baseUrl = server.url;
  console.log(`Preview ready at ${baseUrl}`);
  browser = await launchBrowser();
  console.log(`Browser: ${await browser.version()}`);
  console.log("");

  const results = [];
  let failures = 0;
  try {
    for (const [index, item] of selected.entries()) {
      const label = `[${String(index + 1).padStart(2, "0")}/${String(selected.length).padStart(2, "0")}]`;
      const flowDownloads = path.join(downloadsRoot, `flow-${index + 1}`);
      const context = await browser.createBrowserContext();
      await context.setDownloadBehavior({
        policy: "allow",
        downloadPath: flowDownloads,
      });
      await mkdir(flowDownloads, { recursive: true });
      const errors = [];
      const startedAt = Date.now();
      let page = null;
      process.stdout.write(`${label} RUN  ${item.name}\n`);
      try {
        page = await openPage(context, errors, { label: "main" });
        const timeout = (async () => {
          await sleep(75_000);
          throw new Error("Flow exceeded 75s watchdog timeout");
        })();
        await Promise.race([
          item.fn({ context, page, errors, downloadsDir: flowDownloads }),
          timeout,
        ]);
        assert.deepEqual(
          errors,
          [],
          `browser errors were reported:\n${errors.join("\n")}`
        );
        const ms = Date.now() - startedAt;
        results.push({ name: item.name, status: "PASS", ms });
        console.log(`${label} PASS ${item.name} (${ms} ms)`);
      } catch (error) {
        failures += 1;
        const ms = Date.now() - startedAt;
        results.push({ name: item.name, status: "FAIL", ms, error });
        console.log(`${label} FAIL ${item.name} (${ms} ms)`);
        console.log(
          `        ${String(error?.stack ?? error)
            .split("\n")
            .join("\n        ")}`
        );
        if (page) {
          const screenshotDir = path.join(os.tmpdir(), "docforge-e2e-failures");
          await mkdir(screenshotDir, { recursive: true }).catch(() => {});
          const screenshotPath = path.join(
            screenshotDir,
            `flow-${index + 1}.png`
          );
          await page
            .screenshot({ path: screenshotPath, fullPage: true })
            .catch(() => {});
          console.log(`        Screenshot: ${screenshotPath}`);
          const body = await page
            .evaluate(() => document.body.innerText.slice(0, 1200))
            .catch(() => "");
          console.log(
            `        Page text: ${JSON.stringify(body.slice(0, 600))}`
          );
        }
        console.log("");
      } finally {
        await context.close().catch(() => {});
      }
    }
  } finally {
    await shutdown();
    if (process.env.KEEP_E2E_TMP !== "1") {
      await rm(tempRoot, { recursive: true, force: true }).catch(() => {});
    } else {
      console.log(`Kept temp artifacts at ${tempRoot}`);
    }
  }

  console.log("");
  console.log(
    "──────────────────────────────────────────────────────────────────────"
  );
  console.log("Real-browser E2E summary");
  console.log(
    "──────────────────────────────────────────────────────────────────────"
  );
  for (const result of results) {
    console.log(
      `${result.status === "PASS" ? "✔" : "✘"} ${result.status}  ${String(result.ms).padStart(6)} ms  ${result.name}`
    );
  }
  console.log(
    "──────────────────────────────────────────────────────────────────────"
  );
  console.log(
    `${results.length - failures}/${results.length} flows passed${failures ? ` — ${failures} FAILED` : ""}`
  );
  if (failures > 0) process.exitCode = 1;
}

main().catch(error => {
  console.error("E2E runner crashed:", error);
  process.exitCode = 1;
});
