import { z } from "zod";
import {
  DEFAULT_DOCUMENT_TITLE,
  MAX_PUBLIC_TEMPLATE_CONTENT_LENGTH,
  MAX_PUBLIC_TEMPLATE_DESCRIPTION_LENGTH,
  MAX_PUBLIC_TEMPLATE_TITLE_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_TEMPLATE_NAME_LENGTH,
} from "@/config/constants";
import type {
  DocumentRecord,
  DocumentVersion,
  DocxTemplateMetadata,
  PreferenceValues,
  PublicTemplateCategory,
  PublicTemplateRecord,
  TemplateRecord,
  VersionReason,
} from "@/types/docforge";
import { AppError } from "@/utils/errors";

export const codeThemeSchema = z.enum(["paper", "dusk", "ink"]);
export const themeSchema = z.enum(["light", "dark"]);
export const versionReasonSchema = z.enum([
  "initial",
  "autosave",
  "manual",
  "restore",
  "template",
  "clear",
]);

export const preferenceSchemas: {
  [K in keyof PreferenceValues]: z.ZodType<PreferenceValues[K]>;
} = {
  theme: themeSchema,
  codeTheme: codeThemeSchema,
  activeDocumentId: z.string().min(1).nullable(),
  activeDocxTemplateId: z.string().min(1).nullable(),
};

/** Validates a stored preference value; corrupt values are rejected (null). */
export function parseStoredPreference<K extends keyof PreferenceValues>(
  key: K,
  value: unknown
): PreferenceValues[K] | null {
  const schema = preferenceSchemas[key];
  if (!schema) return null;
  const result = schema.safeParse(value);
  return result.success ? result.data : null;
}

export const createDocumentInputSchema = z.object({
  title: z.string().optional(),
  content: z.string().optional(),
  reason: versionReasonSchema.optional(),
});

export const markdownTemplateInputSchema = z.object({
  name: z.string().trim().min(1).max(MAX_TEMPLATE_NAME_LENGTH),
  content: z.string().min(1),
});

export const saveDocxTemplateInputSchema = z.object({
  name: z.string().optional(),
  fileName: z.string().trim().min(1).max(255),
  fontFamily: z
    .string()
    .trim()
    .min(1)
    .max(120)
    // eslint-disable-next-line no-control-regex -- rejecting control characters is the goal
    .refine(value => !/[\u0000-\u001f\u007f]/.test(value), {
      message: "Font family contains invalid control characters",
    }),
  size: z.number().int().nonnegative(),
});

export const legacyHistorySchema = z.array(z.string());
export const legacyTemplatesSchema = z.record(z.string(), z.string());

export const publicTemplateCategorySchema = z.enum([
  "starter",
  "scientific",
  "business",
  "education",
]);

const publicTemplateIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, "Template id contains unsupported characters");

// eslint-disable-next-line no-control-regex -- rejecting control characters is the goal
const SINGLE_LINE_CONTROL_CHARS = /[\u0000-\u001f\u007f]/;
// Allow tab/newline/carriage return in Markdown content; reject other controls.
// eslint-disable-next-line no-control-regex -- rejecting control characters is the goal
const MULTILINE_CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

const rawPublicTemplateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .max(MAX_PUBLIC_TEMPLATE_TITLE_LENGTH)
    .refine(value => !SINGLE_LINE_CONTROL_CHARS.test(value), {
      message: "Title contains invalid control characters",
    }),
  description: z
    .string()
    .trim()
    .max(MAX_PUBLIC_TEMPLATE_DESCRIPTION_LENGTH)
    .refine(value => !SINGLE_LINE_CONTROL_CHARS.test(value), {
      message: "Description contains invalid control characters",
    })
    .optional(),
  category: publicTemplateCategorySchema,
  content: z
    .string()
    .min(1)
    .max(MAX_PUBLIC_TEMPLATE_CONTENT_LENGTH)
    .refine(value => !MULTILINE_CONTROL_CHARS.test(value), {
      message: "Content contains invalid control characters",
    }),
  sortOrder: z.number().finite().min(0).max(9999).optional(),
  updatedAt: z.unknown().optional(),
});

function parseUpdatedAtMillis(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (typeof record.toMillis === "function") {
      try {
        const result = (record.toMillis as () => unknown)();
        if (typeof result === "number" && Number.isFinite(result) && result >= 0) {
          return Math.floor(result);
        }
      } catch {
        return 0;
      }
    }
    const seconds = record.seconds;
    if (typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0) {
      return Math.floor(seconds * 1000);
    }
  }
  return 0;
}

/**
 * Validates a public template document read from Firestore (or its local
 * cache). Invalid documents are dropped instead of reaching the UI.
 */
export function parsePublicTemplateRecord(
  id: unknown,
  raw: unknown
): PublicTemplateRecord | null {
  const parsedId = publicTemplateIdSchema.safeParse(id);
  if (!parsedId.success) return null;
  const parsed = rawPublicTemplateSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { data } = parsed;
  return {
    id: parsedId.data,
    title: data.title,
    description: data.description ?? "",
    category: data.category as PublicTemplateCategory,
    content: data.content,
    sortOrder: data.sortOrder ?? 0,
    updatedAt: parseUpdatedAtMillis(data.updatedAt),
  };
}

export class ValidationError extends AppError {
  constructor(userMessage: string, options?: { cause?: unknown }) {
    super("VALIDATION", userMessage, options);
    this.name = "ValidationError";
  }
}

function stripControlCharacters(value: string): string {
  // Remove C0/C1 control characters except regular spaces/tabs/newlines handled by callers.
  // eslint-disable-next-line no-control-regex -- stripping control characters is the goal
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ");
}

