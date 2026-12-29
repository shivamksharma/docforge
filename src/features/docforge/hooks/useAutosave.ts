import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AUTOSAVE_DEBOUNCE_MS } from "@/config/constants";
import { useDatabaseStatus } from "@/state/RepositoriesContext";
import { getUserErrorMessage } from "@/utils/errors";
import { logger } from "@/utils/logger";

export type AutosaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

interface UseAutosaveOptions {
  documentId: string | null;
  /** Latest content from IndexedDB (undefined while the document is loading). */
  remoteContent: string | undefined;
  remoteUpdatedAt: number | undefined;
}

export interface AutosaveController {
  content: string;
  status: AutosaveStatus;
  errorMessage: string | null;
  /** The document id whose content is currently loaded into `content`. */
  readyDocumentId: string | null;
  /** User edit: updates UI immediately and schedules a debounced save. */
  setContent: (next: string) => void;
  /** Persists any pending edit immediately. */
  flush: () => Promise<void>;
  retry: () => void;
  /**
   * Replaces the local draft without scheduling a save (used after an
   * optimistic repository write or its rollback).
   */
  forceContent: (next: string) => void;
  /** Reads the latest draft synchronously (used for manual snapshots). */
  getLatestContent: () => string;
}

/**
 * Debounced IndexedDB autosave with cross-tab reconciliation.
 * - UI reflects typed content instantly.
 * - Writes happen AUTOSAVE_DEBOUNCE_MS after the last keystroke.
 * - External changes (another tab, restore, template) are adopted when there
 *   are no unsaved local edits.
 */
