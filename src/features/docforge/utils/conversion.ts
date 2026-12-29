import { marked, type Token, type Tokens } from "marked";
import {
  Document,
  HeadingLevel,
  Math as DocxMath,
  MathFraction,
  MathIntegral,
  MathRadical,
  MathRun,
  MathSubScript,
  MathSum,
  MathSuperScript,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  type IPropertiesOptions,
  type MathComponent,
  type ParagraphChild,
} from "docx";
import type { CodeTheme, DocxTemplateStyle } from "@/types/docforge";

const latexSymbols: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  theta: "θ",
  lambda: "λ",
  mu: "μ",
  pi: "π",
  psi: "ψ",
  sigma: "σ",
  phi: "φ",
  omega: "ω",
  times: "×",
  cdot: "·",
  leq: "≤",
  geq: "≥",
  neq: "≠",
  infty: "∞",
  pm: "±",
  partial: "∂",
  nabla: "∇",
  hbar: "ℏ",
  to: "→",
  rightarrow: "→",
  leftarrow: "←",
  rightleftharpoons: "⇌",
  ell: "ℓ",
  Re: "ℜ",
  Im: "ℑ",
};
/** Guards against pathological or malicious nested LaTeX. */
const MAX_MATH_RECURSION_DEPTH = 32;
const MAX_MATH_SOURCE_LENGTH = 20_000;

function startsCommand(source: string, index: number, command: string): boolean {
  if (!source.startsWith(`\\${command}`, index)) return false;
  const next = source[index + command.length + 1];
  return next === undefined || !/[A-Za-z]/.test(next);
}

function skipSpaces(source: string, index: number): number {
  let cursor = index;
  while (cursor < source.length && /\s/.test(source[cursor])) cursor += 1;
  return cursor;
}

function readGroup(source: string, start: number): [string, number] {
  if (source[start] !== "{") return [source[start] || "", Math.min(start + 1, source.length)];
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return [source.slice(start + 1, i), i + 1];
    }
  }
  return [source.slice(start + 1), source.length];
}

const STYLE_COMMANDS = [
  "boxed",
  "text",
  "mathrm",
  "mathbf",
  "mathit",
  "hat",
  "bar",
  "vec",
] as const;