export function normalizeTitle(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_DOCUMENT_TITLE;
  const cleaned = stripControlCharacters(value).replace(/\s+/g, " ").trim();
  if (!cleaned) return DEFAULT_DOCUMENT_TITLE;
  return cleaned.slice(0, MAX_TITLE_LENGTH);
}

export function normalizeTemplateName(value: unknown): string {
  if (typeof value !== "string") return "";
  const cleaned = stripControlCharacters(value).replace(/\s+/g, " ").trim();
  return cleaned.slice(0, MAX_TEMPLATE_NAME_LENGTH);
}

export function deriveTitleFromContent(
  content: string,
  fallback = DEFAULT_DOCUMENT_TITLE
): string {
  const firstLine = content
    .split(/\r?\n/)
    .map(line => line.trim())
    .find(Boolean);
  if (!firstLine) return fallback;
  const withoutHeading = firstLine
    .replace(/^#{1,6}\s+/, "")
    .replace(/[*_`~>#]/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .trim();
  return normalizeTitle(withoutHeading || fallback) || fallback;
}

function normalizeNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

const rawDocumentSchema = z.object({
  id: z.string().min(1),
  title: z.unknown().optional(),
  content: z.string(),
  wordCount: z.unknown().optional(),
  createdAt: z.unknown().optional(),
  updatedAt: z.unknown().optional(),
});

/**
 * Validates and repairs a persisted document record.
 * Corrupt records without a usable id/content are rejected (null).
 */
export function parseDocumentRecord(raw: unknown): DocumentRecord | null {
  const parsed = rawDocumentSchema.safeParse(raw);
  if (!parsed.success) return null;
  const now = Date.now();
  const createdAt = normalizeNumber(parsed.data.createdAt, now);
  const updatedAt = Math.max(
    createdAt,
    normalizeNumber(parsed.data.updatedAt, createdAt)
  );
  return {
    id: parsed.data.id,
    title: normalizeTitle(parsed.data.title),
    content: parsed.data.content,
    wordCount: Math.max(0, Math.floor(normalizeNumber(parsed.data.wordCount, 0))),
    createdAt,
    updatedAt,
  };
}

const rawVersionSchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1),
  content: z.string(),
  wordCount: z.unknown().optional(),
  reason: z.unknown().optional(),
  createdAt: z.unknown().optional(),
  updatedAt: z.unknown().optional(),
});

const VALID_REASONS: ReadonlySet<string> = new Set<VersionReason>([
  "initial",
  "autosave",
  "manual",
  "restore",
  "template",
  "clear",
]);

export function parseVersionRecord(raw: unknown): DocumentVersion | null {
  const parsed = rawVersionSchema.safeParse(raw);
  if (!parsed.success) return null;
  const now = Date.now();
  const createdAt = normalizeNumber(parsed.data.createdAt, now);
  const updatedAt = Math.max(
    createdAt,
    normalizeNumber(parsed.data.updatedAt, createdAt)
  );
  const reason =
    typeof parsed.data.reason === "string" &&
    VALID_REASONS.has(parsed.data.reason)
      ? (parsed.data.reason as VersionReason)
      : "autosave";
  return {
    id: parsed.data.id,
    documentId: parsed.data.documentId,
    content: parsed.data.content,
    wordCount: Math.max(0, Math.floor(normalizeNumber(parsed.data.wordCount, 0))),
    reason,
    createdAt,
    updatedAt,
  };
}

const rawDocxMetadataSchema = z.object({
  fileName: z.string().min(1),
  fontFamily: z.string().min(1),
  size: z.unknown().optional(),
});

function parseDocxMetadata(raw: unknown): DocxTemplateMetadata | null {
  const parsed = rawDocxMetadataSchema.safeParse(raw);
  if (!parsed.success) return null;
  return {
    fileName: parsed.data.fileName,
    fontFamily: parsed.data.fontFamily,
    size: Math.max(0, Math.floor(normalizeNumber(parsed.data.size, 0))),
  };
}

const rawTemplateSchema = z.object({
  id: z.string().min(1),
  name: z.unknown().optional(),
  kind: z.unknown().optional(),
  description: z.unknown().optional(),
  category: z.unknown().optional(),
  content: z.unknown().optional(),
  docx: z.unknown().optional(),
  sortOrder: z.unknown().optional(),
  createdAt: z.unknown().optional(),
  updatedAt: z.unknown().optional(),
});

export function parseTemplateRecord(raw: unknown): TemplateRecord | null {
  const parsed = rawTemplateSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { data } = parsed;
  const kind =
    data.kind === "builtin" || data.kind === "markdown" || data.kind === "docx"
      ? data.kind
      : null;
  if (!kind) return null;

  const now = Date.now();
  const createdAt = normalizeNumber(data.createdAt, 0);
  const updatedAt = normalizeNumber(data.updatedAt, createdAt);
  const name = normalizeTemplateName(data.name);
  if (!name) return null;

  if (kind === "docx") {
    const docx = parseDocxMetadata(data.docx);
    if (!docx) return null;
    return { id: data.id, name, kind, docx, createdAt, updatedAt };
  }

  if (typeof data.content !== "string") return null;
  const record: TemplateRecord = {
    id: data.id,
    name,
    kind,
    content: data.content,
    createdAt: createdAt || now,
    updatedAt: updatedAt || createdAt || now,
  };
  if (typeof data.description === "string" && data.description.trim()) {
    record.description = data.description.trim().slice(0, 240);
  }
  if (typeof data.category === "string" && data.category.trim()) {
    record.category = data.category.trim().slice(0, 40);
  }
  if (
    typeof data.sortOrder === "number" &&
    Number.isFinite(data.sortOrder)
  ) {
    record.sortOrder = data.sortOrder;
  }
  return record;
}


