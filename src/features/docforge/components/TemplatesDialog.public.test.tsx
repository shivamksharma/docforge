// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  initializeDefaultRepositories,
  resetDefaultDatabaseForTests,
} from "@/services/repositoryService";
import type {
  ObserveHandlers,
  PublicTemplatesRepository,
  Repositories,
} from "@/services/repositories/types";
import type { PublicTemplatesSnapshot, TemplateRecord } from "@/types/docforge";
import { RepositoriesProvider } from "@/state/RepositoriesContext";
import { TemplatesDialog } from "./TemplatesDialog";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  }),
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root | null = null;
let repositories: Repositories;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function settle(ms = 0): Promise<void> {
  await act(async () => {
    await sleep(ms);
  });
}

async function waitFor<T>(
  assertion: () => T | Promise<T>,
  timeout = 3000,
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

function query(selector: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(selector);
}

function text(scope: ParentNode | null): string {
  return scope?.textContent?.replace(/\s+/g, " ").trim() ?? "";
}

function buttonByLabel(label: string): HTMLButtonElement | null {
  return (
    Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      candidate => candidate.getAttribute("aria-label") === label
    ) ?? null
  );
}

async function mountDialog(
  publicTemplates: PublicTemplatesRepository,
  props: Partial<{
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onApplyTemplate: (template: TemplateRecord) => Promise<void>;
  }> = {}
) {
  const repos: Repositories = { ...repositories, publicTemplates };
  const onOpenChange = props.onOpenChange ?? vi.fn();
  const onApplyTemplate = props.onApplyTemplate ?? vi.fn(async () => {});
  const open = props.open ?? true;
  const render = (nextOpen: boolean) =>
    root!.render(
      <RepositoriesProvider initialRepositories={repos}>
        <TemplatesDialog
          open={nextOpen}
          onOpenChange={onOpenChange}
          activeDocumentId={null}
          currentContent=""
          focusSave={false}
          onApplyTemplate={onApplyTemplate}
        />
      </RepositoriesProvider>
    );
  await act(async () => {
    render(open);
  });
  return {
    onOpenChange,
    onApplyTemplate,
    rerender: async (nextOpen: boolean) => {
      await act(async () => {
        render(nextOpen);
      });
    },
  };
}

beforeEach(async () => {
  repositories = await initializeDefaultRepositories();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root?.unmount();
  });
  root = null;
  container.remove();
  vi.restoreAllMocks();
  await resetDefaultDatabaseForTests();
});

