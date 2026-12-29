import {
  useEffect,
  useRef,
  type ClipboardEvent,
  type DragEvent,
  type FocusEvent,
  type KeyboardEvent,
} from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  Code2,
  FlaskConical,
  PenLine,
  RotateCcw,
  WandSparkles,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Skeleton,
  SkeletonRegion,
  SkeletonText,
} from "@/components/ui/skeleton";
import { SKELETON_DELAY_MS } from "@/config/constants";
import { useDelayedFlag } from "@/hooks/useDelayedFlag";
import type { CodeTheme } from "@/types/docforge";
import { CODE_THEMES } from "../constants";
import type { MarkdownPreviewState } from "../hooks/useMarkdownPreview";
import { htmlToMarkdown } from "../utils/markdown";
import { CompatibilityPanel } from "./CompatibilityPanel";

interface PreviewPaneProps {
  content: string;
  preview: MarkdownPreviewState;
  codeTheme: CodeTheme;
  editing: boolean;
  compatibilityOpen: boolean;
  isLoading: boolean;
  showLoadingSkeleton: boolean;
  onApplySample: () => void;
  onOpenTemplates: () => void;
  onBeginEdit: () => void;
  onCommitEdit: (markdown: string) => void;
  onCancelEdit: () => void;
  onToggleCompatibility: () => void;
  onCodeThemeChange: (theme: CodeTheme) => void;
  /** True when panes are presented through the mobile tab switcher. */
  tabbed?: boolean;
  hidden?: boolean;
  id?: string;
  tabId?: string;
}

