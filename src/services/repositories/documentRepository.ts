import {
  HISTORY_LIMIT,
  VERSION_COALESCE_WINDOW_MS,
} from "@/config/constants";
import type { DocForgeDatabase } from "@/services/db";
import { publishRealtime, observeRepositoryQuery } from "@/services/realtime";
import {
  ValidationError,
  createDocumentInputSchema,
  deriveTitleFromContent,
  normalizeTitle,
  parseDocumentRecord,
  parseVersionRecord,
} from "@/services/validation";
import type {
  CreateDocumentInput,
  DocumentListResult,
  DocumentRecord,
  DocumentSnapshotResult,
  DocumentVersion,
  EnsureDocumentResult,
  VersionReason,
} from "@/types/docforge";
import { countWords } from "@/utils/text";
import { AppError, toStorageError } from "@/utils/errors";
import { createId } from "@/utils/id";
import { logger } from "@/utils/logger";
import type {
  DocumentListParams,
  DocumentRepository,
  ObserveHandlers,
} from "./types";

const FALLBACK_WRITE_ERROR = "Could not save changes to this browser.";
const FALLBACK_READ_ERROR = "Could not read your documents from this browser.";

function parseDocuments(records: unknown[]): DocumentRecord[] {
  const documents: DocumentRecord[] = [];
  for (const record of records) {
    const parsed = parseDocumentRecord(record);
    if (parsed) documents.push(parsed);
    else logger.warn("Ignored corrupt document record", record);
  }
  return documents;
}

function parseVersions(records: unknown[]): DocumentVersion[] {
  const versions: DocumentVersion[] = [];
  for (const record of records) {
    const parsed = parseVersionRecord(record);
    if (parsed) versions.push(parsed);
    else logger.warn("Ignored corrupt version record", record);
  }
  return versions;
}

function sortVersionsDesc(versions: DocumentVersion[]): DocumentVersion[] {
  return [...versions].sort(
    (a, b) =>
      b.createdAt - a.createdAt ||
      b.updatedAt - a.updatedAt ||
      b.id.localeCompare(a.id)
  );
}

async function withStorageError<T>(
  operation: () => Promise<T>,
  fallbackMessage: string
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    const mapped = toStorageError(error, fallbackMessage);
    if (!(error instanceof AppError)) {
      logger.error(fallbackMessage, error);
    }
    throw mapped;
  }
}

function assertContent(content: unknown): asserts content is string {
  if (typeof content !== "string") {
    throw new ValidationError("Document content must be text.");
  }
}

async function addDocumentRecord(
  db: DocForgeDatabase,
  input: CreateDocumentInput
): Promise<DocumentRecord> {
  const content = input.content ?? "";
  const title = input.title?.trim()
    ? normalizeTitle(input.title)
    : deriveTitleFromContent(content);
  const reason: VersionReason = input.reason ?? "initial";
  const now = Date.now();
  const record: DocumentRecord = {
    id: createId("doc"),
    title,
    content,
    wordCount: countWords(content),
    createdAt: now,
    updatedAt: now,
  };
  await db.documents.add(record);
  if (content.trim()) {
    await db.documentVersions.add({
      id: createId("ver"),
      documentId: record.id,
      content,
      wordCount: record.wordCount,
      reason,
      createdAt: now,
      updatedAt: now,
    });
  }
  return record;
}

async function pruneVersions(
  db: DocForgeDatabase,
  documentId: string
): Promise<void> {
  const versions = parseVersions(
    await db.documentVersions.where("documentId").equals(documentId).toArray()
  );
  if (versions.length <= HISTORY_LIMIT) return;
  const ordered = sortVersionsDesc(versions);
  const excess = ordered.slice(HISTORY_LIMIT).map(version => version.id);
  if (excess.length) await db.documentVersions.bulkDelete(excess);
}

