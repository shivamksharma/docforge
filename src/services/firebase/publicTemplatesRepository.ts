import {
  PUBLIC_TEMPLATES_COLLECTION,
  PUBLIC_TEMPLATE_LIMIT,
} from "@/config/constants";
import { appConfig } from "@/config/env";
import {
  firebaseRuntimeConfig,
  type FirebaseRuntimeConfig,
} from "@/config/firebase";
import type {
  ObserveHandlers,
  PublicTemplatesRepository,
  Unsubscribe,
} from "@/services/repositories/types";
import { publishRealtime } from "@/services/realtime";
import { parsePublicTemplateRecord } from "@/services/validation";
import type {
  PublicTemplateRecord,
  PublicTemplatesSnapshot,
} from "@/types/docforge";
import { logger } from "@/utils/logger";
import { getFirebaseApp } from "./index";

const CACHE_VERSION = 1;
export const PUBLIC_TEMPLATES_CACHE_KEY = `${appConfig.storagePrefix}:public-templates-cache:v${CACHE_VERSION}`;
export const FIRESTORE_EMULATOR_HOST = "127.0.0.1";
export const FIRESTORE_EMULATOR_PORT = 8080;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface FirestoreDocSnapshotLike {
  id: string;
  data(): unknown;
}

export interface FirestoreQuerySnapshotLike {
  docs: readonly FirestoreDocSnapshotLike[];
}

/**
 * Minimal structural subset of the modular Firestore SDK used by the adapter.
 * Keeps the adapter testable without mocking an ESM package.
 */
export interface FirestoreModuleLike {
  initializeFirestore(app: unknown, settings: unknown): unknown;
  persistentLocalCache(options: unknown): unknown;
  persistentMultipleTabManager(): unknown;
  getFirestore(app: unknown): unknown;
  connectFirestoreEmulator(db: unknown, host: string, port: number): void;
  collection(db: unknown, path: string): unknown;
  orderBy(field: string, direction: "asc" | "desc"): unknown;
  limit(count: number): unknown;
  query(ref: unknown, ...constraints: unknown[]): unknown;
  onSnapshot(
    queryRef: unknown,
    onNext: (snapshot: FirestoreQuerySnapshotLike) => void,
    onError: (error: unknown) => void
  ): Unsubscribe;
}

export interface PublicTemplatesCache {
  savedAt: number;
  templates: PublicTemplateRecord[];
}

export interface PublicTemplatesRepositoryOptions {
  config?: FirebaseRuntimeConfig;
  /** Test seams. Defaults initialize the real Firebase app + Firestore SDK. */
  loadApp?: (config: FirebaseRuntimeConfig) => Promise<unknown | null>;
  loadFirestoreModule?: () => Promise<FirestoreModuleLike>;
  storage?: StorageLike | null;
  now?: () => number;
}

async function defaultLoadFirestoreModule(): Promise<FirestoreModuleLike> {
  const mod = await import("firebase/firestore");
  return mod as unknown as FirestoreModuleLike;
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function parsePublicTemplateDocs(
  docs: readonly FirestoreDocSnapshotLike[]
): PublicTemplateRecord[] {
  const seen = new Map<string, PublicTemplateRecord>();
  for (const doc of docs.slice(0, PUBLIC_TEMPLATE_LIMIT)) {
    const parsed = parsePublicTemplateRecord(doc.id, doc.data());
    if (!parsed) {
      logger.warn("Ignored invalid public template document", {
        id: doc.id,
      });
      continue;
    }
    seen.set(parsed.id, parsed);
  }
  return Array.from(seen.values())
    .sort(
      (a, b) =>
        a.sortOrder - b.sortOrder ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id)
    )
    .slice(0, PUBLIC_TEMPLATE_LIMIT);
}

export function readPublicTemplatesCache(
  storage: StorageLike | null
): PublicTemplatesCache | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(PUBLIC_TEMPLATES_CACHE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    if (record.version !== CACHE_VERSION) return null;
    if (
      typeof record.savedAt !== "number" ||
      !Number.isFinite(record.savedAt) ||
      record.savedAt < 0
    ) {
      return null;
    }
    if (!Array.isArray(record.templates)) return null;
    const templates: PublicTemplateRecord[] = [];
    const seen = new Set<string>();
    for (const item of record.templates.slice(0, PUBLIC_TEMPLATE_LIMIT)) {
      if (!item || typeof item !== "object") continue;
      const template = parsePublicTemplateRecord(
        (item as Record<string, unknown>).id,
        item
      );
      if (!template || seen.has(template.id)) continue;
      seen.add(template.id);
      templates.push(template);
    }
    return { savedAt: Math.floor(record.savedAt), templates };
  } catch {
    return null;
  }
}

