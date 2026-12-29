import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { markdownToDocxBuffer } from "./conversion";

async function documentXml(markdown: string) {
  const buffer = await markdownToDocxBuffer(markdown, "dusk");
  const zip = await JSZip.loadAsync(buffer);
  return zip.file("word/document.xml")?.async("string") || "";
}

describe("Markdown to DOCX conversion", () => {
  it("creates native table XML with populated header and body cells", async () => {
    const xml = await documentXml(
      "| Name | Status | Notes |\n| --- | --- | --- |\n| Alpha | Ready | Uses \\| safely |\n| Beta | Blocked | Needs review |"
    );
    expect((xml.match(/<w:tbl\b/g) || []).length).toBe(1);
    expect((xml.match(/<w:tr\b/g) || []).length).toBe(3);
    expect((xml.match(/<w:tc\b/g) || []).length).toBe(9);
    expect(xml).toContain("Name");
    expect(xml).toContain("Uses | safely");
    expect(xml).toContain("Needs review");
    expect(xml).toContain('w:fill="EDEDEB"');
  });

  it("merges an empty table cell into the preceding cell with a grid span", async () => {
    const xml = await documentXml(
      "| Group |  | Total |\n| --- | --- | --- |\n| A | B | C |"
    );
    expect(xml).toMatch(/<w:gridSpan\b[^>]*w:val="2"/);
    // Header row: merged cell + Total = 2 cells; body row: 3 cells.
    expect((xml.match(/<w:tc\b/g) || []).length).toBe(5);
    expect(xml).toContain("Group");
    expect(xml).toContain("Total");
    expect(xml).toContain("C");
  });

  it("preserves nested unordered and ordered list levels", async () => {
    const xml = await documentXml(
      "- Parent\n  - Child\n    1. Grandchild\n    2. Second grandchild"
    );
    expect((xml.match(/<w:numPr>/g) || []).length).toBe(4);
    expect(xml).toContain('w:ilvl w:val="0"');
    expect(xml).toContain('w:ilvl w:val="1"');
    expect(xml).toContain('w:ilvl w:val="2"');
    expect(xml).toContain("Parent");
    expect(xml).toContain("Grandchild");
  });

  it("emits OMML math nodes and keeps surrounding prose", async () => {
    const xml = await documentXml(
      "The result is $x^2$ and the block is $$E = mc^2$$."
    );
    expect((xml.match(/<m:oMath>/g) || []).length).toBe(2);
    expect(xml).toContain("<m:t>x</m:t>");
    expect(xml).toContain("<m:t>2</m:t>");
    expect(xml).toContain("<m:t>E</m:t>");
    expect(xml).toContain("<m:t>c</m:t>");
    expect(xml).toContain("The result is");
    expect(xml).toContain("and the block is");
  });

  it("emits structured OMML for fractions and superscripts instead of raw LaTeX", async () => {
    const xml = await documentXml(
      "The wave function is $\\psi(r) = \\frac{1}{\\sqrt{2}} e^{-r^2}$."
    );
    expect(xml).toContain("<m:f>");
    expect(xml).toContain("<m:num>");
    expect(xml).toContain("<m:den>");
    expect(xml).toContain("<m:sSup>");
    expect(xml).toContain("<m:rad");
    expect(xml).not.toContain("\\frac");
    expect(xml).not.toContain("\\sqrt");
  });

  it("preserves shaded code blocks for the selected theme", async () => {
    const xml = await documentXml("```js\nconst answer = 42;\n```");
    expect(xml).toContain('w:fill="283244"');
    expect(xml).toContain("Courier New");
    expect(xml).toContain("const answer = 42;");
  });

  it("emits structured OMML for matrices, sums, integrals, and limits", async () => {
    const xml = await documentXml(
      "$$\\begin{matrix} a & b \\\\ c & d \\end{matrix} + \\sum_{n=0}^{\\infty} \\int_0^1 f(x)dx + \\lim_{x\\to0} f(x)$$"
    );
    expect(xml).toContain("⎡");
    expect(xml).toContain("∑");
    expect(xml).toContain("∫");
    expect(xml).toContain("<m:sSub");
    expect(xml).toContain("<m:nary");
    expect(xml).not.toContain("\\begin");
  });

  it("applies a DOCX template default font to the exported document", async () => {
    const buffer = await markdownToDocxBuffer("# Styled", "dusk", {
      fontFamily: "Georgia",
    });
    const zip = await JSZip.loadAsync(buffer);
    const styles = await zip.file("word/styles.xml")?.async("string");
    expect(styles).toContain("Georgia");
  });

  it("keeps spaces inside \\text prose and never duplicates \\lim", async () => {
    const xml = await documentXml(
      "$\\text{unit circle} + \\lim_{x\\to0} f(x)$"
    );
    expect(xml).toContain("<m:t>unit circle</m:t>");
    expect((xml.match(/<m:t>lim<\/m:t>/g) || []).length).toBe(1);
    expect(xml).not.toContain("\\text");
    expect(xml).not.toContain("\\lim");
  });

  it("does not leak common LaTeX command names into Euler identity DOCX math", async () => {
    const xml = await documentXml(
      "Euler's identity: $$\\boxed{e^{i\\pi} = \\cos \\pi + i\\sin \\pi} + \\underbrace{\\cos \\theta + i\\sin \\theta}_{\\text{unit circle}}$$."
    );
    expect(xml).toContain("π");
    expect(xml).toContain("θ");
    expect(xml).toContain("cos");
    expect(xml).toContain("sin");
    expect(xml).not.toContain("\\boxed");
    expect(xml).not.toContain("\\cos");
    expect(xml).not.toContain("\\sin");
    expect(xml).not.toContain("\\text");
    expect(xml).not.toContain("\\underbrace");
  });
});
