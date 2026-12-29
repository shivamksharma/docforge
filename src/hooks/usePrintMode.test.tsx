// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { usePrintMode } from "./usePrintMode";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root | null = null;

function Probe() {
  const printing = usePrintMode();
  return <span data-testid="printing">{String(printing)}</span>;
}

describe("usePrintMode", () => {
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
  });

  it("tracks beforeprint/afterprint and cleans up its listeners", async () => {
    root = createRoot(container);
    await act(async () => {
      root!.render(<Probe />);
    });
    expect(container.textContent).toBe("false");

    await act(async () => {
      window.dispatchEvent(new Event("beforeprint"));
    });
    expect(container.textContent).toBe("true");

    await act(async () => {
      window.dispatchEvent(new Event("afterprint"));
    });
    expect(container.textContent).toBe("false");

    // Dispatch again after unmount: no state updates or errors.
    const current = root;
    root = null;
    await act(async () => {
      current.unmount();
    });
    window.dispatchEvent(new Event("beforeprint"));
    window.dispatchEvent(new Event("afterprint"));
  });
});
