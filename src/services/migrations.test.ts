import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { STORAGE_VERSION } from "@/config/constants";
import { BUILT_IN_TEMPLATES, SAMPLE_TEMPLATE_ID } from "@/config/templates";
import { createDocForgeDatabase, type DocForgeDatabase } from "@/services/db";
import {
  META_BUILTIN_SEEDED,
  META_LEGACY_MIGRATED,
  RECOVERED_DOCUMENT_FALLBACK_TITLE,
  runDatabaseMigrations,
} from "./migrations";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

let db: DocForgeDatabase;
let storage: MemoryStorage;
let counter = 0;
const NOW = 1_750_000_000_000;

beforeEach(async () => {
  counter += 1;
  db = createDocForgeDatabase(`docforge-migration-test-${counter}`);
  storage = new MemoryStorage();
});

afterEach(async () => {
  db.close();
  await db.delete();
});

describe("built-in template seeding", () => {
  it("seeds the typed registry once with deterministic order", async () => {
    const first = await runDatabaseMigrations(db, { storage, now: () => NOW });
    expect(first.seededBuiltins).toBe(BUILT_IN_TEMPLATES.length);

    const seeded = await db.templates.toArray();
    expect(seeded).toHaveLength(BUILT_IN_TEMPLATES.length);
    const bySort = [...seeded].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    );
    expect(bySort.map(t => t.id)).toEqual(BUILT_IN_TEMPLATES.map(t => t.id));
    expect(bySort.every(t => t.kind === "builtin")).toBe(true);
    expect(bySort.every(t => t.createdAt === 0 && t.updatedAt === 0)).toBe(true);
    const sample = seeded.find(t => t.id === SAMPLE_TEMPLATE_ID);
    expect(sample?.name).toBe("Starter sample");
    expect(sample?.content).toContain("# The hidden cost of context switching");
    expect(await db.meta.get(META_BUILTIN_SEEDED)).toBeDefined();

    const second = await runDatabaseMigrations(db, { storage, now: () => NOW });
    expect(second.seededBuiltins).toBe(0);
    expect(await db.templates.count()).toBe(BUILT_IN_TEMPLATES.length);
  });

  it("does not overwrite a built-in edited after seeding", async () => {
    await runDatabaseMigrations(db, { storage, now: () => NOW });
    const original = (await db.templates.get(SAMPLE_TEMPLATE_ID))!;
    await db.templates.put({ ...original, name: "Edited" });
    await runDatabaseMigrations(db, { storage, now: () => NOW + 1 });
    expect((await db.templates.get(SAMPLE_TEMPLATE_ID))?.name).toBe("Edited");
  });
});

