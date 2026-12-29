import Dexie, { type Table } from "dexie";
import { appConfig } from "@/config/env";
import type {
  DocumentRecord,
  DocumentVersion,
  MetaRecord,
  PreferenceRecord,
  TemplateRecord,
} from "@/types/docforge";

export const DEFAULT_DATABASE_NAME = `${appConfig.storagePrefix}-db`;

/**
 * IndexedDB schema (Dexie).
 *
 * Version history:
 * - v1: documents, documentVersions, templates, preferences, meta.
 *
 * When changing the schema, add a new `this.version(n).stores(...)` block and
 * an `.upgrade(...)` step below; never edit a shipped version in place.
 */
export class DocForgeDatabase extends Dexie {
  documents!: Table<DocumentRecord, string>;
  documentVersions!: Table<DocumentVersion, string>;
  templates!: Table<TemplateRecord, string>;
  preferences!: Table<PreferenceRecord, string>;
  meta!: Table<MetaRecord, string>;

  constructor(name: string = DEFAULT_DATABASE_NAME) {
    super(name);
    this.version(1).stores({
      documents: "id, updatedAt, createdAt, title",
      documentVersions:
        "id, documentId, createdAt, updatedAt, [documentId+createdAt]",
      templates: "id, kind, name, updatedAt, sortOrder",
      preferences: "key",
      meta: "key",
    });
  }
}

export function createDocForgeDatabase(name?: string): DocForgeDatabase {
  return new DocForgeDatabase(name);
}