function latexComponents(source: string, depth = 0): MathComponent[] {
  if (depth > MAX_MATH_RECURSION_DEPTH) {
    return [new MathRun(source.slice(0, 200))];
  }
  const safeSource =
    source.length > MAX_MATH_SOURCE_LENGTH
      ? source.slice(0, MAX_MATH_SOURCE_LENGTH)
      : source;
  const components: MathComponent[] = [];
  let i = 0;

  while (i < safeSource.length) {
    if (/\s/.test(safeSource[i])) {
      i += 1;
      continue;
    }

    if (startsCommand(safeSource, i, "frac")) {
      i = skipSpaces(safeSource, i + 5);
      const [numerator, afterNumerator] = readGroup(safeSource, i);
      i = skipSpaces(safeSource, afterNumerator);
      const [denominator, afterDenominator] = readGroup(safeSource, i);
      i = afterDenominator;
      components.push(
        new MathFraction({
          numerator: latexComponents(numerator, depth + 1),
          denominator: latexComponents(denominator, depth + 1),
        })
      );
      continue;
    }

    if (startsCommand(safeSource, i, "sqrt")) {
      i = skipSpaces(safeSource, i + 5);
      const [radicand, next] = readGroup(safeSource, i);
      i = next;
      components.push(
        new MathRadical({ children: latexComponents(radicand, depth + 1) })
      );
      continue;
    }

    const styleCommand = STYLE_COMMANDS.find(command =>
      startsCommand(safeSource, i, command)
    );
    if (styleCommand) {
      i = skipSpaces(safeSource, i + styleCommand.length + 1);
      const [value, next] = readGroup(safeSource, i);
      i = next;
      if (styleCommand === "text") {
        // Keep prose spacing intact: \text{unit circle} -> "unit circle".
        components.push(new MathRun(value));
        continue;
      }
      const inner = latexComponents(value, depth + 1);
      if (styleCommand === "boxed") {
        components.push(new MathRun("▣"), ...inner, new MathRun("▣"));
      } else if (styleCommand === "hat") {
        components.push(new MathRun("ˆ"), ...inner);
      } else if (styleCommand === "bar") {
        components.push(new MathRun("¯"), ...inner);
      } else if (styleCommand === "vec") {
        components.push(new MathRun("⃗"), ...inner);
      } else {
        components.push(...inner);
      }
      continue;
    }

    if (
      startsCommand(safeSource, i, "underbrace") ||
      startsCommand(safeSource, i, "overbrace")
    ) {
      const isUnderbrace = startsCommand(safeSource, i, "underbrace");
      i += isUnderbrace ? "\\underbrace".length : "\\overbrace".length;
      const [value, afterValue] = readGroup(safeSource, i);
      i = afterValue;
      if (safeSource[i] === "_") {
        i += 1;
        const [label, next] = readGroup(safeSource, i);
        i = next;
        components.push(
          ...latexComponents(value, depth + 1),
          new MathRun(isUnderbrace ? "⏟" : "⏞"),
          ...latexComponents(label, depth + 1)
        );
      } else {
        components.push(...latexComponents(value, depth + 1));
      }
      continue;
    }

    if (
      startsCommand(safeSource, i, "sum") ||
      startsCommand(safeSource, i, "prod")
    ) {
      const isSum = startsCommand(safeSource, i, "sum");
      i += isSum ? "\\sum".length : "\\prod".length;
      let sub: MathComponent[] | undefined;
      let sup: MathComponent[] | undefined;
      while (safeSource[i] === "_" || safeSource[i] === "^") {
        const kind = safeSource[i];
        i += 1;
        const [value, next] = readGroup(safeSource, i);
        i = next;
        if (kind === "_") sub = latexComponents(value, depth + 1);
        else sup = latexComponents(value, depth + 1);
      }
      components.push(
        new MathSum({
          children: [new MathRun(isSum ? "∑" : "∏")],
          subScript: sub,
          superScript: sup,
        })
      );
      continue;
    }

    if (startsCommand(safeSource, i, "int")) {
      i += 4;
      let sub: MathComponent[] | undefined;
      let sup: MathComponent[] | undefined;
      while (safeSource[i] === "_" || safeSource[i] === "^") {
        const kind = safeSource[i];
        i += 1;
        const [value, next] = readGroup(safeSource, i);
        i = next;
        if (kind === "_") sub = latexComponents(value, depth + 1);
        else sup = latexComponents(value, depth + 1);
      }
      components.push(
        new MathIntegral({
          children: [new MathRun("∫")],
          subScript: sub,
          superScript: sup,
        })
      );
      continue;
    }

    if (startsCommand(safeSource, i, "lim")) {
      i += 4;
      let sub: MathComponent[] | undefined;
      if (safeSource[i] === "_") {
        i += 1;
        const [value, next] = readGroup(safeSource, i);
        i = next;
        sub = latexComponents(value, depth + 1);
      }
      if (sub) {
        components.push(
          new MathSubScript({ children: [new MathRun("lim")], subScript: sub })
        );
      } else {
        components.push(new MathRun("lim"));
      }
      continue;
    }

    if (startsCommand(safeSource, i, "begin") ) {
      const beginMatch = /^\\begin\{matrix\}/.exec(safeSource.slice(i));
      if (beginMatch) {
        i += beginMatch[0].length;
        const end = safeSource.indexOf("\\end{matrix}", i);
        const body = end >= 0 ? safeSource.slice(i, end) : safeSource.slice(i);
        i = end >= 0 ? end + "\\end{matrix}".length : safeSource.length;
        const rows = body
          .split(/\\\\/)
          .map(row => row.trim())
          .filter(Boolean);
        const matrixRuns: MathComponent[] = [new MathRun("⎡")];
        rows.forEach((row, rowIndex) => {
          matrixRuns.push(...latexComponents(row.replace(/&/g, "   "), depth + 1));
          if (rowIndex < rows.length - 1) matrixRuns.push(new MathRun("  ⎤\n⎢"));
        });
        matrixRuns.push(new MathRun("⎤"));
        components.push(...matrixRuns);
        continue;
      }
    }

    if (safeSource[i] === "^") {
      i += 1;
      const [value, next] = readGroup(safeSource, i);
      i = next;
      const base = components.pop() || new MathRun("");
      components.push(
        new MathSuperScript({
          children: [base],
          superScript: latexComponents(value, depth + 1),
        })
      );
      continue;
    }

    if (safeSource[i] === "_") {
      i += 1;
      const [value, next] = readGroup(safeSource, i);
      i = next;
      const base = components.pop() || new MathRun("");
      components.push(
        new MathSubScript({
          children: [base],
          subScript: latexComponents(value, depth + 1),
        })
      );
      continue;
    }

    if (startsCommand(safeSource, i, "left") || startsCommand(safeSource, i, "right")) {
      i += startsCommand(safeSource, i, "left") ? 5 : 6;
      continue;
    }

    if (safeSource[i] === "\\") {
      const next = safeSource[i + 1];
      if (next === undefined) {
        i += 1;
        continue;
      }
      if (/[,;!: ]/.test(next)) {
        i += 2;
        continue;
      }
      const match = /^\\([A-Za-z]+)/.exec(safeSource.slice(i));
      if (match) {
        i += match[0].length;
        const command = match[1];
        const symbol = latexSymbols[command];
        if (symbol) components.push(new MathRun(symbol));
        else components.push(new MathRun(command));
        continue;
      }
      // Escaped literal such as \{, \}, \%, \$, \&, \_, \#.
      components.push(new MathRun(next));
      i += 2;
      continue;
    }

    if (safeSource[i] === "{") {
      const [group, next] = readGroup(safeSource, i);
      i = next;
      components.push(...latexComponents(group, depth + 1));
      continue;
    }

    components.push(new MathRun(safeSource[i]));
    i += 1;
  }

  return components.length ? components : [new MathRun("")];
}

