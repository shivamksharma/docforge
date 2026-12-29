// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { MEDIA_QUERIES } from "@/config/breakpoints";
import {
  getDefaultDatabase,
  initializeDefaultRepositories,
  resetDefaultDatabaseForTests,
} from "@/services/repositoryService";
import type { Repositories } from "@/services/repositories/types";

vi.mock("sonner", () => ({
  toast: Object.assign(() => undefined, {
    success: () => undefined,
    error: () => undefined,
    info: () => undefined,
    message: () => undefined,
  }),
  Toaster: () => null,
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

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

interface FakeViewportState {
  width: number;
  height: number;
}

interface FakeMediaQueryList {
  media: string;
  matches: boolean;
  listeners: Set<(event: MediaQueryListEvent) => void>;
  addEventListener: (
    type: string,
    listener: (event: MediaQueryListEvent) => void
  ) => void;
  removeEventListener: (
    type: string,
    listener: (event: MediaQueryListEvent) => void
  ) => void;
}

function evaluateQuery(query: string, viewport: FakeViewportState): boolean {
  if (query.trim() === "print") return false;
  if (query.includes("prefers-reduced-motion")) return false;
  if (query.includes("hover: hover")) return true;
  if (query.includes("orientation: landscape")) {
    return viewport.width > viewport.height;
  }
  if (query.includes("orientation: portrait")) {
    return viewport.height >= viewport.width;
  }
  const maxWidth = /max-width:\s*([\d.]+)px/.exec(query);
  if (maxWidth && viewport.width > Number(maxWidth[1])) return false;
  const minWidth = /min-width:\s*([\d.]+)px/.exec(query);
  if (minWidth && viewport.width < Number(minWidth[1])) return false;
  const maxHeight = /max-height:\s*([\d.]+)px/.exec(query);
  if (maxHeight && viewport.height > Number(maxHeight[1])) return false;
  const minHeight = /min-height:\s*([\d.]+)px/.exec(query);
  if (minHeight && viewport.height < Number(minHeight[1])) return false;
  return true;
}

function installViewport(initial: FakeViewportState) {
  const viewport = { ...initial };
  const registry = new Map<string, FakeMediaQueryList>();

  const getList = (query: string): FakeMediaQueryList => {
    const existing = registry.get(query);
    if (existing) return existing;
    const list: FakeMediaQueryList = {
      media: query,
      matches: evaluateQuery(query, viewport),
      listeners: new Set(),
      addEventListener(type, listener) {
        if (type === "change") list.listeners.add(listener);
      },
      removeEventListener(type, listener) {
        if (type === "change") list.listeners.delete(listener);
      },
    };
    registry.set(query, list);
    return list;
  };

  const matchMedia = vi.fn(
    (query: string) => getList(query) as unknown as MediaQueryList
  );
  vi.stubGlobal("matchMedia", matchMedia);

  const resize = async (width: number, height: number) => {
    viewport.width = width;
    viewport.height = height;
    await act(async () => {
      for (const list of registry.values()) {
        const next = evaluateQuery(list.media, viewport);
        if (next !== list.matches) {
          list.matches = next;
          for (const listener of [...list.listeners]) {
            listener({ matches: next, media: list.media } as MediaQueryListEvent);
          }
        }
      }
    });
    await settle(30);
  };

  return { viewport, registry, matchMedia, resize };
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

function findButton(label: string, scope: ParentNode = document) {
  return (
    qa<HTMLButtonElement>("button", scope).find(button =>
      (button.getAttribute("aria-label") ?? "").includes(label)
    ) ?? null
  );
}

async function pressPointerDown(element: Element) {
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

async function openOverflowItem(label: string): Promise<void> {
  const trigger = findButton("More actions", q<HTMLElement>("header")!);
  expect(trigger).toBeTruthy();
  await pressPointerDown(trigger!);
  let item: HTMLElement | null = null;
  await waitFor(() => {
    item =
      qa<HTMLElement>('[role="menuitem"]').find(candidate =>
        (candidate.textContent ?? "").includes(label)
      ) ?? null;
    expect(item).toBeTruthy();
  });
  await act(async () => {
    item!.click();
  });
  await settle(40);
}

let container: HTMLDivElement;
let root: Root | null = null;
let repositories: Repositories;

async function seedDocument(content: string, title: string): Promise<void> {
  const doc = await repositories.documents.createDocument({ content, title });
  await repositories.preferences.setPreference("activeDocumentId", doc.id);
}

async function mountApp(): Promise<void> {
  root = createRoot(container);
  await act(async () => {
    root!.render(<App initialRepositories={repositories} />);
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

beforeEach(async () => {
  vi.clearAllMocks();
  window.localStorage.clear();
  await resetDefaultDatabaseForTests();
  repositories = await initializeDefaultRepositories();
  await seedDocument("# Mobile doc\n\nHello from a small screen.", "Mobile doc");
  expect(getDefaultDatabase()).toBeTruthy();

  container = document.createElement("div");
  document.body.appendChild(container);
});

afterEach(async () => {
  await unmountApp();
  container.remove();
  await resetDefaultDatabaseForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("responsive DocForge shell", () => {
  it("presents tabbed panes, a compact overflow header, and switches to split layout on resize", async () => {
    const screen = installViewport({ width: 375, height: 667 });
    await mountApp();

    await waitFor(() => {
      const editor = q<HTMLTextAreaElement>("textarea.editor");
      expect(editor?.value).toContain("# Mobile doc");
    });

    // Mobile header: single compact row with overflow menu, no inline actions.
    const header = q<HTMLElement>("header")!;
    expect(header.dataset.headerMode).toBe("compact");
    expect(findButton("More actions", header)).toBeTruthy();
    expect(
      qa<HTMLButtonElement>("button", header).some(button =>
        (button.textContent ?? "").includes("History")
      )
    ).toBe(false);
    // Shell and editor render immediately with no loading skeleton.
    expect(q('[data-slot="skeleton-region"]')).toBeNull();
    expect(qa('[data-slot="skeleton"]').every(node => node.getAttribute("aria-hidden") === "true")).toBe(true);

    // Both panes stay mounted; only the selected one is visible.
    expect(qa(".pane")).toHaveLength(2);
    const tablist = q<HTMLElement>('[role="tablist"]');
    expect(tablist?.getAttribute("aria-label")).toBe("Editor view");
    const tabs = qa<HTMLButtonElement>('[role="tab"]');
    expect(tabs.map(tab => tab.textContent?.trim())).toEqual([
      "Source",
      "Preview",
    ]);
    const sourceTab = q<HTMLButtonElement>("#pane-tab-source")!;
    const previewTab = q<HTMLButtonElement>("#pane-tab-preview")!;
    const sourcePane = q<HTMLElement>("#pane-source")!;
    const previewPane = q<HTMLElement>("#pane-preview")!;

    expect(sourceTab.getAttribute("aria-selected")).toBe("true");
    expect(sourceTab.tabIndex).toBe(0);
    expect(previewTab.tabIndex).toBe(-1);
    expect(sourcePane.hidden).toBe(false);
    expect(previewPane.hidden).toBe(true);
    expect(sourcePane.getAttribute("role")).toBe("tabpanel");
    expect(sourcePane.getAttribute("aria-labelledby")).toBe("pane-tab-source");
    expect(previewPane.getAttribute("aria-labelledby")).toBe("pane-tab-preview");

    // Pointer tab switch.
    await act(async () => {
      previewTab.click();
    });
    expect(previewTab.getAttribute("aria-selected")).toBe("true");
    expect(previewPane.hidden).toBe(false);
    expect(sourcePane.hidden).toBe(true);
    const editPreview = findButton("Edit preview", previewPane);
    expect(editPreview).toBeTruthy();
    expect(editPreview?.disabled).toBe(false);

    // Roving tabindex + arrow/Home/End keyboard navigation.
    await act(async () => {
      previewTab.focus();
      previewTab.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowLeft",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(sourceTab.getAttribute("aria-selected")).toBe("true");
    expect(sourceTab.tabIndex).toBe(0);
    expect(previewTab.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(sourceTab);

    await act(async () => {
      sourceTab.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(previewTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(previewTab);

    await act(async () => {
      previewTab.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Home",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(sourceTab.getAttribute("aria-selected")).toBe("true");
    await act(async () => {
      sourceTab.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "End",
          bubbles: true,
          cancelable: true,
        })
      );
    });
    expect(previewTab.getAttribute("aria-selected")).toBe("true");

    // Tablet/desktop width: side-by-side panes and inline header actions.
    await screen.resize(1280, 800);
    expect(q('[role="tablist"]')).toBeNull();
    expect(sourcePane.hidden).toBe(false);
    expect(previewPane.hidden).toBe(false);
    expect(sourcePane.getAttribute("role")).toBeNull();
    expect(sourcePane.getAttribute("aria-label")).toBe("Markdown source");
    expect(previewPane.getAttribute("aria-label")).toBe("Preview");
    const desktopHeader = q<HTMLElement>("header")!;
    expect(desktopHeader.dataset.headerMode).toBe("full");
    expect(findButton("More actions", desktopHeader)).toBeNull();
    expect(
      qa<HTMLButtonElement>("button", desktopHeader).some(button =>
        (button.textContent ?? "").includes("History")
      )
    ).toBe(true);
    expect(
      qa<HTMLButtonElement>("button", desktopHeader).some(button =>
        (button.textContent ?? "").includes("Export")
      )
    ).toBe(true);

    // Back to phone: tabs return and both panes remain mounted.
    await screen.resize(375, 667);
    expect(q('[role="tablist"]')).toBeTruthy();
    expect(qa(".pane")).toHaveLength(2);
    expect(q<HTMLElement>("#pane-preview")!.hidden).toBe(false);
    expect(q<HTMLElement>("#pane-source")!.hidden).toBe(true);
    expect(screen.registry.get(MEDIA_QUERIES.tabbedPanes)?.listeners.size).toBe(1);
    expect(screen.registry.get(MEDIA_QUERIES.mobileTopbar)?.listeners.size).toBe(1);
  });

  it("switches out of tabbed mode for print and restores the active tab afterwards", async () => {
    installViewport({ width: 375, height: 667 });
    await mountApp();
    await waitFor(() =>
      expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toContain(
        "# Mobile doc"
      )
    );

    const previewTab = q<HTMLButtonElement>("#pane-tab-preview")!;
    await act(async () => {
      previewTab.click();
    });
    expect(q<HTMLElement>("#pane-preview")!.hidden).toBe(false);
    expect(q<HTMLElement>("#pane-source")!.hidden).toBe(true);

    // beforeprint: no tablist, both panes visible (no `hidden` preview).
    await act(async () => {
      window.dispatchEvent(new Event("beforeprint"));
    });
    expect(q('[role="tablist"]')).toBeNull();
    expect(q<HTMLElement>("#pane-preview")!.hidden).toBe(false);
    expect(q<HTMLElement>("#pane-source")!.hidden).toBe(false);
    expect(q<HTMLElement>(".pane-grid")!.dataset.layout).toBe("split");

    // afterprint: tabbed layout returns with the preview tab still selected.
    await act(async () => {
      window.dispatchEvent(new Event("afterprint"));
    });
    expect(q('[role="tablist"]')).toBeTruthy();
    expect(q<HTMLElement>("#pane-preview")!.hidden).toBe(false);
    expect(q<HTMLElement>("#pane-source")!.hidden).toBe(true);
    expect(q<HTMLElement>(".pane-grid")!.dataset.layout).toBe("tabbed");
  });

  it("reaches History and Templates through the mobile overflow menu", async () => {
    installViewport({ width: 375, height: 667 });
    await mountApp();
    await waitFor(() =>
      expect(q<HTMLTextAreaElement>("textarea.editor")?.value).toContain(
        "# Mobile doc"
      )
    );

    await openOverflowItem("History");
    await waitFor(() => expect(q('[data-slot="sheet-content"]')).toBeTruthy());
    const sheet = q<HTMLElement>('[data-slot="sheet-content"]')!;
    expect(sheet.getAttribute("aria-modal")).toBe("true");
    expect(findButton("Close history", sheet)).toBeTruthy();
    expect(q(".history-scroll", sheet)).toBeTruthy();
    await act(async () => {
      findButton("Close history", sheet)!.click();
    });
    await waitFor(() => expect(q('[data-slot="sheet-content"]')).toBeNull());

    await openOverflowItem("Templates");
    let dialog: HTMLElement | null = null;
    await waitFor(() => {
      dialog =
        qa<HTMLElement>('[role="dialog"]').find(element =>
          (element.textContent ?? "").includes("Templates")
        ) ?? null;
      expect(dialog).toBeTruthy();
    });
    expect(dialog!.classList.contains("app-dialog")).toBe(true);
    expect(q(".app-dialog-scroll", dialog)).toBeTruthy();
    const closeButton = findButton("Close", dialog!);
    expect(closeButton?.classList.contains("app-dialog-close")).toBe(true);
    await act(async () => {
      closeButton!.click();
    });
    await waitFor(() =>
      expect(
        qa('[role="dialog"]').some(element =>
          (element.textContent ?? "").includes("Templates")
        )
      ).toBe(false)
    );
  });
});