describe("legacy localStorage migration", () => {
  it("imports history as one recovered document with all distinct entries", async () => {
    storage.setItem(
      "docforge-history",
      JSON.stringify([
        "# Newest draft\n\nLatest body",
        "Older snapshot",
        "",
        "Older snapshot",
      ])
    );

    const summary = await runDatabaseMigrations(db, { storage, now: () => NOW });
    expect(summary.migratedHistoryEntries).toBe(2);

    const docs = await db.documents.toArray();
    expect(docs).toHaveLength(1);
    const doc = docs[0];
    expect(doc.title).toBe("Newest draft");
    expect(doc.content).toBe("# Newest draft\n\nLatest body");
    expect(doc.wordCount).toBeGreaterThan(0);
    expect(doc.updatedAt).toBe(NOW);

    const versions = await db.documentVersions.toArray();
    expect(versions).toHaveLength(2);
    expect(versions.map(v => v.content).sort()).toEqual(
      ["# Newest draft\n\nLatest body", "Older snapshot"].sort()
    );
    const newest = versions.find(v => v.content.startsWith("# Newest"));
    const older = versions.find(v => v.content === "Older snapshot");
    expect(newest?.reason).toBe("restore");
    expect(older?.reason).toBe("autosave");
    expect(newest!.createdAt).toBeGreaterThan(older!.createdAt);

    const active = await db.preferences.get("activeDocumentId");
    expect(active?.value).toBe(doc.id);
  });

  it("falls back to the recovered title when content has no usable heading", async () => {
    storage.setItem(
      "docforge-history",
      JSON.stringify(["   ", "plain text body", "###"])
    );
    await runDatabaseMigrations(db, { storage, now: () => NOW });
    const docs = await db.documents.toArray();
    expect(docs).toHaveLength(1);
    expect(docs[0].content).toBe("plain text body");
    expect(docs[0].title).toBe("plain text body");

    const fallbackStorage = new MemoryStorage();
    fallbackStorage.setItem("docforge-history", JSON.stringify(["###"]));
    const fallbackDb = createDocForgeDatabase(`docforge-migration-fallback-${Date.now()}`);
    try {
      await runDatabaseMigrations(fallbackDb, {
        storage: fallbackStorage,
        now: () => NOW,
      });
      const [doc] = await fallbackDb.documents.toArray();
      expect(doc.title).toBe(RECOVERED_DOCUMENT_FALLBACK_TITLE);
    } finally {
      fallbackDb.close();
      await fallbackDb.delete();
    }
  });

  it("imports legacy templates, skipping name collisions with existing ones", async () => {
    await db.templates.put({
      id: "existing",
      name: "My Notes",
      kind: "markdown",
      content: "existing content",
      createdAt: 10,
      updatedAt: 10,
    });
    storage.setItem(
      "docforge-scientific-templates",
      JSON.stringify({
        "my notes": "legacy duplicate",
        "Lab Report": "legacy lab report content",
        "": "ignored empty name",
      })
    );

    const summary = await runDatabaseMigrations(db, { storage, now: () => NOW });
    expect(summary.migratedTemplates).toBe(1);

    const userTemplates = (await db.templates.toArray()).filter(
      t => t.kind === "markdown"
    );
    expect(userTemplates.map(t => t.name).sort()).toEqual([
      "Lab Report",
      "My Notes",
    ]);
    expect(userTemplates.find(t => t.name === "My Notes")?.content).toBe(
      "existing content"
    );
    expect(userTemplates.find(t => t.name === "Lab Report")?.content).toBe(
      "legacy lab report content"
    );
  });

  it("migrates the legacy theme, reduces localStorage to a flag + mirror, and is idempotent", async () => {
    storage.setItem("theme", "dark");
    storage.setItem("docforge-history", JSON.stringify(["First draft"]));
    storage.setItem("unrelated-key", "keep me");

    const first = await runDatabaseMigrations(db, { storage, now: () => NOW });
    expect(first.migratedTheme).toBe(true);
    expect((await db.preferences.get("theme"))?.value).toBe("dark");
    expect(storage.getItem("theme")).toBe("dark");
    expect(storage.getItem("docforge-history")).toBeNull();
    expect(storage.getItem("docforge-scientific-templates")).toBeNull();
    expect(storage.getItem("docforge:storage-version")).toBe(STORAGE_VERSION);
    expect(storage.getItem("unrelated-key")).toBe("keep me");
    expect(await db.meta.get(META_LEGACY_MIGRATED)).toBeDefined();

    // Simulate stale legacy data reappearing: the migration flag prevents re-import.
    storage.setItem("docforge-history", JSON.stringify(["Ghost entry"]));
    await db.preferences.put({ key: "theme", value: "light", updatedAt: NOW + 1 });
    const second = await runDatabaseMigrations(db, { storage, now: () => NOW + 2 });
    expect(second.seededBuiltins).toBe(0);
    expect(second.migratedHistoryEntries).toBe(0);
    expect(second.migratedTemplates).toBe(0);
    expect(second.migratedTheme).toBe(false);
    expect(await db.documents.count()).toBe(1);
    expect((await db.preferences.get("theme"))?.value).toBe("light");
    expect(storage.getItem("theme")).toBe("light");
    expect(storage.getItem("docforge-history")).toBeNull();
  });

  it("keeps an existing IndexedDB theme preference over the legacy mirror", async () => {
    await db.preferences.put({ key: "theme", value: "light", updatedAt: 5 });
    storage.setItem("theme", "dark");

    const summary = await runDatabaseMigrations(db, { storage, now: () => NOW });
    expect(summary.migratedTheme).toBe(false);
    expect((await db.preferences.get("theme"))?.value).toBe("light");
    expect(storage.getItem("theme")).toBe("light");
  });

  it("tolerates corrupt legacy payloads without throwing", async () => {
    storage.setItem("docforge-history", "{not json");
    storage.setItem("docforge-scientific-templates", JSON.stringify(["not", "a", "map"]));
    storage.setItem("theme", "neon");

    await expect(
      runDatabaseMigrations(db, { storage, now: () => NOW })
    ).resolves.toMatchObject({
      migratedHistoryEntries: 0,
      migratedTemplates: 0,
      migratedTheme: false,
    });
    expect(await db.documents.count()).toBe(0);
    expect(storage.getItem("docforge-history")).toBeNull();
    expect(storage.getItem("theme")).toBeNull();
    expect(storage.getItem("docforge:storage-version")).toBe(STORAGE_VERSION);
  });

  it("works when localStorage is unavailable", async () => {
    const summary = await runDatabaseMigrations(db, { storage: null, now: () => NOW });
    expect(summary.seededBuiltins).toBe(BUILT_IN_TEMPLATES.length);
    expect(await db.documents.count()).toBe(0);
  });
});
