// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import JSZip from "jszip";
import App from "@/App";
import { STORAGE_VERSION } from "@/config/constants";
import {
  getDefaultDatabase,
  initializeDefaultRepositories,
  resetDefaultDatabaseForTests,
} from "@/services/repositoryService";
import type {
  PreferencesRepository,
  Repositories,
} from "@/services/repositories/types";
import type {
  DocumentRecord,
  PreferenceKey,
  PreferenceValues,
} from "@/types/docforge";
import { AppError } from "@/utils/errors";

const { downloadBlobMock, toastMock } = vi.hoisted(() => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    message: vi.fn(),
  });
  return { downloadBlobMock: vi.fn(), toastMock: toast };
});

vi.mock("@/utils/download", () => ({ downloadBlob: downloadBlobMock }));
vi.mock("sonner", () => ({ toast: toastMock, Toaster: () => null }));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

let container: HTMLDivElement;
let root: Root | null = null;
let repositories: Repositories;
let printSpy: ReturnType<typeof vi.fn>;
let writeTextSpy: ReturnType<typeof vi.fn>;
let originalPrint: PropertyDescriptor | undefined;
let originalClipboard: PropertyDescriptor | undefined;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function settle(ms = 0): Promise<void> {
  await act(async () => {
    await sleep(ms);
  });
}

async function waitFor<T>(
  assertion: () => T | Promise<T>,
  timeout = 5000,
  interval = 20
): Promise<T> {
  const startedAt = Date.now();
  let lastError: unknown;
  for (;;) {
    try {
      return await assertion();
    } catch (error) {
      lastError = error;
    }
    if (Date.now() - startedAt >= timeout) break;
    await settle(interval);
  }
  throw lastError instanceof Error ? lastError : new Error("waitFor timed out");
}

function q<T extends Element = HTMLElement>(
  selector: string,
  scope: ParentNode | null = document
): T | null {
  return scope?.querySelector<T>(selector) ?? null;
}

function qa<T extends Element = HTMLElement>(
  selector: string,
  scope: ParentNode | null = document
): T[] {
  return scope ? Array.from(scope.querySelectorAll<T>(selector)) : [];
}

function text(element: Element | null | undefined): string {
  return element?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

function matchesLabel(element: Element, label: string | RegExp): boolean {
  const haystack = `${text(element)} ${element.getAttribute("aria-label") ?? ""}`;
  return typeof label === "string"
    ? haystack.includes(label)
    : label.test(haystack);
}

function button(
  label: string | RegExp,
  scope: ParentNode | null = document
): HTMLButtonElement | null {
  return (
    qa<HTMLButtonElement>("button", scope).find(candidate =>
      matchesLabel(candidate, label)
    ) ?? null
  );
}

async function click(element: Element | null | undefined): Promise<void> {
  if (!element) throw new Error("Cannot click: element not found");
  await act(async () => {
    (element as HTMLElement).click();
  });
}

async function pressPointerDown(element: Element | null | undefined) {
  if (!element) throw new Error("Cannot open menu: trigger not found");
  await act(async () => {
    element.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: "mouse",
      })
    );
  });
  await settle(30);
}

async function chooseMenuItem(label: string | RegExp): Promise<void> {
  let item: HTMLElement | null = null;
  await waitFor(() => {
    item =
      qa<HTMLElement>('[role="menuitem"]').find(candidate =>
        matchesLabel(candidate, label)
      ) ?? null;
    expect(item).toBeTruthy();
  });
  if (!item) throw new Error("Menu item not found");
  await act(async () => {
    (item as HTMLElement).click();
  });
  await settle(30);
}

async function openMenuAndChoose(
  trigger: Element | null | undefined,
  label: string | RegExp
): Promise<void> {
  await pressPointerDown(trigger);
  await chooseMenuItem(label);
}

async function pressModKey(key: string): Promise<void> {
  await act(async () => {
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
    );
  });
}

async function pressEscape(target: Element): Promise<void> {
  await act(async () => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      })
    );
  });
}

function setNativeValue(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string
): void {
  const prototype =
    element instanceof HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  if (!setter) throw new Error("Native value setter not found");
  setter.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

async function setTextarea(value: string): Promise<void> {
  const textarea = q<HTMLTextAreaElement>("textarea.editor");
  if (!textarea) throw new Error("Editor textarea is not mounted");
  await act(async () => {
    setNativeValue(textarea, value);
  });
}

async function setInputValue(
  input: HTMLInputElement | null,
  value: string
): Promise<void> {
  if (!input) throw new Error("Input not found");
  await act(async () => {
    setNativeValue(input, value);
  });
}

async function mountApp(initialRepositories?: Repositories): Promise<void> {
  root = createRoot(container);
  await act(async () => {
    root!.render(<App initialRepositories={initialRepositories} />);
  });
}

async function unmountApp(): Promise<void> {
  if (!root) return;
  const current = root;
  root = null;
  await act(async () => {
    current.unmount();
  });
}

async function seedDocument(
  content: string,
  title?: string
): Promise<DocumentRecord> {
  const doc = await repositories.documents.createDocument({ content, title });
  await repositories.preferences.setPreference("activeDocumentId", doc.id);
  return doc;
}

async function waitForEditor(): Promise<HTMLTextAreaElement> {
  let textarea: HTMLTextAreaElement | null = null;
  await waitFor(() => {
    textarea = q<HTMLTextAreaElement>("textarea.editor");
    expect(textarea).toBeTruthy();
  });
  if (!textarea) throw new Error("Editor textarea is not mounted");
  return textarea;
}

async function buildDocxBuffer(font = "Georgia"): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>`
  );
  zip.file(
    "word/styles.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/></w:rPr></w:rPrDefault></w:docDefaults>
</w:styles>`
  );
  return zip.generateAsync({ type: "arraybuffer" });
}

function docxFile(buffer: ArrayBuffer, name = "Thesis Template.docx"): File {
  return new File([buffer], name, { type: DOCX_MIME });
}

