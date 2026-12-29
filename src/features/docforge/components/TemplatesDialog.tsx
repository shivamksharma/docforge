import { useEffect, useMemo, useRef, useState } from "react";
import { FilePlus2, FileText, Globe, RotateCcw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import {
  MAX_TEMPLATE_NAME_LENGTH,
  SKELETON_DELAY_MS,
} from "@/config/constants";
import { useDelayedFlag } from "@/hooks/useDelayedFlag";
import { trackTelemetryEvent } from "@/services/telemetry";
import { useDatabaseStatus } from "@/state/RepositoriesContext";
import type { PublicTemplateRecord, TemplateRecord } from "@/types/docforge";
import { getUserErrorMessage } from "@/utils/errors";
import { logger } from "@/utils/logger";
import { usePublicTemplates, useTemplates } from "../hooks/useDocForgeData";
import { useDocxTemplateLibrary } from "../hooks/useDocxTemplateLibrary";
import { DocxTemplateManager } from "./DocxTemplateManager";

function publicTemplateToRecord(template: PublicTemplateRecord): TemplateRecord {
  return {
    id: `public:${template.id}`,
    name: template.title,
    kind: "markdown",
    description: template.description,
    category: template.category,
    content: template.content,
    sortOrder: template.sortOrder,
    createdAt: 0,
    updatedAt: template.updatedAt,
  };
}

interface TemplatesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeDocumentId: string | null;
  currentContent: string;
  /** Focus the save-as-template name field when opened from "Save template". */
  focusSave: boolean;
  onApplyTemplate: (template: TemplateRecord) => Promise<void>;
}

/**
 * Template hub: apply built-in/user document templates, save the current
 * document as a reusable template, and manage Word export styles.
 */
