// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import { toast } from "sonner";
import { AUTOSAVE_DEBOUNCE_MS } from "@/config/constants";
import { RepositoriesProvider } from "@/state/RepositoriesContext";
import type { Repositories } from "@/services/repositories/types";
import { AppError } from "@/utils/errors";
import { useAutosave, type AutosaveController } from "./useAutosave";

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    message: vi.fn(),
  },
}));

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type AutosaveMock = Mock<(id: string, content: string) => Promise<unknown>>;

interface HarnessProps {
  documentId: string | null;
  remoteContent: string | undefined;
  remoteUpdatedAt?: number;
  onController: (controller: AutosaveController) => void;
}

function Harness({
  documentId,
  remoteContent,
  remoteUpdatedAt,
  onController,
}: HarnessProps) {
  const controller = useAutosave({
    documentId,
    remoteContent,
    remoteUpdatedAt,
  });
  onController(controller);
  return <div data-testid="content">{controller.content}</div>;
}

function makeRepositories(autosaveDocument: AutosaveMock): Repositories {
  return {
    documents: { autosaveDocument },
    templates: {},
    preferences: {},
  } as unknown as Repositories;
}

let container: HTMLDivElement;
let root: Root;
let autosaveDocument: AutosaveMock;
let repositories: Repositories;
let controller: AutosaveController;

async function renderHarness(props: Omit<HarnessProps, "onController">) {
  await act(async () => {
    root.render(
      <RepositoriesProvider initialRepositories={repositories}>
        <Harness {...props} onController={next => (controller = next)} />
      </RepositoriesProvider>
    );
  });
}