function inlineDocxRuns(text: string): ParagraphChild[] {
  const runs: ParagraphChild[] = [];
  const pattern =
    /(\$\$[^$\n]+\$\$|\\\[[^\n]+\\\]|\$[^$\n]+\$|\\\([^\n]+\\\)|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > cursor) {
      runs.push(new TextRun(text.slice(cursor, match.index)));
    }
    const value = match[0];
    if (
      value.startsWith("$") ||
      value.startsWith("\\(") ||
      value.startsWith("\\[")
    ) {
      runs.push(
        new DocxMath({
          children: latexComponents(
            value.replace(/^\$\$?|\$\$?$|^\\\[|\\\]$|^\\\(|\\\)$/g, "")
          ),
        })
      );
    } else if (value.startsWith("**")) {
      runs.push(new TextRun({ text: value.slice(2, -2), bold: true }));
    } else if (value.startsWith("*")) {
      runs.push(new TextRun({ text: value.slice(1, -1), italics: true }));
    } else if (value.startsWith("`")) {
      runs.push(
        new TextRun({
          text: value.slice(1, -1),
          font: "Courier New",
          shading: { type: ShadingType.CLEAR, fill: "F0F0EE" },
        })
      );
    }
    cursor = match.index + value.length;
  }
  if (cursor < text.length) runs.push(new TextRun(text.slice(cursor)));
  return runs.length ? runs : [new TextRun("")];
}

function nestedListItemTokens(item: Tokens.ListItem): Token[] {
  return Array.isArray(item.tokens) ? item.tokens : [];
}

function listToDocx(
  items: readonly Tokens.ListItem[],
  ordered: boolean,
  level = 0
): Paragraph[] {
  const blocks: Paragraph[] = [];
  items.forEach(item => {
    const taskPrefix = item.task ? (item.checked ? "☒ " : "☐ ") : "";
    blocks.push(
      new Paragraph({
        children: inlineDocxRuns(`${taskPrefix}${item.text || ""}`),
        bullet: ordered ? undefined : { level },
        numbering: ordered
          ? { reference: "docforge-numbered", level }
          : undefined,
      })
    );
    const nested = nestedListItemTokens(item).find(
      (child): child is Tokens.List => child.type === "list"
    );
    if (nested && Array.isArray(nested.items)) {
      blocks.push(
        ...listToDocx(
          nested.items,
          Boolean(nested.ordered),
          Math.min(level + 1, 4)
        )
      );
    }
  });
  return blocks;
}

interface TableRowCellGroup {
  cell: Tokens.TableCell;
  span: number;
}

function groupTableCells(cells: readonly Tokens.TableCell[]): TableRowCellGroup[] {
  const groups: TableRowCellGroup[] = [];
  cells.forEach(cell => {
    if (!cell.text && groups.length) {
      groups[groups.length - 1].span += 1;
    } else {
      groups.push({ cell, span: 1 });
    }
  });
  return groups;
}