async function uploadDocxFile(input: HTMLInputElement, file: File): Promise<void> {
  Object.defineProperty(input, "files", {
    value: [file],
    configurable: true,
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

function dialogByTitle(title: string | RegExp): HTMLElement | null {
  const dialogs = qa('[role="dialog"]').filter(
    dialog =>
      matchesLabel(
        q('[data-slot="dialog-title"]', dialog) ?? dialog,
        title
      ) && text(q('[data-slot="dialog-title"]', dialog)) !== ""
  );
  return (
    dialogs.find(dialog => {
      const heading = text(q('[data-slot="dialog-title"]', dialog));
      return typeof title === "string"
        ? heading.includes(title)
        : title.test(heading);
    }) ?? null
  );
}

function sheet(): HTMLElement | null {
  return q('[data-slot="sheet-content"]');
}

beforeEach(async () => {
  vi.clearAllMocks();
  window.localStorage.clear();
  document.documentElement.classList.remove("dark");
  document.documentElement.style.colorScheme = "";
  await resetDefaultDatabaseForTests();
  repositories = await initializeDefaultRepositories();

  container = document.createElement("div");
  container.id = "docforge-test-root";
  document.body.appendChild(container);

  printSpy = vi.fn();
  originalPrint = Object.getOwnPropertyDescriptor(window, "print");
  Object.defineProperty(window, "print", {
    value: printSpy,
    configurable: true,
    writable: true,
  });

  writeTextSpy = vi.fn().mockResolvedValue(undefined);
  originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: writeTextSpy },
    configurable: true,
  });
});

afterEach(async () => {
  await unmountApp();
  container.remove();
  if (originalPrint) {
    Object.defineProperty(window, "print", originalPrint);
  } else {
    delete (window as unknown as { print?: unknown }).print;
  }
  if (originalClipboard) {
    Object.defineProperty(navigator, "clipboard", originalClipboard);
  } else {
    delete (navigator as unknown as { clipboard?: unknown }).clipboard;
  }
  await resetDefaultDatabaseForTests();
  document.documentElement.classList.remove("dark");
  vi.restoreAllMocks();
});

