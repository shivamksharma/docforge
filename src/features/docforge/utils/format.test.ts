import { describe, expect, it } from "vitest";
import {
  formatFileSize,
  formatFullTimestamp,
  formatTimestamp,
  summarizeMarkdown,
  VERSION_REASON_LABELS,
} from "./format";
import type { VersionReason } from "@/types/docforge";

const NOW = Date.UTC(2026, 11, 27, 15, 0, 0);

describe("formatTimestamp", () => {
  it("returns 'Unknown time' for invalid or non-positive timestamps", () => {
    expect(formatTimestamp(0, NOW)).toBe("Unknown time");
    expect(formatTimestamp(-5, NOW)).toBe("Unknown time");
    expect(formatTimestamp(Number.NaN, NOW)).toBe("Unknown time");
    expect(formatTimestamp(Number.POSITIVE_INFINITY, NOW)).toBe("Unknown time");
  });

  it("describes recent timestamps relatively", () => {
    expect(formatTimestamp(NOW - 10_000, NOW)).toBe("Just now");
    expect(formatTimestamp(NOW, NOW)).toBe("Just now");
    expect(formatTimestamp(NOW - 44_999, NOW)).toBe("Just now");
    expect(formatTimestamp(NOW - 45_000, NOW)).toBe("1 min ago");
    expect(formatTimestamp(NOW - 5 * 60_000, NOW)).toBe("5 min ago");
    expect(formatTimestamp(NOW - 59 * 60_000 - 59_000, NOW)).toBe("59 min ago");
  });

  it("formats older same-year timestamps with month, day, and time", () => {
    const timestamp = Date.UTC(2026, 2, 5, 9, 30, 0);
    const expected = new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(timestamp));
    expect(formatTimestamp(timestamp, NOW)).toBe(expected);
  });

  it("formats timestamps from earlier years as a short date", () => {
    const timestamp = Date.UTC(2024, 6, 4, 12, 0, 0);
    const expected = new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(timestamp));
    expect(formatTimestamp(timestamp, NOW)).toBe(expected);
  });

  it("treats future timestamps as absolute dates instead of negative delays", () => {
    const future = NOW + 86_400_000;
    const expected = new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(future));
    expect(formatTimestamp(future, NOW)).toBe(expected);
  });
});

describe("formatFullTimestamp", () => {
  it("returns 'Unknown time' for invalid timestamps", () => {
    expect(formatFullTimestamp(0)).toBe("Unknown time");
    expect(formatFullTimestamp(Number.NaN)).toBe("Unknown time");
  });

  it("formats with year, date, and time including seconds", () => {
    const timestamp = Date.UTC(2026, 11, 27, 15, 4, 5);
    const expected = new Intl.DateTimeFormat(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    }).format(new Date(timestamp));
    expect(formatFullTimestamp(timestamp)).toBe(expected);
  });
});

describe("formatFileSize", () => {
  it("returns 0 B for invalid or negative sizes", () => {
    expect(formatFileSize(Number.NaN)).toBe("0 B");
    expect(formatFileSize(-10)).toBe("0 B");
    expect(formatFileSize(Number.POSITIVE_INFINITY)).toBe("0 B");
  });

  it("formats bytes, kilobytes, and megabytes", () => {
    expect(formatFileSize(0)).toBe("0 B");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1023.6)).toBe("1024 B");
    expect(formatFileSize(1024)).toBe("1 KB");
    expect(formatFileSize(1536)).toBe("2 KB");
    expect(formatFileSize(1024 * 1024)).toBe("1.0 MB");
    expect(formatFileSize(5.5 * 1024 * 1024)).toBe("5.5 MB");
  });
});

describe("VERSION_REASON_LABELS", () => {
  it("labels every version reason", () => {
    const reasons: VersionReason[] = [
      "initial",
      "autosave",
      "manual",
      "restore",
      "template",
      "clear",
    ];
    expect(Object.keys(VERSION_REASON_LABELS).sort()).toEqual(
      [...reasons].sort()
    );
    expect(VERSION_REASON_LABELS.initial).toBe("Created");
    expect(VERSION_REASON_LABELS.autosave).toBe("Autosave");
    expect(VERSION_REASON_LABELS.manual).toBe("Manual save");
    expect(VERSION_REASON_LABELS.restore).toBe("Restored");
    expect(VERSION_REASON_LABELS.template).toBe("Template applied");
    expect(VERSION_REASON_LABELS.clear).toBe("Cleared");
  });
});

describe("summarizeMarkdown", () => {
  it("returns 'Empty document' for empty or whitespace-only content", () => {
    expect(summarizeMarkdown("")).toBe("Empty document");
    expect(summarizeMarkdown("   \n\n\t  ")).toBe("Empty document");
  });

  it("uses the first non-empty line and trims leading blank lines", () => {
    expect(summarizeMarkdown("\n\n  First line  \nSecond line")).toBe(
      "First line"
    );
  });

  it("strips headings, blockquotes, list markers, emphasis, code, and links", () => {
    expect(summarizeMarkdown("## **Quarterly** *report*")).toBe(
      "Quarterly report"
    );
    expect(summarizeMarkdown("> quoted intro")).toBe("quoted intro");
    expect(summarizeMarkdown("- bulleted item")).toBe("bulleted item");
    expect(summarizeMarkdown("1. numbered item")).toBe("numbered item");
    expect(summarizeMarkdown("Text with `code` and ~~strike~~")).toBe(
      "Text with code and strike"
    );
    expect(
      summarizeMarkdown("[Label](https://example.com) and ![Alt](img.png)")
    ).toBe("Label and Alt");
  });

  it("falls back to the raw first line when formatting strips everything", () => {
    expect(summarizeMarkdown("###")).toBe("###");
  });

  it("truncates long summaries to the requested length with an ellipsis", () => {
    const summary = summarizeMarkdown("A".repeat(120), 20);
    expect(summary).toBe(`${"A".repeat(19)}…`);
    expect(summary.length).toBe(20);
  });

  it("trims trailing whitespace before adding the ellipsis", () => {
    expect(summarizeMarkdown("alpha beta gamma delta", 12)).toBe("alpha beta…");
  });

  it("does not add an ellipsis when the summary fits", () => {
    expect(summarizeMarkdown("Short summary", 90)).toBe("Short summary");
    expect(summarizeMarkdown("Exact", 5)).toBe("Exact");
  });
});
