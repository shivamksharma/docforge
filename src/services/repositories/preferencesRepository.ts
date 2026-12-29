import type { DocForgeDatabase } from "@/services/db";
import { observeRepositoryQuery, publishRealtime } from "@/services/realtime";
import {
  preferenceSchemas,
  parseStoredPreference,
  ValidationError,
} from "@/services/validation";
import type { PreferenceKey, PreferenceValues } from "@/types/docforge";
import { toStorageError } from "@/utils/errors";
import { logger } from "@/utils/logger";
import type { ObserveHandlers, PreferencesRepository } from "./types";

const FALLBACK_READ_ERROR = "Could not read your preferences.";
const FALLBACK_WRITE_ERROR = "Could not save your preference.";

export function createPreferencesRepository(
  db: DocForgeDatabase
): PreferencesRepository {
  async function readPreference<K extends PreferenceKey>(
    key: K
  ): Promise<PreferenceValues[K] | null> {
    const record = await db.preferences.get(key);
    if (!record) return null;
    const parsed = parseStoredPreference(key, record.value);
    if (parsed === null) {
      logger.warn("Ignored corrupt preference value", { key });
    }
    return parsed;
  }

  return {
    observePreference<K extends PreferenceKey>(
      key: K,
      handlers: ObserveHandlers<PreferenceValues[K] | null>
    ) {
      return observeRepositoryQuery({
        entities: ["preferences"],
        query: () => readPreference(key),
        onValue: handlers.onValue,
        onError: handlers.onError,
      });
    },

    async getPreference<K extends PreferenceKey>(key: K) {
      try {
        return await readPreference(key);
      } catch (error) {
        throw toStorageError(error, FALLBACK_READ_ERROR);
      }
    },

    async setPreference<K extends PreferenceKey>(
      key: K,
      value: PreferenceValues[K]
    ) {
      const schema = preferenceSchemas[key];
      if (!schema) {
        throw new ValidationError(`Unknown preference "${String(key)}".`);
      }
      const parsed = schema.safeParse(value);
      if (!parsed.success) {
        throw new ValidationError(`Invalid value for preference "${key}".`);
      }
      try {
        await db.preferences.put({
          key,
          value: parsed.data,
          updatedAt: Date.now(),
        });
      } catch (error) {
        const mapped = toStorageError(error, FALLBACK_WRITE_ERROR);
        logger.error(FALLBACK_WRITE_ERROR, error);
        throw mapped;
      }
      publishRealtime("preferences", key);
    },
  };
}
