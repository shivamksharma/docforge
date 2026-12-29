// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import {
  extractFormulas,
  htmlToMarkdown,
  renderMarkdownPreview,
} from "./markdown";

describe("extractMath", () => {
  it("extracts inline, block, and bracket-delimited formulas", () => {
    const content = "A $x^2$ B\n\n$$\\frac{1}{2}$$\n\n\\(a+b\\) and \\[c+d\\]";
    const formulas = extractFormulas(content);
    expect(formulas).toEqual([
      { latex: "x^2", displayMode: false },
      { latex: "\\frac{1}{2}", displayMode: true },
      { latex: "a+b", displayMode: false },
      { latex: "c+d", displayMode: true },
    ]);
  });

  it("ignores dollar signs inside fenced code and inline code", () => {
    const content = [
      "```js",
      "const price = $5 + $10;",
      "```",
      "",
      "Inline `$y$` stays code, but $z$ is math.",
    ].join("\n");
    expect(extractFormulas(content)).toEqual([
      { latex: "z", displayMode: false },
    ]);
  });

  it("does not treat currency like $5 and $10 as math", () => {
    expect(extractFormulas("It costs $5 and $10 today.")).toEqual([]);
  });

  it("supports escaped dollars and line breaks inside inline math rules", () => {
    expect(extractFormulas("Price \\$5 only")).toEqual([]);
    expect(extractFormulas("$x\ny$")).toEqual([]);
  });
});

