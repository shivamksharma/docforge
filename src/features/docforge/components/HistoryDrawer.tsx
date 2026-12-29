import { useEffect, useState } from "react";
import { History, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { HISTORY_LIMIT, SKELETON_DELAY_MS } from "@/config/constants";
import { useDelayedFlag } from "@/hooks/useDelayedFlag";
import type { DocumentVersion } from "@/types/docforge";
import { getUserErrorMessage } from "@/utils/errors";
import { logger } from "@/utils/logger";
import { useDocumentVersions } from "../hooks/useDocForgeData";
import {
  VERSION_REASON_LABELS,
  formatFullTimestamp,
  formatTimestamp,
  summarizeMarkdown,
} from "../utils/format";

interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  documentId: string | null;
  documentTitle: string;
  currentContent: string;
  savingVersion: boolean;
  onRestore: (version: DocumentVersion) => Promise<void>;
  onSaveVersion: () => Promise<void>;
}

const VERSION_PAGE_SIZE = 8;

/**
 * Live version history drawer. Versions stream in from IndexedDB, newest
 * first, with restore and manual snapshot actions.
 */
export function HistoryDrawer({
  open,
  onClose,
  documentId,
  documentTitle,
  currentContent,
  savingVersion,
  onRestore,
  onSaveVersion,
}: HistoryDrawerProps) {
  const { versions, error, isLoading, reload } = useDocumentVersions(
    documentId,
    HISTORY_LIMIT,
    open && Boolean(documentId)
  );
  const [visibleCount, setVisibleCount] = useState(VERSION_PAGE_SIZE);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [savingLocal, setSavingLocal] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const showSkeleton = useDelayedFlag(
    open && isLoading && (!versions || versions.length === 0),
    SKELETON_DELAY_MS
  );

  useEffect(() => {
    if (!open) {
      setActionError(null);
      setRestoringId(null);
      return;
    }
    setVisibleCount(VERSION_PAGE_SIZE);
    setActionError(null);
  }, [open, documentId]);

  const handleSaveVersion = async () => {
    if (savingLocal || savingVersion) return;
    setActionError(null);
    setSavingLocal(true);
    try {
      await onSaveVersion();
    } catch (caught) {
      logger.error("Manual snapshot failed", caught);
      setActionError(
        getUserErrorMessage(caught, "Could not save a version right now.")
      );
    } finally {
      setSavingLocal(false);
    }
  };

  const handleRestore = async (version: DocumentVersion) => {
    if (restoringId) return;
    setActionError(null);
    setRestoringId(version.id);
    try {
      await onRestore(version);
    } catch (caught) {
      logger.error("Restoring version failed", caught);
      setActionError(
        getUserErrorMessage(caught, "Could not restore that version.")
      );
    } finally {
      setRestoringId(null);
    }
  };

  const list = versions ?? [];
  const visibleVersions = list.slice(0, visibleCount);
  const remaining = list.length - visibleVersions.length;
  const busySaving = savingLocal || savingVersion;

  return (
    <Sheet
      open={open}
      onOpenChange={next => {
        if (!next) onClose();
      }}
    >
      <SheetContent side="right" closeLabel="Close history" className="history-sheet">
        <SheetHeader>
          <span className="eyebrow">VERSION HISTORY</span>
          <SheetTitle>History</SheetTitle>
          <SheetDescription>
            {documentId
              ? `Snapshots of “${documentTitle}”. The last ${HISTORY_LIMIT} versions are kept in this browser.`
              : "Open a document to see its saved versions."}
          </SheetDescription>
        </SheetHeader>

        <div className="sheet-actions">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void handleSaveVersion()}
            disabled={!documentId || busySaving}
            aria-busy={busySaving || undefined}
          >
            <Save size={14} />
            {busySaving ? "Saving version…" : "Save version now"}
          </Button>
        </div>

        {actionError && (
          <p className="form-error" role="alert">
            {actionError}
          </p>
        )}

        <div className="history-scroll">
          {error && list.length === 0 ? (
            <div className="inline-error" role="alert">
              <span>Could not load version history.</span>
              <Button type="button" variant="ghost" size="sm" onClick={reload}>
                <RotateCcw size={13} /> Retry
              </Button>
            </div>
          ) : isLoading && list.length === 0 ? (
            showSkeleton ? (
              <SkeletonRegion
                label="Loading version history"
                className="history-list"
              >
                {[0, 1, 2, 3].map(index => (
                  <div key={index} className="history-skeleton-row">
                    <div className="history-skeleton-top">
                      <Skeleton className="skeleton-chip" />
                      <Skeleton className="skeleton-time" />
                    </div>
                    <Skeleton className="skeleton-line" />
                    <Skeleton className="skeleton-line skeleton-line--short" />
                    <div className="history-skeleton-bottom">
                      <Skeleton className="skeleton-meta" />
                      <Skeleton className="skeleton-button" />
                    </div>
                  </div>
                ))}
              </SkeletonRegion>
            ) : (
              <div className="history-placeholder" aria-hidden="true" />
            )
          ) : list.length === 0 ? (
            <div className="history-empty">
              <History size={20} />
              <p>
                No saved versions yet.
                <br />
                Versions appear as you edit, or save one now.
              </p>
            </div>
          ) : (
            <>
              <ol className="history-list" aria-label="Saved versions">
                {visibleVersions.map(version => {
                  const isCurrent = version.content === currentContent;
                  const isRestoring = restoringId === version.id;
                  return (
                    <li
                      key={version.id}
                      className={`history-row${isCurrent ? " history-row--current" : ""}`}
                    >
                      <div className="history-row-top">
                        <span className={`reason-chip reason-chip--${version.reason}`}>
                          {VERSION_REASON_LABELS[version.reason]}
                        </span>
                        <time
                          dateTime={new Date(version.updatedAt).toISOString()}
                          title={formatFullTimestamp(version.updatedAt)}
                        >
                          {formatTimestamp(version.updatedAt)}
                        </time>
                        {isCurrent && <span className="chip chip--active">Current</span>}
                      </div>
                      <p className="history-summary">
                        {summarizeMarkdown(version.content)}
                      </p>
                      <div className="history-row-bottom">
                        <small>
                          {version.wordCount.toLocaleString()} words
                        </small>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isCurrent || restoringId !== null}
                          aria-busy={isRestoring || undefined}
                          aria-label={`Restore version from ${formatFullTimestamp(version.updatedAt)}`}
                          onClick={() => void handleRestore(version)}
                        >
                          <RotateCcw size={13} />
                          {isRestoring ? "Restoring…" : "Restore"}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {remaining > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="history-more"
                  onClick={() => setVisibleCount(count => count + VERSION_PAGE_SIZE)}
                >
                  Show {Math.min(remaining, VERSION_PAGE_SIZE)} older{" "}
                  {remaining === 1 ? "version" : "versions"}
                </Button>
              )}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
