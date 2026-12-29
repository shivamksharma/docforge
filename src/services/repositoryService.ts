import { createDocForgeDatabase, type DocForgeDatabase } from "@/services/db";
import { runDatabaseMigrations } from "@/services/migrations";
import { resetRealtimeForTests } from "@/services/realtime";
import { createPublicTemplatesRepository } from "@/services/publicTemplatesService";
import { createDocumentRepository } from "@/services/repositories/documentRepository";
import { createPreferencesRepository } from "@/services/repositories/preferencesRepository";
import { createTemplateRepository } from "@/services/repositories/templateRepository";
import type { Repositories } from "@/services/repositories/types";

/** Wires the concrete IndexedDB repositories behind their interfaces. */
export function createRepositories(db: DocForgeDatabase): Repositories {
  return {
    documents: createDocumentRepository(db),
    templates: createTemplateRepository(db),
    preferences: createPreferencesRepository(db),
    publicTemplates: createPublicTemplatesRepository(),
  };
}

let defaultDatabase: DocForgeDatabase | null = null;
let repositoriesPromise: Promise<Repositories> | null = null;

export function getDefaultDatabase(): DocForgeDatabase {
  if (!defaultDatabase) {
    defaultDatabase = createDocForgeDatabase();
  }
  return defaultDatabase;
}

/**
 * Opens the default database and runs migrations exactly once per page load.
 * A failed attempt is cleared so the UI can offer a retry.
 */
export function initializeDefaultRepositories(): Promise<Repositories> {
  if (!repositoriesPromise) {
    repositoriesPromise = (async () => {
      const db = getDefaultDatabase();
      await runDatabaseMigrations(db);
      return createRepositories(db);
    })().catch(error => {
      repositoriesPromise = null;
      throw error;
    });
  }
  return repositoriesPromise;
}

/** Test helper: closes/deletes the default DB and clears memoized state. */
export async function resetDefaultDatabaseForTests(): Promise<void> {
  const db = defaultDatabase;
  repositoriesPromise = null;
  defaultDatabase = null;
  if (db) {
    try {
      db.close();
      await db.delete();
    } catch {
      // Ignore cleanup failures in tests.
    }
  }
  resetRealtimeForTests();
}
