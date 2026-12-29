// @vitest-environment happy-dom
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  inspectZipSafety,
  normalizeFilename,
  parseDocxTemplateBuffer,
  readTemplateStyle,
  validateDocxFile,
} from "./docxExport";

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
const DOCUMENT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body/></w:document>`;
const STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" />
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
</w:styles>`;

async function createDocxFile(
  files: Record<string, string>,
  name = "template.docx"
): Promise<File> {
  const zip = new JSZip();
  Object.entries(files).forEach(([path, content]) => zip.file(path, content));
  const buffer = await zip.generateAsync({ type: "arraybuffer" });
  return new File([buffer], name, { type: DOCX_MIME });
}

function validFiles(overrides: Record<string, string | null> = {}) {
  const files: Record<string, string> = {
    "[Content_Types].xml": CONTENT_TYPES,
    "word/document.xml": DOCUMENT_XML,
    "word/styles.xml": STYLES_XML,
  };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === null) delete files[key];
    else files[key] = value;
  }
  return files;
}

interface RawZipEntry {
  name: string;
  compressedSize?: number;
  uncompressedSize?: number;
  flags?: number;
}

/**
 * Builds a raw ZIP central directory + EOCD (no file data) so archive-safety
 * checks can be exercised with crafted sizes and flags.
 */
function buildRawZip(entries: RawZipEntry[]): ArrayBuffer {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let centralSize = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const record = new Uint8Array(46 + nameBytes.length);
    const view = new DataView(record.buffer);
    view.setUint32(0, 0x02014b50, true); // central directory signature
    view.setUint16(8, entry.flags ?? 0, true);
    view.setUint16(20, 0, true); // method: stored
    view.setUint32(20, entry.compressedSize ?? 100, true);
    view.setUint32(24, entry.uncompressedSize ?? 100, true);
    view.setUint16(28, nameBytes.length, true);
    record.set(nameBytes, 46);
    chunks.push(record);
    centralSize += record.length;
  }

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, entries.length, true);
  eocdView.setUint16(10, entries.length, true);
  eocdView.setUint32(12, centralSize, true);
  eocdView.setUint32(16, 0, true); // central directory starts at offset 0
  chunks.push(eocd);

  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output.buffer;
}

describe("normalizeFilename", () => {
  it("strips directories, extensions, and invalid filesystem characters", () => {
    expect(normalizeFilename("../../etc/passwd.docx")).toBe("passwd");
    expect(normalizeFilename("C:\\Users\\me\\Report.DOCX")).toBe("Report");
    expect(normalizeFilename('my:doc*?"<>|.docx')).toBe("my doc");
    expect(normalizeFilename("  spaced name .docx ")).toBe("spaced name");
  });

  it("falls back for empty names and protects Windows reserved names", () => {
    expect(normalizeFilename("")).toBe("docforge-document");
    expect(normalizeFilename("...")).toBe("docforge-document");
    expect(normalizeFilename("CON.docx")).toBe("CON-document");
    expect(normalizeFilename("lpt1")).toBe("lpt1-document");
  });

  it("removes control characters and caps the length", () => {
    expect(normalizeFilename("bad\u0000name\u001f.docx")).toBe("badname");
    expect(normalizeFilename("a".repeat(300)).length).toBeLessThanOrEqual(100);
    expect(normalizeFilename("notes.docx.docx")).toBe("notes.docx");
  });
});

describe("validateDocxFile", () => {
  it("accepts a .docx with an empty or known MIME type", () => {
    expect(() =>
      validateDocxFile({ name: "Thesis.DOCX", size: 1024, type: "" })
    ).not.toThrow();
    expect(() =>
      validateDocxFile({ name: "Thesis.docx", size: 1024, type: DOCX_MIME })
    ).not.toThrow();
  });

  it("rejects wrong extensions and MIME types", () => {
    expect(() =>
      validateDocxFile({ name: "template.doc", size: 1024, type: DOCX_MIME })
    ).toThrow(/\.docx/i);
    expect(() =>
      validateDocxFile({ name: "template.docx", size: 1024, type: "text/html" })
    ).toThrow(/Word \.docx/i);
  });

  it("rejects empty and oversized files", () => {
    expect(() =>
      validateDocxFile({ name: "empty.docx", size: 0, type: DOCX_MIME })
    ).toThrow(/empty/i);
    expect(() =>
      validateDocxFile({
        name: "huge.docx",
        size: 5 * 1024 * 1024 + 1,
        type: DOCX_MIME,
      })
    ).toThrow(/5 MB or smaller/);
  });
});

