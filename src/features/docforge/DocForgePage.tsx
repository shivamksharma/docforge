import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { AlertTriangle, BookOpen, Check, PenLine } from "lucide-react";
import { toast } from "sonner";
import ErrorBoundary from "@/components/ErrorBoundary";
import { TelemetryConsentButton } from "@/components/TelemetryConsent";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PromptDialog } from "@/components/ui/prompt-dialog";
import {
  DEFAULT_CODE_THEME,
  DEFAULT_DOCUMENT_TITLE,
  DOCUMENT_PAGE_SIZE,
  MAX_TITLE_LENGTH,
  SKELETON_DELAY_MS,
} from "@/config/constants";
import { MEDIA_QUERIES } from "@/config/breakpoints";
import { BUILT_IN_TEMPLATES, SAMPLE_TEMPLATE_ID } from "@/config/templates";
import { useDelayedFlag } from "@/hooks/useDelayedFlag";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { usePrintMode } from "@/hooks/usePrintMode";
import { useVisualViewport } from "@/hooks/useVisualViewport";
import { trackTelemetryEvent } from "@/services/telemetry";
import { useDatabaseStatus } from "@/state/RepositoriesContext";
import type {
  CodeTheme,
  DocumentRecord,
  DocumentVersion,
  TemplateRecord,
} from "@/types/docforge";
import { copyTextToClipboard } from "@/utils/clipboard";
import { AppError, getUserErrorMessage } from "@/utils/errors";
import { logger } from "@/utils/logger";
import { DocumentLibrary } from "./components/DocumentLibrary";
import { ExportDialog } from "./components/ExportDialog";
import { HistoryDrawer } from "./components/HistoryDrawer";
import { PreviewPane } from "./components/PreviewPane";
import { SourcePane } from "./components/SourcePane";
import { TemplatesDialog } from "./components/TemplatesDialog";
import { Topbar, type SaveIndicator } from "./components/Topbar";
import { WorkspaceIntro } from "./components/WorkspaceIntro";
import { useAutosave } from "./hooks/useAutosave";
import {
  useDocument,
  useDocuments,
  usePreference,
  usePreferenceState,
  useTemplates,
} from "./hooks/useDocForgeData";
import { useMarkdownPreview } from "./hooks/useMarkdownPreview";

