import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDocForgeDatabase, type DocForgeDatabase } from "@/services/db";
import { runDatabaseMigrations } from "@/services/migrations";
import { createPreferencesRepository } from "./preferencesRepository";
import { createTemplateRepository, sortTemplates } from "./templateRepository";
import type {
  PreferencesRepository,
  TemplateRepository,
} from "./types";

let db: DocForgeDatabase;
let templates: TemplateRepository;
let preferences: PreferencesRepository;
let counter = 0;

beforeEach(async () => {
  counter += 1;
  db = createDocForgeDatabase(`docforge-tplrepo-test-${counter}`);
  await db.open();
  templates = createTemplateRepository(db);
  preferences = createPreferencesRepository(db);
});

afterEach(async () => {
  vi.restoreAllMocks();
  db.close();
  await db.delete();
});

describe("TemplateRepository", () => {
  it("creates markdown templates and updates same-name templates", async () => {
    const first = await templates.createMarkdownTemplate("Lab report", "# Draft");
    expect(first.updated).toBe(false);
    expect(first.template).toMatchObject({
      name: "Lab report",
      kind: "markdown",
      content: "# Draft",
    });

    const updated = await templates.createMarkdownTemplate(
      "  lab   REPORT ",
      "# Final"
    );
    expect(updated.updated).toBe(true);
    expect(updated.template.id).toBe(first.template.id);
    expect(updated.template.name).toBe("lab REPORT");
    expect(updated.template.content).toBe("# Final");
    expect(await db.templates.count()).toBe(1);
    expect((await templates.getTemplate(first.template.id))?.content).toBe(
      "# Final"
    );
  });

  it("rejects empty names and empty content", async () => {
    await expect(templates.createMarkdownTemplate("   ", "Body")).rejects.toMatchObject(
      { code: "VALIDATION", userMessage: "Enter a template name." }
    );
    await expect(templates.createMarkdownTemplate("Name", "")).rejects.toMatchObject(
      { code: "VALIDATION", userMessage: "Add some content before saving a template." }
    );
    await expect(
      templates.createMarkdownTemplate("x".repeat(90), "Body")
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("stores DOCX templates as validated metadata with normalized names", async () => {
    const created = await templates.saveDocxTemplate({
      fileName: "Thesis Template.docx",
      fontFamily: "Georgia",
      size: 12_345,
    });
    expect(created).toMatchObject({
      name: "Thesis Template",
      kind: "docx",
      docx: { fileName: "Thesis Template.docx", fontFamily: "Georgia", size: 12_345 },
    });

    const unnamed = await templates.saveDocxTemplate({
      name: "  My style  ",
      fileName: "file.docx",
      fontFamily: "Cambria",
      size: 1,
    });
    expect(unnamed.name).toBe("My style");

    const symbolName = await templates.saveDocxTemplate({
      fileName: "###.docx",
      fontFamily: "Arial",
      size: 2,
    });
    expect(symbolName.name).toBe("Word template");

    await expect(
      templates.saveDocxTemplate({
        fileName: "bad.docx",
        fontFamily: "Arial\u0000Evil",
        size: 3,
      })
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("sorts built-ins by registry order and user templates newest first", () => {
    const sorted = sortTemplates([
      { id: "u1", name: "Old user", kind: "markdown", content: "a", createdAt: 1, updatedAt: 10 },
      { id: "b2", name: "Second", kind: "builtin", content: "b", sortOrder: 1, createdAt: 0, updatedAt: 0 },
      { id: "u2", name: "New user", kind: "markdown", content: "c", createdAt: 2, updatedAt: 20 },
      { id: "b1", name: "First", kind: "builtin", content: "d", sortOrder: 0, createdAt: 0, updatedAt: 0 },
      { id: "d1", name: "Style", kind: "docx", docx: { fileName: "f.docx", fontFamily: "Arial", size: 1 }, createdAt: 3, updatedAt: 30 },
    ]);
    expect(sorted.map(item => item.id)).toEqual(["b1", "b2", "d1", "u2", "u1"]);
  });

  it("deletes user templates but protects built-ins", async () => {
    await runDatabaseMigrations(db, { storage: null });
    const builtins = await templates.listTemplates();
    expect(builtins.length).toBeGreaterThan(0);
    const builtin = builtins.find(t => t.kind === "builtin")!;

    await expect(templates.deleteTemplate(builtin.id)).rejects.toMatchObject({
      code: "PROTECTED",
    });
    await expect(templates.deleteTemplate("missing")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });

    const saved = await templates.createMarkdownTemplate("Mine", "Body");
    await templates.deleteTemplate(saved.template.id);
    expect(await templates.getTemplate(saved.template.id)).toBeNull();
  });

  it("skips corrupt template rows when listing", async () => {
    await db.templates.bulkPut([
      { id: "good", name: "Good", kind: "markdown", content: "ok", createdAt: 1, updatedAt: 1 },
      { id: "bad-kind", name: "Bad", kind: "weird", content: "x", createdAt: 1, updatedAt: 1 },
      { id: "bad-content", name: "Bad2", kind: "markdown", content: null, createdAt: 1, updatedAt: 1 },
    ] as unknown as never[]);
    const listed = await templates.listTemplates();
    expect(listed.map(t => t.id)).toEqual(["good"]);
  });

  it("live-observes template changes", async () => {
    const values: number[] = [];
    const unsubscribe = templates.observeTemplates({
      onValue: list => values.push(list.length),
    });
    await templates.createMarkdownTemplate("Live", "Body");
    await vi.waitFor(() => expect(values[values.length - 1]).toBe(1));
    unsubscribe();
  });
});

describe("PreferencesRepository", () => {
  it("reads, writes, and validates typed preferences", async () => {
    expect(await preferences.getPreference("theme")).toBeNull();
    await preferences.setPreference("theme", "dark");
    expect(await preferences.getPreference("theme")).toBe("dark");

    await preferences.setPreference("activeDocumentId", null);
    expect(await preferences.getPreference("activeDocumentId")).toBeNull();
    await preferences.setPreference("activeDocumentId", "doc_1");
    expect(await preferences.getPreference("activeDocumentId")).toBe("doc_1");

    await expect(
      preferences.setPreference("theme", "neon" as never)
    ).rejects.toMatchObject({ code: "VALIDATION" });
    await expect(
      preferences.setPreference("unknown" as never, "x" as never)
    ).rejects.toMatchObject({ code: "VALIDATION" });
  });

  it("treats corrupt stored preference values as null", async () => {
    await db.preferences.put({ key: "codeTheme", value: "rainbow", updatedAt: 1 });
    expect(await preferences.getPreference("codeTheme")).toBeNull();
  });

  it("emits live updates when a preference changes", async () => {
    const seen: Array<string | null> = [];
    const unsubscribe = preferences.observePreference("codeTheme", {
      onValue: value => seen.push(value),
    });
    await preferences.setPreference("codeTheme", "ink");
    await vi.waitFor(() => expect(seen[seen.length - 1]).toBe("ink"));
    unsubscribe();
  });
});
