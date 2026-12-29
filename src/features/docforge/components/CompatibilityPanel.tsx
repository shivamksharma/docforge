import { FlaskConical } from "lucide-react";
import { extractFormulas } from "../utils/markdown";

interface CompatibilityPanelProps {
  content: string;
}

/**
 * Shows the LaTeX formulas detected in the document (using the same
 * code-aware extractor as the preview) and how they map to Word equations.
 */
export function CompatibilityPanel({ content }: CompatibilityPanelProps) {
  const formulas = extractFormulas(content);

  return (
    <div className="compatibility-panel">
      <div className="compatibility-intro">
        <FlaskConical size={18} />
        <div>
          <h2>Formula compatibility preview</h2>
          <p>
            Both editors consume the same OMML structure in the exported DOCX.
            Word and LibreOffice may differ slightly in spacing and fonts.
          </p>
        </div>
      </div>
      <div className="compatibility-grid">
        <div>
          <strong>Microsoft Word</strong>
          <span className="compatibility-ok">OMML native</span>
          <p>
            Editable fractions, roots, matrices, sums, integrals, limits, and
            scripts.
          </p>
        </div>
        <div>
          <strong>LibreOffice Writer</strong>
          <span className="compatibility-ok">OMML supported</span>
          <p>
            Reads the same OMML nodes with possible font-metric differences.
          </p>
        </div>
      </div>
      <div className="formula-source">
        <span>
          {formulas.length === 0
            ? "Source formulas"
            : `Source formulas (${formulas.length})`}
        </span>
        <pre>
          {formulas.length > 0
            ? formulas
                .map(formula =>
                  formula.displayMode
                    ? `$$${formula.latex}$$`
                    : `$${formula.latex}$`
                )
                .join("\n\n")
            : "No formulas detected yet."}
        </pre>
      </div>
    </div>
  );
}