export default function DocForgePage() {
  const {
    repositories,
    status: dbStatus,
    error: dbError,
    retry: retryDatabase,
  } = useDatabaseStatus();

  const [documentLimit, setDocumentLimit] = useState(DOCUMENT_PAGE_SIZE);
  const {
    documents,
    error: documentsError,
    isLoading: documentsLoading,
    reload: reloadDocuments,
  } = useDocuments(documentLimit);

  const activeDocPref = usePreferenceState("activeDocumentId");
  const activeDocId = activeDocPref.value ?? null;
  const observedActiveDocId = activeDocPref.observedValue ?? null;
  const activeDocPrefLoading = activeDocPref.isLoading;
  const setActiveDocIdPreference = activeDocPref.setValue;

  const {
    document: activeDocument,
    error: activeDocumentError,
    isLoading: activeDocumentLoading,
    reload: reloadActiveDocument,
  } = useDocument(activeDocId);

  const codeThemePref = usePreferenceState("codeTheme");
  const codeTheme: CodeTheme = codeThemePref.value ?? DEFAULT_CODE_THEME;
  const setCodeThemePreference = codeThemePref.setValue;

  const { templates: allTemplates } = useTemplates(dbStatus === "ready");
  const activeDocxPref = usePreference("activeDocxTemplateId");
  const activeDocxTemplateName = useMemo(() => {
    const templates = allTemplates ?? [];
    return (
      templates.find(
        template =>
          template.id === activeDocxPref.value && template.kind === "docx"
      )?.name ?? null
    );
  }, [allTemplates, activeDocxPref.value]);

  const autosave = useAutosave({
    documentId: activeDocId,
    remoteContent: activeDocument?.content,
    remoteUpdatedAt: activeDocument?.updatedAt,
  });
  const {
    content,
    status: autosaveStatus,
    errorMessage: autosaveErrorMessage,
    setContent: setDraftContent,
    flush: flushAutosave,
    retry: retryAutosave,
    forceContent: forceDraftContent,
    getLatestContent,
  } = autosave;

  const isDocReady =
    activeDocId !== null &&
    activeDocument !== null &&
    autosave.readyDocumentId === activeDocId;
  const activeDocumentMissing =
    activeDocId !== null &&
    !activeDocumentLoading &&
    activeDocument === null &&
    !activeDocumentError;
  const contentLoading = !isDocReady;

  const preview = useMarkdownPreview(isDocReady ? content : "", codeTheme);
  const showPaneSkeleton = useDelayedFlag(contentLoading, SKELETON_DELAY_MS);

  // Below lg the editor and preview are presented through an accessible tab
  // switcher. Both panes stay mounted so content, scroll position, and the
  // contentEditable session survive tab changes. Printing temporarily uses
  // the split DOM (no `hidden` preview pane) so paper output is never blank.
  const tabbedMedia = useMediaQuery(MEDIA_QUERIES.tabbedPanes);
  const printing = usePrintMode();
  const tabbedPanes = tabbedMedia && !printing;
  const [activePane, setActivePane] = useState<"source" | "preview">("source");
  const sourceTabRef = useRef<HTMLButtonElement | null>(null);
  const previewTabRef = useRef<HTMLButtonElement | null>(null);
  useVisualViewport();

  const [editing, setEditing] = useState(false);
  const [compatibilityOpen, setCompatibilityOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [templatesFocusSave, setTemplatesFocusSave] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<DocumentRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentRecord | null>(null);
  const [clearDialogOpen, setClearDialogOpen] = useState(false);
  const [creating, setCreating] = useState<"blank" | "sample" | null>(null);
  const creatingRef = useRef(false);
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const savingSnapshotRef = useRef(false);
  const [fallbackBlockedId, setFallbackBlockedId] = useState<string | null>(
    null
  );
  const autoSelectBlockedRef = useRef(false);
  const [printNonce, setPrintNonce] = useState(0);
  const printPendingRef = useRef(false);
  const [autoCreateError, setAutoCreateError] = useState<unknown>(null);
  const autoCreatingRef = useRef(false);

  // ---- Workspace bootstrap: always keep one open document ----------------
  const ensureWorkspaceDocument = useCallback(async () => {
    if (!repositories || autoCreatingRef.current) return;
    autoCreatingRef.current = true;
    try {
      const { document } = await repositories.documents.ensureDocument();
      setAutoCreateError(null);
      try {
        await setActiveDocIdPreference(document.id);
      } catch (error) {
        logger.error("Default document could not be selected", error);
        toast.error(
          getUserErrorMessage(error, "Could not open your document.")
        );
      }
    } catch (error) {
      setAutoCreateError(error);
      logger.error("Could not create the default document", error);
      toast.error(
        getUserErrorMessage(error, "Could not create a new document.")
      );
    } finally {
      autoCreatingRef.current = false;
    }
  }, [repositories, setActiveDocIdPreference]);

  useEffect(() => {
    if (dbStatus !== "ready" || !documents || activeDocPrefLoading) return;
    if (documents.total > 0) {
      if (autoCreateError !== null) setAutoCreateError(null);
      return;
    }
    if (activeDocId !== null || observedActiveDocId !== null) return;
    if (autoCreateError !== null) return;
    void ensureWorkspaceDocument();
  }, [
    dbStatus,
    documents,
    activeDocPrefLoading,
    activeDocId,
    observedActiveDocId,
    autoCreateError,
    ensureWorkspaceDocument,
  ]);

  // ---- Active document selection repair -----------------------------------
  useEffect(() => {
    if (observedActiveDocId !== null) autoSelectBlockedRef.current = false;
  }, [observedActiveDocId]);

  useEffect(() => {
    if (dbStatus !== "ready" || !documents) return;
    if (activeDocId !== null) return;
    if (observedActiveDocId !== null) return;
    if (autoSelectBlockedRef.current) return;
    const first = documents.items[0];
    if (!first) return;
    void setActiveDocIdPreference(first.id).catch(error => {
      autoSelectBlockedRef.current = true;
      logger.error("Could not select a document", error);
      toast.error(getUserErrorMessage(error, "Could not open your document."));
    });
  }, [
    dbStatus,
    documents,
    activeDocId,
    observedActiveDocId,
    setActiveDocIdPreference,
  ]);

  useEffect(() => {
    if (dbStatus !== "ready" || !documents) return;
    if (activeDocId === null) return;
    if (activeDocumentLoading || activeDocument !== null || activeDocumentError) {
      return;
    }
    if (observedActiveDocId !== activeDocId) return;
    if (fallbackBlockedId === activeDocId) return;
    const fallback =
      documents.items.find(item => item.id !== activeDocId)?.id ?? null;
    void setActiveDocIdPreference(fallback).catch(error => {
      logger.error("Could not repair active document selection", error);
      setFallbackBlockedId(activeDocId);
      toast.error(
        getUserErrorMessage(error, "Could not open another document.")
      );
    });
  }, [
    dbStatus,
    documents,
    activeDocId,
    observedActiveDocId,
    activeDocument,
    activeDocumentLoading,
    activeDocumentError,
    fallbackBlockedId,
    setActiveDocIdPreference,
  ]);

  // Reset transient editor modes whenever the open document changes.
  useEffect(() => {
    setEditing(false);
    setCompatibilityOpen(false);
    if (activeDocId === null) setHistoryOpen(false);
  }, [activeDocId]);

  // ---- Document actions ----------------------------------------------------
  const handleCreateDocument = useCallback(
    async (source: "blank" | "sample" = "blank") => {
      if (!repositories || creatingRef.current) return;
      creatingRef.current = true;
      setCreating(source);
      try {
        const sample = BUILT_IN_TEMPLATES.find(
          template => template.id === SAMPLE_TEMPLATE_ID
        );
        const created =
          source === "sample"
            ? await repositories.documents.createDocument({
                content: sample?.content ?? "",
                reason: "template",
              })
            : await repositories.documents.createDocument({});
        autoSelectBlockedRef.current = false;
        setFallbackBlockedId(null);
        let opened = true;
        try {
          await setActiveDocIdPreference(created.id);
        } catch (error) {
          opened = false;
          logger.error("Document created but could not be selected", error);
          toast.error(
            getUserErrorMessage(
              error,
              "Document created, but it could not be opened. Choose it from the library."
            )
          );
        }
        if (opened) {
          toast.success(
            source === "sample"
              ? "Sample document created"
              : "New document created"
          );
        }
        trackTelemetryEvent("document_created", { source });
      } catch (error) {
        logger.error("Could not create a document", error);
        toast.error(
          getUserErrorMessage(error, "Could not create a new document.")
        );
      } finally {
        creatingRef.current = false;
        setCreating(null);
      }
    },
    [repositories, setActiveDocIdPreference]
  );

  const handleSelectDocument = useCallback(
    (id: string) => {
      if (!repositories || id === activeDocId) return;
      autoSelectBlockedRef.current = false;
      setFallbackBlockedId(null);
      if (activeDocId) void flushAutosave();
      void setActiveDocIdPreference(id).catch(error => {
        logger.error("Could not switch documents", error);
        toast.error(getUserErrorMessage(error, "Could not open that document."));
      });
    },
    [repositories, activeDocId, flushAutosave, setActiveDocIdPreference]
  );

  const handleApplyTemplate = useCallback(
    async (template: TemplateRecord) => {
      if (!repositories) {
        throw new AppError(
          "STORAGE_UNAVAILABLE",
          "Local storage is not ready yet."
        );
      }
      const templateContent = template.content ?? "";
      setEditing(false);
      setCompatibilityOpen(false);
      if (activeDocId && activeDocument && isDocReady) {
        await flushAutosave();
        const updated = await repositories.documents.replaceDocumentContent(
          activeDocId,
          templateContent,
          "template"
        );
        forceDraftContent(updated.content);
        toast.success(`Applied “${template.name}”`);
        return;
      }
      const created = await repositories.documents.createDocument({
        content: templateContent,
        reason: "template",
      });
      autoSelectBlockedRef.current = false;
      setFallbackBlockedId(null);
      try {
        await setActiveDocIdPreference(created.id);
      } catch (error) {
        logger.error("Document created from template but not selected", error);
        toast.error(
          getUserErrorMessage(
            error,
            "Document created, but it could not be opened. Choose it from the library."
          )
        );
      }
      toast.success(`Created a document from “${template.name}”`);
    },
    [
      repositories,
      activeDocId,
      activeDocument,
      isDocReady,
      flushAutosave,
      forceDraftContent,
      setActiveDocIdPreference,
    ]
  );

  const handleLoadSample = useCallback(async () => {
    if (!repositories) {
      toast.error("Local storage is not ready yet.");
      return;
    }
    try {
      const stored = await repositories.templates.getTemplate(SAMPLE_TEMPLATE_ID);
      const sampleContent =
        stored?.content ??
        BUILT_IN_TEMPLATES.find(template => template.id === SAMPLE_TEMPLATE_ID)
          ?.content ??
        "";
      if (!sampleContent) {
        throw new AppError(
          "NOT_FOUND",
          "The starter sample isn’t available in this browser."
        );
      }
      await handleApplyTemplate({
        id: SAMPLE_TEMPLATE_ID,
        name: "Starter sample",
        kind: "builtin",
        content: sampleContent,
        createdAt: 0,
        updatedAt: 0,
      });
    } catch (error) {
      logger.error("Could not load the starter sample", error);
      toast.error(
        getUserErrorMessage(error, "Could not load the starter sample.")
      );
    }
  }, [repositories, handleApplyTemplate]);

  const handleCopy = useCallback(async () => {
    try {
      await copyTextToClipboard(getLatestContent());
      toast.success("Markdown copied to clipboard");
    } catch (error) {
      logger.error("Copy failed", error);
      toast.error("Could not copy Markdown to clipboard.");
    }
  }, [getLatestContent]);

  const handleClearConfirm = useCallback(async () => {
    if (!repositories) {
      throw new AppError(
        "STORAGE_UNAVAILABLE",
        "Local storage is not ready yet."
      );
    }
    if (!activeDocId) {
      throw new AppError("NOT_FOUND", "No document is open.");
    }
    await flushAutosave();
    const updated = await repositories.documents.replaceDocumentContent(
      activeDocId,
      "",
      "clear"
    );
    setEditing(false);
    setCompatibilityOpen(false);
    forceDraftContent(updated.content);
    toast.success("Document cleared — the previous content is in History");
  }, [
    repositories,
    activeDocId,
    flushAutosave,
    forceDraftContent,
  ]);

  const handleSaveVersion = useCallback(async () => {
    if (!repositories) {
      throw new AppError(
        "STORAGE_UNAVAILABLE",
        "Local storage is not ready yet."
      );
    }
    if (!activeDocId) {
      throw new AppError("NOT_FOUND", "No document is open.");
    }
    if (savingSnapshotRef.current) return;
    savingSnapshotRef.current = true;
    setSavingSnapshot(true);
    try {
      await flushAutosave();
      const latest = getLatestContent();
      const result = await repositories.documents.snapshotDocument(
        activeDocId,
        latest
      );
      if (result.created) toast.success("Version saved");
      else toast.info("No changes since the last saved version");
    } finally {
      savingSnapshotRef.current = false;
      setSavingSnapshot(false);
    }
  }, [repositories, activeDocId, flushAutosave, getLatestContent]);

  const saveVersionWithToast = useCallback(() => {
    void handleSaveVersion().catch(error => {
      logger.error("Manual snapshot failed", error);
      toast.error(getUserErrorMessage(error, "Could not save a version."));
    });
  }, [handleSaveVersion]);

  const handleRestoreVersion = useCallback(
    async (version: DocumentVersion) => {
      if (!repositories) {
        throw new AppError(
          "STORAGE_UNAVAILABLE",
          "Local storage is not ready yet."
        );
      }
      if (!activeDocId) {
        throw new AppError("NOT_FOUND", "No document is open.");
      }
      await flushAutosave();
      const updated = await repositories.documents.restoreVersion(
        activeDocId,
        version.id
      );
      setEditing(false);
      setCompatibilityOpen(false);
      forceDraftContent(updated.content);
      toast.success("Version restored");
    },
    [
      repositories,
      activeDocId,
      flushAutosave,
      forceDraftContent,
    ]
  );

  const handleRenameSubmit = useCallback(
    async (title: string) => {
      if (!repositories) {
        throw new AppError(
          "STORAGE_UNAVAILABLE",
          "Local storage is not ready yet."
        );
      }
      if (!renameTarget) {
        throw new AppError("NOT_FOUND", "That document is no longer available.");
      }
      await repositories.documents.renameDocument(renameTarget.id, title);
      toast.success("Document renamed");
    },
    [repositories, renameTarget]
  );

  const handleDeleteConfirm = useCallback(async () => {
    if (!repositories) {
      throw new AppError(
        "STORAGE_UNAVAILABLE",
        "Local storage is not ready yet."
      );
    }
    if (!deleteTarget) {
      throw new AppError("NOT_FOUND", "That document is no longer available.");
    }
    const target = deleteTarget;
    const isActive = target.id === activeDocId;
    const nextActive = isActive
      ? ((documents?.items ?? []).find(item => item.id !== target.id)?.id ?? null)
      : activeDocId;
    await repositories.documents.deleteDocument(target.id);
    if (isActive) {
      setEditing(false);
      setCompatibilityOpen(false);
      try {
        await setActiveDocIdPreference(nextActive);
      } catch (error) {
        logger.error(
          "Document deleted but next document could not be selected",
          error
        );
        toast.error(
          getUserErrorMessage(
            error,
            "Document deleted, but the next document could not be opened."
          )
        );
      }
    }
    toast.success(`Deleted “${target.title}”`);
  }, [
    repositories,
    deleteTarget,
    activeDocId,
    documents,
    setActiveDocIdPreference,
  ]);

  // ---- Export + preview editing -------------------------------------------
  const openExportDialog = useCallback(() => {
    if (!isDocReady) {
      toast.error("Open a document before exporting.");
      return;
    }
    setEditing(false);
    setCompatibilityOpen(false);
    setExportOpen(true);
  }, [isDocReady]);

  const requestPrint = useCallback(() => {
    if (!isDocReady || !getLatestContent().trim()) {
      toast.error("Open a document with content before exporting a PDF.");
      return;
    }
    setEditing(false);
    setCompatibilityOpen(false);
    printPendingRef.current = true;
    setPrintNonce(value => value + 1);
    trackTelemetryEvent("pdf_export_requested");
  }, [isDocReady, getLatestContent]);

  useEffect(() => {
    if (printNonce === 0 || !printPendingRef.current) return;
    if (editing || compatibilityOpen) return;
    printPendingRef.current = false;
    if (typeof window.print === "function") window.print();
    toast("Print dialog opened — choose Save as PDF");
  }, [printNonce, editing, compatibilityOpen]);

  const beginEdit = useCallback(() => {
    setCompatibilityOpen(false);
    setActivePane("preview");
    setEditing(true);
  }, []);

  const handleTabKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      let next: "source" | "preview" | null = null;
      switch (event.key) {
        case "ArrowRight":
        case "ArrowDown":
          next = "preview";
          break;
        case "ArrowLeft":
        case "ArrowUp":
          next = "source";
          break;
        case "Home":
          next = "source";
          break;
        case "End":
          next = "preview";
          break;
        default:
          return;
      }
      event.preventDefault();
      setActivePane(next);
      const target = next === "source" ? sourceTabRef : previewTabRef;
      target.current?.focus();
    },
    []
  );

  const commitEdit = useCallback(
    (markdown: string) => {
      setEditing(false);
      setDraftContent(markdown);
      toast.success("Preview changes synced to Markdown");
    },
    [setDraftContent]
  );

  const cancelEdit = useCallback(() => {
    setEditing(false);
    toast("Editing cancelled");
  }, []);

  const toggleCompatibility = useCallback(() => {
    setCompatibilityOpen(open => !open);
  }, []);

  const handleCodeThemeChange = useCallback(
    (next: CodeTheme) => {
      void setCodeThemePreference(next).catch(error => {
        logger.error("Could not save code theme preference", error);
        toast.error(
          getUserErrorMessage(
            error,
            "Could not save the code theme preference."
          )
        );
      });
    },
    [setCodeThemePreference]
  );

  // ---- Keyboard shortcuts --------------------------------------------------
  const modalOpen =
    historyOpen ||
    templatesOpen ||
    exportOpen ||
    clearDialogOpen ||
    renameTarget !== null ||
    deleteTarget !== null;
  const modalOpenRef = useRef(modalOpen);
  modalOpenRef.current = modalOpen;
  const shortcutActionsRef = useRef({
    requestPrint,
    openExportDialog,
    saveVersionWithToast,
  });
  shortcutActionsRef.current = {
    requestPrint,
    openExportDialog,
    saveVersionWithToast,
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
        return;
      }
      if (event.isComposing || event.defaultPrevented) return;
      const key = event.key.toLowerCase();
      if (key !== "p" && key !== "d" && key !== "enter") return;
      event.preventDefault();
      if (modalOpenRef.current) return;
      if (key === "p") shortcutActionsRef.current.requestPrint();
      else if (key === "d") shortcutActionsRef.current.openExportDialog();
      else shortcutActionsRef.current.saveVersionWithToast();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const openTemplates = useCallback(() => {
    setTemplatesFocusSave(false);
    setTemplatesOpen(true);
  }, []);

  const openSaveTemplate = useCallback(() => {
    if (!getLatestContent().trim()) return;
    setTemplatesFocusSave(true);
    setTemplatesOpen(true);
  }, [getLatestContent]);

  const handleTemplatesOpenChange = useCallback((open: boolean) => {
    setTemplatesOpen(open);
    if (!open) setTemplatesFocusSave(false);
  }, []);

  const saveIndicator = useMemo<SaveIndicator>(() => {
    if (!isDocReady) return { label: "Local-first", tone: "idle" };
    if (autosaveStatus === "pending" || autosaveStatus === "saving") {
      return { label: "Saving…", tone: "pending" };
    }
    if (autosaveStatus === "error") {
      return {
        label: "Save failed",
        tone: "error",
        detail: autosaveErrorMessage ?? undefined,
      };
    }
    return { label: "Saved locally", tone: "saved" };
  }, [isDocReady, autosaveStatus, autosaveErrorMessage]);

  const hasMoreDocuments = documents
    ? documents.items.length < documents.total
    : false;
  const handleShowMore = useCallback(() => {
    setDocumentLimit(limit => limit + DOCUMENT_PAGE_SIZE);
  }, []);
  const handleCreateFromLibrary = useCallback(() => {
    void handleCreateDocument("blank");
  }, [handleCreateDocument]);

  const activeDocumentErrorText = activeDocumentError
    ? getUserErrorMessage(
        activeDocumentError,
        "Try again, or pick another document from the library."
      )
    : null;
  const databaseErrorText = dbError
    ? getUserErrorMessage(
        dbError,
        "DocForge couldn’t open its local database. Check that IndexedDB is available in this browser, then try again."
      )
    : null;
  const autoCreateErrorText =
    autoCreateError !== null
      ? getUserErrorMessage(
          autoCreateError,
          "DocForge couldn’t create a blank document in this browser."
        )
      : null;
  const showMissingDocError =
    activeDocumentMissing && fallbackBlockedId === activeDocId;

  return (
    <div className="app-shell">
      <Topbar
        saveIndicator={saveIndicator}
        onRetrySave={retryAutosave}
        historyOpen={historyOpen}
        onToggleHistory={() => setHistoryOpen(open => !open)}
        canUseDocument={isDocReady}
        canOpenTemplates={dbStatus === "ready"}
        onOpenTemplates={openTemplates}
        onExportDocx={openExportDialog}
        onExportPdf={requestPrint}
      />
      <main className="workspace">
        {dbStatus === "error" ? (
          <section className="data-error" role="alert">
            <AlertTriangle size={26} />
            <h2>Local storage couldn’t be opened</h2>
            <p>
              {databaseErrorText ??
                "DocForge couldn’t open its local database. Check that IndexedDB is available in this browser, then try again."}
            </p>
            <div className="data-error-actions">
              <Button type="button" onClick={retryDatabase}>
                Try again
              </Button>
            </div>
          </section>
        ) : autoCreateError !== null && (documents?.total ?? 0) === 0 ? (
          <section className="data-error" role="alert">
            <AlertTriangle size={26} />
            <h2>Could not create a new document</h2>
            <p>
              {autoCreateErrorText ??
                "DocForge couldn’t create a blank document in this browser. Try again."}
            </p>
            <div className="data-error-actions">
              <Button type="button" onClick={() => setAutoCreateError(null)}>
                Try again
              </Button>
            </div>
          </section>
        ) : (
          <>
            <WorkspaceIntro activeTemplateName={activeDocxTemplateName} />
            <ErrorBoundary area="Document library" resetKey={activeDocId}>
              <DocumentLibrary
                documents={documents}
                total={documents?.total ?? 0}
                isLoading={documentsLoading}
                error={documentsError}
                activeDocumentId={activeDocId}
                hasMore={hasMoreDocuments}
                onShowMore={handleShowMore}
                onSelect={handleSelectDocument}
                onCreate={handleCreateFromLibrary}
                onRename={setRenameTarget}
                onDelete={setDeleteTarget}
                onRetry={reloadDocuments}
                creating={creating !== null}
              />
            </ErrorBoundary>
            {activeDocumentError ? (
              <section className="data-error" role="alert">
                <AlertTriangle size={26} />
                <h2>This document couldn’t be loaded</h2>
                <p>
                  {activeDocumentErrorText ??
                    "Try again, or pick another document from the library."}
                </p>
                <div className="data-error-actions">
                  <Button type="button" onClick={reloadActiveDocument}>
                    Try again
                  </Button>
                </div>
              </section>
            ) : showMissingDocError ? (
              <section className="data-error" role="alert">
                <AlertTriangle size={26} />
                <h2>This document is no longer available</h2>
                <p>
                  It may have been deleted in another tab. Pick another document
                  from the library or create a new one.
                </p>
                <div className="data-error-actions">
                  <Button
                    type="button"
                    onClick={() => setFallbackBlockedId(null)}
                  >
                    Try again
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleCreateDocument("blank")}
                  >
                    Create new document
                  </Button>
                </div>
              </section>
            ) : (
              <>
                <div className="pane-tabs-slot">
                  {tabbedPanes && (
                    <div
                      className="pane-tabs"
                      role="tablist"
                      aria-label="Editor view"
                    >
                      <button
                        type="button"
                        id="pane-tab-source"
                        ref={sourceTabRef}
                        role="tab"
                        aria-selected={activePane === "source"}
                        aria-controls="pane-source"
                        tabIndex={activePane === "source" ? 0 : -1}
                        className={`pane-tab${activePane === "source" ? " pane-tab--active" : ""}`}
                        onClick={() => setActivePane("source")}
                        onKeyDown={handleTabKeyDown}
                      >
                        <PenLine size={16} aria-hidden="true" />
                        Source
                      </button>
                      <button
                        type="button"
                        id="pane-tab-preview"
                        ref={previewTabRef}
                        role="tab"
                        aria-selected={activePane === "preview"}
                        aria-controls="pane-preview"
                        tabIndex={activePane === "preview" ? 0 : -1}
                        className={`pane-tab${activePane === "preview" ? " pane-tab--active" : ""}`}
                        onClick={() => setActivePane("preview")}
                        onKeyDown={handleTabKeyDown}
                      >
                        <BookOpen size={16} aria-hidden="true" />
                        Preview
                      </button>
                    </div>
                  )}
                </div>
                <div
                  className="pane-grid"
                  data-layout={tabbedPanes ? "tabbed" : "split"}
                >
                  <ErrorBoundary area="Source editor" resetKey={activeDocId}>
                    <SourcePane
                      content={isDocReady ? content : ""}
                      isLoading={contentLoading}
                      showSkeleton={showPaneSkeleton}
                      saveError={
                        isDocReady && autosaveStatus === "error"
                          ? (autosaveErrorMessage ??
                            "Could not save changes to this browser.")
                          : null
                      }
                      onRetrySave={retryAutosave}
                      onContentChange={setDraftContent}
                      onOpenTemplates={openTemplates}
                      onSaveTemplate={openSaveTemplate}
                      onCopy={() => void handleCopy()}
                      onClear={() => setClearDialogOpen(true)}
                      onManualSnapshot={saveVersionWithToast}
                      savingSnapshot={savingSnapshot}
                      tabbed={tabbedPanes}
                      hidden={tabbedPanes && activePane !== "source"}
                      id="pane-source"
                      tabId="pane-tab-source"
                    />
                  </ErrorBoundary>
                  <ErrorBoundary area="Preview" resetKey={activeDocId}>
                    <PreviewPane
                      content={isDocReady ? content : ""}
                      preview={preview}
                      codeTheme={codeTheme}
                      editing={editing}
                      compatibilityOpen={compatibilityOpen}
                      isLoading={contentLoading}
                      showLoadingSkeleton={showPaneSkeleton}
                      onApplySample={() => void handleLoadSample()}
                      onOpenTemplates={openTemplates}
                      onBeginEdit={beginEdit}
                      onCommitEdit={commitEdit}
                      onCancelEdit={cancelEdit}
                      onToggleCompatibility={toggleCompatibility}
                      onCodeThemeChange={handleCodeThemeChange}
                      tabbed={tabbedPanes}
                      hidden={tabbedPanes && activePane !== "preview"}
                      id="pane-preview"
                      tabId="pane-tab-preview"
                    />
                  </ErrorBoundary>
                </div>
              </>
            )}
            <footer className="workspace-footer">
              <span>
                <Check size={14} />
                Stored privately in this browser
              </span>
              <span className="footer-rule" />
              <span>Tip: paste first, style second.</span>
              <TelemetryConsentButton />
            </footer>
          </>
        )}
      </main>

      <ErrorBoundary
        area="DOCX export"
        resetKey={exportOpen ? "open" : "closed"}
      >
        <ExportDialog
          open={exportOpen}
          onOpenChange={setExportOpen}
          content={isDocReady ? content : ""}
          codeTheme={codeTheme}
          documentTitle={activeDocument?.title ?? DEFAULT_DOCUMENT_TITLE}
        />
      </ErrorBoundary>
      <ErrorBoundary
        area="Templates"
        resetKey={templatesOpen ? "open" : "closed"}
      >
        <TemplatesDialog
          open={templatesOpen}
          onOpenChange={handleTemplatesOpenChange}
          activeDocumentId={isDocReady ? activeDocId : null}
          currentContent={isDocReady ? content : ""}
          focusSave={templatesFocusSave}
          onApplyTemplate={handleApplyTemplate}
        />
      </ErrorBoundary>
      <ErrorBoundary
        area="History"
        resetKey={historyOpen ? "open" : "closed"}
      >
        <HistoryDrawer
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          documentId={activeDocId}
          documentTitle={activeDocument?.title ?? DEFAULT_DOCUMENT_TITLE}
          currentContent={isDocReady ? content : ""}
          savingVersion={savingSnapshot}
          onRestore={handleRestoreVersion}
          onSaveVersion={handleSaveVersion}
        />
      </ErrorBoundary>
      <PromptDialog
        key={renameTarget?.id ?? "rename-dialog"}
        open={renameTarget !== null}
        onOpenChange={open => {
          if (!open) setRenameTarget(null);
        }}
        title="Rename document"
        description="Choose a short title that will help you find this document later."
        label="Document title"
        initialValue={renameTarget?.title ?? ""}
        placeholder={DEFAULT_DOCUMENT_TITLE}
        confirmLabel="Save title"
        maxLength={MAX_TITLE_LENGTH}
        emptyMessage="Enter a document title."
        onSubmit={handleRenameSubmit}
      />
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={open => {
          if (!open) setDeleteTarget(null);
        }}
        title={
          deleteTarget
            ? `Delete “${deleteTarget.title}”?`
            : "Delete this document?"
        }
        description="This removes the document and all of its saved versions from this browser. This can’t be undone."
        confirmLabel="Delete document"
        destructive
        onConfirm={handleDeleteConfirm}
      />
      <ConfirmDialog
        open={clearDialogOpen}
        onOpenChange={setClearDialogOpen}
        title="Clear this document?"
        description="The editor will be emptied. A snapshot of the current content stays in History so you can restore it."
        confirmLabel="Clear document"
        destructive
        onConfirm={handleClearConfirm}
      />
    </div>
  );
}