describe("inspectZipSafety", () => {
  it("accepts a normal archive and reports totals", () => {
    const report = inspectZipSafety(
      buildRawZip([
        { name: "[Content_Types].xml", compressedSize: 100, uncompressedSize: 400 },
        { name: "word/styles.xml", compressedSize: 100, uncompressedSize: 400 },
      ])
    );
    expect(report.entries).toHaveLength(2);
    expect(report.totalCompressed).toBe(200);
    expect(report.totalUncompressed).toBe(800);
  });

  it("rejects non-ZIP data and truncated archives", () => {
    expect(() => inspectZipSafety(new Uint8Array(4))).toThrow(/valid DOCX/);
    expect(() =>
      inspectZipSafety(new TextEncoder().encode("not a zip archive at all!"))
    ).toThrow(/valid DOCX/);
  });

  it("rejects encrypted entries", () => {
    expect(() =>
      inspectZipSafety(buildRawZip([{ name: "a.xml", flags: 0x1 }]))
    ).toThrow(/Encrypted/);
  });

  it("rejects path traversal, absolute, and backslash-escaped paths", () => {
    for (const name of [
      "../evil.xml",
      "word/../../evil.xml",
      "/absolute.xml",
      "C:evil.xml",
      "word\\..\\evil.xml",
    ]) {
      expect(() => inspectZipSafety(buildRawZip([{ name }]))).toThrow(
        /unsafe file paths/
      );
    }
  });

  it("rejects archives with too many entries", () => {
    const entries = Array.from({ length: 513 }, (_, index) => ({
      name: `entry-${index}.xml`,
      compressedSize: 10,
      uncompressedSize: 10,
    }));
    expect(() => inspectZipSafety(buildRawZip(entries))).toThrow(
      /too many files/
    );
  });

  it("rejects zip bombs by compression ratio and total size", () => {
    expect(() =>
      inspectZipSafety(
        buildRawZip([
          { name: "word/styles.xml", compressedSize: 100, uncompressedSize: 5_000_000 },
        ])
      )
    ).toThrow(/compression ratio/);

    expect(() =>
      inspectZipSafety(
        buildRawZip([
          { name: "big.bin", compressedSize: 400_000, uncompressedSize: 60_000_000 },
        ])
      )
    ).toThrow(/expands to more than 50 MB/);
  });

  it("rejects ZIP64 entry counts", () => {
    const buffer = buildRawZip([{ name: "a.xml" }]);
    const view = new DataView(buffer);
    view.setUint16(buffer.byteLength - 12, 0xffff, true); // total entries
    view.setUint16(buffer.byteLength - 14, 0xffff, true); // entries on disk
    expect(() => inspectZipSafety(buffer)).toThrow(/ZIP64/);
  });
});

describe("parseDocxTemplateBuffer / readTemplateStyle", () => {
  it("extracts the default font from word/styles.xml", async () => {
    const file = await createDocxFile(validFiles());
    await expect(readTemplateStyle(file)).resolves.toEqual({
      fontFamily: "Georgia",
    });
  });

  it("handles non-prefixed rFonts and falls back to the first rFonts element", async () => {
    const buffer = await createDocxFile(
      validFiles({
        "word/styles.xml": `<styles><style><rPr><rFonts ascii="Cambria"/></rPr></style></styles>`,
      })
    ).then(file => file.arrayBuffer());
    await expect(parseDocxTemplateBuffer(buffer)).resolves.toEqual({
      fontFamily: "Cambria",
    });
  });

  it("rejects a DOCX without word/styles.xml", async () => {
    const file = await createDocxFile(validFiles({ "word/styles.xml": null }));
    await expect(readTemplateStyle(file)).rejects.toThrow(/styles\.xml/);
  });

  it("rejects incomplete packages and missing fonts", async () => {
    const missingDocument = await createDocxFile(
      validFiles({ "word/document.xml": null })
    );
    await expect(readTemplateStyle(missingDocument)).rejects.toThrow(
      /isn't a complete Word document/
    );

    const missingContentTypes = await createDocxFile(
      validFiles({ "[Content_Types].xml": null })
    );
    await expect(readTemplateStyle(missingContentTypes)).rejects.toThrow(
      /isn't a complete Word document/
    );

    const noFont = await createDocxFile(
      validFiles({
        "word/styles.xml": `<w:styles xmlns:w="urn:w"><w:docDefaults/></w:styles>`,
      })
    );
    await expect(readTemplateStyle(noFont)).rejects.toThrow(
      /No default font was found/
    );
  });

  it("rejects malformed XML and wrong root elements", async () => {
    const malformed = await createDocxFile(
      validFiles({ "word/styles.xml": "<w:styles><unclosed>" })
    );
    await expect(readTemplateStyle(malformed)).rejects.toThrow(
      /styles\.xml isn't valid XML/
    );

    const wrongRoot = await createDocxFile(
      validFiles({ "word/document.xml": "<notDocument/>" })
    );
    await expect(readTemplateStyle(wrongRoot)).rejects.toThrow(
      /isn't a valid Word document package/
    );
  });

  it("rejects a zip bomb before decompressing it", async () => {
    // A single highly-compressible entry exceeds the ratio limit.
    const zip = new JSZip();
    zip.file("word/styles.xml", "0".repeat(2_000_000));
    const buffer = await zip.generateAsync({
      type: "arraybuffer",
      compression: "DEFLATE",
    });
    await expect(parseDocxTemplateBuffer(buffer)).rejects.toThrow(
      /compression ratio/
    );
  });

  it("rejects a non-docx file", async () => {
    const file = new File(["hello"], "notes.txt", { type: "text/plain" });
    await expect(readTemplateStyle(file)).rejects.toThrow(/\.docx/);
  });
});
