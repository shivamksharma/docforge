export type CodeTheme = "paper" | "dusk" | "ink";

export type Theme = "light" | "dark";

export type DocxTemplateStyle = {
  fontFamily?: string;
};

export type VersionReason =
  | "initial"
  | "autosave"
  | "manual"
  | "restore"
  | "template"
  | "clear";

export interface DocumentRecord {
  id: string;
  title: string;
  content: string;
  wordCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface DocumentVersion {
  id: string;
  documentId: string;
  content: string;
  wordCount: number;
  reason: VersionReason;
  createdAt: number;
  updatedAt: number;
}

export type TemplateKind = "builtin" | "markdown" | "docx";

export interface DocxTemplateMetadata {
  fileName: string;
  fontFamily: string;
  size: number;
}

export interface TemplateRecord {
  id: string;
  name: string;
  kind: TemplateKind;
  description?: string;
  category?: string;
  content?: string;
  docx?: DocxTemplateMetadata;
  sortOrder?: number;
  createdAt: number;
  updatedAt: number;
}

export type PublicTemplateCategory =
  | "starter"
  | "scientific"
  | "business"
  | "education";

/** Read-only curated template published in the optional Firebase catalog. */
export interface PublicTemplateRecord {
  id: string;
  title: string;
  description: string;
  category: PublicTemplateCategory;
  content: string;
  sortOrder: number;
  updatedAt: number;
}

export interface PublicTemplatesSnapshot {
  templates: PublicTemplateRecord[];
  source: "cache" | "server";
  updatedAt: number;
}

export interface PreferenceRecord {
  key: string;
  value: unknown;
  updatedAt: number;
}

export interface MetaRecord {
  key: string;
  value: unknown;
}

export interface PreferenceValues {
  theme: Theme;
  codeTheme: CodeTheme;
  activeDocumentId: string | null;
  activeDocxTemplateId: string | null;
}

export type PreferenceKey = keyof PreferenceValues;

export interface DocumentListResult {
  items: DocumentRecord[];
  total: number;
}

export interface DocumentSnapshotResult {
  version: DocumentVersion;
  created: boolean;
}

export interface EnsureDocumentResult {
  document: DocumentRecord;
  created: boolean;
}

export interface SaveDocxTemplateInput {
  name?: string;
  fileName: string;
  fontFamily: string;
  size: number;
}

export interface CreateDocumentInput {
  title?: string;
  content?: string;
  reason?: VersionReason;
}
