import { marked, type Tokens } from "marked";
import type { CodeTheme } from "@/types/docforge";
import { CODE_THEMES } from "../constants";

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, character => HTML_ESCAPES[character]);
}

const ALLOWED_LINK_PROTOCOLS = new Set(["http", "https", "mailto", "tel"]);
const ALLOWED_IMAGE_PROTOCOLS = new Set(["http", "https"]);
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

/**
 * Allows safe relative URLs and allowlisted schemes only.
 * Rejects javascript:, data:, vbscript:, file:, protocol-relative URLs, and
 * control-character obfuscation such as "java\nscript:".
 */
export function sanitizeUrl(
  rawUrl: string,
  allowedProtocols: Set<string>
): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (CONTROL_CHARACTERS.test(trimmed)) return null;

  // Normalize before scheme detection so obfuscated values are still caught.
  const normalized = Array.from(trimmed)
    .filter(character => character.charCodeAt(0) > 0x20)
    .join("");

  // Block protocol-relative and backslash-smuggled network paths.
  if (
    normalized.startsWith("//") ||
    normalized.startsWith("\\\\") ||
    normalized.startsWith("/\\") ||
    normalized.startsWith("\\/")
  ) {
    return null;
  }

  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(normalized);
  if (schemeMatch && !allowedProtocols.has(schemeMatch[1].toLowerCase())) {
    return null;
  }

  try {
    return encodeURI(trimmed).replace(/%25/g, "%");
  } catch {
    return null;
  }
}

/**
 * Renderer that escapes raw HTML and only allows safe link/image protocols.
 * Markdown pasted from untrusted sources must never inject executable markup
 * into the live preview.
 */
class SafeMarkdownRenderer extends marked.Renderer {
  override html({ text }: Tokens.HTML | Tokens.Tag): string {
    return escapeHtml(text);
  }

  override link(token: Tokens.Link): string {
    const href = sanitizeUrl(token.href, ALLOWED_LINK_PROTOCOLS);
    const text = token.autolink
      ? escapeHtml(token.text)
      : this.parser.parseInline(token.tokens);
    if (!href) return text;

    const title = token.title ? ` title="${escapeHtml(token.title)}"` : "";
    const isExternal = /^https?:/i.test(href);
    const target = isExternal
      ? ' target="_blank" rel="noopener noreferrer"'
      : "";
    return `<a href="${escapeHtml(href)}"${title}${target}>${text}</a>`;
  }

  override image(token: Tokens.Image): string {
    const src = sanitizeUrl(token.href, ALLOWED_IMAGE_PROTOCOLS);
    const alt = token.tokens
      ? this.parser.parseInline(token.tokens, this.parser.textRenderer)
      : token.text;
    if (!src) return escapeHtml(alt);

    const title = token.title ? ` title="${escapeHtml(token.title)}"` : "";
    return `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${title}>`;
  }
}

export interface MathFormula {
  latex: string;
  displayMode: boolean;
}

export interface MathSegment {
  type: "text" | "math-inline" | "math-block";
  value: string;
}

export interface MathExtractionResult {
  segments: MathSegment[];
  formulas: MathFormula[];
}

function isLineStart(source: string, index: number): boolean {
  return index === 0 || source[index - 1] === "\n";
}

interface FenceMarker {
  marker: string;
  length: number;
}

function readFenceAt(source: string, index: number): FenceMarker | null {
  if (!isLineStart(source, index)) return null;
  let cursor = index;
  let spaces = 0;
  while (spaces < 3 && source[cursor] === " ") {
    cursor += 1;
    spaces += 1;
  }
  const marker = source[cursor];
  if (marker !== "`" && marker !== "~") return null;
  let length = 0;
  while (source[cursor + length] === marker) length += 1;
  if (length < 3) return null;
  return { marker, length };
}

