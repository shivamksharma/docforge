// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Skeleton, SkeletonRegion, SkeletonText } from "./skeleton";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
});

describe("Skeleton primitives", () => {
  it("renders decorative shimmer blocks that are hidden from assistive tech", async () => {
    await act(async () => {
      root.render(<Skeleton className="custom" />);
    });
    const skeleton = container.querySelector('[data-slot="skeleton"]');
    expect(skeleton?.getAttribute("aria-hidden")).toBe("true");
    expect(skeleton?.classList.contains("skeleton")).toBe(true);
    expect(skeleton?.classList.contains("custom")).toBe(true);
  });

  it("renders stacked text lines with a shortened last line", async () => {
    await act(async () => {
      root.render(<SkeletonText lines={3} />);
    });
    const lines = container.querySelectorAll(".skeleton-line");
    expect(lines).toHaveLength(3);
    expect(lines[0].classList.contains("skeleton-line--short")).toBe(false);
    expect(lines[1].classList.contains("skeleton-line--short")).toBe(false);
    expect(lines[2].classList.contains("skeleton-line--short")).toBe(true);
    expect(container.querySelector(".skeleton-text")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("wraps loading regions in an accessible status region", async () => {
    await act(async () => {
      root.render(
        <SkeletonRegion label="Loading documents" className="library-list">
          <Skeleton />
        </SkeletonRegion>
      );
    });
    const region = container.querySelector('[data-slot="skeleton-region"]');
    expect(region).not.toBeNull();
    expect(region?.getAttribute("role")).toBe("status");
    expect(region?.getAttribute("aria-busy")).toBe("true");
    expect(region?.getAttribute("aria-live")).toBe("polite");
    expect(region?.getAttribute("aria-label")).toBe("Loading documents");
    expect(region?.classList.contains("skeleton-region")).toBe(true);
    expect(region?.classList.contains("library-list")).toBe(true);
  });
});
