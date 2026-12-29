import type {
  CreateDocumentInput,
  DocumentListResult,
  DocumentRecord,
  DocumentSnapshotResult,
  DocumentVersion,
  EnsureDocumentResult,
  PreferenceKey,
  PreferenceValues,
  PublicTemplatesSnapshot,
  SaveDocxTemplateInput,
  TemplateRecord,
} from "@/types/docforge";

export type Unsubscribe = () => void;

export interface ObserveHandlers<T> {
  onValue: (value: T) => void;
  onError?: (error: unknown) => void;
}

export interface DocumentListParams {
  limit?: number;
  offset?: number;
}

export interface CreateMarkdownTemplateResult {
  template: TemplateRecord;
  updated: boolean;
}

/**
 * Persistence boundary for documents and their version history.
 * Feature code must only depend on this interface, never on IndexedDB/Dexie.
 */
export interface DocumentRepository {
  observeDocuments(
    params: DocumentListParams,
    handlers: ObserveHandlers<DocumentListResult>
  ): Unsubscribe;
  observeDocument(
    id: string,
    handlers: ObserveHandlers<DocumentRecord | null>
  ): Unsubscribe;
  observeVersions(
    documentId: string,
    limit: number,
    handlers: ObserveHandlers<DocumentVersion[]>
  ): Unsubscribe;

  listDocuments(params?: DocumentListParams): Promise<DocumentListResult>;
  getDocument(id: string): Promise<DocumentRecord | null>;
  getVersion(versionId: string): Promise<DocumentVersion | null>;

  createDocument(input?: CreateDocumentInput): Promise<DocumentRecord>;
  /**
   * Atomically returns the most recently updated document, creating a blank
   * one when the store is empty. Used so the workspace always has an open
   * document without racing across tabs.
   */
  ensureDocument(input?: CreateDocumentInput): Promise<EnsureDocumentResult>;
  renameDocument(id: string, title: string): Promise<DocumentRecord>;
  /** Persists editor content and records/coalesces a version snapshot. */
  autosaveDocument(id: string, content: string): Promise<DocumentRecord>;
  /** Creates an explicit snapshot (Mod+Enter / History "Save version"). */
  snapshotDocument(id: string, content: string): Promise<DocumentSnapshotResult>;
  /** Replaces content (e.g. applying a template or clearing) and snapshots it. */
  replaceDocumentContent(
    id: string,
    content: string,
    reason?: "template" | "clear"
  ): Promise<DocumentRecord>;
  restoreVersion(documentId: string, versionId: string): Promise<DocumentRecord>;
  deleteDocument(id: string): Promise<void>;
}

/**
 * Persistence boundary for built-in, user markdown, and uploaded DOCX templates.
 */
export interface TemplateRepository {
  observeTemplates(handlers: ObserveHandlers<TemplateRecord[]>): Unsubscribe;
  listTemplates(): Promise<TemplateRecord[]>;
  getTemplate(id: string): Promise<TemplateRecord | null>;
  createMarkdownTemplate(
    name: string,
    content: string
  ): Promise<CreateMarkdownTemplateResult>;
  saveDocxTemplate(input: SaveDocxTemplateInput): Promise<TemplateRecord>;
  deleteTemplate(id: string): Promise<void>;
}

/**
 * Persistence boundary for app preferences (theme, code theme, active ids).
 */
export interface PreferencesRepository {
  observePreference<K extends PreferenceKey>(
    key: K,
    handlers: ObserveHandlers<PreferenceValues[K] | null>
  ): Unsubscribe;
  getPreference<K extends PreferenceKey>(
    key: K
  ): Promise<PreferenceValues[K] | null>;
  setPreference<K extends PreferenceKey>(
    key: K,
    value: PreferenceValues[K]
  ): Promise<void>;
}

/**
 * Optional read-only public template catalog. Implementations may be backed by
 * Firebase Firestore (when configured) or a disabled no-op adapter; feature
 * code depends only on this interface and never imports Firebase SDKs.
 */
export interface PublicTemplatesRepository {
  readonly mode: "disabled" | "firebase";
  observePublicTemplates(
    handlers: ObserveHandlers<PublicTemplatesSnapshot>
  ): Unsubscribe;
}

export interface Repositories {
  documents: DocumentRepository;
  templates: TemplateRepository;
  preferences: PreferencesRepository;
  publicTemplates: PublicTemplatesRepository;
}
