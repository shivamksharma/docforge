import { describe, expect, it, vi } from "vitest";
import { readFirebaseRuntimeConfig, type FirebaseEnv } from "@/config/firebase";
import { PUBLIC_TEMPLATE_LIMIT } from "@/config/constants";
import { createPublicTemplatesRepository } from "@/services/publicTemplatesService";
import type { PublicTemplatesSnapshot } from "@/types/docforge";
import {
  createFirebasePublicTemplatesRepository,
  parsePublicTemplateDocs,
  PUBLIC_TEMPLATES_CACHE_KEY,
  readPublicTemplatesCache,
  writePublicTemplatesCache,
  type FirestoreModuleLike,
  type FirestoreQuerySnapshotLike,
} from "./publicTemplatesRepository";

const VALID_ENV: FirebaseEnv = {
  VITE_FIREBASE_ENABLED: "true",
  VITE_FIREBASE_API_KEY: "AIzaSyDemoKey1234567890",
  VITE_FIREBASE_AUTH_DOMAIN: "docforge-demo.firebaseapp.com",
  VITE_FIREBASE_PROJECT_ID: "docforge-demo",
  VITE_FIREBASE_STORAGE_BUCKET: "docforge-demo.firebasestorage.app",
  VITE_FIREBASE_MESSAGING_SENDER_ID: "123456789012",
  VITE_FIREBASE_APP_ID: "1:123456789012:web:abc123def456",
  VITE_FIREBASE_TEMPLATES_ENABLED: "true",
};

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function makeFirestoreSdk() {
  let onNext: ((snapshot: FirestoreQuerySnapshotLike) => void) | null = null;
  let onError: ((error: unknown) => void) | null = null;
  const unsubscribe = vi.fn();
  const sdk: FirestoreModuleLike = {
    initializeFirestore: vi.fn(() => ({ id: "db" })),
    persistentLocalCache: vi.fn(() => ({ cache: true })),
    persistentMultipleTabManager: vi.fn(() => ({ tabs: true })),
    getFirestore: vi.fn(() => ({ id: "db-fallback" })),
    connectFirestoreEmulator: vi.fn(),
    collection: vi.fn((db, path) => ({ db, path })),
    orderBy: vi.fn((field, direction) => ({ field, direction })),
    limit: vi.fn(count => ({ limit: count })),
    query: vi.fn((ref, ...constraints) => ({ ref, constraints })),
    onSnapshot: vi.fn((_query, next, error) => {
      onNext = next;
      onError = error;
      return unsubscribe;
    }),
  };
  return {
    sdk,
    emit: (docs: FirestoreQuerySnapshotLike["docs"]) => {
      onNext?.({ docs });
    },
    fail: (error: unknown) => {
      onError?.(error);
    },
    unsubscribe,
  };
}

function validDoc(id: string, sortOrder = 0) {
  return {
    id,
    data: () => ({
      title: `Template ${id}`,
      description: "Curated template",
      category: "scientific",
      content: "# Template\n\nContent",
      sortOrder,
      updatedAt: 1_700_000_000_000,
    }),
  };
}

describe("publicTemplates service selection", () => {
  it("returns a disabled no-op repository when Firebase or the service flag is off", () => {
    const disabled = createPublicTemplatesRepository(
      readFirebaseRuntimeConfig({})
    );
    expect(disabled.mode).toBe("disabled");
    const onValue = vi.fn();
    const unsubscribe = disabled.observePublicTemplates({ onValue });
    expect(onValue).not.toHaveBeenCalled();
    expect(() => unsubscribe()).not.toThrow();

    const enabledNoFlag = createPublicTemplatesRepository(
      readFirebaseRuntimeConfig({
        ...VALID_ENV,
        VITE_FIREBASE_TEMPLATES_ENABLED: "false",
      })
    );
    expect(enabledNoFlag.mode).toBe("disabled");

    const enabled = createPublicTemplatesRepository(
      readFirebaseRuntimeConfig(VALID_ENV)
    );
    expect(enabled.mode).toBe("firebase");
  });
});

