import { useCallback, useState } from "react";
import { toast } from "sonner";
import { exportMarkdownToDocx } from "@/services/docxExport";
import { startTelemetryTrace, trackTelemetryEvent } from "@/services/telemetry";
import type { CodeTheme, DocxTemplateStyle } from "@/types/docforge";
import { getUserErrorMessage } from "@/utils/errors";
import { logger } from "@/utils/logger";
import { DEFAULT_FILENAME } from "@/config/constants";

interface UseDocxExportOptions {
  content: string;
  codeTheme: CodeTheme;
  documentTitle: string;
  templateStyle?: DocxTemplateStyle;
}

export interface DocxExportController {
  filename: string;
  setFilename: (value: string) => void;
  isExporting: boolean;
  exportError: string | null;
  clearExportError: () => void;
  /** Resets filename + error each time the dialog opens. */
  prepareForOpen: () => void;
  /** Runs the export; resolves true when the file was generated. */
  confirmDocx: () => Promise<boolean>;
}

export function useDocxExport({
  content,
  codeTheme,
  documentTitle,
  templateStyle,
}: UseDocxExportOptions): DocxExportController {
  const [filename, setFilenameState] = useState(DEFAULT_FILENAME);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const setFilename = useCallback((value: string) => {
    setFilenameState(value);
    setExportError(null);
  }, []);

  const clearExportError = useCallback(() => setExportError(null), []);

  const prepareForOpen = useCallback(() => {
    setFilenameState(documentTitle.trim() || DEFAULT_FILENAME);
    setExportError(null);
  }, [documentTitle]);

  const confirmDocx = useCallback(async (): Promise<boolean> => {
    if (isExporting) return false;
    setIsExporting(true);
    setExportError(null);
    const stopTrace = startTelemetryTrace("docx_export");
    try {
      await exportMarkdownToDocx({
        markdown: content,
        codeTheme,
        templateStyle,
        filename,
      });
      toast.success("DOCX downloaded");
      trackTelemetryEvent("docx_export_completed");
      return true;
    } catch (caught) {
      logger.error("DOCX export failed", caught);
      trackTelemetryEvent("docx_export_failed");
      setExportError(
        getUserErrorMessage(
          caught,
          "DOCX export failed. Try again or use a shorter document."
        )
      );
      return false;
    } finally {
      stopTrace();
      setIsExporting(false);
    }
  }, [content, codeTheme, templateStyle, filename, isExporting]);

  return {
    filename,
    setFilename,
    isExporting,
    exportError,
    clearExportError,
    prepareForOpen,
    confirmDocx,
  };
}
