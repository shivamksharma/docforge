import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

/**
 * Tracks whether the browser is currently preparing a print job.
 *
 * `beforeprint`/`afterprint` fire around both `window.print()` and
 * Chromium's `Page.printToPDF`. Layout is switched out of tabbed mode
 * synchronously with `flushSync` before print layout snapshots the DOM, so
 * `.preview-pane[hidden]` (which the user-agent `hidden` rule keeps hidden)
 * is never relied upon during printing. State is restored afterwards,
 * preserving whichever tab was active.
 */
export function usePrintMode(): boolean {
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const handleBeforePrint = () => {
      flushSync(() => setPrinting(true));
    };
    const handleAfterPrint = () => {
      flushSync(() => setPrinting(false));
    };
    window.addEventListener("beforeprint", handleBeforePrint);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => {
      window.removeEventListener("beforeprint", handleBeforePrint);
      window.removeEventListener("afterprint", handleAfterPrint);
    };
  }, []);

  return printing;
}
