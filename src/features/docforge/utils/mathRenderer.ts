import katex from "katex";
import "katex/dist/katex.min.css";

export interface MathRenderResult {
  html: string | null;
  error: string | null;
}

/**
 * Loaded on demand (dynamic import) only when a document actually contains
 * math, keeping KaTeX out of the initial page bundle.
 * Malformed LaTeX never throws to the caller; it returns an error message so
 * the preview can render an explicit, accessible error instead of crashing.
 */
export function renderMathToHtml(
  latex: string,
  displayMode: boolean
): MathRenderResult {
  try {
    const html = katex.renderToString(latex, {
      displayMode,
      throwOnError: true,
      strict: "ignore",
      trust: false,
      output: "html",
    });
    return { html, error: null };
  } catch (error) {
    return {
      html: null,
      error:
        error instanceof Error && error.message
          ? error.message
          : "Invalid LaTeX expression",
    };
  }
}
