import { Sparkles } from "lucide-react";
import { HISTORY_LIMIT } from "@/config/constants";

interface WorkspaceIntroProps {
  activeTemplateName: string | null;
}

export function WorkspaceIntro({ activeTemplateName }: WorkspaceIntroProps) {
  return (
    <section className="workspace-intro">
      <div>
        <p className="eyebrow">
          <Sparkles size={13} />
          PERSONAL DOCUMENT WORKBENCH
        </p>
        <h1>
          Turn messy AI output
          <br />
          <span>into something finished.</span>
        </h1>
        <p className="lede">
          Paste Markdown, formulas, code, and tables. Clean it up once, then
          take it anywhere.
        </p>
      </div>
      <div className="intro-meta">
        <span>LOCAL-FIRST</span>
        <span>NO ACCOUNT</span>
        <span>{HISTORY_LIMIT} VERSION HISTORY</span>
        {activeTemplateName && (
          <span title="Active Word style for DOCX export">
            WORD STYLE: {activeTemplateName.toUpperCase()}
          </span>
        )}
      </div>
    </section>
  );
}
