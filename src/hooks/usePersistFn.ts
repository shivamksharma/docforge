import { useRef } from "react";

/**
 * Returns a stable function reference that always calls the latest `fn`.
 */
export function usePersistFn<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => TResult
): (...args: TArgs) => TResult {
  const fnRef = useRef(fn);
  fnRef.current = fn;

  const persistFn = useRef<((...args: TArgs) => TResult) | null>(null);
  if (!persistFn.current) {
    persistFn.current = function (this: unknown, ...args: TArgs): TResult {
      return fnRef.current.apply(this, args);
    };
  }

  return persistFn.current;
}