describe("TemplatesDialog shared public templates", () => {
  it("hides the shared section entirely when the repository is disabled", async () => {
    const disabled: PublicTemplatesRepository = {
      mode: "disabled",
      observePublicTemplates: vi.fn(() => () => {}),
    };
    await mountDialog(disabled);
    await waitFor(() =>
      expect(query("#document-templates-heading")).not.toBeNull()
    );
    expect(query("#shared-templates-heading")).toBeNull();
    expect(text(document.body)).not.toContain("Shared templates");
  });

  it("renders cached templates instantly and applies live updates without remount", async () => {
    let handlers: ObserveHandlers<PublicTemplatesSnapshot> | null = null;
    const unsubscribe = vi.fn();
    const publicRepo: PublicTemplatesRepository = {
      mode: "firebase",
      observePublicTemplates: next => {
        handlers = next;
        next.onValue({
          templates: [
            {
              id: "cached",
              title: "Cached shared template",
              description: "From cache",
              category: "starter",
              content: "# Cached",
              sortOrder: 1,
              updatedAt: 1,
            },
          ],
          source: "cache",
          updatedAt: 1,
        });
        return unsubscribe;
      },
    };
    const onApplyTemplate = vi.fn(async () => {});
    const { onOpenChange } = await mountDialog(publicRepo, {
      onApplyTemplate,
    });

    await waitFor(() =>
      expect(text(document.body)).toContain("Cached shared template")
    );
    // Cached data is rendered immediately: no shared-template skeleton.
    expect(query('[aria-label="Loading shared templates"]')).toBeNull();

    await act(async () => {
      handlers?.onValue({
        templates: [
          {
            id: "cached",
            title: "Cached shared template",
            description: "From cache",
            category: "starter",
            content: "# Cached",
            sortOrder: 1,
            updatedAt: 1,
          },
          {
            id: "live",
            title: "Live shared template",
            description: "Arrived in realtime",
            category: "scientific",
            content: "# Live content",
            sortOrder: 2,
            updatedAt: 2,
          },
        ],
        source: "server",
        updatedAt: 2,
      });
    });
    expect(text(document.body)).toContain("Live shared template");

    await act(async () => {
      buttonByLabel("Use template Live shared template")?.click();
    });
    await waitFor(() => expect(onApplyTemplate).toHaveBeenCalledTimes(1));
    expect(onApplyTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "public:live",
        name: "Live shared template",
        content: "# Live content",
      })
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
    // Unsubscribe is invoked on unmount/close (covered by the teardown test).
    expect(typeof unsubscribe).toBe("function");
  });

  it("shows a delayed inline skeleton only while the shared list is genuinely pending", async () => {
    let handlers: ObserveHandlers<PublicTemplatesSnapshot> | null = null;
    const publicRepo: PublicTemplatesRepository = {
      mode: "firebase",
      observePublicTemplates: next => {
        handlers = next;
        return () => {};
      },
    };
    await mountDialog(publicRepo);
    await waitFor(() =>
      expect(query("#shared-templates-heading")).not.toBeNull()
    );
    expect(query('[aria-label="Loading shared templates"]')).toBeNull();
    // Local template list may reserve its own placeholder; the shared region
    // must not flash a skeleton immediately.
    expect(
      document.querySelector(
        '[data-slot="skeleton-region"][aria-label="Loading shared templates"]'
      )
    ).toBeNull();

    await waitFor(
      () =>
        expect(query('[aria-label="Loading shared templates"]')).not.toBeNull(),
      1500
    );
    const region = query('[aria-label="Loading shared templates"]');
    expect(region?.getAttribute("role")).toBe("status");
    expect(region?.getAttribute("aria-busy")).toBe("true");

    await act(async () => {
      handlers?.onValue({
        templates: [
          {
            id: "late",
            title: "Late shared template",
            description: "",
            category: "education",
            content: "# Late",
            sortOrder: 1,
            updatedAt: 1,
          },
        ],
        source: "server",
        updatedAt: 2,
      });
    });
    expect(query('[aria-label="Loading shared templates"]')).toBeNull();
    expect(text(document.body)).toContain("Late shared template");
  });

  it("shows a non-blocking inline error with retry and keeps local templates usable", async () => {
    let observeCount = 0;
    let handlers: ObserveHandlers<PublicTemplatesSnapshot> | null = null;
    const publicRepo: PublicTemplatesRepository = {
      mode: "firebase",
      observePublicTemplates: next => {
        observeCount += 1;
        handlers = next;
        return () => {};
      },
    };
    await mountDialog(publicRepo);
    await waitFor(() =>
      expect(query("#shared-templates-heading")).not.toBeNull()
    );
    await act(async () => {
      handlers?.onError?.(new Error("permission-denied"));
    });
    await waitFor(() =>
      expect(text(document.body)).toContain(
        "Shared templates are unavailable right now"
      )
    );
    expect(text(document.body)).toContain("Document templates");

    await act(async () => {
      const retry = Array.from(
        document.querySelectorAll<HTMLButtonElement>("button")
      ).find(candidate => candidate.textContent?.includes("Retry"));
      retry?.click();
    });
    await waitFor(() => expect(observeCount).toBe(2));
  });

  it("tears down the listener when the dialog closes", async () => {
    const unsubscribe = vi.fn();
    const publicRepo: PublicTemplatesRepository = {
      mode: "firebase",
      observePublicTemplates: () => unsubscribe,
    };
    const { rerender } = await mountDialog(publicRepo);
    await waitFor(() =>
      expect(query("#shared-templates-heading")).not.toBeNull()
    );
    await rerender(false);
    await waitFor(() => expect(unsubscribe).toHaveBeenCalledTimes(1));
  });
});
