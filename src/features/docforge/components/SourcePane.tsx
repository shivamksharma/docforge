import {
  Code2,
  Copy,
  LayoutTemplate,
  PenLine,
  RotateCcw,
  Save,
  Table2,
  Trash2,
  Type,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardHeader, CardTitle } from "@/components/ui/card";
import { SkeletonRegion, SkeletonText } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { countWords } from "@/utils/text";
import { shortcutLabel } from "../utils/platform";

interface SourcePaneProps {
  content: string;
  /** True while the active document is loading/switching. */
  isLoading: boolean;
  showSkeleton: boolean;
  /** Autosave error message, shown inline with a retry action. */
  saveError: string | null;
  onRetrySave: () => void;
  onContentChange: (value: string) => void;
  onOpenTemplates: () => void;
  onSaveTemplate: () => void;
  onCopy: () => void;
  onClear: () => void;
  onManualSnapshot: () => void;
  savingSnapshot: boolean;
  /** True when panes are presented through the mobile tab switcher. */
  tabbed?: boolean;
  hidden?: boolean;
  id?: string;
  tabId?: string;
}

export function SourcePane({
  content,
  isLoading,
  showSkeleton,
  saveError,
  onRetrySave,
  onContentChange,
  onOpenTemplates,
  onSaveTemplate,
  onCopy,
  onClear,
  onManualSnapshot,
  savingSnapshot,
  tabbed = false,
  hidden = false,
  id,
  tabId,
}: SourcePaneProps) {
  const wordCount = countWords(content);
  const hasContent = content.length > 0;
  const disabled = isLoading;

  return (
    <Card asChild>
      <section
        id={id}
        className="pane editor-pane"
        aria-label={tabbed ? undefined : "Markdown source"}
        role={tabbed ? "tabpanel" : undefined}
        aria-labelledby={tabbed ? tabId : undefined}
        hidden={hidden}
      >
        <CardHeader className="pane-head">
          <CardTitle className="pane-title">
            <PenLine size={15} aria-hidden="true" />
            <span>Source</span>
            <Badge variant="secondary" className="muted-chip">
              MARKDOWN
            </Badge>
          </CardTitle>
          <CardAction className="pane-tools">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onOpenTemplates}
              disabled={disabled}
              aria-label="Templates"
              title="Templates"
            >
              <LayoutTemplate size={15} aria-hidden="true" />
              <span className="tool-label">Templates</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onSaveTemplate}
              disabled={disabled || !hasContent}
              aria-label="Save current document as template"
              title="Save current document as template"
            >
              <Save size={15} aria-hidden="true" />
              <span className="tool-label">Save template</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onCopy}
              disabled={disabled || !hasContent}
              aria-label="Copy Markdown"
              title="Copy Markdown"
            >
              <Copy size={16} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClear}
              disabled={disabled || !hasContent}
              aria-label="Clear document"
              title="Clear document"
            >
              <Trash2 size={16} aria-hidden="true" />
            </Button>
          </CardAction>
        </CardHeader>
        <div className="format-strip">
          <span>
            <Type size={14} aria-hidden="true" />
            Paste anything
          </span>
          <span>
            <Code2 size={14} aria-hidden="true" />
            Code aware
          </span>
          <span>
            <Table2 size={14} aria-hidden="true" />
            Tables kept
          </span>
        </div>
        {saveError && !disabled && (
          <div className="inline-error inline-error--save" role="alert">
            <span>{saveError}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onRetrySave}
            >
              <RotateCcw size={13} /> Retry save
            </Button>
          </div>
        )}
        {isLoading ? (
          showSkeleton ? (
            <SkeletonRegion
              label="Loading document source"
              className="editor-skeleton"
            >
              <SkeletonText lines={9} />
            </SkeletonRegion>
          ) : (
            <div
              className="editor-skeleton editor-skeleton--placeholder"
              aria-hidden="true"
            />
          )
        ) : (
          <Textarea
            value={content}
            onChange={event => onContentChange(event.target.value)}
            placeholder={
              "Paste an AI response here…\n\nMarkdown, LaTeX, code blocks, and tables are all welcome."
            }
            className="editor"
            spellCheck={false}
            aria-label="Markdown source"
          />
        )}
        <div className="pane-foot">
          {isLoading ? (
            <span className="sr-only" role="status">
              Loading document source
            </span>
          ) : (
            <>
              <span>{wordCount.toLocaleString()} words</span>
              <span>{content.length.toLocaleString()} characters</span>
            </>
          )}
          <span className="pane-foot-shortcut" title="Save a manual version">
            <kbd>{shortcutLabel("Enter")}</kbd>
            <span>save version</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="pane-foot-button"
              onClick={onManualSnapshot}
              disabled={disabled || savingSnapshot}
              aria-busy={savingSnapshot || undefined}
            >
              {savingSnapshot ? "Saving…" : "Save version"}
            </Button>
          </span>
        </div>
      </section>
    </Card>
  );
}