export function writePublicTemplatesCache(
  storage: StorageLike | null,
  templates: PublicTemplateRecord[],
  savedAt: number
): void {
  if (!storage) return;
  try {
    storage.setItem(
      PUBLIC_TEMPLATES_CACHE_KEY,
      JSON.stringify({
        version: CACHE_VERSION,
        savedAt,
        templates: templates.slice(0, PUBLIC_TEMPLATE_LIMIT),
      })
    );
  } catch {
    // Cache writes are best-effort (storage may be blocked/full).
  }
}

const EMPTY_DISABLED_REPOSITORY: PublicTemplatesRepository = {
  mode: "disabled",
  observePublicTemplates() {
    return () => {};
  },
};

export function createDisabledPublicTemplatesRepository(): PublicTemplatesRepository {
  return EMPTY_DISABLED_REPOSITORY;
}

/**
 * Firestore-backed, strictly read-only public template catalog.
 * - Listener attaches only while subscribed (Templates dialog open) and is
 *   torn down on unsubscribe/close to stay inside the Spark 50K reads/day cap.
 * - Query is scoped to a single collection with orderBy + limit(24); no writes.
 * - Cached snapshots render immediately; server updates stream via onSnapshot.
 */
export function createFirebasePublicTemplatesRepository(
  options: PublicTemplatesRepositoryOptions = {}
): PublicTemplatesRepository {
  const config = options.config ?? firebaseRuntimeConfig;
  const now = options.now ?? (() => Date.now());
  const loadApp =
    options.loadApp ?? ((cfg: FirebaseRuntimeConfig) => getFirebaseApp(cfg));

  return {
    mode: "firebase",
    observePublicTemplates(
      handlers: ObserveHandlers<PublicTemplatesSnapshot>
    ): Unsubscribe {
      let active = true;
      let unsubscribeSnapshot: Unsubscribe | null = null;
      const storage = resolveStorage(options.storage);
      const cached = readPublicTemplatesCache(storage);
      if (cached) {
        handlers.onValue({
          templates: cached.templates,
          source: "cache",
          updatedAt: cached.savedAt,
        });
      }

      void (async () => {
        try {
          const app = await loadApp(config);
          if (!active) return;
          if (!app) {
            handlers.onError?.(new Error("Firebase app is not available."));
            return;
          }
          const sdk = await (
            options.loadFirestoreModule ?? defaultLoadFirestoreModule
          )();
          if (!active) return;

          let db: unknown;
          try {
            db = sdk.initializeFirestore(app, {
              localCache: sdk.persistentLocalCache({
                tabManager: sdk.persistentMultipleTabManager(),
              }),
            });
          } catch {
            // Already initialized (another subscription/hot reload) — reuse it.
            db = sdk.getFirestore(app);
          }

          if (config.useEmulators) {
            try {
              sdk.connectFirestoreEmulator(
                db,
                FIRESTORE_EMULATOR_HOST,
                FIRESTORE_EMULATOR_PORT
              );
            } catch {
              // Already connected to the emulator.
            }
          }

          const queryRef = sdk.query(
            sdk.collection(db, PUBLIC_TEMPLATES_COLLECTION),
            sdk.orderBy("sortOrder", "asc"),
            sdk.limit(PUBLIC_TEMPLATE_LIMIT)
          );

          unsubscribeSnapshot = sdk.onSnapshot(
            queryRef,
            snapshot => {
              if (!active) return;
              const templates = parsePublicTemplateDocs(snapshot.docs);
              const savedAt = now();
              writePublicTemplatesCache(storage, templates, savedAt);
              handlers.onValue({
                templates,
                source: "server",
                updatedAt: savedAt,
              });
              // Keep the shared realtime bus informed for any mounted views.
              publishRealtime("publicTemplates");
            },
            error => {
              if (!active) return;
              logger.warn("Public template catalog listener failed", error);
              handlers.onError?.(error);
            }
          );
          if (!active) {
            try {
              unsubscribeSnapshot();
            } catch {
              // Ignore cleanup failures.
            }
            unsubscribeSnapshot = null;
          }
        } catch (error) {
          if (!active) return;
          logger.warn("Public template catalog could not start", error);
          handlers.onError?.(error);
        }
      })();

      return () => {
        active = false;
        if (unsubscribeSnapshot) {
          try {
            unsubscribeSnapshot();
          } catch {
            // Ignore cleanup failures.
          }
          unsubscribeSnapshot = null;
        }
      };
    },
  };
}
