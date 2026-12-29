import { useEffect } from "react";

export interface VisualViewportInput {
  /** `window.visualViewport.height` in CSS pixels. */
  viewportHeight: number;
  /** Layout viewport height, usually `window.innerHeight`. */
  layoutHeight: number;
  /** `window.visualViewport.offsetTop`, defaults to 0. */
  offsetTop?: number;
  /** Pinch-zoom scale, defaults to 1. */
  scale?: number;
}

export interface VisualViewportMetrics {
  /** Height for full-screen surfaces (dialogs, sheets, app shell). */
  appHeight: number;
  /** Estimated on-screen keyboard / bottom overlay height. */
  keyboardInset: number;
  /** True while pinch-zoomed; zoom must not be mistaken for a keyboard. */
  zoomed: boolean;
}

/**
 * Pure calculation for the CSS variables updated from `visualViewport`.
 * When pinched (`scale > 1`), the visual viewport height shrinks for zoom
 * reasons rather than an overlay, so we leave the layout height alone.
 */
export function computeVisualViewportMetrics({
  viewportHeight,
  layoutHeight,
  offsetTop = 0,
  scale = 1,
}: VisualViewportInput): VisualViewportMetrics {
  const layout = Math.max(
    0,
    Math.round(Number.isFinite(layoutHeight) ? layoutHeight : 0)
  );
  const rawVisual = Number.isFinite(viewportHeight)
    ? viewportHeight
    : layout;
  const visual = Math.max(0, Math.round(rawVisual));
  const offset = Math.max(0, Math.round(Number.isFinite(offsetTop) ? offsetTop : 0));
  const zoomed = Number.isFinite(scale) && scale > 1.01;

  if (zoomed) {
    return { appHeight: layout || visual, keyboardInset: 0, zoomed: true };
  }

  const clampedVisual = layout > 0 ? Math.min(visual, layout) : visual;
  const keyboardInset = Math.max(0, layout - clampedVisual - offset);
  return {
    appHeight: clampedVisual || layout,
    keyboardInset,
    zoomed: false,
  };
}

export interface VisualViewportCssVars {
  "--app-height": string;
  "--keyboard-inset": string;
}

export function toVisualViewportCssVars(
  metrics: VisualViewportMetrics
): VisualViewportCssVars {
  return {
    "--app-height": `${metrics.appHeight}px`,
    "--keyboard-inset": `${metrics.keyboardInset}px`,
  };
}

/** True for elements that accept text input and should stay above a keyboard. */
export function isEditableElement(element: Element | null): element is HTMLElement {
  if (!(element instanceof HTMLElement)) return false;
  if (element.isContentEditable) return true;
  const tag = element.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (element as HTMLInputElement).type;
    return ![
      "button",
      "submit",
      "reset",
      "checkbox",
      "radio",
      "file",
      "image",
      "range",
      "color",
      "hidden",
    ].includes(type);
  }
  return false;
}

function keepFocusedEditableVisible(): void {
  const active = document.activeElement;
  if (!isEditableElement(active)) return;
  if (typeof active.scrollIntoView === "function") {
    active.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

/**
 * Keeps `--app-height` / `--keyboard-inset` in sync with `visualViewport`
 * (rAF-throttled) and scrolls the focused field back into view when the
 * on-screen keyboard shrinks the visual viewport.
 */
export function useVisualViewport(): void {
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const viewport = window.visualViewport;
    if (!viewport) return undefined;

    const root = document.documentElement;
    let frame = 0;
    let active = true;
    let previousHeight = viewport.height;

    const apply = () => {
      frame = 0;
      if (!active) return;
      const metrics = computeVisualViewportMetrics({
        viewportHeight: viewport.height,
        layoutHeight: window.innerHeight,
        offsetTop: viewport.offsetTop,
        scale: viewport.scale,
      });
      const vars = toVisualViewportCssVars(metrics);
      root.style.setProperty("--app-height", vars["--app-height"]);
      root.style.setProperty("--keyboard-inset", vars["--keyboard-inset"]);
    };

    const schedule = () => {
      if (!active || frame) return;
      if (typeof window.requestAnimationFrame === "function") {
        frame = window.requestAnimationFrame(apply);
      } else {
        apply();
      }
    };

    const handleResize = () => {
      const nextHeight = viewport.height;
      const shrank = nextHeight < previousHeight - 1;
      previousHeight = nextHeight;
      schedule();
      if (shrank) {
        const reveal = () => {
          if (active) keepFocusedEditableVisible();
        };
        if (typeof window.requestAnimationFrame === "function") {
          window.requestAnimationFrame(reveal);
        } else {
          reveal();
        }
      }
    };

    schedule();
    viewport.addEventListener("resize", handleResize);
    viewport.addEventListener("scroll", schedule);
    window.addEventListener("orientationchange", schedule);

    return () => {
      active = false;
      if (frame && typeof window.cancelAnimationFrame === "function") {
        window.cancelAnimationFrame(frame);
      }
      viewport.removeEventListener("resize", handleResize);
      viewport.removeEventListener("scroll", schedule);
      window.removeEventListener("orientationchange", schedule);
      root.style.removeProperty("--app-height");
      root.style.removeProperty("--keyboard-inset");
    };
  }, []);
}
