import type { CodeTheme, Theme } from "@/types/docforge";

/** Maximum number of version snapshots retained per document. */
export const HISTORY_LIMIT = 20;
/** Debounce applied after the last keystroke before writing to IndexedDB. */
export const AUTOSAVE_DEBOUNCE_MS = 400;
/**
 * Consecutive autosave writes within this window are coalesced into the most
 * recent autosave snapshot instead of appending a new history entry.
 */
export const VERSION_COALESCE_WINDOW_MS = 10_000;
/** Documents fetched per page in the document library. */
export const DOCUMENT_PAGE_SIZE = 20;
export const DEFAULT_DOCUMENT_TITLE = "Untitled document";
export const DEFAULT_FILENAME = "docforge-document";
export const MAX_TITLE_LENGTH = 120;
export const MAX_TEMPLATE_NAME_LENGTH = 80;
export const DEFAULT_CODE_THEME: CodeTheme = "dusk";
export const DEFAULT_THEME: Theme = "light";
/** Delay before showing a skeleton so fast IndexedDB reads never flash. */
export const SKELETON_DELAY_MS = 100;
/** Documents above this length debounce preview rendering. */
export const LARGE_DOCUMENT_THRESHOLD = 20_000;
export const PREVIEW_DEBOUNCE_MS = 250;

export const MAX_DOCX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_DOCX_ENTRIES = 512;
export const MAX_DOCX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_STYLES_XML_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_ZIP_COMPRESSION_RATIO = 200;

/** Firebase public template catalog (read-only, Spark quota-scoped). */
export const PUBLIC_TEMPLATE_LIMIT = 24;
export const MAX_PUBLIC_TEMPLATE_TITLE_LENGTH = 80;
export const MAX_PUBLIC_TEMPLATE_DESCRIPTION_LENGTH = 240;
export const MAX_PUBLIC_TEMPLATE_CONTENT_LENGTH = 50_000;
export const PUBLIC_TEMPLATES_COLLECTION = "publicTemplates";

/** localStorage key holding the pre-paint theme mirror. */
export const THEME_MIRROR_KEY = "theme";
/** Thin localStorage flag recording that legacy storage was migrated. */
export const STORAGE_VERSION_KEY_SUFFIX = ":storage-version";
export const STORAGE_VERSION = "2";
/** localStorage key suffix for the opt-in analytics/performance consent choice. */
export const TELEMETRY_CONSENT_KEY_SUFFIX = ":telemetry-consent";
