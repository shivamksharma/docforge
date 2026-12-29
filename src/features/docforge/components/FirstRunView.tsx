import { FileText, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

interface FirstRunViewProps {
  creating: "blank" | "sample" | null;
  canOpenTemplates: boolean;
  onCreateBlank: () => void;
  onCreateSample: () => void;
  onOpenTemplates: () => void;
}

/**
 * First-run empty state shown when no documents exist yet. Every action here
 * creates or opens real IndexedDB-backed content.
 */
export function FirstRunView({
  creating,
  canOpenTemplates,
  onCreateBlank,
  onCreateSample,
  onOpenTemplates,
}: FirstRunViewProps) {
  return (
    <section className="first-run" aria-labelledby="first-run-heading">
      <div className="first-run-badge" aria-hidden="true">
        <Sparkles size={18} />
      </div>
      <p className="eyebrow">LOCAL-FIRST DOCUMENT WORKBENCH</p>
      <h1 id="first-run-heading">Turn Markdown into a finished document</h1>
      <p className="first-run-lede">
        Paste Markdown, formulas, code, and tables, polish them in a live
        preview, and export to DOCX or PDF. Everything is stored privately in
        this browser — no account needed.
      </p>
      <div className="first-run-actions">
        <Button
          type="button"
          size="lg"
          onClick={onCreateBlank}
          disabled={creating !== null}
          aria-busy={creating === "blank" || undefined}
        >
          <Plus size={16} />
          {creating === "blank" ? "Creating…" : "Create your first document"}
        </Button>
        <Button
          type="button"
          size="lg"
          variant="outline"
          onClick={onCreateSample}
          disabled={creating !== null}
          aria-busy={creating === "sample" || undefined}
        >
          <FileText size={16} />
          {creating === "sample" ? "Creating…" : "Start from the sample"}
        </Button>
      </div>
      <button
        type="button"
        className="first-run-link"
        onClick={onOpenTemplates}
        disabled={!canOpenTemplates}
      >
        Or start from a template
      </button>
    </section>
  );
}
