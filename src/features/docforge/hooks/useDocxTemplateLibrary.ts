import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { readTemplateStyle } from "@/services/docxExport";
import { useDatabaseStatus } from "@/state/RepositoriesContext";
import type { TemplateRecord } from "@/types/docforge";
import { getUserErrorMessage } from "@/utils/errors";
import { logger } from "@/utils/logger";
import { useTemplates, usePreferenceState } from "./useDocForgeData";

export interface DocxTemplateLibrary {
  docxTemplates: TemplateRecord[];
  selectedTemplate: TemplateRecord | null;
  selectedTemplateId: string | null;
  isLoading: boolean;
  loadError: unknown;
  reload: () => void;
  isParsing: boolean;
  parseError: string | null;
  clearParseError: () => void;
  uploadTemplate: (file: File) => Promise<TemplateRecord | null>;
  selectTemplate: (id: string | null) => Promise<void>;
  deletingId: string | null;
  deleteTemplate: (id: string) => Promise<boolean>;
}

/**
 * Live DOCX export-style templates: list, upload (validated + parsed
 * off the main paint), selection preference, and deletion.
 */
export function useDocxTemplateLibrary(): DocxTemplateLibrary {
  const { repositories } = useDatabaseStatus();
  const { templates, isLoading, error, reload } = useTemplates(true);
  const selection = usePreferenceState("activeDocxTemplateId");
  const setSelection = selection.setValue;
  const selectedId = selection.value ?? null;
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const docxTemplates = useMemo(
    () => (templates ?? []).filter(template => template.kind === "docx"),
    [templates]
  );
  const selectedTemplate = useMemo(
    () =>
      docxTemplates.find(template => template.id === selectedId) ?? null,
    [docxTemplates, selectedId]
  );

  const clearParseError = useCallback(() => setParseError(null), []);

  const selectTemplate = useCallback(
    async (id: string | null) => {
      try {
        await setSelection(id);
      } catch (caught) {
        logger.error("Could not select DOCX template", caught);
        toast.error(
          getUserErrorMessage(caught, "Could not select that template.")
        );
      }
    },
    [setSelection]
  );

  const uploadTemplate = useCallback(
    async (file: File): Promise<TemplateRecord | null> => {
      setParseError(null);
      setIsParsing(true);
      try {
        const style = await readTemplateStyle(file);
        if (!repositories) {
          throw new Error("Local storage is not ready yet.");
        }
        const saved = await repositories.templates.saveDocxTemplate({
          fileName: file.name,
          fontFamily: style.fontFamily,
          size: file.size,
        });
        try {
          await setSelection(saved.id);
        } catch (selectionError) {
          logger.error(
            "DOCX template saved but could not be selected",
            selectionError
          );
          toast.error(
            getUserErrorMessage(
              selectionError,
              "Template saved, but it could not be selected."
            )
          );
        }
        toast.success(`“${saved.name}” added (${style.fontFamily})`);
        return saved;
      } catch (caught) {
        logger.error("DOCX template upload failed", caught);
        setParseError(
          getUserErrorMessage(caught, "Could not read that DOCX template.")
        );
        return null;
      } finally {
        setIsParsing(false);
      }
    },
    [repositories, setSelection]
  );

  const deleteTemplate = useCallback(
    async (id: string): Promise<boolean> => {
      if (!repositories) {
        toast.error("Local storage is not ready yet.");
        return false;
      }
      setDeletingId(id);
      try {
        await repositories.templates.deleteTemplate(id);
        if (selectedIdRef.current === id) {
          try {
            await setSelection(null);
          } catch (selectionError) {
            logger.error(
              "DOCX template deleted but selection was not cleared",
              selectionError
            );
            toast.error(
              getUserErrorMessage(
                selectionError,
                "Template deleted, but the export style could not be reset."
              )
            );
          }
        }
        toast.success("Word template removed");
        return true;
      } catch (caught) {
        logger.error("Could not delete Word template", caught);
        toast.error(
          getUserErrorMessage(caught, "Could not delete that template.")
        );
        return false;
      } finally {
        setDeletingId(null);
      }
    },
    [repositories, setSelection]
  );

  return {
    docxTemplates,
    selectedTemplate,
    selectedTemplateId: selectedId,
    isLoading,
    loadError: error,
    reload,
    isParsing,
    parseError,
    clearParseError,
    uploadTemplate,
    selectTemplate,
    deletingId,
    deleteTemplate,
  };
}
