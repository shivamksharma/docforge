// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMediaQuery } from "./useMediaQuery";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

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

function createFakeMatchMedia(initial: Record<string, boolean>) {
  const queries = new Map<string, FakeMediaQueryList>();
  const factory = vi.fn((query: string): MediaQueryList => {
    const existing = queries.get(query);
    if (existing) return existing as unknown as MediaQueryList;
    const list: FakeMediaQueryList = {
      media: query,
      matches: initial[query] ?? false,
      listeners: new Set(),
      addEventListener(type, listener) {
        if (type === "change") list.listeners.add(listener);
      },
      removeEventListener(type, listener) {
        if (type === "change") list.listeners.delete(listener);
      },
    };
    queries.set(query, list);
    return list as unknown as MediaQueryList;
  });
  const setMatches = (query: string, matches: boolean) => {
    const list = queries.get(query);
    if (!list) throw new Error(`No media query list for ${query}`);
    list.matches = matches;
    for (const listener of list.listeners) {
      listener({ matches, media: query } as MediaQueryListEvent);
    }
  };
  return { factory, queries, setMatches };
}

let container: HTMLDivElement;
let root: Root | null = null;

async function renderProbe(
  query: string,
  onValue: (matches: boolean) => void
): Promise<void> {
  function Probe() {
    const matches = useMediaQuery(query);
    onValue(matches);
    return <span data-testid="value">{String(matches)}</span>;
  }
  root = createRoot(container);
  await act(async () => {
    root!.render(<Probe />);
  });
}

async function unmount(): Promise<void> {
  if (!root) return;
  const current = root;
  root = null;
  await act(async () => {
    current.unmount();
  });
}

describe("useMediaQuery", () => {
  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(async () => {
    await unmount();
    container.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("reads the initial match synchronously during the first render", async () => {
    const fake = createFakeMatchMedia({ "(max-width: 1023.98px)": true });
    vi.stubGlobal("matchMedia", fake.factory);
    const seen: boolean[] = [];
    await renderProbe("(max-width: 1023.98px)", value => seen.push(value));

    expect(seen[0]).toBe(true);
    expect(container.textContent).toBe("true");
    expect(fake.factory).toHaveBeenCalledWith("(max-width: 1023.98px)");
  });

  it("updates when the media query change event fires and cleans up", async () => {
    const query = "(max-width: 767.98px)";
    const fake = createFakeMatchMedia({ [query]: false });
    vi.stubGlobal("matchMedia", fake.factory);
    const seen: boolean[] = [];
    await renderProbe(query, value => seen.push(value));
    expect(container.textContent).toBe("false");

    await act(async () => {
      fake.setMatches(query, true);
    });
    expect(container.textContent).toBe("true");
    expect(seen.at(-1)).toBe(true);

    await unmount();
    expect(fake.queries.get(query)?.listeners.size).toBe(0);
  });

  it("supports legacy addListener/removeListener implementations", async () => {
    const query = "(prefers-reduced-motion: reduce)";
    const listeners = new Set<() => void>();
    const legacyList = {
      media: query,
      matches: false,
      addListener: (listener: () => void) => listeners.add(listener),
      removeListener: (listener: () => void) => listeners.delete(listener),
    };
    const factory = vi.fn(() => legacyList as unknown as MediaQueryList);
    vi.stubGlobal("matchMedia", factory);

    await renderProbe(query, () => {});
    expect(container.textContent).toBe("false");
    expect(listeners.size).toBe(1);

    await act(async () => {
      legacyList.matches = true;
      for (const listener of [...listeners]) listener();
    });
    expect(container.textContent).toBe("true");

    await unmount();
    expect(listeners.size).toBe(0);
  });

  it("ignores changes while print media is active and reconciles afterwards", async () => {
    const query = "screen and (max-width: 1023.98px)";
    const fake = createFakeMatchMedia({ [query]: true });
    vi.stubGlobal("matchMedia", fake.factory);
    const seen: boolean[] = [];
    await renderProbe(query, value => seen.push(value));
    expect(container.textContent).toBe("true");
    fake.factory("print");

    // Chromium evaluates width media queries against the paper width during
    // print; the screen-scoped query flips false and events must be ignored.
    await act(async () => {
      fake.setMatches("print", true);
      fake.setMatches(query, false);
    });
    expect(container.textContent).toBe("true");

    // After printing, the query flips back to true (same as state, no change).
    await act(async () => {
      fake.setMatches("print", false);
      fake.setMatches(query, true);
    });
    expect(container.textContent).toBe("true");

    // Ordinary screen changes continue to apply once print media is over.
    await act(async () => {
      fake.setMatches(query, false);
    });
    expect(container.textContent).toBe("false");
    expect(seen.at(-1)).toBe(false);
  });

  it("falls back to false when matchMedia is unavailable", async () => {
    vi.stubGlobal("matchMedia", undefined);
    await renderProbe("(max-width: 767.98px)", () => {});
    expect(container.textContent).toBe("false");
  });

  it("falls back to false when matchMedia throws", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => {
        throw new Error("unsupported query");
      })
    );
    await renderProbe("(max-width: 767.98px)", () => {});
    expect(container.textContent).toBe("false");
  });
});
