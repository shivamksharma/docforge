import { describe, expect, it } from "vitest";
import { parsePublicTemplateRecord } from "@/services/validation";

const VALID_DOC = {
  title: "Lab report outline",
  description: "A structured template for experiment write-ups.",
  category: "scientific",
  content: "# Lab report\n\n## Method\n\n$$E = mc^2$$",
  sortOrder: 10,
  updatedAt: 1_700_000_000_000,
};

describe("parsePublicTemplateRecord", () => {
  it("accepts a valid public template document", () => {
    const parsed = parsePublicTemplateRecord("lab-report", VALID_DOC);
    expect(parsed).toEqual({
      id: "lab-report",
      title: "Lab report outline",
      description: "A structured template for experiment write-ups.",
      category: "scientific",
      content: VALID_DOC.content,
      sortOrder: 10,
      updatedAt: 1_700_000_000_000,
    });
  });

  it("defaults optional description/sortOrder/updatedAt safely", () => {
    const parsed = parsePublicTemplateRecord("minimal", {
      title: "Minimal",
      category: "starter",
      content: "# Minimal",
    });
    expect(parsed).toEqual({
      id: "minimal",
      title: "Minimal",
      description: "",
      category: "starter",
      content: "# Minimal",
      sortOrder: 0,
      updatedAt: 0,
    });
  });

  it("supports Firestore Timestamp-like updatedAt values", () => {
    expect(
      parsePublicTemplateRecord("ts-seconds", {
        ...VALID_DOC,
        updatedAt: { seconds: 1_700_000_000 },
      })?.updatedAt
    ).toBe(1_700_000_000_000);
    expect(
      parsePublicTemplateRecord("ts-millis", {
        ...VALID_DOC,
        updatedAt: { toMillis: () => 1_700_000_123_000 },
      })?.updatedAt
    ).toBe(1_700_000_123_000);
  });

  it("rejects unsafe or malformed ids", () => {
    expect(parsePublicTemplateRecord("", VALID_DOC)).toBeNull();
    expect(parsePublicTemplateRecord("../secret", VALID_DOC)).toBeNull();
    expect(parsePublicTemplateRecord("has space", VALID_DOC)).toBeNull();
    expect(parsePublicTemplateRecord("a".repeat(129), VALID_DOC)).toBeNull();
    expect(parsePublicTemplateRecord(42, VALID_DOC)).toBeNull();
  });

  it("rejects invalid field types, enums, and missing content", () => {
    expect(parsePublicTemplateRecord("x", null)).toBeNull();
    expect(
      parsePublicTemplateRecord("x", { ...VALID_DOC, title: 42 })
    ).toBeNull();
    expect(
      parsePublicTemplateRecord("x", { ...VALID_DOC, title: "" })
    ).toBeNull();
    expect(
      parsePublicTemplateRecord("x", { ...VALID_DOC, category: "marketing" })
    ).toBeNull();
    expect(
      parsePublicTemplateRecord("x", { ...VALID_DOC, content: "" })
    ).toBeNull();
    expect(
      parsePublicTemplateRecord("x", { ...VALID_DOC, content: 123 })
    ).toBeNull();
    expect(
      parsePublicTemplateRecord("x", { ...VALID_DOC, sortOrder: "1" })
    ).toBeNull();
  });

  it("enforces size and range limits", () => {
    expect(
      parsePublicTemplateRecord("x", { ...VALID_DOC, title: "a".repeat(81) })
    ).toBeNull();
    expect(
      parsePublicTemplateRecord("x", {
        ...VALID_DOC,
        description: "a".repeat(241),
      })
    ).toBeNull();
    expect(
      parsePublicTemplateRecord("x", {
        ...VALID_DOC,
        content: "a".repeat(50_001),
      })
    ).toBeNull();
    expect(
      parsePublicTemplateRecord("x", {
        ...VALID_DOC,
        content: "a".repeat(50_000),
      })
    ).not.toBeNull();
    expect(
      parsePublicTemplateRecord("x", { ...VALID_DOC, sortOrder: -1 })
    ).toBeNull();
    expect(
      parsePublicTemplateRecord("x", { ...VALID_DOC, sortOrder: 10_000 })
    ).toBeNull();
    expect(
      parsePublicTemplateRecord("x", { ...VALID_DOC, sortOrder: Number.NaN })
    ).toBeNull();
  });

  it("rejects control characters while allowing normal Markdown whitespace", () => {
    expect(
      parsePublicTemplateRecord("x", {
        ...VALID_DOC,
        title: "Bad\u0007title",
      })
    ).toBeNull();
    expect(
      parsePublicTemplateRecord("x", {
        ...VALID_DOC,
        description: "Bad\u0000description",
      })
    ).toBeNull();
    expect(
      parsePublicTemplateRecord("x", {
        ...VALID_DOC,
        content: "line one\nline two\tindented\r\n",
      })
    ).not.toBeNull();
    expect(
      parsePublicTemplateRecord("x", {
        ...VALID_DOC,
        content: "bad\u0000content",
      })
    ).toBeNull();
  });
});
