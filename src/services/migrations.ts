import {
  STORAGE_VERSION,
  STORAGE_VERSION_KEY_SUFFIX,
  THEME_MIRROR_KEY,
} from "@/config/constants";
import { appConfig } from "@/config/env";
import { BUILT_IN_TEMPLATES } from "@/config/templates";
import type { DocForgeDatabase } from "@/services/db";
import {
  legacyHistorySchema,
  legacyTemplatesSchema,
  normalizeTemplateName,
  parseStoredPreference,
  parseTemplateRecord,
  themeSchema,
  deriveTitleFromContent,
} from "@/services/validation";
import type {
  DocumentRecord,
  DocumentVersion,
  TemplateRecord,
  Theme,
} from "@/types/docforge";
import { createId } from "@/utils/id";
import { logger } from "@/utils/logger";
import { countWords } from "@/utils/text";

export const META_BUILTIN_SEEDED = "migration:builtin-templates:v1";
export const META_LEGACY_MIGRATED = "migration:legacy-local-storage:v1";
export const RECOVERED_DOCUMENT_FALLBACK_TITLE = "Recovered document";

export interface MigrationOptions {
  storage?: Storage | null;
  now?: () => number;
  storagePrefix?: string;
}

export interface MigrationSummary {
  seededBuiltins: number;
  migratedHistoryEntries: number;
  migratedTemplates: number;
  migratedTheme: boolean;
}

function resolveStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function readLegacyJson(storage: Storage | null, key: string): unknown {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStorage(
  storage: Storage | null,
  key: string,
  value: string
): void {
  if (!storage) return;
  try {
    storage.setItem(key, value);
  } catch {
    // localStorage may be unavailable (private mode / quota); the IndexedDB
    // source of truth is unaffected.
  }
}

function removeStorage(storage: Storage | null, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore blocked storage.
  }
}

