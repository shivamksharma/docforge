// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeVisualViewportMetrics,
  isEditableElement,
  toVisualViewportCssVars,
  useVisualViewport,
} from "./useVisualViewport";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function settle(ms = 40): Promise<void> {
  await act(async () => {
    await sleep(ms);
  });
}

describe("computeVisualViewportMetrics", () => {
  it("uses the visual height when no keyboard is present", () => {
    expect(
      computeVisualViewportMetrics({ viewportHeight: 800, layoutHeight: 800 })
    ).toEqual({ appHeight: 800, keyboardInset: 0, zoomed: false });
  });

  it("reports the covered height when the on-screen keyboard opens", () => {
    expect(
      computeVisualViewportMetrics({ viewportHeight: 500, layoutHeight: 800 })
    ).toEqual({ appHeight: 500, keyboardInset: 300, zoomed: false });
  });

  it("accounts for visual viewport offsetTop", () => {
    expect(
      computeVisualViewportMetrics({
        viewportHeight: 460,
        layoutHeight: 800,
        offsetTop: 40,
      })
    ).toEqual({ appHeight: 460, keyboardInset: 300, zoomed: false });
  });

  it("never reports a negative keyboard inset or height above layout", () => {
    expect(
      computeVisualViewportMetrics({
        viewportHeight: 900,
        layoutHeight: 800,
        offsetTop: -30,
      })
    ).toEqual({ appHeight: 800, keyboardInset: 0, zoomed: false });

    expect(
      computeVisualViewportMetrics({
        viewportHeight: 600,
        layoutHeight: 800,
        offsetTop: 700,
      })
    ).toEqual({ appHeight: 600, keyboardInset: 0, zoomed: false });
  });

  it("ignores pinch-zoom shrinkage instead of treating it as a keyboard", () => {
    expect(
      computeVisualViewportMetrics({
        viewportHeight: 400,
        layoutHeight: 800,
        scale: 2,
      })
    ).toEqual({ appHeight: 800, keyboardInset: 0, zoomed: true });

    expect(
      computeVisualViewportMetrics({
        viewportHeight: 796,
        layoutHeight: 800,
        scale: 1.005,
      })
    ).toEqual({ appHeight: 796, keyboardInset: 4, zoomed: false });
  });

  it("handles non-finite and negative inputs safely", () => {
    expect(
      computeVisualViewportMetrics({
        viewportHeight: Number.NaN,
        layoutHeight: 720,
      })
    ).toEqual({ appHeight: 720, keyboardInset: 0, zoomed: false });

    expect(
      computeVisualViewportMetrics({
        viewportHeight: -20,
        layoutHeight: Number.NaN,
      })
    ).toEqual({ appHeight: 0, keyboardInset: 0, zoomed: false });
  });

  it("serializes metrics to CSS custom properties", () => {
    expect(
      toVisualViewportCssVars({
        appHeight: 508,
        keyboardInset: 292,
        zoomed: false,
      })
    ).toEqual({ "--app-height": "508px", "--keyboard-inset": "292px" });
  });
});

describe("isEditableElement", () => {
  it("recognizes text-entry controls and contentEditable surfaces", () => {
    const textarea = document.createElement("textarea");
    const textInput = document.createElement("input");
    textInput.type = "text";
    const emailInput = document.createElement("input");
    emailInput.type = "email";
    const select = document.createElement("select");
    const contentEditable = document.createElement("div");
    contentEditable.setAttribute("contenteditable", "true");

    expect(isEditableElement(textarea)).toBe(true);
    expect(isEditableElement(textInput)).toBe(true);
    expect(isEditableElement(emailInput)).toBe(true);
    expect(isEditableElement(select)).toBe(true);
    expect(isEditableElement(contentEditable)).toBe(true);
  });

  it("rejects non-text controls and ordinary elements", () => {
    for (const type of ["button", "checkbox", "radio", "file", "hidden"]) {
      const input = document.createElement("input");
      input.type = type;
      expect(isEditableElement(input)).toBe(false);
    }
    expect(isEditableElement(document.createElement("div"))).toBe(false);
    expect(isEditableElement(document.createElement("button"))).toBe(false);
    expect(isEditableElement(null)).toBe(false);
  });
});

interface FakeVisualViewport {
  height: number;
  offsetTop: number;
  scale: number;
  listeners: Map<string, Set<() => void>>;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
  emit: (type: string) => void;
}

