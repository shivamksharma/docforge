import type { DocForgeDatabase } from "@/services/db";
import { observeRepositoryQuery, publishRealtime } from "@/services/realtime";
import {
  ValidationError,
  markdownTemplateInputSchema,
  normalizeTemplateName,
  parseTemplateRecord,
  saveDocxTemplateInputSchema,
} from "@/services/validation";
import type {
  SaveDocxTemplateInput,
  TemplateRecord,
} from "@/types/docforge";
import { AppError, toStorageError } from "@/utils/errors";
import { createId } from "@/utils/id";
import { logger } from "@/utils/logger";
import type {
  CreateMarkdownTemplateResult,
  ObserveHandlers,
  TemplateRepository,
} from "./types";

const FALLBACK_READ_ERROR = "Could not read your templates from this browser.";
const FALLBACK_WRITE_ERROR = "Could not save the template to this browser.";

function parseTemplates(records: unknown[]): TemplateRecord[] {
  const templates: TemplateRecord[] = [];
  for (const record of records) {
    const parsed = parseTemplateRecord(record);
    if (parsed) templates.push(parsed);
    else logger.warn("Ignored corrupt template record", record);
  }
  return templates;
}

/** Built-ins first (registry order), then user templates newest first. */
export function sortTemplates(templates: TemplateRecord[]): TemplateRecord[] {
  const builtin = templates
    .filter(template => template.kind === "builtin")
    .sort(
      (a, b) =>
        (a.sortOrder ?? Number.MAX_SAFE_INTEGER) -
          (b.sortOrder ?? Number.MAX_SAFE_INTEGER) ||
        a.name.localeCompare(b.name)
    );
  const user = templates
    .filter(template => template.kind !== "builtin")
    .sort((a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name));
  return [...builtin, ...user];
}

async function withStorageError<T>(
  operation: () => Promise<T>,
  fallbackMessage: string
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    const mapped = toStorageError(error, fallbackMessage);
    if (!(error instanceof AppError)) logger.error(fallbackMessage, error);
    throw mapped;
  }
}

function defaultDocxTemplateName(fileName: string): string {
  const withoutExtension = fileName.replace(/\.docx$/i, "");
  const cleaned = normalizeTemplateName(withoutExtension);
  // A name made only of punctuation (e.g. "###.docx") is not helpful.
  return /[\p{L}\p{N}]/u.test(cleaned) ? cleaned : "Word template";
}

export function createTemplateRepository(
  db: DocForgeDatabase
): TemplateRepository {
  async function readAllTemplates(): Promise<TemplateRecord[]> {
    return sortTemplates(parseTemplates(await db.templates.toArray()));
  }

  return {
    observeTemplates(handlers: ObserveHandlers<TemplateRecord[]>) {
      return observeRepositoryQuery({
        entities: ["templates"],
        query: readAllTemplates,
        onValue: handlers.onValue,
        onError: handlers.onError,
      });
    },

    async listTemplates() {
      return withStorageError(readAllTemplates, FALLBACK_READ_ERROR);
    },

    async getTemplate(id: string) {
      return withStorageError(async () => {
        return parseTemplateRecord(await db.templates.get(id));
      }, FALLBACK_READ_ERROR);
    },

    async createMarkdownTemplate(name: string, content: string) {
      const parsed = markdownTemplateInputSchema.safeParse({ name, content });
      const normalizedName = normalizeTemplateName(name);
      if (!normalizedName) {
        throw new ValidationError("Enter a template name.");
      }
      if (!parsed.success) {
        const nameIssue = parsed.error.issues.some(issue =>
          issue.path.includes("name")
        );
        throw new ValidationError(
          nameIssue
            ? "Template names must be 80 characters or fewer."
            : "Add some content before saving a template."
        );
      }

      const result = await withStorageError(
        () =>
          db.transaction("rw", db.templates, async () => {
            const all = parseTemplates(await db.templates.toArray());
            const existing = all.find(
              template =>
                template.kind === "markdown" &&
                template.name.toLowerCase() === normalizedName.toLowerCase()
            );
            const now = Date.now();
            if (existing) {
              const updated: TemplateRecord = {
                ...existing,
                name: normalizedName,
                content,
                createdAt: existing.createdAt || now,
                updatedAt: Math.max(now, existing.updatedAt + 1),
              };
              await db.templates.put(updated);
              return { template: updated, updated: true };
            }
            const record: TemplateRecord = {
              id: createId("tpl"),
              name: normalizedName,
              kind: "markdown",
              content,
              createdAt: now,
              updatedAt: now,
            };
            await db.templates.add(record);
            return { template: record, updated: false };
          }),
        FALLBACK_WRITE_ERROR
      ) satisfies CreateMarkdownTemplateResult;

      publishRealtime("templates", result.template.id);
      return result;
    },

    async saveDocxTemplate(input: SaveDocxTemplateInput) {
      const parsed = saveDocxTemplateInputSchema.safeParse(input);
      if (!parsed.success) {
        throw new ValidationError("That DOCX template could not be saved.");
      }
      const name =
        normalizeTemplateName(parsed.data.name) ||
        defaultDocxTemplateName(parsed.data.fileName);
      const now = Date.now();
      const record: TemplateRecord = {
        id: createId("tpl"),
        name,
        kind: "docx",
        docx: {
          fileName: parsed.data.fileName,
          fontFamily: parsed.data.fontFamily,
          size: parsed.data.size,
        },
        createdAt: now,
        updatedAt: now,
      };
      await withStorageError(
        async () => {
          await db.templates.add(record);
        },
        FALLBACK_WRITE_ERROR
      );
      publishRealtime("templates", record.id);
      return record;
    },

    async deleteTemplate(id: string) {
      await withStorageError(
        () =>
          db.transaction("rw", db.templates, async () => {
            const parsed = parseTemplateRecord(await db.templates.get(id));
            if (!parsed) {
              throw new AppError("NOT_FOUND", "That template no longer exists.");
            }
            if (parsed.kind === "builtin") {
              throw new AppError(
                "PROTECTED",
                "Built-in templates cannot be deleted."
              );
            }
            await db.templates.delete(id);
          }),
        "Could not delete that template."
      );
      publishRealtime("templates", id);
    },
  };
}
