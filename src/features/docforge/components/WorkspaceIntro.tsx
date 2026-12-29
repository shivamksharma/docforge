import { Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { HISTORY_LIMIT } from "@/config/constants";

interface WorkspaceIntroProps {
  activeTemplateName: string | null;
}

export function WorkspaceIntro({ activeTemplateName }: WorkspaceIntroProps) {
  return (
    <section className="workspace-intro">
      <div className="workspace-intro-main">
        <Badge variant="secondary" className="eyebrow">
          <Sparkles size={12} aria-hidden="true" />
          PERSONAL DOCUMENT WORKBENCH
        </Badge>
        <h1>
          Turn messy AI output <span>into something finished.</span>
        </h1>
        <p className="lede">
          Paste Markdown, formulas, code, and tables. Clean it up once, then
          take it anywhere.
        </p>
      </div>
      <div className="intro-meta">
        <Badge variant="outline">LOCAL-FIRST</Badge>
        <Badge variant="outline">NO ACCOUNT</Badge>
        <Badge variant="outline">{HISTORY_LIMIT} VERSION HISTORY</Badge>
        {activeTemplateName && (
          <Badge variant="outline" title="Active Word style for DOCX export">
            WORD STYLE: {activeTemplateName.toUpperCase()}
          </Badge>
        )}
      </div>
    </section>
  );
}
