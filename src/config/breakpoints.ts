/**
 * Shared responsive breakpoints (mobile-first `min-width` values in CSS px).
 * Keep in sync with the media/container queries in `src/index.css`.
 */
export const BREAKPOINTS = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  "2xl": 1536,
} as const;

export type BreakpointName = keyof typeof BREAKPOINTS;
export type ResponsiveTier = "base" | BreakpointName;
export type PaneLayoutMode = "tabbed" | "split";
export type TopbarMode = "compact" | "full";

const BREAKPOINT_ORDER: readonly BreakpointName[] = [
  "sm",
  "md",
  "lg",
  "xl",
  "2xl",
];

/**
 * Media queries used by JS-driven layout (everything else is pure CSS).
 * Match these strings against the CSS media queries in `src/index.css`.
 */
export const MEDIA_QUERIES = {
  /**
   * Below md: secondary topbar actions collapse into an overflow menu.
   * Scoped to `screen` so print layout (which evaluates width media queries
   * against the A4 page width) never flips JS layout state mid-print.
   */
  mobileTopbar: `screen and (max-width: ${BREAKPOINTS.md - 0.02}px)`,
  /** Below lg: Source/Preview are shown as an accessible tab switcher. */
  tabbedPanes: `screen and (max-width: ${BREAKPOINTS.lg - 0.02}px)`,
  /** Phones in landscape with limited vertical room. */
  shortLandscape: "(max-height: 480px) and (orientation: landscape)",
  reducedMotion: "(prefers-reduced-motion: reduce)",
  hoverCapable: "(hover: hover)",
} as const;

function normalizeWidth(width: number): number {
  return Number.isFinite(width) && width > 0 ? width : BREAKPOINTS.xl;
}

/** Classifies a viewport width into the nearest mobile-first breakpoint tier. */
export function resolveBreakpoint(width: number): ResponsiveTier {
  const safeWidth = normalizeWidth(width);
  let tier: ResponsiveTier = "base";
  for (const name of BREAKPOINT_ORDER) {
    if (safeWidth >= BREAKPOINTS[name]) tier = name;
  }
  return tier;
}

/** Source/Preview layout: tabbed below lg, side-by-side at lg and up. */
export function paneLayoutMode(width: number): PaneLayoutMode {
  return normalizeWidth(width) < BREAKPOINTS.lg ? "tabbed" : "split";
}

/** Header mode: compact overflow menu below md, full inline actions at md+. */
export function topbarMode(width: number): TopbarMode {
  return normalizeWidth(width) < BREAKPOINTS.md ? "compact" : "full";
}

/** Short landscape phones need extra vertical compaction. */
export function isShortLandscape(width: number, height: number): boolean {
  return (
    Number.isFinite(width) &&
    Number.isFinite(height) &&
    height > 0 &&
    height <= 480 &&
    width > height
  );
}
