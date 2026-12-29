// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDelayedFlag } from "./useDelayedFlag";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function FlagHarness({ active, delay }: { active: boolean; delay?: number }) {
  const visible = useDelayedFlag(active, delay);
  return <div data-testid="flag">{visible ? "visible" : "hidden"}</div>;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.useRealTimers();
});

function flagText() {
  return container.querySelector('[data-testid="flag"]')?.textContent;
}

describe("useDelayedFlag", () => {
  it("waits for the delay before showing a skeleton", async () => {
    await act(async () => {
      root.render(<FlagHarness active delay={100} />);
    });
    expect(flagText()).toBe("hidden");

    await act(async () => {
      vi.advanceTimersByTime(99);
    });
    expect(flagText()).toBe("hidden");

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(flagText()).toBe("visible");
  });

  it("hides immediately when loading finishes and shows immediately for zero delay", async () => {
    await act(async () => {
      root.render(<FlagHarness active delay={100} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    expect(flagText()).toBe("visible");

    await act(async () => {
      root.render(<FlagHarness active={false} delay={100} />);
    });
    expect(flagText()).toBe("hidden");

    await act(async () => {
      root.render(<FlagHarness active delay={0} />);
    });
    expect(flagText()).toBe("visible");
  });

  it("cancels the pending timer when loading finishes early", async () => {
    await act(async () => {
      root.render(<FlagHarness active delay={100} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(60);
    });
    await act(async () => {
      root.render(<FlagHarness active={false} delay={100} />);
    });
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(flagText()).toBe("hidden");

    await act(async () => {
      root.render(<FlagHarness active delay={100} />);
    });
    expect(flagText()).toBe("hidden");
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    expect(flagText()).toBe("visible");
  });
});