describe("public template parsing and cache", () => {
  it("ignores invalid documents, dedupes ids, sorts, and caps at the Spark-safe limit", () => {
    const docs = [
      validDoc("b", 2),
      validDoc("a", 1),
      {
        id: "bad id",
        data: () => ({ title: "Bad", category: "starter", content: "x" }),
      },
      {
        id: "bad-content",
        data: () => ({ title: "Bad", category: "starter", content: 4 }),
      },
      validDoc("a", 3),
      ...Array.from({ length: 40 }, (_, i) => validDoc(`z${i}`, 100 + i)),
    ];
    const parsed = parsePublicTemplateDocs(docs);
    // The input is capped before parsing (matching the Firestore query limit);
    // invalid documents among those 24 are dropped rather than back-filled.
    expect(parsed.length).toBeLessThanOrEqual(PUBLIC_TEMPLATE_LIMIT);
    expect(parsed).toHaveLength(21);
    // Later duplicate "a" wins (sortOrder 3) and sorts after "b" (sortOrder 2).
    expect(parsed[0]).toMatchObject({ id: "b", sortOrder: 2 });
    expect(parsed[1]).toMatchObject({ id: "a", sortOrder: 3 });
    expect(parsed.some(item => item.id === "bad id")).toBe(false);
    expect(parsed.some(item => item.id === "bad-content")).toBe(false);

    const onlyValid = Array.from({ length: 40 }, (_, i) =>
      validDoc(`v${i}`, i)
    );
    expect(parsePublicTemplateDocs(onlyValid)).toHaveLength(
      PUBLIC_TEMPLATE_LIMIT
    );
  });

  it("round-trips cached templates and rejects corrupt/invalid cache entries", () => {
    const storage = createMemoryStorage();
    expect(readPublicTemplatesCache(storage)).toBeNull();

    const template = parsePublicTemplateDocs([validDoc("cached", 1)])[0];
    writePublicTemplatesCache(storage, [template], 1234);
    expect(readPublicTemplatesCache(storage)).toEqual({
      savedAt: 1234,
      templates: [template],
    });

    // Wrong version / malformed JSON / invalid savedAt are rejected.
    storage.setItem(
      PUBLIC_TEMPLATES_CACHE_KEY,
      JSON.stringify({ version: 2, savedAt: 1, templates: [template] })
    );
    expect(readPublicTemplatesCache(storage)).toBeNull();

    storage.setItem(PUBLIC_TEMPLATES_CACHE_KEY, "{not json");
    expect(readPublicTemplatesCache(storage)).toBeNull();

    storage.setItem(
      PUBLIC_TEMPLATES_CACHE_KEY,
      JSON.stringify({ version: 1, savedAt: "bad", templates: [template] })
    );
    expect(readPublicTemplatesCache(storage)).toBeNull();

    // Invalid entries are dropped, valid entries survive.
    storage.setItem(
      PUBLIC_TEMPLATES_CACHE_KEY,
      JSON.stringify({
        version: 1,
        savedAt: 5,
        templates: [template, { id: "evil", title: "", category: "x" }],
      })
    );
    expect(readPublicTemplatesCache(storage)).toEqual({
      savedAt: 5,
      templates: [template],
    });
  });
});

