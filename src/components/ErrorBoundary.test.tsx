// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ErrorBoundary from "./ErrorBoundary";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

function Bomb({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error("boom");
  return <p>Recovered content</p>;
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.restoreAllMocks();
});

describe("ErrorBoundary", () => {
  it("shows a fallback and recovers when Try again is clicked", async () => {
    await act(async () => {
      root.render(
        <ErrorBoundary area="Templates">
          <Bomb shouldThrow />
        </ErrorBoundary>
      );
    });
    expect(container.textContent).toContain("Templates ran into a problem");
    expect(container.textContent).toContain("Your saved documents are safe");
    const retry = container.querySelector<HTMLButtonElement>("button");
    expect(retry?.textContent).toContain("Try again");

    await act(async () => {
      root.render(
        <ErrorBoundary area="Templates">
          <Bomb shouldThrow={false} />
        </ErrorBoundary>
      );
    });
    expect(container.textContent).toContain("Templates ran into a problem");

    await act(async () => {
      retry!.click();
    });
    expect(container.textContent).toContain("Recovered content");
  });

  it("resets automatically when resetKey changes and offers reload for page errors", async () => {
    await act(async () => {
      root.render(
        <ErrorBoundary variant="page" resetKey="a">
          <Bomb shouldThrow />
        </ErrorBoundary>
      );
    });
    expect(container.textContent).toContain("Something went wrong");
    expect(container.textContent).toContain("Reload page");

    await act(async () => {
      root.render(
        <ErrorBoundary variant="page" resetKey="b">
          <Bomb shouldThrow={false} />
        </ErrorBoundary>
      );
    });
    expect(container.textContent).toContain("Recovered content");
  });
});
