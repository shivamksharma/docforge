import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRepoQuery, type RepoSubscribe } from "@/hooks/useRepoQuery";
import { useDatabaseStatus } from "@/state/RepositoriesContext";
import type {
  DocumentListResult,
  DocumentRecord,
  DocumentVersion,
  PreferenceKey,
  PreferenceValues,
  PublicTemplatesSnapshot,
  TemplateRecord,
} from "@/types/docforge";
import { logger } from "@/utils/logger";

export function useDocuments(limit: number) {
  const { repositories, status } = useDatabaseStatus();
  const repo = repositories?.documents ?? null;
  const subscribe = useMemo<RepoSubscribe<DocumentListResult> | null>(() => {
    if (!repo) return null;
    return handlers => repo.observeDocuments({ limit, offset: 0 }, handlers);
  }, [repo, limit]);
  const query = useRepoQuery(subscribe, status === "ready");
  return {
    documents: query.data,
    error: query.error,
    isLoading: status !== "ready" || query.isLoading,
    reload: query.reload,
  };
}

export function useDocument(documentId: string | null) {
  const { repositories, status } = useDatabaseStatus();
  const repo = repositories?.documents ?? null;
  const subscribe = useMemo<RepoSubscribe<DocumentRecord | null> | null>(() => {
    if (!repo || !documentId) return null;
    return handlers => repo.observeDocument(documentId, handlers);
  }, [repo, documentId]);
  const enabled = status === "ready" && Boolean(documentId);
  const query = useRepoQuery(subscribe, enabled);
  return {
    document: documentId ? query.data : null,
    error: query.error,
    isLoading: enabled && query.isLoading,
    reload: query.reload,
  };
}

export function useDocumentVersions(
  documentId: string | null,
  limit: number,
  enabled = true
) {
  const { repositories, status } = useDatabaseStatus();
  const repo = repositories?.documents ?? null;
  const subscribe = useMemo<RepoSubscribe<DocumentVersion[]> | null>(() => {
    if (!repo || !documentId) return null;
    return handlers => repo.observeVersions(documentId, limit, handlers);
  }, [repo, documentId, limit]);
  const query = useRepoQuery(
    subscribe,
    enabled && status === "ready" && Boolean(documentId)
  );
  return {
    versions: query.data,
    error: query.error,
    isLoading:
      enabled && Boolean(documentId) && (status !== "ready" || query.isLoading),
    reload: query.reload,
  };
}

export function useTemplates(enabled = true) {
  const { repositories, status } = useDatabaseStatus();
  const repo = repositories?.templates ?? null;
  const subscribe = useMemo<RepoSubscribe<TemplateRecord[]> | null>(() => {
    if (!repo) return null;
    return handlers => repo.observeTemplates(handlers);
  }, [repo]);
  const query = useRepoQuery(subscribe, enabled && status === "ready");
  return {
    templates: query.data,
    error: query.error,
    isLoading: enabled && (status !== "ready" || query.isLoading),
    reload: query.reload,
  };
}

/**
 * Optional read-only public template catalog (Firebase-backed when enabled).
 * The adapter emits cached data first, then live server updates via onSnapshot.
 */
export function usePublicTemplates(enabled = true) {
  const { repositories, status } = useDatabaseStatus();
  const repo = repositories?.publicTemplates ?? null;
  const available = repo?.mode === "firebase";
  const subscribe = useMemo<RepoSubscribe<PublicTemplatesSnapshot> | null>(() => {
    if (!repo || repo.mode === "disabled") return null;
    return handlers => repo.observePublicTemplates(handlers);
  }, [repo]);
  const query = useRepoQuery(
    subscribe,
    enabled && status === "ready" && available
  );
  return {
    available,
    snapshot: query.data,
    templates: query.data?.templates ?? [],
    fromCache: query.data?.source === "cache",
    error: query.error,
    isLoading:
      enabled && status === "ready" && available && query.isLoading,
    reload: query.reload,
  };
}

export function usePreference<K extends PreferenceKey>(key: K) {
  const { repositories, status } = useDatabaseStatus();
  const repo = repositories?.preferences ?? null;
  const subscribe = useMemo<
    RepoSubscribe<PreferenceValues[K] | null> | null
  >(() => {
    if (!repo) return null;
    return handlers => repo.observePreference(key, handlers);
  }, [repo, key]);
  const query = useRepoQuery(subscribe, status === "ready");
  return {
    value: query.data,
    error: query.error,
    isLoading: status !== "ready" || query.isLoading,
    reload: query.reload,
  };
}

/**
 * Preference subscription with optimistic local override and rollback on
 * persistence failure. The observed IndexedDB value always wins once it
 * catches up to the optimistic value (or when another tab changes it).
 */
export function usePreferenceState<K extends PreferenceKey>(key: K) {
  const { repositories, status } = useDatabaseStatus();
  const repo = repositories?.preferences ?? null;
  const query = usePreference(key);
  const [override, setOverride] = useState<{
    value: PreferenceValues[K];
  } | null>(null);
  const overrideRef = useRef(override);
  overrideRef.current = override;

  useEffect(() => {
    if (override && query.value === override.value) {
      setOverride(null);
    }
  }, [override, query.value]);

  const setValue = useCallback(
    async (next: PreferenceValues[K]) => {
      if (!repo) {
        throw new Error("Local storage is not ready yet.");
      }
      setOverride({ value: next });
      try {
        await repo.setPreference(key, next);
      } catch (error) {
        setOverride(previous =>
          previous && previous.value === next ? null : previous
        );
        logger.error("Preference write failed", { key, error });
        throw error;
      }
    },
    [repo, key]
  );

  const value: PreferenceValues[K] | null =
    override !== null ? override.value : (query.value ?? null);

  return {
    value,
    observedValue: query.value,
    isLoading: status !== "ready" || query.isLoading,
    error: query.error,
    setValue,
  };
}
