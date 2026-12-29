import { afterEach, describe, expect, it, vi } from "vitest";
import { isMacPlatform, shortcutLabel } from "./platform";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("isMacPlatform", () => {
  it("returns false when navigator is unavailable", () => {
    vi.stubGlobal("navigator", undefined);
    expect(isMacPlatform()).toBe(false);
  });

  it("detects Apple platforms from navigator.platform", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    expect(isMacPlatform()).toBe(true);
    vi.stubGlobal("navigator", { platform: "iPhone" });
    expect(isMacPlatform()).toBe(true);
    vi.stubGlobal("navigator", { platform: "iPad" });
    expect(isMacPlatform()).toBe(true);
    vi.stubGlobal("navigator", { platform: "iPod" });
    expect(isMacPlatform()).toBe(true);
  });

  it("returns false for non-Apple platforms", () => {
    vi.stubGlobal("navigator", { platform: "Win32" });
    expect(isMacPlatform()).toBe(false);
    vi.stubGlobal("navigator", { platform: "Linux x86_64" });
    expect(isMacPlatform()).toBe(false);
  });

  it("prefers userAgentData.platform when present", () => {
    vi.stubGlobal("navigator", {
      platform: "MacIntel",
      userAgentData: { platform: "Windows" },
    });
    expect(isMacPlatform()).toBe(false);
    vi.stubGlobal("navigator", {
      platform: "Win32",
      userAgentData: { platform: "macOS" },
    });
    expect(isMacPlatform()).toBe(true);
  });

  it("falls back to navigator.platform when userAgentData is empty", () => {
    vi.stubGlobal("navigator", {
      platform: "MacIntel",
      userAgentData: { platform: "" },
    });
    expect(isMacPlatform()).toBe(true);
  });
});

describe("shortcutLabel", () => {
  it("uses the command symbol on Apple platforms", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    expect(shortcutLabel("D")).toBe("⌘D");
    expect(shortcutLabel("P")).toBe("⌘P");
  });

  it("uses Ctrl on non-Apple platforms", () => {
    vi.stubGlobal("navigator", { platform: "Linux x86_64" });
    expect(shortcutLabel("D")).toBe("Ctrl+D");
    expect(shortcutLabel("Enter")).toBe("Ctrl+Enter");
  });
});