function tableRowToDocx(row: readonly Tokens.TableCell[], rowIndex: number): TableRow {
  const groups = groupTableCells(row);
  const cells = groups.map(
    group =>
      new TableCell({
        columnSpan: group.span,
        shading:
          rowIndex === 0
            ? { type: ShadingType.CLEAR, fill: "EDEDEB" }
            : undefined,
        children: [
          new Paragraph({
            children: inlineDocxRuns(group.cell.text || ""),
          }),
        ],
      })
  );
  return new TableRow({ children: cells });
}

const HEADING_LEVELS = [
  HeadingLevel.TITLE,
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
] as const;

function codeBlockFill(codeTheme: CodeTheme): { fill: string; color: string } {
  if (codeTheme === "paper") return { fill: "F0F0EE", color: "171717" };
  if (codeTheme === "dusk") return { fill: "283244", color: "F4F4F5" };
  return { fill: "151515", color: "F4F4F5" };
}

function tokensToDocx(
  tokens: readonly Token[],
  codeTheme: CodeTheme
): (Paragraph | Table)[] {
  const blocks: (Paragraph | Table)[] = [];
  for (const token of tokens) {
    switch (token.type) {
      case "heading": {
        const heading = token as Tokens.Heading;
        blocks.push(
          new Paragraph({
            heading:
              HEADING_LEVELS[Math.min(heading.depth, HEADING_LEVELS.length - 1)] ??
              HeadingLevel.HEADING_1,
            children: inlineDocxRuns(heading.text),
          })
        );
        break;
      }
      case "paragraph": {
        const paragraph = token as Tokens.Paragraph;
        blocks.push(new Paragraph({ children: inlineDocxRuns(paragraph.text) }));
        break;
      }
      case "blockquote": {
        const quote = token as Tokens.Blockquote;
        blocks.push(
          new Paragraph({
            children: inlineDocxRuns(quote.text.replace(/^>\s?/gm, "")),
            indent: { left: 420 },
          })
        );
        break;
      }
      case "hr":
        blocks.push(
          new Paragraph({
            border: {
              bottom: { color: "BDBDBD", space: 1, style: "single", size: 6 },
            },
          })
        );
        break;
      case "code": {
        const code = token as Tokens.Code;
        const { fill, color } = codeBlockFill(codeTheme);
        blocks.push(
          new Paragraph({
            shading: { type: ShadingType.CLEAR, fill },
            children: [
              new TextRun({
                text: code.text,
                font: "Courier New",
                color,
                size: 18,
              }),
            ],
          })
        );
        break;
      }
      case "list": {
        const list = token as Tokens.List;
        blocks.push(
          ...listToDocx(Array.isArray(list.items) ? list.items : [], Boolean(list.ordered))
        );
        break;
      }
      case "table": {
        const table = token as Tokens.Table;
        const header = Array.isArray(table.header) ? table.header : [];
        const rows = Array.isArray(table.rows) ? table.rows : [];
        blocks.push(
          new Table({
            rows: [header, ...rows].map((row, rowIndex) =>
              tableRowToDocx(Array.isArray(row) ? row : [], rowIndex)
            ),
          })
        );
        break;
      }
      default:
        break;
    }
  }
  return blocks;
}

function buildDocxDocument(
  markdown: string,
  codeTheme: CodeTheme,
  templateStyle?: DocxTemplateStyle
): Document {
  const levels = Array.from({ length: 5 }, (_, level) => ({
    level,
    format: "decimal" as const,
    text: `${"%" + (level + 1)}.`,
    alignment: "left" as const,
  }));
  const fontFamily = templateStyle?.fontFamily?.trim();
  const options: IPropertiesOptions = {
    ...(fontFamily
      ? {
          styles: {
            default: {
              document: { run: { font: fontFamily } },
            },
          },
        }
      : {}),
    numbering: { config: [{ reference: "docforge-numbered", levels }] },
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
          },
        },
        children: tokensToDocx(marked.lexer(markdown), codeTheme),
      },
    ],
  };
  return new Document(options);
}

export async function markdownToDocxBuffer(
  markdown: string,
  codeTheme: CodeTheme = "dusk",
  templateStyle?: DocxTemplateStyle
): Promise<Buffer> {
  return Packer.toBuffer(buildDocxDocument(markdown, codeTheme, templateStyle));
}

export async function markdownToDocxBlob(
  markdown: string,
  codeTheme: CodeTheme = "dusk",
  templateStyle?: DocxTemplateStyle
): Promise<Blob> {
  return Packer.toBlob(buildDocxDocument(markdown, codeTheme, templateStyle));
}