export function createDocumentRepository(
  db: DocForgeDatabase
): DocumentRepository {
  async function getRawDocument(id: string): Promise<DocumentRecord> {
    const parsed = parseDocumentRecord(await db.documents.get(id));
    if (!parsed) {
      throw new AppError(
        "NOT_FOUND",
        "This document no longer exists or its record is corrupted."
      );
    }
    return parsed;
  }

  async function getLatestVersion(
    documentId: string
  ): Promise<DocumentVersion | null> {
    const versions = parseVersions(
      await db.documentVersions
        .where("documentId")
        .equals(documentId)
        .toArray()
    );
    return sortVersionsDesc(versions)[0] ?? null;
  }

  return {
    observeDocuments(
      params: DocumentListParams,
      handlers: ObserveHandlers<DocumentListResult>
    ) {
      const limit = Math.max(1, Math.floor(params.limit ?? 20));
      const offset = Math.max(0, Math.floor(params.offset ?? 0));
      return observeRepositoryQuery({
        entities: ["documents"],
        query: async () => {
          const [records, total] = await Promise.all([
            db.documents
              .orderBy("updatedAt")
              .reverse()
              .offset(offset)
              .limit(limit)
              .toArray(),
            db.documents.count(),
          ]);
          return { items: parseDocuments(records), total };
        },
        onValue: handlers.onValue,
        onError: handlers.onError,
      });
    },

    observeDocument(id: string, handlers: ObserveHandlers<DocumentRecord | null>) {
      return observeRepositoryQuery({
        entities: ["documents"],
        query: async () => {
          const parsed = parseDocumentRecord(await db.documents.get(id));
          if (!parsed && (await db.documents.get(id))) {
            logger.warn("Ignored corrupt document record", { id });
          }
          return parsed;
        },
        onValue: handlers.onValue,
        onError: handlers.onError,
      });
    },

    observeVersions(
      documentId: string,
      limit: number,
      handlers: ObserveHandlers<DocumentVersion[]>
    ) {
      return observeRepositoryQuery({
        entities: ["documentVersions"],
        query: async () => {
          const records = await db.documentVersions
            .where("documentId")
            .equals(documentId)
            .toArray();
          return sortVersionsDesc(parseVersions(records)).slice(
            0,
            Math.max(1, limit)
          );
        },
        onValue: handlers.onValue,
        onError: handlers.onError,
      });
    },

    async listDocuments(params: DocumentListParams = {}) {
      const limit = Math.max(1, Math.floor(params.limit ?? 20));
      const offset = Math.max(0, Math.floor(params.offset ?? 0));
      return withStorageError(async () => {
        const [records, total] = await Promise.all([
          db.documents
            .orderBy("updatedAt")
            .reverse()
            .offset(offset)
            .limit(limit)
            .toArray(),
          db.documents.count(),
        ]);
        return { items: parseDocuments(records), total };
      }, FALLBACK_READ_ERROR);
    },

    async getDocument(id: string) {
      return withStorageError(async () => {
        const raw = await db.documents.get(id);
        if (!raw) return null;
        const parsed = parseDocumentRecord(raw);
        if (!parsed) logger.warn("Ignored corrupt document record", { id });
        return parsed;
      }, FALLBACK_READ_ERROR);
    },

    async getVersion(versionId: string) {
      return withStorageError(async () => {
        const parsed = parseVersionRecord(
          await db.documentVersions.get(versionId)
        );
        return parsed;
      }, FALLBACK_READ_ERROR);
    },

    async createDocument(input: CreateDocumentInput = {}) {
      const parsedInput = createDocumentInputSchema.safeParse(input);
      if (!parsedInput.success) {
        throw new ValidationError("Invalid document details.");
      }
      const document = await withStorageError(
        () =>
          db.transaction("rw", db.documents, db.documentVersions, () =>
            addDocumentRecord(db, parsedInput.data)
          ),
        FALLBACK_WRITE_ERROR
      );
      publishRealtime("documents", document.id);
      if (document.content.trim()) publishRealtime("documentVersions", document.id);
      return document;
    },

    async ensureDocument(input: CreateDocumentInput = {}) {
      const parsedInput = createDocumentInputSchema.safeParse(input);
      if (!parsedInput.success) {
        throw new ValidationError("Invalid document details.");
      }
      let created = false;
      const document = await withStorageError(
        () =>
          db.transaction("rw", db.documents, db.documentVersions, async () => {
            const existing = parseDocumentRecord(
              await db.documents.orderBy("updatedAt").reverse().first()
            );
            if (existing) return existing;
            created = true;
            return addDocumentRecord(db, parsedInput.data);
          }),
        FALLBACK_WRITE_ERROR
      );
      const result: EnsureDocumentResult = { document, created };
      if (created) {
        publishRealtime("documents", document.id);
        if (document.content.trim()) {
          publishRealtime("documentVersions", document.id);
        }
      }
      return result;
    },

    async renameDocument(id: string, title: string) {
      const nextTitle = normalizeTitle(title);
      const updated = await withStorageError(
        () =>
          db.transaction("rw", db.documents, async () => {
            const current = await getRawDocument(id);
            const record: DocumentRecord = {
              ...current,
              title: nextTitle,
              updatedAt: Math.max(Date.now(), current.updatedAt + 1),
            };
            await db.documents.put(record);
            return record;
          }),
        "Could not rename this document."
      );
      publishRealtime("documents", id);
      return updated;
    },

    async autosaveDocument(id: string, content: string) {
      assertContent(content);
      const updated = await withStorageError(
        () =>
          db.transaction("rw", db.documents, db.documentVersions, async () => {
            const current = await getRawDocument(id);
            const now = Math.max(Date.now(), current.updatedAt + 1);
            const wordCount = countWords(content);
            const record: DocumentRecord = {
              ...current,
              content,
              wordCount,
              updatedAt: Math.max(now, current.updatedAt + 1),
            };
            await db.documents.put(record);

            const latest = await getLatestVersion(id);
            if (latest && latest.content === content) {
              // Identical to the latest snapshot: no history spam.
            } else if (
              latest &&
              latest.reason === "autosave" &&
              now - latest.updatedAt <= VERSION_COALESCE_WINDOW_MS
            ) {
              await db.documentVersions.put({
                ...latest,
                content,
                wordCount,
                updatedAt: now,
              });
            } else {
              await db.documentVersions.add({
                id: createId("ver"),
                documentId: id,
                content,
                wordCount,
                reason: "autosave",
                createdAt: now,
                updatedAt: now,
              });
            }
            await pruneVersions(db, id);
            return record;
          }),
        FALLBACK_WRITE_ERROR
      );
      publishRealtime("documents", id);
      publishRealtime("documentVersions", id);
      return updated;
    },

    async snapshotDocument(id: string, content: string) {
      assertContent(content);
      const result = await withStorageError(
        () =>
          db.transaction("rw", db.documents, db.documentVersions, async () => {
            const current = await getRawDocument(id);
            const now = Math.max(Date.now(), current.updatedAt + 1);
            const wordCount = countWords(content);
            const record: DocumentRecord = {
              ...current,
              content,
              wordCount,
              updatedAt: Math.max(now, current.updatedAt + 1),
            };
            await db.documents.put(record);

            const latest = await getLatestVersion(id);
            if (latest && latest.content === content) {
              if (latest.reason === "autosave") {
                // Promote the latest autosave snapshot into an explicit manual
                // checkpoint so it is distinct without duplicating the row.
                const promoted: DocumentVersion = {
                  ...latest,
                  reason: "manual",
                  updatedAt: now,
                };
                await db.documentVersions.put(promoted);
                return {
                  version: promoted,
                  created: true,
                } satisfies DocumentSnapshotResult;
              }
              return {
                version: latest,
                created: false,
              } satisfies DocumentSnapshotResult;
            }
            const version: DocumentVersion = {
              id: createId("ver"),
              documentId: id,
              content,
              wordCount,
              reason: "manual",
              createdAt: now,
              updatedAt: now,
            };
            await db.documentVersions.add(version);
            await pruneVersions(db, id);
            return { version, created: true } satisfies DocumentSnapshotResult;
          }),
        FALLBACK_WRITE_ERROR
      );
      publishRealtime("documents", id);
      if (result.created) publishRealtime("documentVersions", id);
      return result;
    },

    async replaceDocumentContent(
      id: string,
      content: string,
      reason: "template" | "clear" = "template"
    ) {
      assertContent(content);
      const updated = await withStorageError(
        () =>
          db.transaction("rw", db.documents, db.documentVersions, async () => {
            const current = await getRawDocument(id);
            const now = Math.max(Date.now(), current.updatedAt + 1);
            const wordCount = countWords(content);
            const record: DocumentRecord = {
              ...current,
              content,
              wordCount,
              updatedAt: Math.max(now, current.updatedAt + 1),
            };
            await db.documents.put(record);
            const latest = await getLatestVersion(id);
            if (!latest || latest.content !== content) {
              await db.documentVersions.add({
                id: createId("ver"),
                documentId: id,
                content,
                wordCount,
                reason,
                createdAt: now,
                updatedAt: now,
              });
            }
            await pruneVersions(db, id);
            return record;
          }),
        FALLBACK_WRITE_ERROR
      );
      publishRealtime("documents", id);
      publishRealtime("documentVersions", id);
      return updated;
    },

    async restoreVersion(documentId: string, versionId: string) {
      const updated = await withStorageError(
        () =>
          db.transaction("rw", db.documents, db.documentVersions, async () => {
            const version = parseVersionRecord(
              await db.documentVersions.get(versionId)
            );
            if (!version || version.documentId !== documentId) {
              throw new AppError(
                "NOT_FOUND",
                "That version is no longer available."
              );
            }
            const current = await getRawDocument(documentId);
            const now = Math.max(Date.now(), current.updatedAt + 1);
            const wordCount = countWords(version.content);
            const record: DocumentRecord = {
              ...current,
              content: version.content,
              wordCount,
              updatedAt: Math.max(now, current.updatedAt + 1),
            };
            await db.documents.put(record);

            const latest = await getLatestVersion(documentId);
            if (!latest || latest.content !== version.content) {
              await db.documentVersions.add({
                id: createId("ver"),
                documentId,
                content: version.content,
                wordCount,
                reason: "restore",
                createdAt: now,
                updatedAt: now,
              });
            }
            await pruneVersions(db, documentId);
            return record;
          }),
        "Could not restore that version."
      );
      publishRealtime("documents", documentId);
      publishRealtime("documentVersions", documentId);
      return updated;
    },

    async deleteDocument(id: string) {
      await withStorageError(
        () =>
          db.transaction("rw", db.documents, db.documentVersions, async () => {
            await db.documentVersions.where("documentId").equals(id).delete();
            await db.documents.delete(id);
          }),
        "Could not delete this document."
      );
      publishRealtime("documents", id);
      publishRealtime("documentVersions", id);
    },
  };
}