function createFakeVisualViewport(
  height: number,
  layoutHeight: number
): FakeVisualViewport {
  Object.defineProperty(window, "innerHeight", {
    value: layoutHeight,
    configurable: true,
    writable: true,
  });
  const viewport: FakeVisualViewport = {
    height,
    offsetTop: 0,
    scale: 1,
    listeners: new Map(),
    addEventListener(type, listener) {
      const set = viewport.listeners.get(type) ?? new Set();
      set.add(listener);
      viewport.listeners.set(type, set);
    },
    removeEventListener(type, listener) {
      viewport.listeners.get(type)?.delete(listener);
    },
    emit(type) {
      for (const listener of [...(viewport.listeners.get(type) ?? [])]) {
        listener();
      }
    },
  };
  return viewport;
}

describe("useVisualViewport", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  function Probe() {
    useVisualViewport();
    return null;
  }

  async function mount(): Promise<void> {
    root = createRoot(container);
    await act(async () => {
      root!.render(<Probe />);
    });
  }

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(async () => {
    if (root) {
      const current = root;
      root = null;
      await act(async () => {
        current.unmount();
      });
    }
    container.remove();
    document.documentElement.style.removeProperty("--app-height");
    document.documentElement.style.removeProperty("--keyboard-inset");
    vi.restoreAllMocks();
  });

  it("syncs CSS variables with the visual viewport and reveals fields on shrink", async () => {
    const viewport = createFakeVisualViewport(800, 800);
    Object.defineProperty(window, "visualViewport", {
      value: viewport,
      configurable: true,
    });

    const textarea = document.createElement("textarea");
    const scrollSpy = vi.spyOn(textarea, "scrollIntoView");
    document.body.appendChild(textarea);
    textarea.focus();

    await mount();
    await settle();
    const rootStyle = document.documentElement.style;
    expect(rootStyle.getPropertyValue("--app-height")).toBe("800px");
    expect(rootStyle.getPropertyValue("--keyboard-inset")).toBe("0px");

    // Keyboard opens: visual height shrinks by 280px.
    viewport.height = 520;
    await act(async () => {
      viewport.emit("resize");
    });
    await settle();
    expect(rootStyle.getPropertyValue("--app-height")).toBe("520px");
    expect(rootStyle.getPropertyValue("--keyboard-inset")).toBe("280px");
    expect(scrollSpy).toHaveBeenCalledWith({
      block: "nearest",
      inline: "nearest",
    });

    // Growing does not trigger another scroll-into-view.
    scrollSpy.mockClear();
    viewport.height = 800;
    await act(async () => {
      viewport.emit("resize");
    });
    await settle();
    expect(rootStyle.getPropertyValue("--app-height")).toBe("800px");
    expect(rootStyle.getPropertyValue("--keyboard-inset")).toBe("0px");
    expect(scrollSpy).not.toHaveBeenCalled();

    textarea.remove();
  });

  it("ignores pinch zoom and cleans up variables and listeners on unmount", async () => {
    const viewport = createFakeVisualViewport(800, 800);
    Object.defineProperty(window, "visualViewport", {
      value: viewport,
      configurable: true,
    });

    await mount();
    await settle();

    viewport.scale = 2;
    viewport.height = 400;
    await act(async () => {
      viewport.emit("resize");
    });
    await settle();
    const rootStyle = document.documentElement.style;
    expect(rootStyle.getPropertyValue("--app-height")).toBe("800px");
    expect(rootStyle.getPropertyValue("--keyboard-inset")).toBe("0px");

    expect(viewport.listeners.get("resize")?.size).toBe(1);
    expect(viewport.listeners.get("scroll")?.size).toBe(1);

    await act(async () => {
      root!.unmount();
    });
    root = null;
    expect(rootStyle.getPropertyValue("--app-height")).toBe("");
    expect(rootStyle.getPropertyValue("--keyboard-inset")).toBe("");
    expect(viewport.listeners.get("resize")?.size).toBe(0);
    expect(viewport.listeners.get("scroll")?.size).toBe(0);
  });

  it("does nothing when visualViewport is unavailable", async () => {
    Object.defineProperty(window, "visualViewport", {
      value: undefined,
      configurable: true,
    });
    await mount();
    await settle();
    expect(
      document.documentElement.style.getPropertyValue("--app-height")
    ).toBe("");
  });
});