/** Finds the end index (exclusive) of a fenced code block starting at `index`. */
function findFenceEnd(source: string, index: number, fence: FenceMarker): number {
  let cursor = source.indexOf("\n", index);
  if (cursor === -1) return source.length;
  cursor += 1;
  while (cursor < source.length) {
    const lineEnd = source.indexOf("\n", cursor);
    const end = lineEnd === -1 ? source.length : lineEnd;
    const line = source.slice(cursor, end);
    const match = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
    if (
      match &&
      match[1][0] === fence.marker &&
      match[1].length >= fence.length
    ) {
      return lineEnd === -1 ? source.length : lineEnd + 1;
    }
    if (lineEnd === -1) return source.length;
    cursor = lineEnd + 1;
  }
  return source.length;
}

/** Finds the end index (exclusive) of an inline code span starting at `index`. */
function findInlineCodeEnd(source: string, index: number): number | null {
  let runLength = 0;
  while (source[index + runLength] === "`") runLength += 1;
  let cursor = index + runLength;
  while (cursor < source.length) {
    if (source[cursor] === "`") {
      let closeRun = 0;
      while (source[cursor + closeRun] === "`") closeRun += 1;
      if (closeRun === runLength) return cursor + closeRun;
      cursor += closeRun;
    } else {
      cursor += 1;
    }
  }
  return null;
}

/**
 * Splits Markdown into text and math segments. Code fences and inline code
 * spans are copied verbatim so "$" inside code is never treated as math.
 * Inline "$...$" follows the common KaTeX rule: no whitespace directly inside
 * the delimiters, which avoids turning currency like "$5 and $10" into math.
 */
export function extractMath(markdown: string): MathExtractionResult {
  const segments: MathSegment[] = [];
  const formulas: MathFormula[] = [];
  let cursor = 0;
  let textStart = 0;

  const pushText = (value: string) => {
    if (!value) return;
    const last = segments[segments.length - 1];
    if (last && last.type === "text") last.value += value;
    else segments.push({ type: "text", value });
  };

  const flushText = (end: number) => {
    if (end > textStart) pushText(markdown.slice(textStart, end));
  };

  const pushMath = (type: "math-inline" | "math-block", latex: string) => {
    segments.push({ type, value: latex });
    formulas.push({ latex: latex.trim(), displayMode: type === "math-block" });
  };

  while (cursor < markdown.length) {
    const character = markdown[cursor];

    if (character === "`") {
      const fence = readFenceAt(markdown, cursor);
      if (fence) {
        cursor = findFenceEnd(markdown, cursor, fence);
        continue;
      }
      const inlineEnd = findInlineCodeEnd(markdown, cursor);
      if (inlineEnd !== null) {
        cursor = inlineEnd;
        continue;
      }
      while (markdown[cursor] === "`") cursor += 1;
      continue;
    }

    if (character === "\\") {
      const next = markdown[cursor + 1];
      if (next === "(") {
        const close = markdown.indexOf("\\)", cursor + 2);
        if (close !== -1) {
          const latex = markdown.slice(cursor + 2, close);
          if (latex.trim()) {
            flushText(cursor);
            pushMath("math-inline", latex);
            cursor = close + 2;
            textStart = cursor;
            continue;
          }
        }
      } else if (next === "[") {
        const close = markdown.indexOf("\\]", cursor + 2);
        if (close !== -1) {
          const latex = markdown.slice(cursor + 2, close);
          if (latex.trim()) {
            flushText(cursor);
            pushMath("math-block", latex);
            cursor = close + 2;
            textStart = cursor;
            continue;
          }
        }
      } else if (next === "$" || next === "\\") {
        cursor += 2;
        continue;
      }
      cursor += Math.min(2, markdown.length - cursor);
      continue;
    }

    if (character === "$") {
      if (markdown.startsWith("$$", cursor)) {
        const close = markdown.indexOf("$$", cursor + 2);
        if (close !== -1) {
          const latex = markdown.slice(cursor + 2, close);
          if (latex.trim()) {
            flushText(cursor);
            pushMath("math-block", latex);
            cursor = close + 2;
            textStart = cursor;
            continue;
          }
          cursor += 2;
          continue;
        }
        cursor += 1;
        continue;
      }

      // Inline math must close on the same line.
      let scan = cursor + 1;
      let close = -1;
      while (scan < markdown.length && markdown[scan] !== "\n") {
        if (markdown[scan] === "\\") {
          scan += 2;
          continue;
        }
        if (markdown[scan] === "$") {
          close = scan;
          break;
        }
        scan += 1;
      }
      if (close !== -1) {
        const latex = markdown.slice(cursor + 1, close);
        if (latex.trim() && !/^\s/.test(latex) && !/\s$/.test(latex)) {
          flushText(cursor);
          pushMath("math-inline", latex);
          cursor = close + 1;
          textStart = cursor;
          continue;
        }
      }
      cursor += 1;
      continue;
    }

    cursor += 1;
  }

  flushText(markdown.length);
  if (segments.length === 0) segments.push({ type: "text", value: markdown });
  return { segments, formulas };
}

