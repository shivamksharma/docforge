import type { VersionReason } from "@/types/docforge";

const dateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

const fullDateTimeFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});

const shortDateFormatter = new Intl.DateTimeFormat(undefined, {
  year: "numeric",
  month: "short",
  day: "numeric",
});

/** Compact, human-friendly timestamp ("Just now", "5 min ago", "Dec 27, 2:10 PM"). */
export function formatTimestamp(timestamp: number, now = Date.now()): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "Unknown time";
  const elapsed = now - timestamp;
  if (elapsed >= 0 && elapsed < 45_000) return "Just now";
  if (elapsed >= 0 && elapsed < 3_600_000) {
    const minutes = Math.max(1, Math.floor(elapsed / 60_000));
    return `${minutes} min ago`;
  }
  const date = new Date(timestamp);
  if (date.getFullYear() === new Date(now).getFullYear()) {
    return dateTimeFormatter.format(date);
  }
  return shortDateFormatter.format(date);
}

/** Exact timestamp for tooltips and screen-reader context. */
export function formatFullTimestamp(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "Unknown time";
  return fullDateTimeFormatter.format(new Date(timestamp));
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const VERSION_REASON_LABELS: Record<VersionReason, string> = {
  initial: "Created",
  autosave: "Autosave",
  manual: "Manual save",
  restore: "Restored",
  template: "Template applied",
  clear: "Cleared",
};

/** One-line plain-text summary of a Markdown snapshot for history rows. */
export function summarizeMarkdown(content: string, maxLength = 90): string {
  const firstLine = content
    .split(/\r?\n/)
    .map(line => line.trim())
    .find(Boolean);
  if (!firstLine) return "Empty document";
  const plain = firstLine
    .replace(/^#{1,6}\s+/, "")
    .replace(/^>\s?/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/^\d+\.\s+/, "")
    .replace(/[*_`~]/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .trim();
  const summary = plain || firstLine;
  return summary.length > maxLength
    ? `${summary.slice(0, maxLength - 1).trimEnd()}…`
    : summary;
}