export function useAutosave({
  documentId,
  remoteContent,
  remoteUpdatedAt,
}: UseAutosaveOptions): AutosaveController {
  const { repositories } = useDatabaseStatus();
  const repo = repositories?.documents ?? null;

  const [content, setContentState] = useState("");
  const [status, setStatusState] = useState<AutosaveStatus>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [readyDocumentId, setReadyDocumentId] = useState<string | null>(null);

  const contentRef = useRef("");
  const persistedRef = useRef("");
  const dirtyRef = useRef(false);
  const docIdRef = useRef<string | null>(null);
  const loadedDocIdRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const statusRef = useRef<AutosaveStatus>("idle");
  const repoRef = useRef(repo);
  repoRef.current = repo;

  const setStatus = useCallback((next: AutosaveStatus) => {
    if (statusRef.current === next) return;
    statusRef.current = next;
    setStatusState(next);
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const flushRef = useRef<() => Promise<void>>(async () => {});

  const persist = useCallback(
    async (docId: string, value: string) => {
      const activeRepo = repoRef.current;
      if (!activeRepo) return;
      const isCurrentDoc = () => docIdRef.current === docId;
      if (isCurrentDoc()) {
        setStatus("saving");
        setErrorMessage(null);
      }
      try {
        await activeRepo.autosaveDocument(docId, value);
        if (!isCurrentDoc()) return;
        if (contentRef.current === value) {
          persistedRef.current = value;
          dirtyRef.current = false;
          setStatus("saved");
        } else {
          // Newer keystrokes arrived while saving: keep saving.
          dirtyRef.current = true;
          setStatus("pending");
          if (timerRef.current === null) {
            timerRef.current = window.setTimeout(() => {
              timerRef.current = null;
              void flushRef.current();
            }, AUTOSAVE_DEBOUNCE_MS);
          }
        }
      } catch (error) {
        if (!isCurrentDoc()) return;
        dirtyRef.current = true;
        const message = getUserErrorMessage(
          error,
          "Could not save changes to this browser."
        );
        setStatus("error");
        setErrorMessage(message);
        toast.error(message);
        logger.error("Autosave failed", error);
      }
    },
    [setStatus]
  );

  const flush = useCallback(async () => {
    clearTimer();
    const docId = docIdRef.current;
    if (!docId) return;
    const value = contentRef.current;
    if (!dirtyRef.current && value === persistedRef.current) return;
    await persist(docId, value);
  }, [clearTimer, persist]);
  flushRef.current = flush;

  const scheduleSave = useCallback(() => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void flushRef.current();
    }, AUTOSAVE_DEBOUNCE_MS);
  }, [clearTimer]);

  // Flush the previous document when switching documents, reset local state.
  useEffect(() => {
    const previousDocId = docIdRef.current;
    if (previousDocId !== documentId) {
      clearTimer();
      if (
        previousDocId &&
        dirtyRef.current &&
        contentRef.current !== persistedRef.current
      ) {
        const value = contentRef.current;
        const activeRepo = repoRef.current;
        if (activeRepo) {
          void activeRepo.autosaveDocument(previousDocId, value).catch(error => {
            logger.error("Failed to flush document before switching", error);
          });
        }
      }
      docIdRef.current = documentId;
      loadedDocIdRef.current = null;
      dirtyRef.current = false;
      setReadyDocumentId(null);
      if (documentId === null) {
        contentRef.current = "";
        persistedRef.current = "";
        setContentState("");
        setStatus("idle");
        setErrorMessage(null);
      }
    }
  }, [documentId, clearTimer, setStatus]);

  // Adopt remote content on first load and when external changes arrive.
  useEffect(() => {
    if (!documentId || remoteContent === undefined) return;

    if (loadedDocIdRef.current !== documentId) {
      loadedDocIdRef.current = documentId;
      contentRef.current = remoteContent;
      persistedRef.current = remoteContent;
      dirtyRef.current = false;
      setContentState(remoteContent);
      setReadyDocumentId(documentId);
      setStatus("saved");
      setErrorMessage(null);
      return;
    }

    if (remoteContent === contentRef.current) {
      persistedRef.current = remoteContent;
      dirtyRef.current = false;
      clearTimer();
      setStatus("saved");
      return;
    }

    if (remoteContent !== persistedRef.current && !dirtyRef.current) {
      // External change (another tab, restore, template): adopt it live.
      contentRef.current = remoteContent;
      persistedRef.current = remoteContent;
      dirtyRef.current = false;
      setContentState(remoteContent);
      setReadyDocumentId(documentId);
      setStatus("saved");
      setErrorMessage(null);
    }
  }, [documentId, remoteContent, remoteUpdatedAt, clearTimer, setStatus]);

  const setContent = useCallback(
    (next: string) => {
      contentRef.current = next;
      setContentState(next);
      const docId = docIdRef.current;
      if (!docId) return;
      if (next === persistedRef.current) {
        clearTimer();
        dirtyRef.current = false;
        setStatus("saved");
        setErrorMessage(null);
        return;
      }
      dirtyRef.current = true;
      setErrorMessage(null);
      setStatus("pending");
      scheduleSave();
    },
    [clearTimer, scheduleSave, setStatus]
  );

  const forceContent = useCallback(
    (next: string) => {
      clearTimer();
      contentRef.current = next;
      persistedRef.current = next;
      dirtyRef.current = false;
      setContentState(next);
      setStatus("saved");
      setErrorMessage(null);
    },
    [clearTimer, setStatus]
  );

  const retry = useCallback(() => {
    if (!docIdRef.current) return;
    dirtyRef.current = true;
    setStatus("pending");
    void flushRef.current();
  }, [setStatus]);

  // Best-effort flush on tab hide/close so short edits survive reloads.
  useEffect(() => {
    const flushPending = () => {
      if (
        docIdRef.current &&
        dirtyRef.current &&
        contentRef.current !== persistedRef.current
      ) {
        void flushRef.current();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushPending();
    };
    window.addEventListener("pagehide", flushPending);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flushPending);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // Flush pending edits when the feature unmounts.
  useEffect(() => {
    return () => {
      clearTimer();
      const docId = docIdRef.current;
      const activeRepo = repoRef.current;
      if (
        docId &&
        activeRepo &&
        dirtyRef.current &&
        contentRef.current !== persistedRef.current
      ) {
        void activeRepo.autosaveDocument(docId, contentRef.current).catch(error => {
          logger.error("Failed to flush document on unmount", error);
        });
      }
    };
  }, [clearTimer]);

  const getLatestContent = useCallback(() => contentRef.current, []);

  return {
    content,
    status,
    errorMessage,
    readyDocumentId,
    setContent,
    flush,
    retry,
    forceContent,
    getLatestContent,
  };
}