export function extractFormulas(markdown: string): MathFormula[] {
  return extractMath(markdown).formulas;
}

function createSentinelPrefix(source: string): string {
  let nonce = "";
  do {
    nonce = Math.random().toString(36).slice(2, 10);
  } while (!nonce || source.includes(`DOGFORGEMATH${nonce}`));
  return `DOGFORGEMATH${nonce}`;
}

function renderMathError(
  latex: string,
  displayMode: boolean,
  error: string
): string {
  const tag = displayMode ? "div" : "span";
  const kind = displayMode ? "math-block" : "math-inline";
  return `<${tag} class="${kind} math-error" role="img" aria-label="Invalid math expression"${displayMode ? ' tabindex="0"' : ""} data-latex="${escapeHtml(latex)}" data-math-error="true"><span class="math-error-badge">Invalid math</span><code class="math-error-source">${escapeHtml(latex)}</code><span class="math-error-detail">${escapeHtml(error)}</span></${tag}>`;
}

/**
 * Renders Markdown to sanitized preview HTML.
 * KaTeX is dynamically imported only when math formulas are present.
 * Malformed formulas render as explicit inline error blocks.
 */
export async function renderMarkdownPreview(
  markdown: string,
  codeTheme: CodeTheme
): Promise<string> {
  const { segments, formulas } = extractMath(markdown);
  let renderedProtected = "";
  const blockSentinels: string[] = [];
  const inlineSentinels: string[] = [];
  const formulaHtml: string[] = [];

  if (formulas.length > 0) {
    const prefix = createSentinelPrefix(markdown);
    let formulaIndex = 0;
    const protectedParts: string[] = [];
    for (const segment of segments) {
      if (segment.type === "text") {
        protectedParts.push(segment.value);
        continue;
      }
      const index = formulaIndex;
      formulaIndex += 1;
      if (segment.type === "math-block") {
        const sentinel = `${prefix}B${index}END`;
        blockSentinels[index] = sentinel;
        protectedParts.push(`\n\n${sentinel}\n\n`);
      } else {
        const sentinel = `${prefix}I${index}END`;
        inlineSentinels[index] = sentinel;
        protectedParts.push(sentinel);
      }
    }
    renderedProtected = protectedParts.join("");

    const mathRenderer = await import("./mathRenderer");
    for (const formula of formulas) {
      const result = mathRenderer.renderMathToHtml(
        formula.latex,
        formula.displayMode
      );
      if (result.html === null) {
        formulaHtml.push(
          renderMathError(
            formula.latex,
            formula.displayMode,
            result.error ?? "Invalid LaTeX expression"
          )
        );
      } else if (formula.displayMode) {
        formulaHtml.push(
          `<div class="math-block" tabindex="0" data-latex="${escapeHtml(formula.latex)}">${result.html}</div>`
        );
      } else {
        formulaHtml.push(
          `<span class="math-inline" data-latex="${escapeHtml(formula.latex)}">${result.html}</span>`
        );
      }
    }
  } else {
    renderedProtected = markdown;
  }

  let html = marked.parse(renderedProtected, {
    async: false,
    gfm: true,
    breaks: true,
    renderer: new SafeMarkdownRenderer(),
  }) as string;

  if (formulas.length > 0) {
    blockSentinels.forEach((sentinel, index) => {
      if (!sentinel) return;
      const replacement = formulaHtml[index];
      const pattern = new RegExp(`<p>\\s*${sentinel}\\s*</p>`, "g");
      html = html.replace(pattern, () => replacement);
      html = html.split(sentinel).join(replacement);
    });
    inlineSentinels.forEach((sentinel, index) => {
      if (!sentinel) return;
      html = html.split(sentinel).join(formulaHtml[index]);
    });
  }

  html = html.replace(
    /<pre>/g,
    `<pre class="${CODE_THEMES[codeTheme].className}">`
  );
  // Wide code blocks scroll inside their own focusable region so the page
  // never overflows horizontally. `htmlToMarkdown` walks the wrapper
  // transparently and the `<pre>` element keeps its themed class string.
  html = html.replace(
    /<pre\b[^>]*>[\s\S]*?<\/pre>/g,
    match =>
      `<div class="code-scroll" role="region" aria-label="Code block" tabindex="0">${match}</div>`
  );
  // Wide tables scroll inside their own focusable region so the page never
  // overflows horizontally. `htmlToMarkdown` walks the wrapper transparently.
  html = html.replace(
    /<table>([\s\S]*?)<\/table>/g,
    (_match, inner: string) =>
      `<div class="table-scroll" role="region" aria-label="Table" tabindex="0"><table>${inner}</table></div>`
  );
  return html;
}