describe("DocForge app end-to-end flows", () => {
  it("opens the workspace with a default document on first visit, autosaves debounced edits, and survives a reload", async () => {
    await mountApp();
    const editor = await waitForEditor();

    // Visiting the home route goes straight to the workspace, never a separate
    // first-run/onboarding screen, with one real blank document ready to edit.
    expect(q("#first-run-heading")).toBeNull();
    expect(text(q(".workspace-intro h1"))).toContain("Turn messy AI output");
    expect(editor.value).toBe("");
    await waitFor(() => expect(qa(".doc-item")).toHaveLength(1));
    expect(text(q(".doc-title"))).toBe("Untitled document");
    expect(button("Templates", q("header"))?.disabled).toBe(false);
    expect(button("History", q("header"))?.disabled).toBe(false);
    expect(button("Export", q("header"))?.disabled).toBe(false);
    expect(window.localStorage.getItem("docforge:storage-version")).toBe(
      STORAGE_VERSION
    );
    const initialList = await repositories.documents.listDocuments();
    expect(initialList.total).toBe(1);
    expect(initialList.items[0]).toMatchObject({
      title: "Untitled document",
      content: "",
    });
    await waitFor(() =>
      expect(text(q(".saved"))).toContain("Saved locally")
    );

    // Rapid edits update the UI immediately and are written once, debounced.
    const finalContent = "# Hello world\n\nFirst paragraph with more";
    await setTextarea("# Hello world");
    await setTextarea("# Hello world\n\nFirst paragraph");
    await setTextarea(finalContent);
    expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toBe(finalContent);
    expect(text(q(".saved"))).toContain("Saving…");
    await waitFor(() =>
      expect(q(".paper h1")?.textContent).toBe("Hello world")
    );
    expect(text(q(".paper"))).toContain("First paragraph with more");

    await waitFor(
      () => expect(text(q(".saved"))).toContain("Saved locally"),
      4000
    );
    const list = await repositories.documents.listDocuments();
    expect(list.total).toBe(1);
    const savedDoc = list.items[0];
    expect(savedDoc.content).toBe(finalContent);
    expect(savedDoc.wordCount).toBe(finalContent.trim().split(/\s+/).length);
    expect(savedDoc.title).toBe("Untitled document");
    const versions = await getDefaultDatabase()
      .documentVersions.where("documentId")
      .equals(savedDoc.id)
      .toArray();
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      reason: "autosave",
      content: finalContent,
    });

    // "Reload": a new root against the same IndexedDB reopens the document.
    await unmountApp();
    await mountApp();
    await waitFor(() =>
      expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toBe(
        finalContent
      )
    );
    await waitFor(() =>
      expect(q(".paper h1")?.textContent).toBe("Hello world")
    );
    expect(text(q(".saved"))).toContain("Saved locally");
    expect(qa(".doc-item")).toHaveLength(1);
    expect(text(q(".doc-title"))).toBe("Untitled document");
  });

  it("loads the built-in sample into the default document and seeds built-in templates once", async () => {
    await mountApp();
    const textarea = await waitForEditor();
    await waitFor(() => expect(button("Load sample")).toBeTruthy());
    await click(button("Load sample"));
    await waitFor(() =>
      expect(textarea.value).toContain("# The hidden cost of context switching")
    );
    await waitFor(() =>
      expect(q(".paper h1")?.textContent).toBe(
        "The hidden cost of context switching"
      )
    );

    const list = await repositories.documents.listDocuments();
    expect(list.total).toBe(1);
    expect(list.items[0].title).toBe("Untitled document");
    const versions = await getDefaultDatabase()
      .documentVersions.where("documentId")
      .equals(list.items[0].id)
      .toArray();
    expect(versions[0]?.reason).toBe("template");

    const templates = await repositories.templates.listTemplates();
    const builtIns = templates.filter(template => template.kind === "builtin");
    expect(builtIns.map(template => template.name)).toEqual([
      "Starter sample",
      "Hydrogen atom",
      "Maxwell equations",
      "Fourier analysis",
    ]);
  });

  it("round-trips preview edits into Markdown and autosave with Done, Escape, and blur", async () => {
    const doc = await seedDocument("# Original\n\nBody text");
    await mountApp();
    await waitFor(() => expect(q(".paper h1")?.textContent).toBe("Original"));

    // Enter edit mode.
    await click(button("Edit preview"));
    await waitFor(() => expect(q("article.paper-editing")).toBeTruthy());
    const editable = q<HTMLElement>("article.paper-editing");
    expect(editable?.getAttribute("contenteditable")).toBe("true");
    expect(button("Done")).toBeTruthy();
    expect(button("Cancel")).toBeTruthy();

    // Done commits the edited HTML as Markdown and autosaves it.
    if (!editable) throw new Error("Editable preview missing");
    editable.querySelector("h1")!.textContent = "Edited heading";
    await click(button("Done"));
    await waitFor(() => expect(q("article.paper-editing")).toBeNull());
    expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toContain(
      "# Edited heading"
    );
    expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toContain(
      "Body text"
    );
    await waitFor(
      () => expect(text(q(".saved"))).toContain("Saved locally"),
      4000
    );
    await waitFor(async () => {
      const stored = await repositories.documents.getDocument(doc.id);
      expect(stored?.content).toContain("# Edited heading");
      expect(stored?.content).toContain("Body text");
    });
    await waitFor(() =>
      expect(q(".paper h1")?.textContent).toBe("Edited heading")
    );
    expect(toastMock.success).toHaveBeenCalledWith(
      "Preview changes synced to Markdown"
    );

    // Escape cancels the edit without touching Markdown.
    await click(button("Edit preview"));
    await waitFor(() => expect(q("article.paper-editing")).toBeTruthy());
    q("article.paper-editing")!.querySelector("h1")!.textContent =
      "Should not persist";
    await pressEscape(q("article.paper-editing")!);
    await waitFor(() => expect(q("article.paper-editing")).toBeNull());
    expect(q<HTMLTextAreaElement>("textarea.editor")?.value).not.toContain(
      "Should not persist"
    );
    expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toContain(
      "# Edited heading"
    );
    expect(q(".paper h1")?.textContent).toBe("Edited heading");

    // Blur commits the edit.
    await click(button("Edit preview"));
    await waitFor(() => expect(q("article.paper-editing")).toBeTruthy());
    q("article.paper-editing")!.querySelector("h1")!.textContent =
      "Blurred heading";
    await act(async () => {
      q("article.paper-editing")!.dispatchEvent(
        new FocusEvent("focusout", { bubbles: true, relatedTarget: null })
      );
    });
    await waitFor(() => expect(q("article.paper-editing")).toBeNull());
    expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toContain(
      "# Blurred heading"
    );
    await waitFor(
      () => expect(q(".paper h1")?.textContent).toBe("Blurred heading"),
      4000
    );
  });

  it("streams live version history, restores versions, and promotes manual snapshots", async () => {
    const doc = await repositories.documents.createDocument({
      content: "# First draft\n\nAlpha",
    });
    await repositories.documents.snapshotDocument(
      doc.id,
      "# Second draft\n\nBeta"
    );
    await repositories.preferences.setPreference("activeDocumentId", doc.id);
    await mountApp();
    await waitFor(() => expect(q(".paper h1")?.textContent).toBe("Second draft"));

    await click(button("History", q("header")));
    await waitFor(() => expect(sheet()).toBeTruthy());
    const rows = () => qa(".history-row", sheet()!);
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(text(rows()[0])).toContain("Manual save");
    expect(text(rows()[0])).toContain("Second draft");
    expect(text(rows()[0])).toContain("Current");
    expect(button("Restore", rows()[0])?.disabled).toBe(true);
    expect(text(rows()[1])).toContain("Created");
    expect(text(rows()[1])).toContain("First draft");
    const restoreButton = button("Restore", rows()[1]);
    expect(restoreButton?.disabled).toBe(false);

    // Restore → editor, preview, IndexedDB, and the open drawer update live.
    await click(restoreButton);
    await waitFor(
      () =>
        expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toBe(
          "# First draft\n\nAlpha"
        ),
      4000
    );
    await waitFor(() => expect(q(".paper h1")?.textContent).toBe("First draft"));
    await waitFor(() => expect(rows()).toHaveLength(3), 4000);
    expect(text(rows()[0])).toContain("Restored");
    expect(text(rows()[0])).toContain("First draft");
    expect(text(rows()[0])).toContain("Current");
    expect((await repositories.documents.getDocument(doc.id))?.content).toBe(
      "# First draft\n\nAlpha"
    );

    // A write from elsewhere (another tab / autosave) appends live.
    await repositories.documents.autosaveDocument(
      doc.id,
      "# External change\n\nGamma"
    );
    await waitFor(() => expect(rows()).toHaveLength(4), 4000);
    expect(text(rows()[0])).toContain("Autosave");
    expect(text(rows()[0])).toContain("External change");
    await waitFor(() =>
      expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toBe(
        "# External change\n\nGamma"
      )
    );

    // Saving a manual snapshot of identical content promotes the autosave row.
    await click(button("Save version now", sheet()!));
    await waitFor(() => expect(text(rows()[0])).toContain("Manual save"), 4000);
    expect(rows()).toHaveLength(4);
    expect(toastMock.success).toHaveBeenCalledWith("Version saved");

    // Saving again with nothing new reports that there is nothing to save.
    await click(button("Save version now", sheet()!));
    await waitFor(() =>
      expect(toastMock.info).toHaveBeenCalledWith(
        "No changes since the last saved version"
      )
    );
    expect(rows()).toHaveLength(4);

    await click(button("Close history", sheet()!));
    await waitFor(() => expect(sheet()).toBeNull());
  });

  it("copies the current Markdown and clears the document only after confirmation", async () => {
    const doc = await seedDocument("# Keep safe\n\nImportant text");
    await mountApp();
    await waitFor(() => expect(q(".paper h1")?.textContent).toBe("Keep safe"));

    await click(q('button[aria-label="Copy Markdown"]'));
    await waitFor(() =>
      expect(writeTextSpy).toHaveBeenCalledWith("# Keep safe\n\nImportant text")
    );

    // Cancel keeps the document intact.
    await click(q('button[aria-label="Clear document"]'));
    await waitFor(() => expect(dialogByTitle("Clear this document?")).toBeTruthy());
    await click(button("Cancel", dialogByTitle("Clear this document?")!));
    await waitFor(() => expect(dialogByTitle("Clear this document?")).toBeNull());
    expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toBe(
      "# Keep safe\n\nImportant text"
    );

    // Confirm clears the editor and records a restorable snapshot.
    await click(q('button[aria-label="Clear document"]'));
    const clearDialog = await waitFor(() => {
      const dialog = dialogByTitle("Clear this document?");
      expect(dialog).toBeTruthy();
      return dialog!;
    });
    await click(button("Clear document", clearDialog));
    await waitFor(() => expect(dialogByTitle("Clear this document?")).toBeNull(), 4000);
    await waitFor(() => expect(q(".paper .empty-state")).toBeTruthy(), 4000);
    expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toBe("");
    expect((await repositories.documents.getDocument(doc.id))?.content).toBe("");
    const versions = await getDefaultDatabase()
      .documentVersions.where("documentId")
      .equals(doc.id)
      .toArray();
    // The clear is recorded as its own snapshot and the prior content stays
    // available in history for restore.
    expect(
      versions.find(version => version.reason === "clear")?.content
    ).toBe("");
    expect(
      versions.find(version => version.reason === "initial")?.content
    ).toBe("# Keep safe\n\nImportant text");
  });

  it("exports a real DOCX through the export dialog with a sanitized file name", async () => {
    await seedDocument(
      "# Export me\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\nInline math $x^2$",
      "Lab: report 2026?"
    );
    await mountApp();
    await waitFor(() => expect(q(".paper h1")?.textContent).toBe("Export me"));

    await openMenuAndChoose(button("Export", q("header")), "Export DOCX");
    const dialog = await waitFor(() => {
      const found = dialogByTitle("Export DOCX");
      expect(found).toBeTruthy();
      return found!;
    });
    const nameInput = q<HTMLInputElement>("#export-filename", dialog);
    await waitFor(() => expect(nameInput?.value).toBe("Lab: report 2026?"));
    expect(text(q("#export-filename-hint", dialog))).toContain(
      "Lab report 2026.docx"
    );

    await setInputValue(nameInput, "Quarterly: notes* 2026?");
    expect(text(q("#export-filename-hint", dialog))).toContain(
      "Quarterly notes 2026.docx"
    );

    await click(button("Download DOCX", dialog));
    await waitFor(() => expect(downloadBlobMock).toHaveBeenCalledTimes(1), 10000);
    const [blob, filename] = downloadBlobMock.mock.calls[0] as [Blob, string];
    expect(filename).toBe("Quarterly notes 2026.docx");
    expect(blob.size).toBeGreaterThan(500);

    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const documentXml = await zip.file("word/document.xml")!.async("string");
    expect(documentXml).toContain("Export me");
    expect(documentXml).toContain("<w:tbl>");
    expect(documentXml).toMatch(/<m:oMath[ >]/);
    expect(zip.file("word/styles.xml")).toBeTruthy();

    await waitFor(() => expect(dialogByTitle("Export DOCX")).toBeNull(), 4000);
    expect(toastMock.success).toHaveBeenCalledWith("DOCX downloaded");
  });

  it("validates DOCX template uploads, applies the template font on export, and removes templates", async () => {
    await seedDocument("# Styled document\n\nBody");
    await mountApp();
    await waitFor(() => expect(q(".paper h1")?.textContent).toBe("Styled document"));

    await click(button("Templates", q("header")));
    const dialog = await waitFor(() => {
      const found = dialogByTitle("Templates");
      expect(found).toBeTruthy();
      return found!;
    });
    await waitFor(() =>
      expect(qa(".docx-options .radio-option", dialog)).toHaveLength(1)
    );
    let fileInput = q<HTMLInputElement>('input[type="file"]', dialog);
    expect(fileInput).toBeTruthy();

    // 1) Invalid upload → inline error, no template added, selection unchanged.
    await uploadDocxFile(
      fileInput!,
      new File(["definitely not a docx archive"], "broken.docx", {
        type: DOCX_MIME,
      })
    );
    await waitFor(
      () => expect(q(".inline-error", dialog)).toBeTruthy(),
      4000
    );
    expect(text(q(".inline-error", dialog))).toContain("valid DOCX archive");
    expect(qa(".docx-options .radio-option--row", dialog)).toHaveLength(0);
    expect(
      q<HTMLInputElement>(".docx-options input[type=radio]", dialog)?.checked
    ).toBe(true);
    expect(
      (await repositories.templates.listTemplates()).filter(
        template => template.kind === "docx"
      )
    ).toHaveLength(0);
    await click(button("Dismiss", dialog));
    await waitFor(() => expect(q(".inline-error", dialog)).toBeNull());

    // 2) Valid upload → font parsed, template stored and selected.
    fileInput = q<HTMLInputElement>('input[type="file"]', dialog);
    await uploadDocxFile(fileInput!, docxFile(await buildDocxBuffer("Georgia")));
    await waitFor(
      () => expect(qa(".radio-option--row", dialog)).toHaveLength(1),
      6000
    );
    const row = qa(".radio-option--row", dialog)[0];
    expect(text(row)).toContain("Thesis Template");
    expect(text(row)).toContain("Georgia");
    expect(text(row)).toContain("In use");
    expect(q<HTMLInputElement>('input[type="radio"]', row)?.checked).toBe(true);
    const storedTemplate = (
      await repositories.templates.listTemplates()
    ).find(template => template.kind === "docx");
    expect(storedTemplate).toMatchObject({
      name: "Thesis Template",
      docx: {
        fileName: "Thesis Template.docx",
        fontFamily: "Georgia",
      },
    });
    await waitFor(async () =>
      expect(
        await repositories.preferences.getPreference("activeDocxTemplateId")
      ).toBe(storedTemplate!.id)
    );

    // 3) Another invalid upload leaves the valid template and selection intact.
    fileInput = q<HTMLInputElement>('input[type="file"]', dialog);
    await uploadDocxFile(
      fileInput!,
      new File(["still not a docx"], "bad.docx", { type: "text/plain" })
    );
    await waitFor(
      () => expect(q(".inline-error", dialog)).toBeTruthy(),
      4000
    );
    expect(text(q(".inline-error", dialog))).toContain("Word .docx");
    expect(qa(".radio-option--row", dialog)).toHaveLength(1);
    expect(text(qa(".radio-option--row", dialog)[0])).toContain("In use");
    expect(
      (await repositories.templates.listTemplates()).filter(
        template => template.kind === "docx"
      )
    ).toHaveLength(1);
    await click(button("Dismiss", dialog));

    // The workspace reflects the active export style.
    await pressEscape(dialog);
    await waitFor(() => expect(dialogByTitle("Templates")).toBeNull());
    await waitFor(() =>
      expect(text(q(".intro-meta"))).toContain("WORD STYLE: THESIS TEMPLATE")
    );

    // 4) Export dialog reuses the template and the DOCX uses its font.
    await openMenuAndChoose(button("Export", q("header")), "Export DOCX");
    const exportDialog = await waitFor(() => {
      const found = dialogByTitle("Export DOCX");
      expect(found).toBeTruthy();
      return found!;
    });
    await waitFor(() =>
      expect(qa(".radio-option--row", exportDialog)).toHaveLength(1)
    );
    expect(text(qa(".radio-option--row", exportDialog)[0])).toContain("In use");
    await click(button("Download DOCX", exportDialog));
    await waitFor(() => expect(downloadBlobMock).toHaveBeenCalledTimes(1), 10000);
    const [blob] = downloadBlobMock.mock.calls[0] as [Blob, string];
    const exportedZip = await JSZip.loadAsync(await blob.arrayBuffer());
    const stylesXml = await exportedZip
      .file("word/styles.xml")!
      .async("string");
    expect(stylesXml).toContain("Georgia");
    await waitFor(() => expect(dialogByTitle("Export DOCX")).toBeNull(), 4000);

    // 5) Remove the template; selection falls back to the default font.
    await click(button("Templates", q("header")));
    const managerDialog = await waitFor(() => {
      const found = dialogByTitle("Templates");
      expect(found).toBeTruthy();
      return found!;
    });
    await waitFor(() =>
      expect(qa(".radio-option--row", managerDialog)).toHaveLength(1)
    );
    await click(
      q('button[aria-label="Remove Word template Thesis Template"]', managerDialog)
    );
    await waitFor(
      () => expect(qa(".radio-option--row", managerDialog)).toHaveLength(0),
      4000
    );
    expect(
      (await repositories.templates.listTemplates()).filter(
        template => template.kind === "docx"
      )
    ).toHaveLength(0);
    await waitFor(async () =>
      expect(
        await repositories.preferences.getPreference("activeDocxTemplateId")
      ).toBeNull()
    );
    expect(
      q<HTMLInputElement>(".docx-options input[type=radio]", managerDialog)
        ?.checked
    ).toBe(true);
  });

  it("saves the current document as a template, applies it, and deletes it", async () => {
    const doc = await seedDocument("# Saved source\n\nTemplate body");
    await mountApp();
    await waitFor(() => expect(q(".paper h1")?.textContent).toBe("Saved source"));

    await click(q('button[aria-label="Save current document as template"]'));
    let templatesDialog = await waitFor(() => {
      const found = dialogByTitle("Templates");
      expect(found).toBeTruthy();
      return found!;
    });
    await waitFor(() => expect(q("#template-name-input", templatesDialog)).toBeTruthy());

    // Empty name → inline validation error.
    await click(button("Save template", templatesDialog));
    await waitFor(() =>
      expect(text(q(".form-error", templatesDialog))).toContain(
        "Enter a template name."
      )
    );

    await setInputValue(
      q<HTMLInputElement>("#template-name-input", templatesDialog),
      "My Outline"
    );
    await click(button("Save template", templatesDialog));
    await waitFor(
      () =>
        expect(text(q(".form-success", templatesDialog))).toContain(
          "Saved “My Outline” as a template"
        ),
      4000
    );
    const myRow = () =>
      qa(".template-row", templatesDialog).find(row =>
        text(row).includes("My Outline")
      ) ?? null;
    await waitFor(() => expect(myRow()).toBeTruthy());
    expect(text(myRow())).toContain("Saved");
    expect(
      q('button[aria-label="Delete template My Outline"]', myRow()!)
    ).toBeTruthy();
    const sampleRow = qa(".template-row", templatesDialog).find(row =>
      text(row).includes("Starter sample")
    );
    expect(sampleRow).toBeTruthy();
    expect(
      q('button[aria-label^="Delete template"]', sampleRow!)
    ).toBeNull();
    expect(
      (await repositories.templates.listTemplates()).find(
        template => template.name === "My Outline"
      )
    ).toMatchObject({
      kind: "markdown",
      content: "# Saved source\n\nTemplate body",
    });

    // Close the dialog, change the document, then apply the saved template.
    await pressEscape(templatesDialog);
    await waitFor(() => expect(dialogByTitle("Templates")).toBeNull());
    await setTextarea("# Changed\n\nDifferent body");
    await waitFor(() => expect(q(".paper h1")?.textContent).toBe("Changed"));
    await waitFor(
      () => expect(text(q(".saved"))).toContain("Saved locally"),
      4000
    );

    await click(button("Templates", q("header")));
    templatesDialog = await waitFor(() => {
      const found = dialogByTitle("Templates");
      expect(found).toBeTruthy();
      return found!;
    });
    const useButton = await waitFor(() => {
      const found = q<HTMLButtonElement>(
        'button[aria-label="Use template My Outline"]',
        templatesDialog
      );
      expect(found).toBeTruthy();
      return found!;
    });
    await click(useButton);
    await waitFor(() => expect(dialogByTitle("Templates")).toBeNull(), 4000);
    await waitFor(() =>
      expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toBe(
        "# Saved source\n\nTemplate body"
      )
    );
    await waitFor(() =>
      expect(q(".paper h1")?.textContent).toBe("Saved source")
    );
    expect((await repositories.documents.getDocument(doc.id))?.content).toBe(
      "# Saved source\n\nTemplate body"
    );
    const versions = await getDefaultDatabase()
      .documentVersions.where("documentId")
      .equals(doc.id)
      .toArray();
    expect(
      versions.some(
        version =>
          version.reason === "template" &&
          version.content === "# Saved source\n\nTemplate body"
      )
    ).toBe(true);
    expect(toastMock.success).toHaveBeenCalledWith("Applied “My Outline”");

    // Delete the saved template through the nested confirmation dialog.
    await click(button("Templates", q("header")));
    templatesDialog = await waitFor(() => {
      const found = dialogByTitle("Templates");
      expect(found).toBeTruthy();
      return found!;
    });
    const deleteRowButton = await waitFor(() => {
      const found = q<HTMLButtonElement>(
        'button[aria-label="Delete template My Outline"]',
        templatesDialog
      );
      expect(found).toBeTruthy();
      return found!;
    });
    await click(deleteRowButton);
    const confirmDialog = await waitFor(() => {
      const found = dialogByTitle("Delete “My Outline”?");
      expect(found).toBeTruthy();
      return found!;
    });
    await click(button("Delete template", confirmDialog));
    await waitFor(() => expect(dialogByTitle("Delete “My Outline”?")).toBeNull(), 4000);
    await waitFor(
      () =>
        expect(
          qa(".template-row", templatesDialog).some(row =>
            text(row).includes("My Outline")
          )
        ).toBe(false),
      4000
    );
    expect(
      (await repositories.templates.listTemplates()).some(
        template => template.name === "My Outline"
      )
    ).toBe(false);

    await pressEscape(templatesDialog);
    await waitFor(() => expect(dialogByTitle("Templates")).toBeNull());
  });

  it("persists the theme across reloads and stays in sync across tabs and with IndexedDB", async () => {
    await mountApp();
    await waitForEditor();

    const darkToggle = () => q('button[aria-label="Switch to dark theme"]');
    const lightToggle = () => q('button[aria-label="Switch to light theme"]');
    expect(darkToggle()).toBeTruthy();
    expect(lightToggle()).toBeNull();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    await waitFor(async () =>
      expect(await repositories.preferences.getPreference("theme")).toBe("light")
    );

    // Toggle: optimistic UI, persisted preference, thin localStorage mirror.
    await click(darkToggle());
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(lightToggle()).toBeTruthy();
    expect(window.localStorage.getItem("theme")).toBe("dark");
    await waitFor(async () =>
      expect(await repositories.preferences.getPreference("theme")).toBe("dark")
    );

    // Reload: the mirror paints the stored theme immediately.
    await unmountApp();
    await mountApp();
    await waitForEditor();
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(lightToggle()).toBeTruthy();

    // storage-event fallback from another tab flips this tab.
    await act(async () => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "theme",
          newValue: "light",
          oldValue: "dark",
          storageArea: window.localStorage,
        })
      );
    });
    await waitFor(() =>
      expect(document.documentElement.classList.contains("dark")).toBe(false)
    );
    expect(darkToggle()).toBeTruthy();

    // A repository write (other tab via liveQuery/bus) drives the theme + mirror.
    await act(async () => {
      await repositories.preferences.setPreference("theme", "dark");
    });
    await waitFor(() =>
      expect(document.documentElement.classList.contains("dark")).toBe(true)
    );
    await waitFor(() =>
      expect(window.localStorage.getItem("theme")).toBe("dark")
    );

    // A failed write rolls the optimistic theme back and reports the error.
    vi.spyOn(repositories.preferences, "setPreference").mockRejectedValueOnce(
      new AppError("STORAGE_UNAVAILABLE", "Local storage is unavailable.")
    );
    await click(lightToggle());
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "Local storage is unavailable."
      )
    );
    await waitFor(() =>
      expect(document.documentElement.classList.contains("dark")).toBe(true)
    );
    expect(lightToggle()).toBeTruthy();
    expect(window.localStorage.getItem("theme")).toBe("dark");

    // Reload without the mirror: IndexedDB remains the source of truth.
    await unmountApp();
    window.localStorage.removeItem("theme");
    await mountApp();
    await waitFor(
      () =>
        expect(document.documentElement.classList.contains("dark")).toBe(true),
      4000
    );
    expect(lightToggle()).toBeTruthy();
    expect(window.localStorage.getItem("theme")).toBe("dark");
  });

  it("supports keyboard shortcuts for DOCX export, PDF print, and manual snapshots while ignoring them behind modals", async () => {
    const doc = await seedDocument("# Shortcut doc\n\nBody");
    await mountApp();
    await waitFor(() => expect(q(".paper h1")?.textContent).toBe("Shortcut doc"));

    // Mod+D opens the DOCX export dialog.
    await pressModKey("d");
    const exportDialog = await waitFor(() => {
      const found = dialogByTitle("Export DOCX");
      expect(found).toBeTruthy();
      return found!;
    });
    // Shortcuts are ignored while a modal is open.
    await pressModKey("p");
    expect(printSpy).not.toHaveBeenCalled();
    await pressEscape(exportDialog);
    await waitFor(() => expect(dialogByTitle("Export DOCX")).toBeNull());

    // Mod+P requests the print flow.
    await pressModKey("p");
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
    expect(toastMock).toHaveBeenCalledWith(
      "Print dialog opened — choose Save as PDF"
    );

    // Mod+Enter creates a manual version snapshot of the latest edits.
    await setTextarea("# Shortcut doc\n\nBody edited");
    await waitFor(
      () => expect(text(q(".saved"))).toContain("Saved locally"),
      4000
    );
    await pressModKey("Enter");
    await waitFor(async () => {
      const versions = await getDefaultDatabase()
        .documentVersions.where("documentId")
        .equals(doc.id)
        .toArray();
      expect(
        versions.some(
          version =>
            version.reason === "manual" &&
            version.content === "# Shortcut doc\n\nBody edited"
        )
      ).toBe(true);
    }, 4000);
    expect(toastMock.success).toHaveBeenCalledWith("Version saved");
  });

  it("switches the code-block theme and toggles the formula compatibility panel", async () => {
    await seedDocument(
      "# Formulas\n\n```js\nconst x = 1;\n```\n\nInline $a^2 + b^2 = c^2$"
    );
    await mountApp();
    await waitFor(() => expect(q(".paper h1")?.textContent).toBe("Formulas"));
    await waitFor(() => expect(q(".math-inline")).toBeTruthy(), 4000);
    expect(q(".paper pre")?.className).toContain("code-theme-dusk");

    // Compatibility panel shows detected formulas and toggles back.
    await click(button("Compatibility", q(".preview-pane")!));
    await waitFor(() => expect(q(".compatibility-panel")).toBeTruthy());
    expect(text(q(".compatibility-panel"))).toContain(
      "Formula compatibility preview"
    );
    expect(text(q(".formula-source"))).toContain("Source formulas (1)");
    expect(text(q(".formula-source"))).toContain("$a^2 + b^2 = c^2$");
    await click(button("Document", q(".preview-pane")!));
    await waitFor(() => expect(q(".compatibility-panel")).toBeNull());
    expect(q(".paper h1")?.textContent).toBe("Formulas");

    // Code theme dropdown updates the preview and persists the preference.
    await openMenuAndChoose(
      button("Dusk", q(".preview-pane")!),
      "Paper"
    );
    await waitFor(() =>
      expect(q(".paper pre")?.className).toContain("code-theme-paper")
    );
    await waitFor(async () =>
      expect(await repositories.preferences.getPreference("codeTheme")).toBe(
        "paper"
      )
    );
    expect(button("Paper", q(".preview-pane")!)).toBeTruthy();
  });

  it("manages multiple documents: flushes pending edits on switch, renames, and deletes with live updates", async () => {
    await mountApp();
    const textarea = await waitForEditor();
    await setTextarea("# Alpha body");
    await waitFor(() => expect(textarea.value).toBe("# Alpha body"));
    await waitFor(() =>
      expect(text(q(".saved"))).toContain("Saved locally")
    );
    const alpha = (await repositories.documents.listDocuments()).items[0];
    expect(alpha.title).toBe("Untitled document");

    // Rename the first document through its row menu.
    await openMenuAndChoose(
      q('button[aria-label="Actions for Untitled document"]'),
      "Rename"
    );
    const renameDialog = await waitFor(() => {
      const found = dialogByTitle("Rename document");
      expect(found).toBeTruthy();
      return found!;
    });
    const titleInput = q<HTMLInputElement>("#prompt-dialog-input", renameDialog);
    expect(titleInput?.value).toBe("Untitled document");
    await setInputValue(titleInput, "Alpha");
    await click(button("Save title", renameDialog));
    await waitFor(() => expect(dialogByTitle("Rename document")).toBeNull(), 4000);
    await waitFor(() => expect(text(q(".doc-item--active .doc-title"))).toBe("Alpha"));
    expect((await repositories.documents.getDocument(alpha.id))?.title).toBe("Alpha");

    // Type a pending edit, then immediately create a new document: the draft is
    // flushed to the previous document before the debounce would have fired.
    await setTextarea("# Alpha body with more");
    await waitFor(() => expect(text(q(".saved"))).toContain("Saving…"));
    await click(button("New document", q(".library")!));
    await waitFor(
      () => expect(q(".library-count")?.textContent).toBe("2 documents"),
      4000
    );
    await waitFor(async () => {
      expect((await repositories.documents.getDocument(alpha.id))?.content).toBe(
        "# Alpha body with more"
      );
    }, 4000);
    await waitFor(() =>
      expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toBe("")
    );
    const docsAfterCreate = await repositories.documents.listDocuments();
    expect(docsAfterCreate.total).toBe(2);
    const beta = docsAfterCreate.items.find(item => item.id !== alpha.id)!;
    expect(
      await repositories.preferences.getPreference("activeDocumentId")
    ).toBe(beta.id);

    // Rename the new (active) document too.
    await setTextarea("# Beta body");
    await waitFor(() => expect(q(".paper h1")?.textContent).toBe("Beta body"));
    await waitFor(() =>
      expect(text(q(".saved"))).toContain("Saved locally")
    );
    await openMenuAndChoose(
      q('button[aria-label="Actions for Untitled document"]'),
      "Rename"
    );
    const renameBeta = await waitFor(() => {
      const found = dialogByTitle("Rename document");
      expect(found).toBeTruthy();
      return found!;
    });
    await setInputValue(
      q<HTMLInputElement>("#prompt-dialog-input", renameBeta),
      "Beta"
    );
    await click(button("Save title", renameBeta));
    await waitFor(() => expect(dialogByTitle("Rename document")).toBeNull(), 4000);
    await waitFor(() => expect(text(q(".doc-item--active .doc-title"))).toBe("Beta"));

    // Delete the non-active document; library and version history update live.
    await openMenuAndChoose(
      q('button[aria-label="Actions for Alpha"]'),
      "Delete"
    );
    const deleteAlpha = await waitFor(() => {
      const found = dialogByTitle("Delete “Alpha”?");
      expect(found).toBeTruthy();
      return found!;
    });
    await click(button("Delete document", deleteAlpha));
    await waitFor(() => expect(dialogByTitle("Delete “Alpha”?")).toBeNull(), 4000);
    await waitFor(() => expect(qa(".doc-item")).toHaveLength(1), 4000);
    expect(q(".library-count")?.textContent).toBe("1 document");
    expect(await repositories.documents.getDocument(alpha.id)).toBeNull();
    expect(
      await getDefaultDatabase()
        .documentVersions.where("documentId")
        .equals(alpha.id)
        .toArray()
    ).toHaveLength(0);

    // Deleting the active (last) document immediately replaces it with a new
    // blank default document so the workspace never drops to an empty screen.
    await openMenuAndChoose(
      q('button[aria-label="Actions for Beta"]'),
      "Delete"
    );
    const deleteBeta = await waitFor(() => {
      const found = dialogByTitle("Delete “Beta”?");
      expect(found).toBeTruthy();
      return found!;
    });
    await click(button("Delete document", deleteBeta));
    await waitFor(() => expect(dialogByTitle("Delete “Beta”?")).toBeNull(), 4000);
    await waitFor(async () => {
      const remaining = await repositories.documents.listDocuments();
      expect(remaining.total).toBe(1);
      expect(remaining.items[0].id).not.toBe(beta.id);
    }, 4000);
    await waitForEditor();
    expect(q("#first-run-heading")).toBeNull();
    expect(qa(".doc-item")).toHaveLength(1);
    expect(text(q(".doc-title"))).toBe("Untitled document");
    const replacement = (await repositories.documents.listDocuments()).items[0];
    expect(
      await repositories.preferences.getPreference("activeDocumentId")
    ).toBe(replacement.id);
  });

  it("paginates the document library and loads more on demand", async () => {
    // Distinct timestamps keep the most-recent-first order deterministic.
    let clock = Date.now();
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => {
      clock += 25;
      return clock;
    });
    for (let index = 0; index < 23; index += 1) {
      await repositories.documents.createDocument({
        title: `Doc ${String(index).padStart(2, "0")}`,
        content: `Body ${index}`,
      });
    }
    nowSpy.mockRestore();
    const newest = (await repositories.documents.listDocuments({ limit: 1 }))
      .items[0];
    await repositories.preferences.setPreference("activeDocumentId", newest.id);
    await mountApp();

    await waitFor(() => expect(qa(".doc-item")).toHaveLength(20), 4000);
    expect(q(".library-count")?.textContent).toBe("23 documents");
    expect(text(qa(".doc-title")[0])).toBe("Doc 22");
    const showMore = button("Show more (3)", q(".library")!);
    expect(showMore).toBeTruthy();
    await click(showMore);
    await waitFor(() => expect(qa(".doc-item")).toHaveLength(23), 4000);
    expect(button("Show more", q(".library")!)).toBeNull();
    expect(q(".library-count")?.textContent).toBe("23 documents");
  });

  it("surfaces autosave failures inline and recovers when the save is retried", async () => {
    const doc = await seedDocument("# Error path\n\nBody");
    await mountApp();
    await waitFor(() => expect(q(".paper h1")?.textContent).toBe("Error path"));

    const failureMessage =
      "Browser storage is full. Delete old documents or free up disk space, then try again.";
    vi.spyOn(
      repositories.documents,
      "autosaveDocument"
    ).mockRejectedValueOnce(new AppError("QUOTA_EXCEEDED", failureMessage));

    await setTextarea("# Error path\n\nBody changed");
    await waitFor(
      () => expect(text(q(".saved"))).toContain("Save failed"),
      4000
    );
    const inlineError = q(".inline-error--save");
    expect(inlineError).toBeTruthy();
    expect(text(inlineError)).toContain(failureMessage);
    expect(toastMock.error).toHaveBeenCalledWith(failureMessage);
    // Draft stays in the UI and preview while IndexedDB still has the old text.
    expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toBe(
      "# Error path\n\nBody changed"
    );
    await waitFor(() =>
      expect(q(".paper h1")?.textContent).toBe("Error path")
    );
    expect((await repositories.documents.getDocument(doc.id))?.content).toBe(
      "# Error path\n\nBody"
    );

    await click(button("Retry save", inlineError!));
    await waitFor(
      () => expect(text(q(".saved"))).toContain("Saved locally"),
      4000
    );
    expect(q(".inline-error--save")).toBeNull();
    expect((await repositories.documents.getDocument(doc.id))?.content).toBe(
      "# Error path\n\nBody changed"
    );
  });

  it("recovers from a missing active document with a clear panel and manual retry", async () => {
    await repositories.preferences.setPreference("theme", "light");
    await repositories.preferences.setPreference(
      "activeDocumentId",
      "doc_missing"
    );

    let failed = false;
    const flakyPreferences: PreferencesRepository = {
      async getPreference<K extends PreferenceKey>(key: K) {
        return repositories.preferences.getPreference(key);
      },
      async setPreference<K extends PreferenceKey>(
        key: K,
        value: PreferenceValues[K]
      ) {
        if (key === "activeDocumentId" && !failed) {
          failed = true;
          throw new AppError(
            "STORAGE_UNAVAILABLE",
            "Could not save the active document preference."
          );
        }
        await repositories.preferences.setPreference(key, value);
      },
      observePreference(key, handlers) {
        return repositories.preferences.observePreference(key, handlers);
      },
    };
    await mountApp({ ...repositories, preferences: flakyPreferences });

    const panel = await waitFor(() => {
      const found = q(".data-error");
      expect(found).toBeTruthy();
      return found!;
    }, 4000);
    expect(text(q("h2", panel))).toBe("This document is no longer available");
    expect(text(panel)).toContain("deleted in another tab");
    expect(button("Try again", panel)).toBeTruthy();
    expect(button("Create new document", panel)).toBeTruthy();

    // Retry repairs the stale preference and opens a fresh default document.
    await click(button("Try again", panel));
    await waitForEditor();
    expect(q("#first-run-heading")).toBeNull();
    await waitFor(async () => {
      const list = await repositories.documents.listDocuments();
      expect(list.total).toBe(1);
      expect(
        await repositories.preferences.getPreference("activeDocumentId")
      ).toBe(list.items[0].id);
    });
  });

  it("keeps the shell immediate and shows skeletons only in data regions during slow reads", async () => {
    await seedDocument("# Slow load\n\nEventually visible");
    const DELAY = 650;

    const delaySubscribe =
      <Args extends unknown[]>(
        subscribe: (...args: Args) => () => void
      ): ((...args: Args) => () => void) =>
      (...args: Args) => {
        let cancelled = false;
        let inner: (() => void) | null = null;
        const timer = window.setTimeout(() => {
          if (!cancelled) inner = subscribe(...args);
        }, DELAY);
        return () => {
          cancelled = true;
          window.clearTimeout(timer);
          inner?.();
        };
      };

    const slowRepositories: Repositories = {
      documents: {
        ...repositories.documents,
        observeDocuments: (params, handlers) =>
          delaySubscribe(
            repositories.documents.observeDocuments.bind(repositories.documents)
          )(params, handlers),
        observeDocument: (id, handlers) =>
          delaySubscribe(
            repositories.documents.observeDocument.bind(repositories.documents)
          )(id, handlers),
        observeVersions: (documentId, limit, handlers) =>
          delaySubscribe(
            repositories.documents.observeVersions.bind(repositories.documents)
          )(documentId, limit, handlers),
      },
      templates: {
        ...repositories.templates,
        observeTemplates: handlers =>
          delaySubscribe(
            repositories.templates.observeTemplates.bind(repositories.templates)
          )(handlers),
      },
      preferences: {
        ...repositories.preferences,
        observePreference: (key, handlers) =>
          delaySubscribe(
            repositories.preferences.observePreference.bind(
              repositories.preferences
            )
          )(key, handlers),
      },
      publicTemplates: repositories.publicTemplates,
    };

    await mountApp(slowRepositories);

    // Shell chrome, buttons, labels, and the theme toggle render immediately.
    expect(text(q("header"))).toContain("docforge");
    expect(button("Templates", q("header"))).toBeTruthy();
    expect(button("History", q("header"))).toBeTruthy();
    expect(button("Export", q("header"))).toBeTruthy();
    expect(q('button[aria-label="Switch to dark theme"]')).toBeTruthy();
    expect(text(q(".workspace-intro h1"))).toContain("Turn messy AI output");
    expect(text(q("#library-heading"))).toBe("Documents");
    expect(text(q(".editor-pane .pane-title"))).toContain("Source");
    expect(text(q(".preview-pane .pane-title"))).toContain("Preview");

    // No skeleton flashes at t=0: reserved placeholders keep the layout stable.
    expect(qa('[data-slot="skeleton"]')).toHaveLength(0);
    expect(qa('[data-slot="skeleton-region"]')).toHaveLength(0);
    expect(q(".library-placeholder")).toBeTruthy();

    // After the ~100ms delay, only data regions show accessible skeletons.
    await waitFor(
      () => expect(qa('[data-slot="skeleton-region"]').length).toBeGreaterThan(0),
      450
    );
    const regions = qa('[data-slot="skeleton-region"]');
    expect(
      regions.every(
        region =>
          region.getAttribute("role") === "status" &&
          region.getAttribute("aria-busy") === "true"
      )
    ).toBe(true);
    expect(regions.map(region => region.getAttribute("aria-label"))).toEqual(
      expect.arrayContaining([
        "Loading documents",
        "Loading document source",
        "Loading document preview",
      ])
    );
    // Skeletons never replace shell chrome.
    expect(q('[data-slot="skeleton"]', q("header")!)).toBeNull();
    expect(q('[data-slot="skeleton"]', q(".library-head")!)).toBeNull();
    expect(button("Templates", q("header")!)?.disabled).toBe(false);
    // Every decorative shimmer block is hidden from assistive technology.
    expect(
      qa('[data-slot="skeleton"]').every(
        skeleton => skeleton.getAttribute("aria-hidden") === "true"
      )
    ).toBe(true);

    // When the slow reads resolve, real content replaces every skeleton.
    await waitFor(
      () =>
        expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toBe(
          "# Slow load\n\nEventually visible"
        ),
      5000
    );
    await waitFor(
      () => expect(q(".paper h1")?.textContent).toBe("Slow load"),
      5000
    );
    expect(qa('[data-slot="skeleton-region"]')).toHaveLength(0);
    expect(qa('[data-slot="skeleton"]')).toHaveLength(0);
    expect(q(".library-count")?.textContent).toBe("1 document");
    expect(text(q(".doc-title"))).toBe("Slow load");
  });
});
