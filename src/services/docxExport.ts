import type JSZip from "jszip";
import {
  DEFAULT_FILENAME,
  MAX_DOCX_ENTRIES,
  MAX_DOCX_FILE_BYTES,
  MAX_DOCX_UNCOMPRESSED_BYTES,
  MAX_STYLES_XML_BYTES,
  MAX_ZIP_COMPRESSION_RATIO,
} from "@/config/constants";
import type { CodeTheme, DocxTemplateStyle } from "@/types/docforge";
import { downloadBlob } from "@/utils/download";
import { AppError } from "@/utils/errors";

const DOCX_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const ALLOWED_DOCX_MIME_TYPES = new Set([
  "",
  DOCX_MIME,
  "application/zip",
  "application/octet-stream",
]);

export interface ExportDocxOptions {
  markdown: string;
  codeTheme: CodeTheme;
  templateStyle?: DocxTemplateStyle;
  filename: string;
}

export interface ParsedDocxTemplateStyle {
  fontFamily: string;
}

export interface ZipEntryInfo {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
}

export interface ZipSafetyReport {
  entries: ZipEntryInfo[];
  totalCompressed: number;
  totalUncompressed: number;
}

function templateError(message: string, cause?: unknown): AppError {
  return new AppError("TEMPLATE_INVALID", message, { cause });
}

/**
 * Produces a safe download file name (without extension): strips directories,
 * control characters, and characters invalid on common filesystems.
 */
export function normalizeFilename(filename: string): string {
  const base = (filename.split(/[\\/]/).pop() ?? "").trim();
  const cleaned = base
    // eslint-disable-next-line no-control-regex -- stripping control characters is the goal
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[<>:"|?*]/g, " ")
    .replace(/\.docx$/i, "")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "")
    .slice(0, 100)
    .replace(/[.\s]+$/, "");
  if (!cleaned) return DEFAULT_FILENAME;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned)) {
    return `${cleaned}-document`;
  }
  return cleaned;
}

/** Validates a picked DOCX template before reading it. */
export function validateDocxFile(file: Pick<File, "name" | "size" | "type">): void {
  if (!/\.docx$/i.test(file.name.trim())) {
    throw templateError("Choose a Word document with a .docx extension.");
  }
  const mime = (file.type || "").toLowerCase();
  if (!ALLOWED_DOCX_MIME_TYPES.has(mime)) {
    throw templateError("That file type isn't a Word .docx document.");
  }
  if (file.size <= 0) {
    throw templateError("That DOCX file is empty.");
  }
  if (file.size > MAX_DOCX_FILE_BYTES) {
    throw templateError(
      `DOCX templates must be ${Math.floor(MAX_DOCX_FILE_BYTES / (1024 * 1024))} MB or smaller.`
    );
  }
}

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const ZIP64_SENTINEL_16 = 0xffff;
const ZIP64_SENTINEL_32 = 0xffffffff;

/**
 * Inspects a ZIP archive's central directory without decompressing anything.
 * Rejects ZIP64, multi-disk, encrypted, path-traversal, oversized, and
 * high-compression-ratio ("zip bomb") archives before JSZip touches them.
 */