function wrapInlineCode(content: string): string {
  let longestRun = 0;
  let currentRun = 0;
  for (const character of content) {
    if (character === "`") {
      currentRun += 1;
      longestRun = Math.max(longestRun, currentRun);
    } else {
      currentRun = 0;
    }
  }
  const fence = "`".repeat(longestRun + 1);
  const needsPadding =
    content.startsWith("`") ||
    content.endsWith("`") ||
    (content.startsWith(" ") && content.endsWith(" ") && content.trim());
  return needsPadding ? `${fence} ${content} ${fence}` : `${fence}${content}${fence}`;
}

function fenceForContent(content: string): string {
  let length = 3;
  let found: RegExpExecArray | null;
  const pattern = /`{3,}/g;
  while ((found = pattern.exec(content))) {
    length = Math.max(length, found[0].length + 1);
  }
  return "`".repeat(length);
}

function tableAlignment(cell: Element): string {
  const inlineAlign =
    cell instanceof HTMLElement ? cell.style.textAlign : "";
  const align = (
    inlineAlign ||
    cell.getAttribute("align") ||
    ""
  ).toLowerCase();
  if (align === "center") return ":---:";
  if (align === "right") return "---:";
  if (align === "left") return ":---";
  return "---";
}

function escapeTableCell(value: string): string {
  return value.trim().replace(/\|/g, "\\|").replace(/\n+/g, " ");
}

/**
 * Converts the edited preview HTML back into Markdown.
 * Covers headings h1-h6, paragraphs, emphasis, inline/block code, nested
 * lists, task lists, blockquotes, tables, links, images, and math.
 */
