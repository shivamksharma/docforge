import { useEffect, useState } from "react";

function readMatches(query: string): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia(query).matches;
  } catch {
    return false;
  }
}

/** True while the document is being laid out for print. */
function isPrintMediaActive(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia("print").matches;
  } catch {
    return false;
  }
}

/**
 * Subscribes to a CSS media query with a synchronous first render (no flash).
 * Falls back to `false` (desktop-first defaults) when `matchMedia` is missing,
 * so SSR and DOM test environments keep the desktop layout.
 *
 * Change events are ignored while print media is active: Chromium evaluates
 * width media queries against the paper width while rendering a PDF or print
 * preview, and re-rendering the layout mid-print can drop content. The last
 * screen layout is preserved and reconciled once printing finishes.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => readMatches(query));

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    let mediaQueryList: MediaQueryList;
    try {
      mediaQueryList = window.matchMedia(query);
    } catch {
      return undefined;
    }

    const handleChange = (event?: MediaQueryListEvent) => {
      if (event && isPrintMediaActive()) return;
      setMatches(
        typeof event?.matches === "boolean" ? event.matches : mediaQueryList.matches
      );
    };
    handleChange();

    if (typeof mediaQueryList.addEventListener === "function") {
      mediaQueryList.addEventListener("change", handleChange);
      return () => mediaQueryList.removeEventListener("change", handleChange);
    }
    if (typeof mediaQueryList.addListener === "function") {
      mediaQueryList.addListener(handleChange);
      return () => mediaQueryList.removeListener(handleChange);
    }
    return undefined;
  }, [query]);

  return matches;
}