export function inspectZipSafety(data: ArrayBuffer | Uint8Array): ZipSafetyReport {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 22) {
    throw templateError("That file isn't a valid DOCX archive.");
  }

  let eocd = -1;
  const searchLimit = Math.max(0, bytes.byteLength - 22 - 0xffff);
  for (let offset = bytes.byteLength - 22; offset >= searchLimit; offset -= 1) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) {
    throw templateError("That file isn't a valid DOCX archive.");
  }

  const diskNumber = view.getUint16(eocd + 4, true);
  const centralDirectoryDisk = view.getUint16(eocd + 6, true);
  const entriesOnDisk = view.getUint16(eocd + 8, true);
  const totalEntries = view.getUint16(eocd + 10, true);
  const centralDirectorySize = view.getUint32(eocd + 12, true);
  const centralDirectoryOffset = view.getUint32(eocd + 16, true);

  if (diskNumber !== 0 || centralDirectoryDisk !== 0) {
    throw templateError("Multi-disk ZIP archives aren't supported.");
  }
  if (
    totalEntries === ZIP64_SENTINEL_16 ||
    entriesOnDisk === ZIP64_SENTINEL_16 ||
    centralDirectorySize === ZIP64_SENTINEL_32 ||
    centralDirectoryOffset === ZIP64_SENTINEL_32
  ) {
    throw templateError("ZIP64 archives aren't supported for DOCX templates.");
  }
  if (entriesOnDisk !== totalEntries) {
    throw templateError("That DOCX archive appears to be corrupted.");
  }
  if (totalEntries === 0) {
    throw templateError("That DOCX archive is empty.");
  }
  if (totalEntries > MAX_DOCX_ENTRIES) {
    throw templateError(
      `That DOCX archive contains too many files (${totalEntries}; limit ${MAX_DOCX_ENTRIES}).`
    );
  }
  if (centralDirectoryOffset + centralDirectorySize > bytes.byteLength) {
    throw templateError("That DOCX archive appears to be corrupted.");
  }

  const entries: ZipEntryInfo[] = [];
  let decodedTotal = 0;
  let totalCompressed = 0;
  let offset = centralDirectoryOffset;

  for (let index = 0; index < totalEntries; index += 1) {
    if (
      offset + 46 > bytes.byteLength ||
      view.getUint32(offset, true) !== CENTRAL_DIRECTORY_SIGNATURE
    ) {
      throw templateError("That DOCX archive appears to be corrupted.");
    }
    const flags = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);

    if ((flags & 0x1) !== 0) {
      throw templateError("Encrypted DOCX archives aren't supported.");
    }
    if (
      compressedSize === ZIP64_SENTINEL_32 ||
      uncompressedSize === ZIP64_SENTINEL_32
    ) {
      throw templateError("ZIP64 archives aren't supported for DOCX templates.");
    }
    if (offset + 46 + nameLength > bytes.byteLength) {
      throw templateError("That DOCX archive appears to be corrupted.");
    }
    const name = new TextDecoder().decode(
      bytes.subarray(offset + 46, offset + 46 + nameLength)
    );
    if (
      name.startsWith("/") ||
      name.startsWith("\\") ||
      /^[A-Za-z]:/.test(name) ||
      /(^|[\\/])\.\.([\\/]|$)/.test(name) ||
      name.includes("\u0000")
    ) {
      throw templateError("That DOCX archive contains unsafe file paths.");
    }

    decodedTotal += uncompressedSize;
    totalCompressed += compressedSize;
    if (decodedTotal > MAX_DOCX_UNCOMPRESSED_BYTES) {
      throw templateError(
        `That DOCX archive expands to more than ${Math.floor(MAX_DOCX_UNCOMPRESSED_BYTES / (1024 * 1024))} MB and can't be used.`
      );
    }
    entries.push({ name, compressedSize, uncompressedSize });
    offset += 46 + nameLength + extraLength + commentLength;
  }

  if (totalUncompressedExceedsRatio(decodedTotal, totalCompressed)) {
    throw templateError(
      "That DOCX archive has an unsafe compression ratio and can't be used."
    );
  }

  return { entries, totalCompressed, totalUncompressed: decodedTotal };
}

function totalUncompressedExceedsRatio(
  totalUncompressed: number,
  totalCompressed: number
): boolean {
  if (totalUncompressed <= 0) return false;
  if (totalCompressed <= 0) return true;
  return totalUncompressed / totalCompressed > MAX_ZIP_COMPRESSION_RATIO;
}

function findElementByLocalName(
  root: Document | Element,
  localName: string
): Element | undefined {
  return Array.from(root.getElementsByTagName("*")).find(element => {
    const name = element.localName || element.tagName;
    return name === localName || name.endsWith(`:${localName}`);
  });
}

function parseXml(text: string, label: string): Document {
  let xml: Document;
  try {
    xml = new DOMParser().parseFromString(text, "application/xml");
  } catch (error) {
    throw templateError(`Could not read ${label} in this DOCX template.`, error);
  }
  const parserError = Array.from(xml.getElementsByTagName("*")).find(
    element => (element.localName || element.tagName) === "parsererror"
  );
  if (parserError) {
    throw templateError(`${label} isn't valid XML in this DOCX template.`);
  }
  if (!xml.documentElement) {
    throw templateError(`${label} is missing from this DOCX template.`);
  }
  return xml;
}

function attributeByLocalName(
  element: Element,
  localName: string
): string | undefined {
  const attribute = Array.from(element.attributes).find(candidate => {
    const name = candidate.localName || candidate.name;
    return name === localName || name.endsWith(`:${localName}`);
  });
  return attribute?.value;
}

/**
 * Validates and parses a DOCX template from raw bytes, returning its default
 * font. JSZip is loaded on demand so it is not part of the initial bundle.
 */
