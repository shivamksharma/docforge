import { useCallback, useEffect, useState } from "react";

export interface RepoSubscriptionHandlers<T> {
  onValue: (value: T) => void;
  onError?: (error: unknown) => void;
}

export type RepoSubscribe<T> = (
  handlers: RepoSubscriptionHandlers<T>
) => () => void;

export interface RepoQueryResult<T> {
  data: T | undefined;
  error: unknown;
  isLoading: boolean;
  reload: () => void;
}

interface QueryState<T> {
  source: RepoSubscribe<T> | null;
  data: T | undefined;
  error: unknown;
}

/**
 * Subscribes to a repository observable (Dexie liveQuery + realtime bus).
 * Results are tied to the subscription identity so switching documents never
 * exposes the previous document's data for a render.
 */
export function useRepoQuery<T>(
  subscribe: RepoSubscribe<T> | null,
  enabled = true
): RepoQueryResult<T> {
  const source = enabled ? subscribe : null;
  const [state, setState] = useState<QueryState<T>>({
    source: null,
    data: undefined,
    error: null,
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!source) return;
    let active = true;
    setState(previous =>
      previous.source === source &&
      previous.data === undefined &&
      previous.error === null
        ? previous
        : { source, data: undefined, error: null }
    );

    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = source({
        onValue: value => {
          if (!active) return;
          setState(previous =>
            previous.source === source
              ? { source, data: value, error: null }
              : previous
          );
        },
        onError: error => {
          if (!active) return;
          setState(previous =>
            previous.source === source ? { ...previous, error } : previous
          );
        },
      });
    } catch (error) {
      if (active) setState({ source, data: undefined, error });
    }

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [source, attempt]);

  const reload = useCallback(() => {
    setAttempt(value => value + 1);
  }, []);

  const current: QueryState<T> =
    state.source === source
      ? state
      : { source, data: undefined, error: null };
  const isLoading =
    Boolean(source) && current.data === undefined && current.error === null;

  return {
    data: current.data,
    error: current.error,
    isLoading,
    reload,
  };
}