export function htmlToMarkdown(html: string): string {
  const root = document.createElement("div");
  root.innerHTML = html;

  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent || "";
    if (!(node instanceof HTMLElement)) {
      return Array.from(node.childNodes).map(walk).join("");
    }

    const tag = node.tagName;
    if (tag === "SCRIPT" || tag === "STYLE") return "";

    if (node.classList.contains("math-inline")) {
      const latex = node.getAttribute("data-latex") ?? node.textContent ?? "";
      return `$${latex}$`;
    }
    if (node.classList.contains("math-block")) {
      const latex = node.getAttribute("data-latex") ?? node.textContent ?? "";
      return `$$${latex}$$\n\n`;
    }

    const inner = () => Array.from(node.childNodes).map(walk).join("");

    if (/^H[1-6]$/.test(tag)) {
      return `${"#".repeat(Number(tag[1]))} ${inner().trim()}\n\n`;
    }
    if (tag === "P") return `${inner().trim()}\n\n`;
    if (tag === "BR") return "\n";
    if (tag === "STRONG" || tag === "B") return `**${inner()}**`;
    if (tag === "EM" || tag === "I") return `*${inner()}*`;
    if (tag === "DEL" || tag === "S" || tag === "STRIKE") {
      return `~~${inner()}~~`;
    }
    if (tag === "CODE") {
      return wrapInlineCode(node.textContent || "");
    }
    if (tag === "PRE") {
      const codeElement = node.querySelector("code");
      const languageMatch = /(?:^|\s)language-([\w-]+)/.exec(
        codeElement?.className || node.className || ""
      );
      const language = languageMatch ? languageMatch[1] : "";
      const content = (node.textContent || "").replace(/\n$/, "");
      const fence = fenceForContent(content);
      return `\n${fence}${language}\n${content}\n${fence}\n\n`;
    }
    if (tag === "BLOCKQUOTE") {
      const body = inner()
        .split("\n")
        .map(line => (line.trim() ? `> ${line}` : ">"))
        .join("\n");
      return `${body}\n\n`;
    }
    if (tag === "UL" || tag === "OL") {
      const ordered = tag === "OL";
      const start = Number(node.getAttribute("start")) || 1;
      return (
        Array.from(node.children)
          .filter(child => child.tagName === "LI")
          .map((child, itemIndex) => {
            const item = child as HTMLElement;
            const marker = ordered ? `${start + itemIndex}.` : "-";
            let taskPrefix = "";
            const checkbox = item.querySelector(
              ':scope > input[type="checkbox"]'
            ) as HTMLInputElement | null;
            if (checkbox) {
              const checked =
                checkbox.hasAttribute("checked") || checkbox.checked;
              taskPrefix = checked ? "[x] " : "[ ] ";
            }
            const body = Array.from(item.childNodes)
              .filter(
                childNode =>
                  !(
                    childNode instanceof HTMLElement &&
                    ["UL", "OL", "INPUT"].includes(childNode.tagName)
                  )
              )
              .map(walk)
              .join("")
              .trim();
            const nested = Array.from(item.children)
              .filter(childNode => ["UL", "OL"].includes(childNode.tagName))
              .map(childNode => walk(childNode))
              .join("")
              .split("\n")
              .filter(line => line.trim().length > 0)
              .map(line => `  ${line}`)
              .join("\n");
            return `${marker} ${taskPrefix}${body}${nested ? `\n${nested}` : ""}`;
          })
          .join("\n") + "\n\n"
      );
    }
    if (tag === "LI") {
      return `${inner().trim()}\n`;
    }
    if (tag === "HR") return "\n---\n\n";
    if (tag === "TABLE") {
      const rows = Array.from(node.querySelectorAll("tr")).filter(
        row => row.closest("table") === node
      );
      const lines = rows.map(row => {
        const cells = Array.from(row.children).filter(cell =>
          ["TH", "TD"].includes(cell.tagName)
        );
        return { cells, line: `| ${cells.map(cell => escapeTableCell(Array.from(cell.childNodes).map(walk).join(""))).join(" | ")} |` };
      });
      if (lines.length === 0) return "";
      const separator = `| ${lines[0].cells.map(cell => tableAlignment(cell)).join(" | ")} |`;
      const output = [lines[0].line, separator, ...lines.slice(1).map(row => row.line)];
      return `${output.join("\n")}\n\n`;
    }
    if (tag === "IMG") {
      const image = node as HTMLImageElement;
      const src = sanitizeUrl(
        image.getAttribute("src") || "",
        ALLOWED_IMAGE_PROTOCOLS
      );
      if (!src) return image.getAttribute("alt") || "";
      const alt = (image.getAttribute("alt") || "").replace(/\]/g, "\\]");
      const title = image.getAttribute("title");
      return `![${alt}](${src}${title ? ` "${title.replace(/"/g, '\\"')}"` : ""})`;
    }
    if (tag === "A") {
      const anchor = node as HTMLAnchorElement;
      const href = sanitizeUrl(
        anchor.getAttribute("href") || "",
        ALLOWED_LINK_PROTOCOLS
      );
      const label = inner() || href || "";
      if (!href) return label;
      const title = anchor.getAttribute("title");
      return `[${label}](${href}${title ? ` "${title.replace(/"/g, '\\"')}"` : ""})`;
    }
    if (tag === "DIV" || tag === "SECTION" || tag === "ARTICLE") {
      const body = inner().trim();
      return body ? `${body}\n\n` : "";
    }
    return inner();
  };

  return Array.from(root.childNodes)
    .map(walk)
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