export async function parseDocxTemplateBuffer(
  buffer: ArrayBuffer | Uint8Array
): Promise<ParsedDocxTemplateStyle> {
  const report = inspectZipSafety(buffer);
  const lowerNames = new Map(
    report.entries.map(entry => [entry.name.toLowerCase(), entry])
  );
  const contentTypesEntry = lowerNames.get("[content_types].xml");
  const documentEntry = lowerNames.get("word/document.xml");
  const stylesEntry = lowerNames.get("word/styles.xml");

  if (!contentTypesEntry || !documentEntry) {
    throw templateError(
      "That file isn't a complete Word document (missing [Content_Types].xml or word/document.xml)."
    );
  }
  if (!stylesEntry) {
    throw templateError("This DOCX template doesn't contain word/styles.xml.");
  }
  if (stylesEntry.uncompressedSize > MAX_STYLES_XML_BYTES) {
    throw templateError("This DOCX template's styles.xml is too large to use.");
  }

  let zip: JSZip;
  try {
    const { default: JSZip } = await import("jszip");
    zip = await JSZip.loadAsync(buffer);
  } catch (error) {
    throw templateError("That file isn't a valid DOCX archive.", error);
  }

  const readEntry = async (name: string): Promise<string> => {
    const file = zip.file(name);
    if (!file) {
      throw templateError(`This DOCX template is missing ${name}.`);
    }
    try {
      return await file.async("string");
    } catch (error) {
      throw templateError(`Could not read ${name} in this DOCX template.`, error);
    }
  };

  const contentTypesXml = parseXml(
    await readEntry(contentTypesEntry.name),
    "[Content_Types].xml"
  );
  const contentTypesRoot = contentTypesXml.documentElement;
  if ((contentTypesRoot.localName || contentTypesRoot.tagName) !== "Types") {
    throw templateError("That file isn't a valid Word document package.");
  }
  const declaresDocument = Array.from(
    contentTypesXml.getElementsByTagName("*")
  ).some(element => {
    const partName = attributeByLocalName(element, "PartName");
    return Boolean(partName && /\/word\/document\.xml$/i.test(partName));
  });
  if (!declaresDocument) {
    throw templateError(
      "That file isn't a valid Word document package (word/document.xml isn't declared)."
    );
  }

  const documentXml = parseXml(
    await readEntry(documentEntry.name),
    "word/document.xml"
  );
  if ((documentXml.documentElement.localName || documentXml.documentElement.tagName) !== "document") {
    throw templateError("That file isn't a valid Word document package.");
  }

  const stylesXmlText = await readEntry(stylesEntry.name);
  if (new TextEncoder().encode(stylesXmlText).byteLength > MAX_STYLES_XML_BYTES) {
    throw templateError("This DOCX template's styles.xml is too large to use.");
  }
  const stylesXml = parseXml(stylesXmlText, "word/styles.xml");
  if ((stylesXml.documentElement.localName || stylesXml.documentElement.tagName) !== "styles") {
    throw templateError("word/styles.xml isn't a valid Word styles document.");
  }

  const docDefaults = findElementByLocalName(stylesXml, "docDefaults");
  const rFonts =
    (docDefaults && findElementByLocalName(docDefaults, "rFonts")) ||
    findElementByLocalName(stylesXml, "rFonts");
  const rawFont = rFonts ? attributeByLocalName(rFonts, "ascii") : undefined;
  const fontFamily = (rawFont ?? "")
    // eslint-disable-next-line no-control-regex -- stripping control characters is the goal
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

  if (!fontFamily) {
    throw templateError(
      "No default font was found in word/styles.xml. Set a document default font in Word and try again."
    );
  }
  return { fontFamily };
}

/**
 * Reads the default font from a DOCX template after validating the file,
 * archive safety limits, package structure, and XML.
 */
export async function readTemplateStyle(
  file: File
): Promise<ParsedDocxTemplateStyle> {
  validateDocxFile(file);
  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch (error) {
    throw templateError("Could not read that file. Try choosing it again.", error);
  }
  return parseDocxTemplateBuffer(buffer);
}

/**
 * Converts Markdown to DOCX and triggers a browser download.
 * The converter (and the docx library) is loaded only when exporting.
 */
export async function exportMarkdownToDocx({
  markdown,
  codeTheme,
  templateStyle,
  filename,
}: ExportDocxOptions): Promise<void> {
  const { markdownToDocxBlob } =
    await import("@/features/docforge/utils/conversion");
  const blob = await markdownToDocxBlob(markdown, codeTheme, templateStyle);
  downloadBlob(blob, `${normalizeFilename(filename)}.docx`);
}