/** Inserts plain text at the current selection (used for paste in preview edit). */
function insertPlainText(text: string): void {
  if (!text) return;
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return;
  const range = selection.getRangeAt(0);
  range.deleteContents();
  const textNode = document.createTextNode(text);
  range.insertNode(textNode);
  range.setStartAfter(textNode);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function PreviewPane({
  content,
  preview,
  codeTheme,
  editing,
  compatibilityOpen,
  isLoading,
  showLoadingSkeleton,
  onApplySample,
  onOpenTemplates,
  onBeginEdit,
  onCommitEdit,
  onCancelEdit,
  onToggleCompatibility,
  onCodeThemeChange,
  tabbed = false,
  hidden = false,
  id,
  tabId,
}: PreviewPaneProps) {
  const articleRef = useRef<HTMLElement | null>(null);
  const hasContent = Boolean(content);
  const previewHtml = preview.html;
  const previewError = preview.error;
  const showInitialSkeleton = useDelayedFlag(
    Boolean(
      !isLoading &&
      hasContent &&
      !previewHtml &&
      preview.isRendering &&
      !previewError
    ),
    SKELETON_DELAY_MS
  );

  useEffect(() => {
    if (!editing) return;
    const element = articleRef.current;
    if (element) element.focus();
  }, [editing]);

  const commitEdit = () => {
    const element = articleRef.current;
    if (!element) {
      onCancelEdit();
      return;
    }
    onCommitEdit(htmlToMarkdown(element.innerHTML));
  };

  const handleBlur = (event: FocusEvent<HTMLElement>) => {
    if (!editing) return;
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    commitEdit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!editing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancelEdit();
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLElement>) => {
    if (!editing) return;
    event.preventDefault();
    insertPlainText(event.clipboardData.getData("text/plain"));
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    if (!editing) return;
    event.preventDefault();
  };

  const canBeginEdit =
    !isLoading && hasContent && Boolean(previewHtml) && !previewError;
  const compatibilityLabel = compatibilityOpen ? "Document" : "Compatibility";
  const codeThemeLabel = CODE_THEMES[codeTheme].label;

  return (
    <Card asChild>
      <section
        id={id}
        className="pane preview-pane"
        aria-label={tabbed ? undefined : "Preview"}
        role={tabbed ? "tabpanel" : undefined}
        aria-labelledby={tabbed ? tabId : undefined}
        hidden={hidden}
      >
        <CardHeader className="pane-head">
          <CardTitle className="pane-title">
            <BookOpen size={15} aria-hidden="true" />
            <span>Preview</span>
            <Badge variant="secondary" className="live-chip">
              <span />
              LIVE
            </Badge>
            {editing && <Badge className="editing-chip">EDITING</Badge>}
            {!isLoading && hasContent && preview.isRendering && !editing && (
              <Badge variant="outline" className="render-chip" role="status">
                Updating…
              </Badge>
            )}
          </CardTitle>
          <CardAction className="pane-tools">
            {editing ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  onMouseDown={event => event.preventDefault()}
                  onClick={commitEdit}
                  aria-label="Done"
                  title="Finish editing and sync changes to Markdown"
                >
                  <Check size={15} aria-hidden="true" />
                  <span className="tool-label">Done</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onMouseDown={event => event.preventDefault()}
                  onClick={onCancelEdit}
                  aria-label="Cancel"
                  title="Cancel preview editing"
                >
                  <X size={15} aria-hidden="true" />
                  <span className="tool-label">Cancel</span>
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onBeginEdit}
                disabled={!canBeginEdit}
                aria-label="Edit preview"
                title={
                  canBeginEdit
                    ? "Edit the rendered document directly"
                    : "Add some content to edit the preview"
                }
              >
                <PenLine size={15} aria-hidden="true" />
                <span className="tool-label">Edit preview</span>
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onToggleCompatibility}
              disabled={isLoading || editing}
              aria-pressed={compatibilityOpen}
              aria-label={compatibilityLabel}
              title={
                compatibilityOpen
                  ? "Back to document preview"
                  : "Formula compatibility preview"
              }
            >
              <FlaskConical size={15} aria-hidden="true" />
              <span className="tool-label">{compatibilityLabel}</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isLoading}
                  aria-label={`Code theme: ${codeThemeLabel}`}
                  title="Change code block theme"
                >
                  <Code2 size={15} aria-hidden="true" />
                  <span className="tool-label">{codeThemeLabel}</span>
                  <ChevronDown size={13} aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" collisionPadding={8}>
                {(Object.keys(CODE_THEMES) as CodeTheme[]).map(theme => (
                  <DropdownMenuItem
                    key={theme}
                    onClick={() => onCodeThemeChange(theme)}
                  >
                    {CODE_THEMES[theme].label}
                    {theme === codeTheme && <Check size={13} />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <span className="paper-label">A4 · 1″ margins</span>
          </CardAction>
        </CardHeader>
        <div
          className="paper-wrap"
          aria-busy={preview.isRendering || undefined}
        >
          {isLoading ? (
            showLoadingSkeleton ? (
              <div className="paper paper-skeleton">
                <SkeletonRegion label="Loading document preview">
                  <Skeleton className="skeleton-heading-line" />
                  <SkeletonText lines={6} />
                  <Skeleton className="skeleton-block" />
                  <SkeletonText lines={3} />
                </SkeletonRegion>
              </div>
            ) : (
              <div className="paper paper-skeleton" aria-hidden="true" />
            )
          ) : compatibilityOpen ? (
            <CompatibilityPanel content={content} />
          ) : hasContent ? (
            previewError ? (
              <div className="paper preview-error" role="alert">
                <h2>Preview unavailable</h2>
                <p>{previewError}</p>
                <Button type="button" size="sm" onClick={preview.retry}>
                  <RotateCcw size={14} />
                  Try again
                </Button>
              </div>
            ) : previewHtml ? (
              <article
                key={editing ? "paper-editing" : "paper-preview"}
                ref={articleRef}
                className={`paper${editing ? " paper-editing" : ""}`}
                contentEditable={editing}
                suppressContentEditableWarning
                spellCheck={editing ? false : undefined}
                aria-label={
                  editing
                    ? "Editable document preview. Changes sync to Markdown when you finish."
                    : undefined
                }
                onBlur={editing ? handleBlur : undefined}
                onKeyDown={editing ? handleKeyDown : undefined}
                onPaste={editing ? handlePaste : undefined}
                onDrop={editing ? handleDrop : undefined}
                dangerouslySetInnerHTML={{ __html: previewHtml }}
              />
            ) : showInitialSkeleton ? (
              <div className="paper paper-skeleton">
                <SkeletonRegion label="Rendering document preview">
                  <Skeleton className="skeleton-heading-line" />
                  <SkeletonText lines={6} />
                  <Skeleton className="skeleton-block" />
                  <SkeletonText lines={3} />
                </SkeletonRegion>
              </div>
            ) : (
              <div className="paper paper-skeleton" aria-hidden="true" />
            )
          ) : (
            <article className="paper empty-paper">
              <div className="empty-state">
                <div className="empty-icon">
                  <WandSparkles size={20} />
                </div>
                <h2>Your document will appear here</h2>
                <p>
                  Start by pasting Markdown, apply a template, or load the
                  starter sample to see the formatter in action.
                </p>
                <div className="empty-actions">
                  <Button type="button" size="sm" onClick={onApplySample}>
                    Load sample
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onOpenTemplates}
                  >
                    Browse templates
                  </Button>
                </div>
              </div>
            </article>
          )}
        </div>
      </section>
    </Card>
  );
}