describe("Firebase public template repository adapter", () => {
  it("emits cached data immediately, scopes the query, and streams realtime snapshots", async () => {
    const config = readFirebaseRuntimeConfig(VALID_ENV);
    const storage = createMemoryStorage();
    const cachedTemplate = parsePublicTemplateDocs([validDoc("cached", 1)])[0];
    writePublicTemplatesCache(storage, [cachedTemplate], 100);
    const fake = makeFirestoreSdk();
    const repo = createFirebasePublicTemplatesRepository({
      config,
      storage,
      now: () => 999,
      loadApp: async () => ({ name: "[DEFAULT]" }),
      loadFirestoreModule: async () => fake.sdk,
    });

    const snapshots: PublicTemplatesSnapshot[] = [];
    const errors: unknown[] = [];
    const unsubscribe = repo.observePublicTemplates({
      onValue: value => snapshots.push(value),
      onError: error => errors.push(error),
    });

    // Cache is available synchronously before any async SDK work resolves.
    expect(snapshots).toEqual([
      { templates: [cachedTemplate], source: "cache", updatedAt: 100 },
    ]);

    await vi.waitFor(() =>
      expect(fake.sdk.onSnapshot).toHaveBeenCalledTimes(1)
    );
    expect(fake.sdk.collection).toHaveBeenCalledWith(
      { id: "db" },
      "publicTemplates"
    );
    expect(fake.sdk.orderBy).toHaveBeenCalledWith("sortOrder", "asc");
    expect(fake.sdk.limit).toHaveBeenCalledWith(PUBLIC_TEMPLATE_LIMIT);
    expect(fake.sdk.persistentLocalCache).toHaveBeenCalledTimes(1);
    expect(fake.sdk.connectFirestoreEmulator).not.toHaveBeenCalled();

    fake.emit([validDoc("live-b", 2), validDoc("live-a", 1)]);
    expect(snapshots).toHaveLength(2);
    expect(snapshots[1]).toMatchObject({ source: "server", updatedAt: 999 });
    expect(snapshots[1].templates.map(t => t.id)).toEqual(["live-a", "live-b"]);
    // Server snapshot is cached with the validated templates.
    expect(readPublicTemplatesCache(storage)).toMatchObject({
      savedAt: 999,
      templates: snapshots[1].templates,
    });
    expect(errors).toEqual([]);

    unsubscribe();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
    // Late snapshot callbacks after unsubscribe must not update consumers.
    fake.emit([validDoc("late", 1)]);
    expect(snapshots).toHaveLength(2);
  });

  it("configures the Firestore emulator when requested and reuses an existing instance", async () => {
    const config = readFirebaseRuntimeConfig({
      ...VALID_ENV,
      VITE_FIREBASE_USE_EMULATORS: "true",
    });
    const fake = makeFirestoreSdk();
    const initError = new Error("already initialized");
    (
      fake.sdk.initializeFirestore as ReturnType<typeof vi.fn>
    ).mockImplementation(() => {
      throw initError;
    });
    const repo = createFirebasePublicTemplatesRepository({
      config,
      storage: createMemoryStorage(),
      loadApp: async () => ({ name: "[DEFAULT]" }),
      loadFirestoreModule: async () => fake.sdk,
    });
    const unsubscribe = repo.observePublicTemplates({ onValue: () => {} });
    await vi.waitFor(() => expect(fake.sdk.getFirestore).toHaveBeenCalled());
    expect(fake.sdk.connectFirestoreEmulator).toHaveBeenCalledWith(
      { id: "db-fallback" },
      "127.0.0.1",
      8080
    );
    unsubscribe();
  });

  it("surfaces listener/startup errors without throwing and keeps cached data emitted", async () => {
    const config = readFirebaseRuntimeConfig(VALID_ENV);
    const storage = createMemoryStorage();
    const cachedTemplate = parsePublicTemplateDocs([validDoc("cached", 1)])[0];
    writePublicTemplatesCache(storage, [cachedTemplate], 10);
    const fake = makeFirestoreSdk();
    const repo = createFirebasePublicTemplatesRepository({
      config,
      storage,
      loadApp: async () => ({ name: "[DEFAULT]" }),
      loadFirestoreModule: async () => fake.sdk,
    });
    const values: PublicTemplatesSnapshot[] = [];
    const errors: unknown[] = [];
    const unsubscribe = repo.observePublicTemplates({
      onValue: value => values.push(value),
      onError: error => errors.push(error),
    });
    await vi.waitFor(() => expect(fake.sdk.onSnapshot).toHaveBeenCalled());
    const failure = new Error("permission-denied");
    fake.fail(failure);
    expect(errors).toEqual([failure]);
    expect(values).toHaveLength(1); // cached data retained for the UI
    unsubscribe();

    const missingAppRepo = createFirebasePublicTemplatesRepository({
      config,
      storage: createMemoryStorage(),
      loadApp: async () => null,
      loadFirestoreModule: async () => fake.sdk,
    });
    const missingErrors: unknown[] = [];
    missingAppRepo.observePublicTemplates({
      onValue: () => {},
      onError: error => missingErrors.push(error),
    });
    await vi.waitFor(() => expect(missingErrors).toHaveLength(1));
  });

  it("does not attach a listener if unsubscribed while the SDK is loading", async () => {
    const config = readFirebaseRuntimeConfig(VALID_ENV);
    const fake = makeFirestoreSdk();
    let resolveApp!: (app: unknown) => void;
    const appPromise = new Promise<unknown>(resolve => {
      resolveApp = resolve;
    });
    const repo = createFirebasePublicTemplatesRepository({
      config,
      storage: createMemoryStorage(),
      loadApp: () => appPromise,
      loadFirestoreModule: async () => fake.sdk,
    });
    const unsubscribe = repo.observePublicTemplates({ onValue: () => {} });
    unsubscribe();
    resolveApp({ name: "[DEFAULT]" });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(fake.sdk.onSnapshot).not.toHaveBeenCalled();
  });
});
