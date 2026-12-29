import { MoreHorizontal, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { SKELETON_DELAY_MS } from "@/config/constants";
import { useDelayedFlag } from "@/hooks/useDelayedFlag";
import type { DocumentListResult, DocumentRecord } from "@/types/docforge";
import { formatFullTimestamp, formatTimestamp } from "../utils/format";

const EMPTY_DOCUMENTS: DocumentRecord[] = [];

interface DocumentLibraryProps {
  documents: DocumentListResult | undefined;
  total: number;
  isLoading: boolean;
  error: unknown;
  activeDocumentId: string | null;
  hasMore: boolean;
  onShowMore: () => void;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onRename: (document: DocumentRecord) => void;
  onDelete: (document: DocumentRecord) => void;
  onRetry: () => void;
  creating: boolean;
}

/**
 * Paginated document library. Rows are live IndexedDB queries; the data
 * region reserves its height and only shows skeletons for slow reads.
 */
export function DocumentLibrary({
  documents,
  total,
  isLoading,
  error,
  activeDocumentId,
  hasMore,
  onShowMore,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  onRetry,
  creating,
}: DocumentLibraryProps) {
  const showSkeleton = useDelayedFlag(
    isLoading && documents === undefined && !error,
    SKELETON_DELAY_MS
  );
  const items = documents?.items ?? EMPTY_DOCUMENTS;

  return (
    <Card asChild>
      <section className="library" aria-labelledby="library-heading">
        <CardHeader className="library-head">
          <div className="library-title">
            <CardTitle asChild>
              <h2 id="library-heading">Documents</h2>
            </CardTitle>
            {documents !== undefined && (
              <Badge variant="secondary" className="library-count">
                {total} {total === 1 ? "document" : "documents"}
              </Badge>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            onClick={onCreate}
            disabled={creating}
            aria-busy={creating || undefined}
          >
            <Plus size={14} />
            {creating ? "Creating…" : "New document"}
          </Button>
        </CardHeader>

        <CardContent className="library-content">
          {error && items.length === 0 ? (
            <div className="inline-error" role="alert">
              <span>Could not load your documents.</span>
              <Button type="button" variant="ghost" size="sm" onClick={onRetry}>
                <RotateCcw size={13} /> Retry
              </Button>
            </div>
          ) : documents === undefined ? (
            showSkeleton ? (
              <SkeletonRegion
                label="Loading documents"
                className="library-list library-list--skeleton"
              >
                {[0, 1, 2].map(index => (
                  <div key={index} className="library-skeleton-row">
                    <div className="library-skeleton-body">
                      <Skeleton className="skeleton-title-line" />
                      <Skeleton className="skeleton-meta-line" />
                    </div>
                    <Skeleton className="library-skeleton-action" />
                  </div>
                ))}
              </SkeletonRegion>
            ) : (
              <div
                className="library-list library-list--placeholder"
                aria-hidden="true"
              >
                {[0, 1, 2].map(index => (
                  <div key={index} className="library-placeholder" />
                ))}
              </div>
            )
          ) : (
            <ul className="library-list" aria-label="Your documents">
              {items.map(document => {
                const isActive = document.id === activeDocumentId;
                return (
                  <li key={document.id}>
                    <div
                      className={`doc-item${isActive ? " doc-item--active" : ""}`}
                    >
                      <button
                        type="button"
                        className="doc-select"
                        onClick={() => onSelect(document.id)}
                        aria-current={isActive ? "true" : undefined}
                        title={document.title}
                      >
                        <span className="doc-title">{document.title}</span>
                        <span
                          className="doc-meta"
                          title={`Last edited ${formatFullTimestamp(document.updatedAt)}`}
                        >
                          {formatTimestamp(document.updatedAt)} ·{" "}
                          {document.wordCount.toLocaleString()} words
                        </span>
                      </button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="doc-menu-button"
                            aria-label={`Actions for ${document.title}`}
                          >
                            <MoreHorizontal size={15} />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => onRename(document)}>
                            <Pencil size={14} />
                            Rename
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="menu-item-danger"
                            onClick={() => onDelete(document)}
                          >
                            <Trash2 size={14} />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </li>
                );
              })}
              {hasMore && (
                <li>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="library-more"
                    onClick={onShowMore}
                    disabled={isLoading}
                  >
                    {isLoading
                      ? "Loading…"
                      : `Show more (${total - items.length})`}
                  </Button>
                </li>
              )}
            </ul>
          )}
        </CardContent>
      </section>
    </Card>
  );
}
