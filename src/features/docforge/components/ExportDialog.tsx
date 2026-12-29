import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { SKELETON_DELAY_MS } from "@/config/constants";
import { normalizeFilename } from "@/services/docxExport";
import { useDelayedFlag } from "@/hooks/useDelayedFlag";
import type { CodeTheme } from "@/types/docforge";
import { useDocxExport } from "../hooks/useDocxExport";
import { useDocxTemplateLibrary } from "../hooks/useDocxTemplateLibrary";
import { DocxTemplateManager } from "./DocxTemplateManager";

interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  content: string;
  codeTheme: CodeTheme;
  documentTitle: string;
}

/**
 * DOCX export dialog: file name, persistent DOCX template selection/upload,
 * inline error handling, and an in-progress skeleton when generation is slow.
 */
export function ExportDialog({
  open,
  onOpenChange,
  content,
  codeTheme,
  documentTitle,
}: ExportDialogProps) {
  const library = useDocxTemplateLibrary();
  const templateStyle = library.selectedTemplate?.docx?.fontFamily
    ? { fontFamily: library.selectedTemplate.docx.fontFamily }
    : undefined;
  const {
    filename,
    setFilename,
    isExporting,
    exportError,
    clearExportError,
    prepareForOpen,
    confirmDocx,
  } = useDocxExport({
    content,
    codeTheme,
    documentTitle,
    templateStyle,
  });
  const showProgressSkeleton = useDelayedFlag(isExporting, SKELETON_DELAY_MS);

  useEffect(() => {
    if (open) prepareForOpen();
  }, [open, prepareForOpen]);

  const handleOpenChange = (next: boolean) => {
    if (isExporting) return;
    onOpenChange(next);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const exported = await confirmDocx();
    if (exported) onOpenChange(false);
  };

  const sanitized = normalizeFilename(filename);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="export-dialog">
        <form className="dialog-form" onSubmit={event => void handleSubmit(event)}>
          <DialogHeader>
            <DialogTitle>Export DOCX</DialogTitle>
            <DialogDescription>
              Download the open document as a Word file with native tables and
              editable equations.
            </DialogDescription>
          </DialogHeader>

          <div className="form-field">
            <label htmlFor="export-filename">File name</label>
            <div className="filename-input">
              <Input
                id="export-filename"
                value={filename}
                onChange={event => setFilename(event.target.value)}
                placeholder="document-name"
                autoComplete="off"
                spellCheck={false}
                disabled={isExporting}
                aria-describedby="export-filename-hint"
              />
              <span className="filename-suffix" aria-hidden="true">
                .docx
              </span>
            </div>
            <p id="export-filename-hint" className="field-hint">
              Saved as <strong>{sanitized}.docx</strong>
            </p>
          </div>

          <DocxTemplateManager library={library} idPrefix="export-docx" />

          {isExporting && showProgressSkeleton && (
            <SkeletonRegion label="Building DOCX export" className="export-progress">
              <Skeleton className="skeleton-line" />
              <Skeleton className="skeleton-line skeleton-line--short" />
            </SkeletonRegion>
          )}

          {exportError && (
            <p className="form-error" role="alert">
              {exportError}
            </p>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isExporting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isExporting}
              aria-busy={isExporting || undefined}
              onClick={clearExportError}
            >
              {isExporting ? "Exporting…" : "Download DOCX"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
