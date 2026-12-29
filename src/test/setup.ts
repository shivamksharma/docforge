import "fake-indexeddb/auto";
import { vi } from "vitest";
import { setLogSink } from "@/utils/logger";

// Keep expected error-path logs out of the test reporter. The central logger
// is still exercised; only the dev console mirror is silenced.
vi.spyOn(console, "debug").mockImplementation(() => {});
vi.spyOn(console, "info").mockImplementation(() => {});
vi.spyOn(console, "warn").mockImplementation(() => {});
vi.spyOn(console, "error").mockImplementation(() => {});

/**
 * Global Vitest setup:
 * - `fake-indexeddb/auto` provides IndexedDB in Node and happy-dom tests.
 * - The application logger sink is silenced so expected error-path tests do
 *   not pollute the test output. Tests that need to assert logs can install
 *   their own sink with `setLogSink`.
 */
setLogSink(() => {});

// Radix primitives (DropdownMenu, Dialog) rely on a few browser APIs that
// happy-dom does not implement. Provide inert fallbacks for DOM tests.
if (typeof window !== "undefined") {
  if (typeof globalThis.ResizeObserver === "undefined") {
    class ResizeObserverStub {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
    globalThis.ResizeObserver =
      ResizeObserverStub as unknown as typeof ResizeObserver;
  }
  if (typeof Element !== "undefined") {
    const proto = Element.prototype as unknown as Record<string, unknown>;
    if (typeof proto.hasPointerCapture !== "function") {
      proto.hasPointerCapture = () => false;
    }
    if (typeof proto.setPointerCapture !== "function") {
      proto.setPointerCapture = () => {};
    }
    if (typeof proto.releasePointerCapture !== "function") {
      proto.releasePointerCapture = () => {};
    }
    if (typeof proto.scrollIntoView !== "function") {
      proto.scrollIntoView = () => {};
    }
  }
}
