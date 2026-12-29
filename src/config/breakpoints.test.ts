import { describe, expect, it } from "vitest";
import {
  BREAKPOINTS,
  MEDIA_QUERIES,
  isShortLandscape,
  paneLayoutMode,
  resolveBreakpoint,
  topbarMode,
} from "./breakpoints";

describe("responsive breakpoints", () => {
  it("exposes the mobile-first breakpoint scale", () => {
    expect(BREAKPOINTS).toEqual({
      sm: 640,
      md: 768,
      lg: 1024,
      xl: 1280,
      "2xl": 1536,
    });
  });

  it("keeps JS media queries aligned with CSS breakpoint boundaries", () => {
    // Screen-scoped so print layout (A4 width ~600px) cannot flip JS layout
    // state while Chromium renders a PDF.
    expect(MEDIA_QUERIES.mobileTopbar).toBe(
      "screen and (max-width: 767.98px)"
    );
    expect(MEDIA_QUERIES.tabbedPanes).toBe(
      "screen and (max-width: 1023.98px)"
    );
    expect(MEDIA_QUERIES.shortLandscape).toContain("max-height: 480px");
    expect(MEDIA_QUERIES.reducedMotion).toBe(
      "(prefers-reduced-motion: reduce)"
    );
  });

  it.each([
    [320, "base"],
    [639.9, "base"],
    [640, "sm"],
    [767.9, "sm"],
    [768, "md"],
    [820, "md"],
    [1023.9, "md"],
    [1024, "lg"],
    [1180, "lg"],
    [1280, "xl"],
    [1440, "xl"],
    [1535, "xl"],
    [1536, "2xl"],
    [2560, "2xl"],
  ] as const)("classifies %spx as the %s tier", (width, tier) => {
    expect(resolveBreakpoint(width)).toBe(tier);
  });

  it("falls back to the xl tier for invalid widths", () => {
    expect(resolveBreakpoint(Number.NaN)).toBe("xl");
    expect(resolveBreakpoint(Number.POSITIVE_INFINITY)).toBe("xl");
    expect(resolveBreakpoint(-10)).toBe("xl");
    expect(resolveBreakpoint(0)).toBe("xl");
  });

  it.each([
    { width: 320, mode: "tabbed" },
    { width: 375, mode: "tabbed" },
    { width: 640, mode: "tabbed" },
    { width: 768, mode: "tabbed" },
    { width: 1023, mode: "tabbed" },
    { width: 1023.99, mode: "tabbed" },
    { width: 1024, mode: "split" },
    { width: 1440, mode: "split" },
  ] as const)("uses $mode pane layout at $width px", ({ width, mode }) => {
    expect(paneLayoutMode(width)).toBe(mode);
  });

  it.each([
    { width: 320, mode: "compact" },
    { width: 375, mode: "compact" },
    { width: 767, mode: "compact" },
    { width: 767.99, mode: "compact" },
    { width: 768, mode: "full" },
    { width: 1440, mode: "full" },
  ] as const)("uses $mode topbar at $width px", ({ width, mode }) => {
    expect(topbarMode(width)).toBe(mode);
  });

  it("treats invalid widths as the desktop split/full fallback", () => {
    expect(paneLayoutMode(Number.NaN)).toBe("split");
    expect(topbarMode(0)).toBe("full");
  });

  it.each([
    [568, 320, true],
    [667, 375, true],
    [844, 390, true],
    [768, 480, true],
    [375, 667, false],
    [768, 481, false],
    [1024, 400, true],
    [1024, 600, false],
    [Number.NaN, 320, false],
    [568, Number.NaN, false],
    [568, 0, false],
  ] as const)(
    "short landscape at %sx%s is %s",
    (width, height, expected) => {
      expect(isShortLandscape(width, height)).toBe(expected);
    }
  );
});
