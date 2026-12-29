import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HISTORY_LIMIT, VERSION_COALESCE_WINDOW_MS } from "@/config/constants";
import { createDocForgeDatabase, type DocForgeDatabase } from "@/services/db";
import { createDocumentRepository } from "./documentRepository";
import type { DocumentRepository } from "./types";

let db: DocForgeDatabase;
let repo: DocumentRepository;
let dbCounter = 0;
let now = 1_700_000_000_000;

beforeEach(async () => {
  now = 1_700_000_000_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  dbCounter += 1;
  db = createDocForgeDatabase(`docforge-docrepo-test-${dbCounter}-${Date.now()}`);
  await db.open();
  repo = createDocumentRepository(db);
});

afterEach(async () => {
  vi.restoreAllMocks();
  db.close();
  await db.delete();
});

async function createWithContent(content = "# First heading\n\nBody") {
  return repo.createDocument({ content });
}

describe("DocumentRepository CRUD", () => {
  it("creates an empty document with defaults and no history", async () => {
    const doc = await repo.createDocument();
    expect(doc.title).toBe("Untitled document");
    expect(doc.content).toBe("");
    expect(doc.wordCount).toBe(0);
    expect(doc.createdAt).toBe(now);
    expect(await db.documentVersions.count()).toBe(0);
    expect(await repo.getDocument(doc.id)).toEqual(doc);
  });

  it("derives a title from content and records an initial version", async () => {
    const doc = await createWithContent("# Quantum notes\n\nSome text");
    expect(doc.title).toBe("Quantum notes");
    const versions = await db.documentVersions.toArray();
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      documentId: doc.id,
      reason: "initial",
      content: "# Quantum notes\n\nSome text",
    });
  });

  it("honors explicit titles and normalizes whitespace/control characters", async () => {
    const doc = await repo.createDocument({
      title: "  My\u0000   report \n",
      content: "Body",
    });
    expect(doc.title).toBe("My report");
    const renamed = await repo.renameDocument(doc.id, "  New\t title  ");
    expect(renamed.title).toBe("New title");
    expect(renamed.updatedAt).toBeGreaterThan(doc.updatedAt);

    const blank = await repo.renameDocument(doc.id, "   ");
    expect(blank.title).toBe("Untitled document");
  });

  it("lists documents newest first with pagination metadata", async () => {
    const a = await repo.createDocument({ title: "Alpha" });
    now += 10;
    const b = await repo.createDocument({ title: "Beta" });
    now += 10;
    const c = await repo.createDocument({ title: "Gamma" });

    const page1 = await repo.listDocuments({ limit: 2, offset: 0 });
    expect(page1.total).toBe(3);
    expect(page1.items.map(item => item.id)).toEqual([c.id, b.id]);

    const page2 = await repo.listDocuments({ limit: 2, offset: 2 });
    expect(page2.total).toBe(3);
    expect(page2.items.map(item => item.id)).toEqual([a.id]);
  });

  it("atomically ensures a default document and reuses the newest existing one", async () => {
    const [first, second] = await Promise.all([
      repo.ensureDocument(),
      repo.ensureDocument(),
    ]);
    expect([first.created, second.created].sort()).toEqual([false, true]);
    expect(second.document.id).toBe(first.document.id);
    expect(first.document.title).toBe("Untitled document");
    expect(await repo.listDocuments()).toMatchObject({ total: 1 });
    expect(await db.documentVersions.count()).toBe(0);

    now += 10;
    const newer = await createWithContent("# Newer\n\nBody");
    const ensured = await repo.ensureDocument();
    expect(ensured).toEqual({ document: newer, created: false });
    expect(await repo.listDocuments()).toMatchObject({ total: 2 });
  });

  it("autosaves document content and word count", async () => {
    const doc = await createWithContent("one two");
    now += 100;
    const saved = await repo.autosaveDocument(doc.id, "one two three four");
    expect(saved.content).toBe("one two three four");
    expect(saved.wordCount).toBe(4);
    expect(await repo.getDocument(doc.id)).toEqual(saved);
  });

  it("rejects invalid inputs and missing documents with typed errors", async () => {
    await expect(repo.renameDocument("missing", "Title")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(repo.autosaveDocument("missing", "x")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const doc = await repo.createDocument();
    await expect(
      repo.autosaveDocument(doc.id, undefined as unknown as string)
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      repo.createDocument({ content: 42 as unknown as string })
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("deletes a document and cascades its versions", async () => {
    const doc = await createWithContent("Keep?");
    const other = await createWithContent("Other");
    await repo.deleteDocument(doc.id);
    expect(await repo.getDocument(doc.id)).toBeNull();
    expect(await repo.listDocuments()).toMatchObject({ total: 1 });
    const remainingVersions = await db.documentVersions.toArray();
    expect(remainingVersions.every(v => v.documentId === other.id)).toBe(true);
  });
});

describe("DocumentRepository history & autosave policy", () => {
  it("does not add a new version when content is unchanged", async () => {
    const doc = await createWithContent("Same");
    now += 1000;
    await repo.autosaveDocument(doc.id, "Same");
    expect(await db.documentVersions.count()).toBe(1);

    const snapshot = await repo.snapshotDocument(doc.id, "Same");
    expect(snapshot.created).toBe(false);
    expect(await db.documentVersions.count()).toBe(1);
  });

  it("coalesces autosave snapshots within the coalesce window", async () => {
    const doc = await createWithContent("v1");
    now += 500;
    await repo.autosaveDocument(doc.id, "v2"); // first autosave after initial
    now += 500;
    await repo.autosaveDocument(doc.id, "v3");
    now += 500;
    await repo.autosaveDocument(doc.id, "v4");

    const versions = await db.documentVersions.toArray();
    expect(versions).toHaveLength(2);
    expect(versions.map(v => v.reason).sort()).toEqual(["autosave", "initial"]);
    expect(versions.find(v => v.reason === "autosave")?.content).toBe("v4");
    expect(versions.find(v => v.reason === "initial")?.content).toBe("v1");
  });

  it("creates a new autosave version after the coalesce window or after manual", async () => {
    const doc = await createWithContent("v1");
    now += 1000;
    await repo.autosaveDocument(doc.id, "v2"); // first autosave version
    now += 100;
    await repo.autosaveDocument(doc.id, "v3"); // coalesces with v2
    let versions = await db.documentVersions.toArray();
    expect(versions).toHaveLength(2);
    expect(versions.find(v => v.reason === "autosave")?.content).toBe("v3");

    now += VERSION_COALESCE_WINDOW_MS + 1;
    await repo.autosaveDocument(doc.id, "v4"); // outside window -> new autosave
    versions = await db.documentVersions.toArray();
    expect(versions).toHaveLength(3);
    expect(versions.filter(v => v.reason === "autosave")).toHaveLength(2);
    expect(versions.some(v => v.content === "v4")).toBe(true);

    const snapshot = await repo.snapshotDocument(doc.id, "v5");
    expect(snapshot.created).toBe(true);
    expect(snapshot.version.reason).toBe("manual");

    now += 1000;
    await repo.autosaveDocument(doc.id, "v6"); // latest is manual -> new autosave
    versions = await db.documentVersions.toArray();
    expect(versions).toHaveLength(5);
    expect(versions.filter(v => v.reason === "manual")).toHaveLength(1);
    const newestAutosave = versions
      .filter(v => v.reason === "autosave")
      .sort((a, b) => b.createdAt - a.createdAt)[0];
    expect(newestAutosave.content).toBe("v6");
  });

  it("promotes an identical latest autosave to a manual checkpoint", async () => {
    const doc = await createWithContent("v1");
    now += VERSION_COALESCE_WINDOW_MS + 5;
    await repo.autosaveDocument(doc.id, "v2");
    const before = await db.documentVersions.count();
    expect(before).toBe(2);

    const snapshot = await repo.snapshotDocument(doc.id, "v2");
    expect(snapshot.created).toBe(true);
    expect(snapshot.version.reason).toBe("manual");
    expect(await db.documentVersions.count()).toBe(before);

    const again = await repo.snapshotDocument(doc.id, "v2");
    expect(again.created).toBe(false);
  });

  it("caps retained versions at HISTORY_LIMIT, dropping the oldest", async () => {
    const doc = await createDocumentRepository(db).createDocument();
    const total = HISTORY_LIMIT + 7;
    const createdContents: string[] = [];
    for (let index = 0; index < total; index += 1) {
      now += 1000;
      const content = `snapshot-${index}`;
      createdContents.push(content);
      await repo.snapshotDocument(doc.id, content);
    }

    const versions = await db.documentVersions
      .where("documentId")
      .equals(doc.id)
      .toArray();
    expect(versions).toHaveLength(HISTORY_LIMIT);
    const retained = versions.map(v => v.content);
    expect(retained).toContain(`snapshot-${total - 1}`);
    expect(retained).toContain(`snapshot-${total - HISTORY_LIMIT}`);
    expect(retained).not.toContain("snapshot-0");
    expect(retained).not.toContain(
      `snapshot-${total - HISTORY_LIMIT - 1}`
    );
  });

  it("replaces content with template and clear snapshots", async () => {
    const doc = await createWithContent("Original");
    now += 1000;
    const templated = await repo.replaceDocumentContent(
      doc.id,
      "# Template content",
      "template"
    );
    expect(templated.content).toBe("# Template content");

    now += 1000;
    const cleared = await repo.replaceDocumentContent(doc.id, "", "clear");
    expect(cleared.content).toBe("");

    // Replacing with identical content does not add a duplicate snapshot.
    now += 1000;
    await repo.replaceDocumentContent(doc.id, "", "clear");

    const versions = await db.documentVersions.toArray();
    expect(versions.map(v => v.reason).sort()).toEqual(
      ["clear", "initial", "template"].sort()
    );
    const clearVersion = versions.find(v => v.reason === "clear");
    expect(clearVersion?.content).toBe("");
  });

  it("restores a version by appending a restore snapshot", async () => {
    const doc = await createWithContent("Version one");
    const versionOne = (await db.documentVersions.toArray())[0];
    now += 1000;
    await repo.replaceDocumentContent(doc.id, "Version two", "template");

    now += 1000;
    const restored = await repo.restoreVersion(doc.id, versionOne.id);
    expect(restored.content).toBe("Version one");

    const versions = await db.documentVersions.toArray();
    const restore = versions.find(v => v.reason === "restore");
    expect(restore?.content).toBe("Version one");
    expect(versions).toHaveLength(3);

    // Restoring again to the same content does not duplicate the snapshot.
    now += 1000;
    await repo.restoreVersion(doc.id, versionOne.id);
    expect(await db.documentVersions.count()).toBe(3);
  });

  it("rejects restoring a missing or mismatched version", async () => {
    const doc = await createWithContent("Doc");
    const other = await createWithContent("Other");
    const otherVersion = (await db.documentVersions.toArray()).find(
      v => v.documentId === other.id
    )!;
    await expect(
      repo.restoreVersion(doc.id, otherVersion.id)
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      repo.restoreVersion(doc.id, "missing-version")
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("DocumentRepository corrupt record recovery", () => {
  it("repairs recoverable document fields", async () => {
    await db.documents.put({
      id: "corrupt-1",
      title: 42,
      content: "Still readable",
      wordCount: "nope",
      createdAt: "bad",
      updatedAt: -5,
    } as unknown as never);

    now = 1_800_000_000_000;
    const parsed = await repo.getDocument("corrupt-1");
    expect(parsed).toEqual({
      id: "corrupt-1",
      title: "Untitled document",
      content: "Still readable",
      wordCount: 0,
      createdAt: now,
      updatedAt: now,
    });
    const listed = await repo.listDocuments();
    expect(listed.items.map(item => item.id)).toContain("corrupt-1");
  });

  it("skips unrecoverable records instead of crashing reads", async () => {
    await db.documents.put({
      id: "corrupt-2",
      content: 123,
    } as unknown as never);
    const good = await createWithContent("Fine");

    expect(await repo.getDocument("corrupt-2")).toBeNull();
    const listed = await repo.listDocuments();
    expect(listed.items.map(item => item.id)).toEqual([good.id]);
  });

  it("repairs unknown version reasons and skips malformed versions", async () => {
    const doc = await createWithContent("Doc");
    await db.documentVersions.put({
      id: "version-bad-reason",
      documentId: doc.id,
      content: "Old content",
      wordCount: 2,
      reason: "made-up",
      createdAt: now + 1,
      updatedAt: now + 1,
    } as unknown as never);
    await db.documentVersions.put({
      id: "version-broken",
      documentId: doc.id,
      content: null,
    } as unknown as never);

    const observed = await new Promise<Array<{ id: string; reason: string }>>(
      (resolve, reject) => {
        const unsubscribe = repo.observeVersions(doc.id, 10, {
          onValue: value => {
            unsubscribe();
            resolve(value);
          },
          onError: reject,
        });
      }
    );

    const versions = observed;
    const repaired = versions.find(v => v.id === "version-bad-reason");
    expect(repaired?.reason).toBe("autosave");
    expect(versions.some(v => v.id === "version-broken")).toBe(false);
  });
});