function readLegacyTheme(storage: Storage | null): Theme | null {
  if (!storage) return null;
  try {
    const parsed = themeSchema.safeParse(storage.getItem(THEME_MIRROR_KEY));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * Runs idempotent, versioned database migrations:
 * 1. Seeds built-in templates from the typed registry exactly once.
 * 2. Imports legacy localStorage history/templates/theme into IndexedDB
 *    without losing entries, then reduces localStorage to a thin flag +
 *    theme pre-paint mirror.
 */
export async function runDatabaseMigrations(
  db: DocForgeDatabase,
  options: MigrationOptions = {}
): Promise<MigrationSummary> {
  const now = options.now ?? (() => Date.now());
  const prefix = options.storagePrefix ?? appConfig.storagePrefix;
  const storage = resolveStorage(options.storage);
  const historyKey = `${prefix}-history`;
  const templatesKey = `${prefix}-scientific-templates`;
  const storageVersionKey = `${prefix}${STORAGE_VERSION_KEY_SUFFIX}`;

  const summary: MigrationSummary = {
    seededBuiltins: 0,
    migratedHistoryEntries: 0,
    migratedTemplates: 0,
    migratedTheme: false,
  };

  if (!db.isOpen()) await db.open();

  // 1. Built-in template registry -> templates table (once).
  await db.transaction("rw", db.meta, db.templates, async () => {
    const seeded = await db.meta.get(META_BUILTIN_SEEDED);
    if (seeded) return;
    const records: TemplateRecord[] = BUILT_IN_TEMPLATES.map(
      (template, index) => ({
        id: template.id,
        name: template.name,
        kind: "builtin",
        description: template.description,
        category: template.category,
        content: template.content,
        sortOrder: index,
        createdAt: 0,
        updatedAt: 0,
      })
    );
    await db.templates.bulkPut(records);
    await db.meta.put({
      key: META_BUILTIN_SEEDED,
      value: { seededAt: now(), count: records.length },
    });
    summary.seededBuiltins = records.length;
  });

  // 2. Legacy localStorage -> IndexedDB (once).
  const migrationResult = await db.transaction(
    "rw",
    [db.meta, db.documents, db.documentVersions, db.templates, db.preferences],
    async () => {
      const alreadyMigrated = await db.meta.get(META_LEGACY_MIGRATED);
      if (alreadyMigrated) {
        // Keep the pre-paint localStorage mirror in sync with IndexedDB.
        const currentTheme = await db.preferences.get("theme");
        return {
          alreadyMigrated: true,
          historyEntries: 0,
          importedTemplates: 0,
          migratedTheme: false,
          themeMirror: currentTheme
            ? parseStoredPreference("theme", currentTheme.value)
            : null,
        };
      }

      const nowMs = now();
      const parsedHistory = legacyHistorySchema.safeParse(
        readLegacyJson(storage, historyKey)
      );
      const historyEntries = parsedHistory.success
        ? Array.from(
            new Set(
              parsedHistory.data.filter(entry => entry.trim().length > 0)
            )
          )
        : [];

      const parsedTemplates = legacyTemplatesSchema.safeParse(
        readLegacyJson(storage, templatesKey)
      );
      const legacyTemplates = parsedTemplates.success
        ? Object.entries(parsedTemplates.data)
        : [];

      // 2a. Import user templates without overwriting existing ones.
      let importedTemplates = 0;
      if (legacyTemplates.length) {
        const existingMarkdownNames = new Set(
          (await db.templates.toArray())
            .map(record => parseTemplateRecord(record))
            .filter(
              (record): record is TemplateRecord =>
                record !== null && record.kind === "markdown"
            )
            .map(record => record.name.toLowerCase())
        );
        for (let index = 0; index < legacyTemplates.length; index += 1) {
          const [rawName, content] = legacyTemplates[index];
          const name = normalizeTemplateName(rawName);
          if (!name || typeof content !== "string") continue;
          const key = name.toLowerCase();
          if (existingMarkdownNames.has(key)) continue;
          const timestamp = nowMs - index;
          await db.templates.add({
            id: createId("tpl"),
            name,
            kind: "markdown",
            content,
            createdAt: timestamp,
            updatedAt: timestamp,
          });
          existingMarkdownNames.add(key);
          importedTemplates += 1;
        }
      }

      // 2b. Import history snapshots into one recovered document.
      if (historyEntries.length) {
        const documentId = createId("doc");
        const newestContent = historyEntries[0];
        const createdAt = nowMs - historyEntries.length * 1000;
        const document: DocumentRecord = {
          id: documentId,
          title: deriveTitleFromContent(
            newestContent,
            RECOVERED_DOCUMENT_FALLBACK_TITLE
          ),
          content: newestContent,
          wordCount: countWords(newestContent),
          createdAt,
          updatedAt: nowMs,
        };
        await db.documents.add(document);
        const versions: DocumentVersion[] = historyEntries.map(
          (content, index) => {
            const timestamp = nowMs - index * 1000;
            return {
              id: createId("ver"),
              documentId,
              content,
              wordCount: countWords(content),
              reason: index === 0 ? "restore" : "autosave",
              createdAt: timestamp,
              updatedAt: timestamp,
            };
          }
        );
        await db.documentVersions.bulkAdd(versions);

        const activePreference = await db.preferences.get("activeDocumentId");
        const activeId = activePreference
          ? parseStoredPreference("activeDocumentId", activePreference.value)
          : null;
        if (activeId === null) {
          await db.preferences.put({
            key: "activeDocumentId",
            value: documentId,
            updatedAt: nowMs,
          });
        }
      }

      // 2c. Theme preference + pre-paint localStorage mirror.
      const themeRecord = await db.preferences.get("theme");
      const storedTheme = themeRecord
        ? parseStoredPreference("theme", themeRecord.value)
        : null;
      const legacyTheme = readLegacyTheme(storage);
      let migratedTheme = false;
      let themeMirror: Theme | null = storedTheme;
      if (!storedTheme && legacyTheme) {
        await db.preferences.put({
          key: "theme",
          value: legacyTheme,
          updatedAt: nowMs,
        });
        themeMirror = legacyTheme;
        migratedTheme = true;
      }

      await db.meta.put({
        key: META_LEGACY_MIGRATED,
        value: {
          migratedAt: nowMs,
          historyEntries: historyEntries.length,
          importedTemplates,
          migratedTheme,
        },
      });

      return {
        alreadyMigrated: false,
        historyEntries: historyEntries.length,
        importedTemplates,
        migratedTheme,
        themeMirror,
      };
    }
  );

  if (!migrationResult.alreadyMigrated) {
    summary.migratedHistoryEntries = migrationResult.historyEntries;
    summary.migratedTemplates = migrationResult.importedTemplates;
    summary.migratedTheme = migrationResult.migratedTheme;
  }

  // 3. localStorage now holds only a thin migration flag + theme mirror.
  if (migrationResult.themeMirror) {
    writeStorage(storage, THEME_MIRROR_KEY, migrationResult.themeMirror);
  } else {
    // Drop a corrupt mirror value; the pre-paint script only accepts light/dark.
    try {
      if (
        storage?.getItem(THEME_MIRROR_KEY) != null &&
        !readLegacyTheme(storage)
      ) {
        removeStorage(storage, THEME_MIRROR_KEY);
      }
    } catch {
      // Ignore blocked storage.
    }
  }
  removeStorage(storage, historyKey);
  removeStorage(storage, templatesKey);
  writeStorage(storage, storageVersionKey, STORAGE_VERSION);

  if (!migrationResult.alreadyMigrated) {
    logger.info("Database migration completed", summary);
  }
  return summary;
}
