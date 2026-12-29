import { useEffect, useState } from "react";
import { SKELETON_DELAY_MS } from "@/config/constants";

/**
 * Returns true only once `active` has stayed true for `delay` ms.
 * Used to avoid flashing skeletons while fast IndexedDB reads resolve.
 */
export function useDelayedFlag(
  active: boolean,
  delay: number = SKELETON_DELAY_MS
): boolean {
  const [elapsed, setElapsed] = useState(false);

  useEffect(() => {
    if (!active) {
      setElapsed(false);
      return;
    }
    if (delay <= 0) {
      setElapsed(true);
      return;
    }
    const timer = window.setTimeout(() => setElapsed(true), delay);
    return () => window.clearTimeout(timer);
  }, [active, delay]);

  return active && elapsed;
}
