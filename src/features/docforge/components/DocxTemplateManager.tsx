import { useId, useState, type ChangeEvent } from "react";
import { RotateCcw, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { SKELETON_DELAY_MS } from "@/config/constants";
import { useDelayedFlag } from "@/hooks/useDelayedFlag";
import type { DocxTemplateLibrary } from "../hooks/useDocxTemplateLibrary";
import { formatFileSize } from "../utils/format";

interface DocxTemplateManagerProps {
  library: DocxTemplateLibrary;
  /** Prefix for unique input ids when multiple managers could exist. */
  idPrefix?: string;
}

/**
 * Upload, validate, select, and remove DOCX export styles. Only the template's
 * default font is applied on export; raw template bytes are never persisted.
 */
export function DocxTemplateManager({
  library,
  idPrefix = "docx-template",
}: DocxTemplateManagerProps) {
  const inputId = useId();
  const fileInputId = `${idPrefix}-${inputId}`;
  const errorId = `${fileInputId}-error`;
  const [submitting, setSubmitting] = useState(false);
  const showLoadingSkeleton = useDelayedFlag(
    library.isLoading && library.docxTemplates.length === 0,
    SKELETON_DELAY_MS
  );
  const showParsingSkeleton = useDelayedFlag(
    library.isParsing,
    SKELETON_DELAY_MS
  );

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file || submitting) return;
    setSubmitting(true);
    try {
      await library.uploadTemplate(file);
    } finally {
      setSubmitting(false);
      // Allow choosing the same file again after a failed attempt.
      input.value = "";
    }
  };

  return (
    <div className="docx-manager">
      <label className="template-upload" htmlFor={fileInputId}>
        <span className="template-upload-title">
          <Upload size={14} /> Upload DOCX template
        </span>
        <span className="template-upload-hint">
          We read the document&apos;s default font from word/styles.xml. The
          file stays on your device (5 MB max).
        </span>
        <input
          id={fileInputId}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={event => void handleFileChange(event)}
          disabled={library.isParsing || submitting}
          aria-describedby={library.parseError ? errorId : undefined}
          aria-invalid={library.parseError ? true : undefined}
        />
      </label>

      {(library.isParsing || showParsingSkeleton) && (
        <div className="parse-status-slot">
          {showParsingSkeleton ? (
            <SkeletonRegion label="Reading DOCX template" className="parse-skeleton">
              <div className="parse-skeleton-row">
                <Skeleton className="skeleton-radio" />
                <div className="template-row-body">
                  <Skeleton className="skeleton-line" />
                  <Skeleton className="skeleton-line skeleton-line--short" />
                </div>
              </div>
            </SkeletonRegion>
          ) : (
            <span className="sr-only" role="status">
              Reading DOCX template
            </span>
          )}
        </div>
      )}

      {library.parseError && (
        <div className="inline-error" role="alert" id={errorId}>
          <span>{library.parseError}</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={library.clearParseError}
          >
            Dismiss
          </Button>
        </div>
      )}

      {library.loadError && library.docxTemplates.length === 0 ? (
        <div className="inline-error" role="alert">
          <span>Could not load your Word templates.</span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={library.reload}
          >
            <RotateCcw size={13} /> Retry
          </Button>
        </div>
      ) : library.isLoading && library.docxTemplates.length === 0 ? (
        showLoadingSkeleton ? (
          <SkeletonRegion label="Loading Word templates" className="template-list">
            <div className="template-row template-row--skeleton">
              <Skeleton className="skeleton-radio" />
              <div className="template-row-body">
                <Skeleton className="skeleton-title-line" />
                <Skeleton className="skeleton-meta-line" />
              </div>
            </div>
          </SkeletonRegion>
        ) : (
          <div className="template-list-placeholder" aria-hidden="true" />
        )
      ) : (
        <fieldset className="docx-options">
          <legend className="docx-options-legend">
            Word style for DOCX export
          </legend>
          <label className="radio-option">
            <input
              type="radio"
              name={fileInputId}
              checked={library.selectedTemplateId === null}
              onChange={() => void library.selectTemplate(null)}
            />
            <span className="radio-option-body">
              <span className="radio-option-title">Default font</span>
              <span className="radio-option-meta">
                Use the built-in document font
              </span>
            </span>
          </label>
          {library.docxTemplates.map(template => {
            const isSelected = library.selectedTemplateId === template.id;
            const meta = template.docx;
            return (
              <div
                key={template.id}
                className={`radio-option radio-option--row${
                  isSelected ? " radio-option--selected" : ""
                }`}
              >
                <label className="radio-option-label">
                  <input
                    type="radio"
                    name={fileInputId}
                    checked={isSelected}
                    onChange={() => void library.selectTemplate(template.id)}
                  />
                  <span className="radio-option-body">
                    <span className="radio-option-title">
                      {template.name}
                      {isSelected && (
                        <span className="chip chip--active">In use</span>
                      )}
                    </span>
                    <span className="radio-option-meta">
                      {meta
                        ? `${meta.fontFamily} · ${formatFileSize(meta.size)} · ${meta.fileName}`
                        : "Word template"}
                    </span>
                  </span>
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="docx-delete"
                  aria-label={`Remove Word template ${template.name}`}
                  disabled={library.deletingId === template.id}
                  onClick={() => void library.deleteTemplate(template.id)}
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            );
          })}
        </fieldset>
      )}

      <p className="template-note">
        Only the template&apos;s default font is applied to exports. Full
        template styling (headers, margins, custom styles) isn&apos;t cloned.
      </p>
    </div>
  );
}
