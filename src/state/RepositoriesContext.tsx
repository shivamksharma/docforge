import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { initializeDefaultRepositories } from "@/services/repositoryService";
import type { Repositories } from "@/services/repositories/types";
import { logger } from "@/utils/logger";

export type DatabaseStatus = "loading" | "ready" | "error";

interface RepositoriesContextValue {
  repositories: Repositories | null;
  status: DatabaseStatus;
  error: unknown;
  retry: () => void;
}

const RepositoriesContext = createContext<RepositoriesContextValue | null>(
  null
);

interface RepositoriesProviderProps {
  children: ReactNode;
  /** Test hook: inject ready-made repositories and skip IndexedDB bootstrap. */
  initialRepositories?: Repositories;
}

interface ProviderState {
  repositories: Repositories | null;
  status: DatabaseStatus;
  error: unknown;
}

export function RepositoriesProvider({
  children,
  initialRepositories,
}: RepositoriesProviderProps) {
  const [state, setState] = useState<ProviderState>(() =>
    initialRepositories
      ? { repositories: initialRepositories, status: "ready", error: null }
      : { repositories: null, status: "loading", error: null }
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (initialRepositories) return;
    let cancelled = false;
    if (attempt > 0) {
      setState({ repositories: null, status: "loading", error: null });
    }
    initializeDefaultRepositories()
      .then(repositories => {
        if (!cancelled) {
          setState({ repositories, status: "ready", error: null });
        }
      })
      .catch(error => {
        logger.error("Failed to initialize local database", error);
        if (!cancelled) {
          setState({ repositories: null, status: "error", error });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, initialRepositories]);

  const retry = useCallback(() => {
    setAttempt(value => value + 1);
  }, []);

  const value = useMemo<RepositoriesContextValue>(
    () => ({ ...state, retry }),
    [state, retry]
  );

  return (
    <RepositoriesContext.Provider value={value}>
      {children}
    </RepositoriesContext.Provider>
  );
}

export function useDatabaseStatus(): RepositoriesContextValue {
  const context = useContext(RepositoriesContext);
  if (!context) {
    throw new Error(
      "useDatabaseStatus must be used within a RepositoriesProvider"
    );
  }
  return context;
}
