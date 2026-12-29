import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { siteConfig } from "@/config/site";
import { HOME_FAQS } from "@/seo/content";
import { buildJsonLd } from "@/seo/schema";

export function HomeSeoSection() {
  return (
    <section className="home-seo" aria-labelledby="home-seo-heading">
      <div className="home-seo-inner">
        <p className="mkt-eyebrow">Markdown to DOCX, done locally</p>
        <h2 id="home-seo-heading">
          A browser workbench for clean, export-ready documents.
        </h2>
        <p className="home-seo-lede">
          DocForge is a free, local-first browser workbench that turns
          Markdown, LaTeX math, code blocks, and tables into editable Word
          (DOCX) and printable PDF documents. Your content stays in your
          browser&apos;s IndexedDB — no account, no backend document upload, and
          no external API required for core editing or export.
        </p>
        <div className="home-seo-grid">
          {[
            [
              "Markdown to DOCX",
              "Export native Word documents with headings, lists, tables, code blocks, and editable Word equations (OMML) generated in your browser.",
            ],
            [
              "LaTeX math support",
              "Write inline or block LaTeX and preview it with KaTeX. Export equations as editable OMML math in DOCX instead of images.",
            ],
            [
              "Local-first privacy",
              "Documents, templates, preferences, and up to 20 version snapshots per document are stored in IndexedDB on your device.",
            ],
          ].map(([title, body]) => (
            <Card key={title} className="home-seo-card">
              <CardHeader>
                <CardTitle asChild>
                  <h3>{title}</h3>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <CardDescription>{body}</CardDescription>
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="home-seo-links">
          <Button asChild variant="link" size="sm">
            <a href="/features/">See features</a>
          </Button>
          <Button asChild variant="link" size="sm">
            <a href="/guides/">All guides</a>
          </Button>
          <Button asChild variant="link" size="sm">
            <a href="/guides/markdown-to-docx/">Markdown to DOCX guide</a>
          </Button>
          <Button asChild variant="link" size="sm">
            <a href="/guides/markdown-to-word-with-math/">Math export guide</a>
          </Button>
          <Button asChild variant="link" size="sm">
            <a href="/guides/markdown-table-to-word/">Markdown table to Word</a>
          </Button>
          <Button asChild variant="link" size="sm">
            <a href="/guides/local-first-markdown-editor/">Local-first editor</a>
          </Button>
          <Button asChild variant="link" size="sm">
            <a href="/compare/">Compare</a>
          </Button>
          <Button asChild variant="link" size="sm">
            <a href="/faq/">FAQ</a>
          </Button>
          <Button asChild variant="link" size="sm">
            <a href="/privacy/">Privacy</a>
          </Button>
          {siteConfig.githubUrl ? (
            <Button asChild variant="link" size="sm">
              <a
                href={siteConfig.githubUrl}
                rel="noopener noreferrer"
                target="_blank"
              >
                GitHub
              </a>
            </Button>
          ) : null}
        </div>
        <div className="home-seo-faq">
          <h3>Quick answers</h3>
          <dl>
            {HOME_FAQS.map(f => (
              <div key={f.q} className="home-seo-faq-item">
                <dt>{f.q}</dt>
                <dd>{f.a}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(buildJsonLd("/")) }}
      />
    </section>
  );
}