describe("renderMarkdownPreview", () => {
  it("renders GFM markdown with the selected code theme", async () => {
    const html = await renderMarkdownPreview(
      "# Title\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```js\nconst x = 1;\n```",
      "ink"
    );
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<table>");
    expect(html).toContain('<pre class="code-theme-ink">');
    expect(html).toContain("language-js");
  });

  it("renders inline and block LaTeX formulas with KaTeX", async () => {
    const html = await renderMarkdownPreview(
      "Inline $x^2$ and block:\n\n$$\\frac{1}{2}$$",
      "dusk"
    );
    expect(html).toContain('class="math-inline"');
    expect(html).toContain('data-latex="x^2"');
    expect(html).toContain("katex");
    expect(html).toContain('class="math-block"');
    expect(html).toContain('data-latex="\\frac{1}{2}"');
    expect(html).not.toContain("math-error");
  });

  it("renders malformed LaTeX as an explicit error block instead of throwing", async () => {
    const html = await renderMarkdownPreview(
      "Bad inline $\\frac{1}{$ and block:\n\n$$\\begin{matrix}$$",
      "paper"
    );
    expect(html).toContain("math-error");
    expect(html).toContain('data-math-error="true"');
    expect(html).toContain("Invalid math");
    expect(html).toContain("role=\"img\"");
    expect(html).toContain('aria-label="Invalid math expression"');
  });

  it("escapes the source of invalid formulas", async () => {
    const html = await renderMarkdownPreview(
      "$\\frac{<img src=x onerror=1>$",
      "paper"
    );
    expect(html).toContain("math-error");
    expect(html).toContain('data-math-error="true"');
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("escapes raw HTML instead of injecting executable markup", async () => {
    const html = await renderMarkdownPreview(
      '<script>alert("xss")</script>\n\n<img src=x onerror="alert(1)">\n\nHello <b onclick="x()">world</b>',
      "paper"
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b onclick");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&lt;img");
    expect(html).toContain("&lt;b onclick=&quot;x()&quot;&gt;");
  });

  it("blocks unsafe link and image URLs while keeping safe ones", async () => {
    const html = await renderMarkdownPreview(
      [
        "[js](javascript:alert(1))",
        "[data](data:text/html;base64,PHNjcmlwdD4=)",
        "[vb](vbscript:msgbox(1))",
        "[obfuscated](java\nscript:alert(1))",
        "[mixed](JaVaScRiPt:alert(1))",
        "[file](file:///etc/passwd)",
        "[proto](//evil.example/path)",
        "[good](https://example.com/page)",
        "[mail](mailto:me@example.com)",
        "![bad](javascript:alert(1))",
        "![data](data:image/png;base64,AAAA)",
        "![good](https://example.com/a.png)",
      ].join(" "),
      "paper"
    );
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("vbscript:");
    expect(html).not.toContain("data:text/html");
    expect(html).not.toContain('src="data:');
    expect(html).not.toContain("file:///");
    expect(html).not.toContain('href="//evil.example');
    expect(html).toContain('href="https://example.com/page"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('href="mailto:me@example.com"');
    expect(html).toContain('src="https://example.com/a.png"');
  });

  it("strips dangerous attributes from safe links and keeps titles escaped", async () => {
    const html = await renderMarkdownPreview(
      '[x](https://example.com "a \\"quoted\\" title")',
      "paper"
    );
    expect(html).toContain('title="a &quot;quoted&quot; title"');
    expect(html).not.toContain("onclick");
  });
});

describe("htmlToMarkdown round-trip", () => {
  it("round-trips headings, emphasis, lists, code, and tables", async () => {
    const source = [
      "# Heading",
      "",
      "A paragraph with **bold**, *italic*, ~~strike~~, and `inline`.",
      "",
      "- Parent",
      "  - Child",
      "",
      "1. First",
      "2. Second",
      "",
      "> quoted line",
      "",
      "```js",
      "const answer = 42;",
      "```",
      "",
      "| Name | Score |",
      "| :--- | ---: |",
      "| Ada | 10 |",
    ].join("\n");

    const html = await renderMarkdownPreview(source, "paper");
    const markdown = htmlToMarkdown(html);

    expect(markdown).toContain("# Heading");
    expect(markdown).toContain("**bold**");
    expect(markdown).toContain("*italic*");
    expect(markdown).toContain("~~strike~~");
    expect(markdown).toContain("`inline`");
    expect(markdown).toContain("- Parent\n  - Child");
    expect(markdown).toContain("1. First");
    expect(markdown).toContain("2. Second");
    expect(markdown).toContain("> quoted line");
    expect(markdown).toContain("```js\nconst answer = 42;\n```");
    expect(markdown).toContain("| Name | Score |");
    expect(markdown).toContain("| :--- | ---: |");
    expect(markdown).toContain("| Ada | 10 |");

    // The Markdown produced from the preview renders back to equivalent HTML.
    const again = await renderMarkdownPreview(markdown, "paper");
    expect(again).toContain("<h1>Heading</h1>");
    expect(again).toContain("<table>");
  });

  it("preserves math formulas from the preview data attributes", async () => {
    const html = await renderMarkdownPreview(
      "Inline $x^2$ and\n\n$$\\frac{1}{2}$$",
      "paper"
    );
    const markdown = htmlToMarkdown(html);
    expect(markdown).toContain("$x^2$");
    expect(markdown).toContain("$$\\frac{1}{2}$$");
  });

  it("preserves task lists and links while dropping unsafe hrefs", async () => {
    const html =
      '<ul><li><input type="checkbox" checked> Done</li><li><input type="checkbox"> Todo</li></ul>' +
      '<p><a href="https://example.com">Site</a> <a href="javascript:alert(1)">Bad</a></p>';
    const markdown = htmlToMarkdown(html);
    expect(markdown).toContain("- [x] Done");
    expect(markdown).toContain("- [ ] Todo");
    expect(markdown).toContain("[Site](https://example.com)");
    expect(markdown).not.toContain("javascript:");
    expect(markdown).toContain("Bad");
  });

  it("uses longer fences when code contains triple backticks", () => {
    const html = "<pre><code>```nested```</code></pre>";
    const markdown = htmlToMarkdown(html);
    expect(markdown).toContain("````\n```nested```\n````");
  });

  it("ignores script elements when converting edited HTML", () => {
    const markdown = htmlToMarkdown(
      '<p>Safe</p><script>alert("xss")</script><style>p{}</style>'
    );
    expect(markdown).toBe("Safe");
  });
});