function contentText() {
  return container.querySelector('[data-testid="content"]')?.textContent;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

beforeEach(() => {
  vi.clearAllMocks();
  autosaveDocument = vi.fn<(id: string, content: string) => Promise<unknown>>();
  autosaveDocument.mockImplementation(async () => {
    throw new Error("unexpected autosave");
  });
  repositories = makeRepositories(autosaveDocument);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
});

describe("useAutosave", () => {
  it("adopts remote content on first load without writing", async () => {
    await renderHarness({
      documentId: "doc_1",
      remoteContent: "# Loaded",
      remoteUpdatedAt: 100,
    });

    expect(contentText()).toBe("# Loaded");
    expect(controller.content).toBe("# Loaded");
    expect(controller.readyDocumentId).toBe("doc_1");
    expect(controller.status).toBe("saved");
    expect(controller.errorMessage).toBeNull();
    expect(autosaveDocument).not.toHaveBeenCalled();
  });

  it("debounces rapid edits and writes only the latest content once", async () => {
    autosaveDocument.mockResolvedValue({});
    await renderHarness({
      documentId: "doc_1",
      remoteContent: "start",
      remoteUpdatedAt: 100,
    });

    await act(async () => {
      controller.setContent("a");
    });
    expect(contentText()).toBe("a");
    expect(controller.status).toBe("pending");

    await act(async () => {
      await sleep(200);
      controller.setContent("ab");
    });
    await act(async () => {
      await sleep(200);
      controller.setContent("abc");
    });

    // Still within 400ms of the latest keystroke: nothing persisted yet.
    expect(autosaveDocument).not.toHaveBeenCalled();

    await act(async () => {
      await sleep(AUTOSAVE_DEBOUNCE_MS + 80);
    });

    expect(autosaveDocument).toHaveBeenCalledTimes(1);
    expect(autosaveDocument).toHaveBeenCalledWith("doc_1", "abc");
    expect(controller.status).toBe("saved");
    expect(contentText()).toBe("abc");
  });

  it("flush persists immediately and forceContent never schedules a save", async () => {
    autosaveDocument.mockResolvedValue({});
    await renderHarness({
      documentId: "doc_1",
      remoteContent: "start",
      remoteUpdatedAt: 100,
    });

    await act(async () => {
      controller.setContent("draft");
    });
    await act(async () => {
      await controller.flush();
    });

    expect(autosaveDocument).toHaveBeenCalledTimes(1);
    expect(autosaveDocument).toHaveBeenCalledWith("doc_1", "draft");
    expect(controller.status).toBe("saved");

    await act(async () => {
      controller.forceContent("replaced locally");
    });
    expect(contentText()).toBe("replaced locally");
    expect(controller.status).toBe("saved");

    await act(async () => {
      await sleep(AUTOSAVE_DEBOUNCE_MS + 120);
    });
    expect(autosaveDocument).toHaveBeenCalledTimes(1);
  });

  it("adopts external changes when clean and keeps local edits when dirty", async () => {
    await renderHarness({
      documentId: "doc_1",
      remoteContent: "v1",
      remoteUpdatedAt: 100,
    });

    await renderHarness({
      documentId: "doc_1",
      remoteContent: "v2 from another tab",
      remoteUpdatedAt: 200,
    });
    expect(contentText()).toBe("v2 from another tab");
    expect(controller.status).toBe("saved");

    autosaveDocument.mockResolvedValue({});
    await act(async () => {
      controller.setContent("local unsaved edit");
    });
    await renderHarness({
      documentId: "doc_1",
      remoteContent: "v3 from another tab",
      remoteUpdatedAt: 300,
    });

    // Local edits win while dirty (last write wins after our save lands).
    expect(contentText()).toBe("local unsaved edit");
    expect(controller.status).toBe("pending");

    await act(async () => {
      await sleep(AUTOSAVE_DEBOUNCE_MS + 80);
    });
    expect(autosaveDocument).toHaveBeenCalledWith("doc_1", "local unsaved edit");
  });

  it("reports save failures, shows a toast, and recovers on retry", async () => {
    const message =
      "Browser storage is full. Delete old documents or free up disk space, then try again.";
    autosaveDocument.mockRejectedValueOnce(
      new AppError("QUOTA_EXCEEDED", message)
    );
    autosaveDocument.mockResolvedValue({});

    await renderHarness({
      documentId: "doc_1",
      remoteContent: "start",
      remoteUpdatedAt: 100,
    });

    await act(async () => {
      controller.setContent("needs saving");
      await controller.flush();
    });

    expect(controller.status).toBe("error");
    expect(controller.errorMessage).toBe(message);
    expect(toast.error).toHaveBeenCalledWith(message);
    expect(contentText()).toBe("needs saving");

    await act(async () => {
      controller.retry();
      await sleep(0);
    });

    expect(autosaveDocument).toHaveBeenCalledTimes(2);
    expect(autosaveDocument).toHaveBeenLastCalledWith("doc_1", "needs saving");
    expect(controller.status).toBe("saved");
    expect(controller.errorMessage).toBeNull();
  });

  it("flushes pending edits of the previous document when switching", async () => {
    autosaveDocument.mockResolvedValue({});
    await renderHarness({
      documentId: "doc_1",
      remoteContent: "one",
      remoteUpdatedAt: 100,
    });

    await act(async () => {
      controller.setContent("one edited");
    });

    await renderHarness({
      documentId: "doc_2",
      remoteContent: "two",
      remoteUpdatedAt: 200,
    });

    expect(autosaveDocument).toHaveBeenCalledWith("doc_1", "one edited");
    expect(contentText()).toBe("two");
    expect(controller.readyDocumentId).toBe("doc_2");
    expect(controller.status).toBe("saved");

    // Nothing for doc_2 was scheduled by the switch itself.
    await act(async () => {
      await sleep(AUTOSAVE_DEBOUNCE_MS + 120);
    });
    expect(autosaveDocument).toHaveBeenCalledTimes(1);
  });

  it("clears a pending save when the user reverts to the persisted content", async () => {
    autosaveDocument.mockResolvedValue({});
    await renderHarness({
      documentId: "doc_1",
      remoteContent: "stable",
      remoteUpdatedAt: 100,
    });

    await act(async () => {
      controller.setContent("changed");
    });
    expect(controller.status).toBe("pending");

    await act(async () => {
      controller.setContent("stable");
    });
    expect(controller.status).toBe("saved");

    await act(async () => {
      await sleep(AUTOSAVE_DEBOUNCE_MS + 100);
    });
    expect(autosaveDocument).not.toHaveBeenCalled();
  });

  it("flushes on pagehide and on unmount so short edits are not lost", async () => {
    autosaveDocument.mockResolvedValue({});
    await renderHarness({
      documentId: "doc_1",
      remoteContent: "start",
      remoteUpdatedAt: 100,
    });

    await act(async () => {
      controller.setContent("edited before hide");
    });
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
      await sleep(0);
    });
    expect(autosaveDocument).toHaveBeenCalledTimes(1);
    expect(autosaveDocument).toHaveBeenLastCalledWith("doc_1", "edited before hide");

    await act(async () => {
      controller.setContent("edited before unmount");
    });
    await act(async () => {
      root.unmount();
    });
    expect(autosaveDocument).toHaveBeenCalledTimes(2);
    expect(autosaveDocument).toHaveBeenLastCalledWith(
      "doc_1",
      "edited before unmount"
    );

    // Re-create a root so afterEach unmount stays valid.
    root = createRoot(container);
  });

  it("resets state when the active document becomes null", async () => {
    await renderHarness({
      documentId: "doc_1",
      remoteContent: "something",
      remoteUpdatedAt: 100,
    });
    expect(contentText()).toBe("something");

    await renderHarness({
      documentId: null,
      remoteContent: undefined,
      remoteUpdatedAt: undefined,
    });
    expect(contentText()).toBe("");
    expect(controller.status).toBe("idle");
    expect(controller.readyDocumentId).toBeNull();

    await act(async () => {
      controller.setContent("typed with no document");
    });
    expect(controller.status).toBe("idle");
    await act(async () => {
      await sleep(AUTOSAVE_DEBOUNCE_MS + 80);
    });
    expect(autosaveDocument).not.toHaveBeenCalled();
  });
});