export function TemplatesDialog({
  open,
  onOpenChange,
  activeDocumentId,
  currentContent,
  focusSave,
  onApplyTemplate,
}: TemplatesDialogProps) {
  const { repositories } = useDatabaseStatus();
  const { templates, isLoading, error, reload } =
    useTemplates(open);
  const publicTemplates = usePublicTemplates(open);
  const docxLibrary = useDocxTemplateLibrary();

  const [name, setName] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TemplateRecord | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const documentTemplates = useMemo(
    () =>
      (templates ?? []).filter(
        template => template.kind === "builtin" || template.kind === "markdown"
      ),
    [templates]
  );
  const showListSkeleton = useDelayedFlag(
    open && isLoading && documentTemplates.length === 0,
    SKELETON_DELAY_MS
  );
  const showPublicSkeleton = useDelayedFlag(
    open &&
      publicTemplates.available &&
      publicTemplates.isLoading &&
      publicTemplates.templates.length === 0 &&
      !publicTemplates.error,
    SKELETON_DELAY_MS
  );

  // Clear transient feedback each time the dialog opens/closes.
  useEffect(() => {
    if (!open) {
      setSaveError(null);
      setSaveNotice(null);
      setApplyError(null);
      setDeleteTarget(null);
      setName("");
    } else {
      setSaveError(null);
      setSaveNotice(null);
      setApplyError(null);
    }
  }, [open]);

  useEffect(() => {
    if (open && focusSave) {
      const timer = window.setTimeout(() => {
        nameInputRef.current?.focus();
      }, 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [open, focusSave]);

  const canSaveCurrent = Boolean(activeDocumentId) && Boolean(currentContent.trim());

  const handleSaveTemplate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    setSaveError(null);
    setSaveNotice(null);
    const trimmed = name.trim();
    if (!trimmed) {
      setSaveError("Enter a template name.");
      return;
    }
    if (!activeDocumentId || !currentContent.trim()) {
      setSaveError("Add some content before saving a template.");
      return;
    }
    if (!repositories) {
      setSaveError("Local storage is not ready yet.");
      return;
    }
    setIsSaving(true);
    try {
      const result = await repositories.templates.createMarkdownTemplate(
        trimmed,
        currentContent
      );
      setName("");
      const message = result.updated
        ? `Updated “${result.template.name}”`
        : `Saved “${result.template.name}” as a template`;
      setSaveNotice(message);
      toast.success(message);
    } catch (caught) {
      logger.error("Saving template failed", caught);
      setSaveError(getUserErrorMessage(caught, "Could not save that template."));
    } finally {
      setIsSaving(false);
    }
  };

  const handleApply = async (template: TemplateRecord) => {
    if (applyingId) return;
    setApplyingId(template.id);
    setApplyError(null);
    try {
      await onApplyTemplate(template);
      trackTelemetryEvent("template_applied", {
        source: template.id.startsWith("public:") ? "shared" : "local",
      });
      onOpenChange(false);
    } catch (caught) {
      logger.error("Applying template failed", caught);
      setApplyError(
        getUserErrorMessage(caught, "Could not apply that template.")
      );
    } finally {
      setApplyingId(null);
    }
  };

  const handleDeleteTemplate = async () => {
    if (!deleteTarget) return;
    if (!repositories) throw new Error("Local storage is not ready yet.");
    await repositories.templates.deleteTemplate(deleteTarget.id);
    toast.success(`Deleted “${deleteTarget.name}”`);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="templates-dialog">
          <DialogHeader>
            <DialogTitle>Templates</DialogTitle>
            <DialogDescription>
              Apply a starting point, save your own, or manage Word export
              styles. Everything is stored in this browser.
            </DialogDescription>
          </DialogHeader>

          {activeDocumentId && (
            <section className="template-section" aria-labelledby="save-template-heading">
              <h3 id="save-template-heading">Save current as template</h3>
              {canSaveCurrent ? (
                <form className="save-template-form" onSubmit={event => void handleSaveTemplate(event)}>
                  <div className="form-field">
                    <label htmlFor="template-name-input">Template name</label>
                    <Input
                      id="template-name-input"
                      ref={nameInputRef}
                      value={name}
                      maxLength={MAX_TEMPLATE_NAME_LENGTH}
                      placeholder="e.g. Lab report outline"
                      onChange={event => {
                        setName(event.target.value);
                        if (saveError) setSaveError(null);
                        if (saveNotice) setSaveNotice(null);
                      }}
                      disabled={isSaving}
                    />
                  </div>
                  <Button type="submit" disabled={isSaving} aria-busy={isSaving || undefined}>
                    <Save size={14} />
                    {isSaving ? "Saving…" : "Save template"}
                  </Button>
                </form>
              ) : (
                <p className="template-note">
                  Add some content to the open document to save it as a template.
                </p>
              )}
              {saveError && (
                <p className="form-error" role="alert">
                  {saveError}
                </p>
              )}
              {saveNotice && (
                <p className="form-success" role="status">
                  {saveNotice}
                </p>
              )}
            </section>
          )}

          <section className="template-section" aria-labelledby="document-templates-heading">
            <h3 id="document-templates-heading">Document templates</h3>
            {error && documentTemplates.length === 0 ? (
              <div className="inline-error" role="alert">
                <span>Could not load your templates.</span>
                <Button type="button" variant="ghost" size="sm" onClick={reload}>
                  <RotateCcw size={13} /> Retry
                </Button>
              </div>
            ) : isLoading && documentTemplates.length === 0 ? (
              showListSkeleton ? (
                <SkeletonRegion
                  label="Loading templates"
                  className="template-list"
                >
                  {[0, 1, 2].map(index => (
                    <div
                      key={index}
                      className="template-row template-row--skeleton"
                    >
                      <div className="template-row-body">
                        <Skeleton className="skeleton-title-line" />
                        <Skeleton className="skeleton-meta-line" />
                      </div>
                      <Skeleton className="skeleton-button" />
                    </div>
                  ))}
                </SkeletonRegion>
              ) : (
                <div className="template-list-placeholder" aria-hidden="true" />
              )
            ) : documentTemplates.length === 0 ? (
              <div className="template-empty">
                <FileText size={18} />
                <p>No document templates yet.</p>
              </div>
            ) : (
              <ul className="template-list">
                {documentTemplates.map(template => (
                  <li key={template.id} className="template-row">
                    <div className="template-row-body">
                      <div className="template-row-title">
                        <strong>{template.name}</strong>
                        <span className="chip">
                          {template.kind === "builtin" ? "Built-in" : "Saved"}
                        </span>
                      </div>
                      {template.description && (
                        <p>{template.description}</p>
                      )}
                    </div>
                    <div className="template-row-actions">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={applyingId !== null}
                        aria-busy={applyingId === template.id || undefined}
                        aria-label={`Use template ${template.name}`}
                        onClick={() => void handleApply(template)}
                      >
                        <FilePlus2 size={14} />
                        {applyingId === template.id ? "Applying…" : "Use"}
                      </Button>
                      {template.kind !== "builtin" && (
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Delete template ${template.name}`}
                          disabled={applyingId !== null}
                          onClick={() => setDeleteTarget(template)}
                        >
                          <Trash2 size={14} />
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {applyError && (
              <p className="form-error" role="alert">
                {applyError}
              </p>
            )}
          </section>

          {publicTemplates.available && (
            <section
              className="template-section"
              aria-labelledby="shared-templates-heading"
            >
              <h3 id="shared-templates-heading">Shared templates</h3>
              {publicTemplates.error &&
              publicTemplates.templates.length === 0 ? (
                <div className="inline-error" role="alert">
                  <span>
                    Shared templates are unavailable right now. Your local
                    templates still work.
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={publicTemplates.reload}
                  >
                    <RotateCcw size={13} /> Retry
                  </Button>
                </div>
              ) : publicTemplates.isLoading &&
                publicTemplates.templates.length === 0 ? (
                showPublicSkeleton ? (
                  <SkeletonRegion
                    label="Loading shared templates"
                    className="template-list"
                  >
                    {[0, 1, 2].map(index => (
                      <div
                        key={index}
                        className="template-row template-row--skeleton"
                      >
                        <div className="template-row-body">
                          <Skeleton className="skeleton-title-line" />
                          <Skeleton className="skeleton-meta-line" />
                        </div>
                        <Skeleton className="skeleton-button" />
                      </div>
                    ))}
                  </SkeletonRegion>
                ) : (
                  <div
                    className="template-list-placeholder"
                    aria-hidden="true"
                  />
                )
              ) : publicTemplates.templates.length === 0 ? (
                <div className="template-empty">
                  <Globe size={18} />
                  <p>No shared templates published yet.</p>
                </div>
              ) : (
                <>
                  {publicTemplates.error && (
                    <div className="inline-error" role="status">
                      <span>
                        Couldn’t refresh shared templates. Showing cached
                        copies.
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={publicTemplates.reload}
                      >
                        <RotateCcw size={13} /> Retry
                      </Button>
                    </div>
                  )}
                  <ul className="template-list" aria-label="Shared templates">
                    {publicTemplates.templates.map(template => {
                      const record = publicTemplateToRecord(template);
                      const isApplying = applyingId === record.id;
                      return (
                        <li key={template.id} className="template-row">
                          <div className="template-row-body">
                            <div className="template-row-title">
                              <strong>{template.title}</strong>
                              <span className="chip">Shared</span>
                            </div>
                            {template.description && (
                              <p>{template.description}</p>
                            )}
                          </div>
                          <div className="template-row-actions">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={applyingId !== null}
                              aria-busy={isApplying || undefined}
                              aria-label={`Use template ${template.title}`}
                              onClick={() => void handleApply(record)}
                            >
                              <FilePlus2 size={14} />
                              {isApplying ? "Applying…" : "Use"}
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </section>
          )}

          <section className="template-section" aria-labelledby="word-templates-heading">
            <h3 id="word-templates-heading">Word export styles (DOCX)</h3>
            <DocxTemplateManager library={docxLibrary} idPrefix="library-docx" />
          </section>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={next => {
          if (!next) setDeleteTarget(null);
        }}
        title={deleteTarget ? `Delete “${deleteTarget.name}”?` : "Delete template?"}
        description="This removes the template from this browser. Documents you already created from it are not affected."
        confirmLabel="Delete template"
        destructive
        onConfirm={handleDeleteTemplate}
      />
    </>
  );
}
