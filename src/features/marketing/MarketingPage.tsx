import { useEffect, type ReactNode } from "react";
import { ArrowRight, FileText, Lock, Sigma, Table2, Code2, Download } from "lucide-react";
import {
  getSeoRoute,
  isArticleRoute,
  normalizePathname,
  SEO_ROUTES,
  type SeoRoute,
} from "@/config/seoRoutes";
import { siteConfig } from "@/config/site";
import { applySeo, applyNotFoundSeo } from "@/seo/useSeo";
import { buildJsonLd } from "@/seo/schema";
import { BUILT_IN_TEMPLATES } from "@/config/templates";
import {
  COMPARE_FAQS,
  COMPARE_ROWS,
  COMPETITOR_EXAMPLES,
  FAQ_ITEMS,
  LOCAL_FIRST_FAQS,
  MARKDOWN_TO_DOCX_FAQS,
  MARKDOWN_TO_DOCX_STEPS,
  MATH_GUIDE_FAQS,
  TABLE_GUIDE_FAQS,
  TABLE_TO_WORD_STEPS,
  type FaqItem,
} from "@/seo/content";
import "./marketing.css";

function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }}
    />
  );
}

function SiteHeader() {
  const nav = SEO_ROUTES.filter(r => r.navLabel);
  return (
    <header className="mkt-header">
      <a className="mkt-brand" href="/" aria-label="DocForge home">
        <span className="mkt-brand-mark" aria-hidden="true">D</span>
        <span className="mkt-brand-name">DocForge</span>
      </a>
      <nav className="mkt-nav" aria-label="Primary">
        {nav.map(r => (
          <a key={r.path} className="mkt-nav-link" href={r.path}>{r.navLabel}</a>
        ))}
      </nav>
      <a className="mkt-cta" href="/">Open editor <ArrowRight size={15} aria-hidden="true" /></a>
    </header>
  );
}

function SiteFooter() {
  return (
    <footer className="mkt-footer">
      <div className="mkt-footer-inner">
        <div>
          <div className="mkt-footer-brand">DocForge</div>
          <p className="mkt-footer-copy">Local-first Markdown to DOCX editor. Your documents stay in your browser.</p>
        </div>
        <div className="mkt-footer-links">
          <a href="/features/">Features</a>
          <a href="/templates/">Templates</a>
          <a href="/guides/">Guides</a>
          <a href="/compare/">Compare</a>
          <a href="/faq/">FAQ</a>
          <a href="/about/">About</a>
          <a href="/privacy/">Privacy</a>
          {siteConfig.githubUrl ? <a href={siteConfig.githubUrl} rel="noopener noreferrer" target="_blank">GitHub</a> : null}
        </div>
      </div>
      <p className="mkt-footer-meta">© {new Date().getFullYear()} DocForge. Free, local-first document workbench.</p>
    </footer>
  );
}

function Breadcrumb({ items }: { items: { name: string; path: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="mkt-breadcrumb">
      <ol>
        {items.map((item, i) => (
          <li key={item.path}>
            {i < items.length - 1 ? <a href={item.path}>{item.name}</a> : <span aria-current="page">{item.name}</span>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function AnswerBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mkt-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function FaqList({ items }: { items: readonly FaqItem[] }) {
  return (
    <div className="mkt-faq-list">
      {items.map((item) => (
        <details key={item.q} className="mkt-faq-item">
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      ))}
    </div>
  );
}

function FaqSection({ items, heading = "Frequently asked questions" }: { items: readonly FaqItem[]; heading?: string }) {
  return (
    <section className="mkt-section mkt-faq-section" aria-label={heading}>
      <h2>{heading}</h2>
      <FaqList items={items} />
    </section>
  );
}

function LastUpdated({ route }: { route: SeoRoute | undefined }) {
  if (!route || route.path === "/") return null;
  const formatted = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${route.lastmod}T00:00:00Z`));
  return (
    <p className="mkt-updated">
      Last updated: <time dateTime={route.lastmod}>{formatted}</time>
    </p>
  );
}

function FeaturesPage({ route }: { route?: SeoRoute }) {
  const features = [
    { icon: FileText, title: "Markdown editor with live preview", body: "Write or paste Markdown and see a sanitized live preview. The editor supports common Markdown syntax used in AI output and technical notes." },
    { icon: Sigma, title: "LaTeX math, rendered and exportable", body: "Use inline ($...$) and block ($$...$$) LaTeX math. DocForge renders math in the preview and exports equations to Word as editable OMML math." },
    { icon: Table2, title: "Real tables and structure", body: "Markdown pipe tables become native Word tables with a shaded header row, column spans from grouped empty cells, and inline formatting in cells." },
    { icon: Code2, title: "Code blocks that stay readable", body: "Fenced code blocks are preserved with monospace formatting and code-aware styling, useful for technical docs and developer notes." },
    { icon: Download, title: "DOCX and PDF export", body: "Export a native .docx file for Word-compatible editing, or use the print dialog for PDF. Filenames are sanitized and exports run locally." },
    { icon: Lock, title: "Local-first by default", body: "Documents, templates, and version history are stored in your browser (IndexedDB). No account, no backend document upload." },
  ];
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Features", path: "/features/" }]} />
      <p className="mkt-eyebrow">Features</p>
      <h1>Features built for real Markdown-to-document work.</h1>
      <p className="mkt-lede">DocForge converts Markdown, tables, code, and LaTeX math into editable DOCX or printable PDF in your browser. It focuses on the hard parts of exporting AI and technical writing while keeping documents local.</p>
      <LastUpdated route={route} />
      <div className="mkt-grid">
        {features.map(f => (
          <article key={f.title} className="mkt-card">
            <div className="mkt-card-icon"><f.icon size={20} aria-hidden="true" /></div>
            <h2>{f.title}</h2>
            <p>{f.body}</p>
          </article>
        ))}
      </div>
      <AnswerBlock title="What makes DocForge different?">
        <p>DocForge is a local-first Markdown to DOCX editor. Unlike cloud office suites, it keeps documents in your browser by default, converts LaTeX math to editable Word equations (OMML), exports Markdown tables as native Word tables, and handles structured code and lists. It is designed for people who paste AI output or technical Markdown and need a clean, editable document without creating an account.</p>
      </AnswerBlock>
      <AnswerBlock title="Which export formats are supported?">
        <p>DocForge exports DOCX directly in the browser using the docx library, and exports PDF through the browser print dialog with a print-optimized layout. Both formats are generated locally from the same live Markdown document; no server or account is involved.</p>
      </AnswerBlock>
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Open the editor <ArrowRight size={15} aria-hidden="true" /></a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/markdown-to-docx/">Read the Markdown to DOCX guide</a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/">Browse guides</a>
      </div>
    </main>
  );
}

function TemplatesPage({ route }: { route?: SeoRoute }) {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Templates", path: "/templates/" }]} />
      <p className="mkt-eyebrow">Templates</p>
      <h1>Templates for technical and structured writing.</h1>
      <p className="mkt-lede">DocForge includes starter and scientific Markdown templates you can apply in one click. You can also save your own templates locally in your browser or upload a DOCX style template to control the default Word export font.</p>
      <LastUpdated route={route} />
      <AnswerBlock title="Built-in templates">
        <p>Built-in templates demonstrate real formatting: headings, lists, tables, code blocks, and LaTeX math. They are seeded into your browser's IndexedDB on first run and can be edited or deleted locally.</p>
        <div className="mkt-template-list">
          {BUILT_IN_TEMPLATES.map(t => (
            <article key={t.id} className="mkt-template-card">
              <p className="mkt-template-cat">{t.category}</p>
              <h3>{t.name}</h3>
              <p>{t.description}</p>
            </article>
          ))}
        </div>
      </AnswerBlock>
      <AnswerBlock title="Save your own templates">
        <p>Save the current document as a reusable Markdown template, stored in IndexedDB in this browser. For Word exports, upload a .docx file (up to 5 MB) and DocForge reads its default font from word/styles.xml; only the template name, filename, font, and size metadata are stored, never the raw file bytes.</p>
      </AnswerBlock>
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Open the editor <ArrowRight size={15} aria-hidden="true" /></a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/markdown-to-docx/">Markdown to DOCX guide</a>
      </div>
    </main>
  );
}

function GuidesIndexPage({ route }: { route?: SeoRoute }) {
  const guides = SEO_ROUTES.filter(r => isArticleRoute(r));
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Guides", path: "/guides/" }]} />
      <p className="mkt-eyebrow">Guides</p>
      <h1>Markdown and DOCX guides.</h1>
      <p className="mkt-lede">Answer-first guides for converting Markdown, LaTeX math, tables, and code into editable DOCX or PDF documents in the browser. Every guide focuses on a specific workflow and the real capabilities of DocForge.</p>
      <LastUpdated route={route} />
      <div className="mkt-template-list">
        {guides.map(guide => (
          <article key={guide.path} className="mkt-template-card">
            <p className="mkt-template-cat">{guide.kind === "comparison" ? "Comparison" : "Guide"}</p>
            <h2>{guide.title}</h2>
            <p>{guide.description}</p>
            <p className="mkt-card-link-row">
              <a href={guide.path}>Read guide <ArrowRight size={14} aria-hidden="true" /></a>
            </p>
          </article>
        ))}
      </div>
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Open the editor <ArrowRight size={15} aria-hidden="true" /></a>
      </div>
    </main>
  );
}

function MarkdownToDocxGuide({ route }: { route?: SeoRoute }) {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Guides", path: "/guides/" }, { name: "Markdown to DOCX", path: "/guides/markdown-to-docx/" }]} />
      <p className="mkt-eyebrow">Guide</p>
      <h1>How to convert Markdown to DOCX.</h1>
      <p className="mkt-lede">To convert Markdown to DOCX in DocForge, paste your Markdown into the editor, review the live preview, then export as a Word (.docx) file. The export keeps headings, lists, tables, code blocks, and math structure — all generated in your browser.</p>
      <LastUpdated route={route} />
      <AnswerBlock title="Quick answer">
        <p>DocForge converts Markdown to a native Word document in your browser. No account is required and your document content stays local. This is useful when you have AI-generated Markdown, technical notes, or documentation that needs to become an editable .docx file with real headings, tables, code blocks, and editable Word equations (OMML).</p>
      </AnswerBlock>
      <AnswerBlock title="Steps">
        <ol className="mkt-steps">
          {MARKDOWN_TO_DOCX_STEPS.map(step => (
            <li key={step.name}><strong>{step.name}.</strong> {step.text}</li>
          ))}
        </ol>
      </AnswerBlock>
      <AnswerBlock title="What gets preserved">
        <ul className="mkt-list">
          <li>Headings, paragraphs, bold/italic, links, and blockquotes</li>
          <li>Bulleted and numbered lists (including nested lists)</li>
          <li>Tables exported as native Word tables with a shaded header row</li>
          <li>Code blocks with monospace formatting and theme-aware shading</li>
          <li>LaTeX math exported as editable Word equations (OMML)</li>
        </ul>
      </AnswerBlock>
      <AnswerBlock title="When to use this workflow">
        <p>Use Markdown-to-DOCX export when you need a Word file for sharing, editing, or submission but your source is Markdown. Common cases include AI chat output, README drafts, technical reports, lab notes, and documentation. If you need a clean PDF instead, DocForge uses the browser print dialog with a print-optimized layout.</p>
      </AnswerBlock>
      <FaqSection items={MARKDOWN_TO_DOCX_FAQS} />
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Convert Markdown now <ArrowRight size={15} aria-hidden="true" /></a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/markdown-to-word-with-math/">Math export guide</a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/markdown-table-to-word/">Table to Word guide</a>
      </div>
    </main>
  );
}

function MathGuide({ route }: { route?: SeoRoute }) {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Guides", path: "/guides/" }, { name: "Markdown to Word with math", path: "/guides/markdown-to-word-with-math/" }]} />
      <p className="mkt-eyebrow">Guide</p>
      <h1>Markdown to Word with editable LaTeX math.</h1>
      <p className="mkt-lede">DocForge renders LaTeX math in the browser and exports it to DOCX as editable Word math (OMML). Equations remain editable in Microsoft Word instead of being pasted as flat images.</p>
      <LastUpdated route={route} />
      <AnswerBlock title="Quick answer">
        <p>If you need Markdown with LaTeX equations in a Word document, write math using <code>$...$</code> for inline equations and <code>$$...$$</code> for block equations. DocForge previews the math with KaTeX and includes the equation in the exported .docx as editable OMML (Office Math Markup Language). No account or upload is required.</p>
      </AnswerBlock>
      <AnswerBlock title="Supported math workflow">
        <ul className="mkt-list">
          <li><strong>Inline math:</strong> <code>$E = mc^2$</code> renders inside a sentence.</li>
          <li><strong>Block math:</strong> <code>$$...$$</code> renders as a centered equation block.</li>
          <li><strong>Preview errors:</strong> malformed LaTeX is shown as an explicit error so you can fix it before export.</li>
          <li><strong>Word export:</strong> equations are converted to editable OMML in the DOCX file.</li>
          <li><strong>Table cells:</strong> inline math such as <code>$\\alpha^2$</code> inside a Markdown table cell also exports to OMML.</li>
        </ul>
      </AnswerBlock>
      <AnswerBlock title="Example">
        <pre className="mkt-code"><code>{`# Energy-mass relation

Inline: $E = mc^2$

Block:

$$\\int_{-\\infty}^{\\infty} e^{-x^2} dx = \\sqrt{\\pi}$$`}</code></pre>
      </AnswerBlock>
      <AnswerBlock title="Limitations to know">
        <p>DocForge targets common Markdown and LaTeX math used in documents: fractions, roots, Greek letters, operators, subscripts, superscripts, integrals, sums, and matrices. Very complex LaTeX packages or custom macros may not render or export identically to a full TeX engine. The preview shows rendering issues before you export.</p>
      </AnswerBlock>
      <FaqSection items={MATH_GUIDE_FAQS} />
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Try the editor <ArrowRight size={15} aria-hidden="true" /></a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/markdown-to-docx/">Markdown to DOCX guide</a>
      </div>
    </main>
  );
}

function MarkdownTableToWordGuide({ route }: { route?: SeoRoute }) {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Guides", path: "/guides/" }, { name: "Markdown Table to Word", path: "/guides/markdown-table-to-word/" }]} />
      <p className="mkt-eyebrow">Guide</p>
      <h1>Markdown table to Word: how table export works.</h1>
      <p className="mkt-lede">DocForge converts GFM pipe tables into native Word tables in the exported .docx file. The first row becomes a shaded header row, inline formatting and math stay editable, and adjacent empty cells can form column spans.</p>
      <LastUpdated route={route} />
      <AnswerBlock title="Quick answer">
        <p>To convert a Markdown table to Word, write a standard GFM pipe table in DocForge, check the live preview, then export DOCX. DocForge creates a real Word table (not plain text or an image) with a shaded header row, inline bold/italic/code/math runs, and column spans from grouped empty cells. Column widths are auto-sized by Word rather than fixed from Markdown.</p>
      </AnswerBlock>
      <AnswerBlock title="Steps">
        <ol className="mkt-steps">
          {TABLE_TO_WORD_STEPS.map(step => (
            <li key={step.name}><strong>{step.name}.</strong> {step.text}</li>
          ))}
        </ol>
      </AnswerBlock>
      <AnswerBlock title="Example Markdown table">
        <pre className="mkt-code"><code>{`| Signal | Healthy | Risky |
| --- | --- | --- |
| Open loops | 3–5 | 10+ |
| Meeting load | < 30% | > 50% |
| Deep work | **2 blocks** | *0 blocks* |`}</code></pre>
      </AnswerBlock>
      <AnswerBlock title="What the exported Word table supports">
        <ul className="mkt-list">
          <li><strong>Native table structure:</strong> header and data rows become DOCX table rows and cells.</li>
          <li><strong>Header styling:</strong> the first row receives a light shading fill in Word.</li>
          <li><strong>Inline runs:</strong> bold, italic, inline code (Courier New), and LaTeX math (OMML) inside cells.</li>
          <li><strong>Column spans:</strong> consecutive empty cells are grouped as a column span after a filled cell.</li>
          <li><strong>Alignment:</strong> the live preview shows Markdown alignment hints; exported Word tables use auto-sizing, so adjust widths in Word if you need a fixed layout.</li>
        </ul>
      </AnswerBlock>
      <FaqSection items={TABLE_GUIDE_FAQS} />
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Convert a table now <ArrowRight size={15} aria-hidden="true" /></a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/markdown-to-docx/">Markdown to DOCX guide</a>
      </div>
    </main>
  );
}

function LocalFirstMarkdownEditorPage({ route }: { route?: SeoRoute }) {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Guides", path: "/guides/" }, { name: "Local-First Markdown Editor", path: "/guides/local-first-markdown-editor/" }]} />
      <p className="mkt-eyebrow">Guide</p>
      <h1>A free local-first Markdown editor with no account.</h1>
      <p className="mkt-lede">DocForge is a browser-based Markdown editor that stores documents, version history, and templates in your browser's IndexedDB and exports DOCX or PDF locally. There is no sign-up, no backend document upload, and no external API required for core editing.</p>
      <LastUpdated route={route} />
      <AnswerBlock title="Quick answer">
        <p>DocForge is a free, local-first Markdown editor that runs in a modern browser with no account. Documents, templates, and up to 20 version snapshots per document live in IndexedDB on your device; autosave is debounced by 400 ms; core editing, preview, DOCX generation, and PDF printing run locally. It is a good fit when you want private Markdown-to-Word conversion with tables, code, and LaTeX math.</p>
      </AnswerBlock>
      <AnswerBlock title="What local-first means in practice">
        <ul className="mkt-list">
          <li><strong>Storage:</strong> documents, versions, templates, and preferences live in browser IndexedDB (database <code>docforge-db</code>); only a small theme mirror uses localStorage.</li>
          <li><strong>No account:</strong> no sign-up, login, or cloud workspace is required to edit or export.</li>
          <li><strong>Local exports:</strong> DOCX is generated in the browser with the docx library; PDF uses the browser print dialog with a print-optimized layout.</li>
          <li><strong>Live workspace:</strong> autosave, version history, and cross-tab sync keep open tabs in step using Dexie live queries and a BroadcastChannel bus.</li>
          <li><strong>Offline after load:</strong> once the static app assets are loaded, core editing and export do not call a backend.</li>
        </ul>
      </AnswerBlock>
      <AnswerBlock title="When DocForge is a good fit">
        <p>Choose DocForge for AI-generated or technical Markdown that needs to become an editable Word document or clean PDF: lab notes, equations, documentation, reports, and structured tables. It is also useful when you cannot or do not want to create an account or upload source documents to a converter website.</p>
      </AnswerBlock>
      <AnswerBlock title="What DocForge does not do">
        <p>DocForge is not a multi-user cloud document suite. It has no shared cloud sync across devices, no live collaboration, no comments or track changes, and no full TeX engine. Browser data is removed when you clear site data. If you need team collaboration, a cloud office suite or collaborative pad is a better fit.</p>
      </AnswerBlock>
      <FaqSection items={LOCAL_FIRST_FAQS} />
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Open the local-first editor <ArrowRight size={15} aria-hidden="true" /></a>
        <a className="mkt-cta mkt-cta--secondary" href="/compare/">Compare with cloud editors</a>
        <a className="mkt-cta mkt-cta--secondary" href="/privacy/">Privacy details</a>
      </div>
    </main>
  );
}

function ComparePage({ route }: { route?: SeoRoute }) {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Compare", path: "/compare/" }]} />
      <p className="mkt-eyebrow">Compare</p>
      <h1>DocForge vs cloud Markdown editors and office suites.</h1>
      <p className="mkt-lede">DocForge is a local-first alternative for Markdown-to-DOCX and PDF work, not a full cloud office suite. This comparison focuses on verifiable DocForge capabilities and what to check when evaluating other tools — without fabricated claims about competitors.</p>
      <LastUpdated route={route} />
      <AnswerBlock title="Quick answer">
        <p>Choose DocForge when you want a free, accountless, browser-based way to turn Markdown with tables, code, and LaTeX math into editable DOCX or printable PDF while keeping documents in your browser. Choose a cloud office suite or collaborative pad when you need multi-user real-time collaboration, shared cloud storage, comments, or approval workflows. DocForge does not offer those collaboration features.</p>
      </AnswerBlock>
      <section className="mkt-section" aria-label="Comparison">
        <h2>DocForge vs other options at a glance</h2>
        <div className="mkt-table-wrap" role="region" aria-label="Comparison table" tabIndex={0}>
          <table className="mkt-compare-table">
            <thead>
              <tr>
                <th scope="col">Consideration</th>
                <th scope="col">DocForge (verified)</th>
                <th scope="col">What to check elsewhere</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE_ROWS.map(row => (
                <tr key={row.dimension}>
                  <th scope="row">{row.dimension}</th>
                  <td>{row.docforge}</td>
                  <td>{row.elsewhere}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mkt-note">{COMPETITOR_EXAMPLES}</p>
      </section>
      <AnswerBlock title="When DocForge is the better fit">
        <p>If your source is Markdown from an AI tool, README, or technical notes and your destination is an editable Word file with native tables, code blocks, and OMML equations, DocForge avoids uploading content to a converter service and requires no account. It also works well when you need a print-ready PDF from the same preview.</p>
      </AnswerBlock>
      <AnswerBlock title="When a cloud editor is the better fit">
        <p>If several people need to edit the same document simultaneously, leave comments, track changes, or access shared files from multiple devices, use a cloud office suite or collaborative pad. DocForge's cross-tab sync is local to one browser and is not a replacement for cloud collaboration.</p>
      </AnswerBlock>
      <FaqSection items={COMPARE_FAQS} />
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Try DocForge in your browser <ArrowRight size={15} aria-hidden="true" /></a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/local-first-markdown-editor/">How local-first works</a>
      </div>
    </main>
  );
}

function FaqPage({ route }: { route?: SeoRoute }) {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "FAQ", path: "/faq/" }]} />
      <p className="mkt-eyebrow">FAQ</p>
      <h1>Frequently asked questions.</h1>
      <p className="mkt-lede">Direct answers about DocForge's Markdown support, math export, tables, privacy, and local-first storage.</p>
      <LastUpdated route={route} />
      <FaqList items={FAQ_ITEMS} />
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Open the editor <ArrowRight size={15} aria-hidden="true" /></a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/">Browse guides</a>
      </div>
    </main>
  );
}

function AboutPage({ route }: { route?: SeoRoute }) {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "About", path: "/about/" }]} />
      <p className="mkt-eyebrow">About</p>
      <h1>About DocForge.</h1>
      <p className="mkt-lede">DocForge is a free, local-first document workbench for turning Markdown, math, code, and tables into export-ready documents without giving up privacy.</p>
      <LastUpdated route={route} />
      <AnswerBlock title="Why DocForge exists">
        <p>AI tools and technical workflows often produce Markdown with equations, tables, and code. Turning that into a clean Word or PDF document usually means manual cleanup or uploading sensitive content to a converter. DocForge makes that last step fast and local: paste, preview, fix, export.</p>
      </AnswerBlock>
      <AnswerBlock title="Product principles">
        <ul className="mkt-list">
          <li><strong>Local-first:</strong> documents live in your browser by default (IndexedDB).</li>
          <li><strong>Useful exports:</strong> DOCX output is editable, with native tables and editable OMML math equations rather than screenshots.</li>
          <li><strong>Honest scope:</strong> support common Markdown and math reliably; show errors clearly when something cannot be rendered.</li>
          <li><strong>No friction:</strong> no account, backend, or document upload required.</li>
          <li><strong>Transparent:</strong> optional analytics are production-only, owner-configured, and consent-gated; no PII or document content is collected.</li>
        </ul>
      </AnswerBlock>
      <AnswerBlock title="What DocForge is not">
        <p>DocForge is not a cloud document suite, a multi-user collaboration backend, or a replacement for Microsoft Word's layout tools. It is a browser-based workbench focused on Markdown-to-document conversion and local privacy. The source is released under the MIT license.</p>
      </AnswerBlock>
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Open the editor <ArrowRight size={15} aria-hidden="true" /></a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/">Read the guides</a>
      </div>
    </main>
  );
}

function PrivacyPage({ route }: { route?: SeoRoute }) {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Privacy", path: "/privacy/" }]} />
      <p className="mkt-eyebrow">Privacy</p>
      <h1>Privacy and local-first storage.</h1>
      <p className="mkt-lede">DocForge is designed so your documents stay in your browser by default. Core editing and export run locally with no account and no backend document upload.</p>
      <LastUpdated route={route} />
      <AnswerBlock title="What stays on your device">
        <ul className="mkt-list">
          <li><strong>Documents and versions:</strong> stored in your browser's IndexedDB (database <code>docforge-db</code>).</li>
          <li><strong>Templates and preferences:</strong> stored locally in IndexedDB; a small theme preference is mirrored in localStorage for pre-paint styling.</li>
          <li><strong>Exports:</strong> DOCX files are generated in your browser. PDF uses your browser's print dialog.</li>
        </ul>
      </AnswerBlock>
      <AnswerBlock title="What DocForge does not require">
        <p>DocForge does not require an account, does not require a backend for core editing/export, and does not upload your document content to a server as part of normal use.</p>
      </AnswerBlock>
      <AnswerBlock title="Optional analytics">
        <p>If the site owner enables analytics (such as Microsoft Clarity, Google Analytics, or Firebase Analytics) via environment configuration, those scripts load only in production builds and only when explicitly configured. Firebase Analytics and Performance Monitoring stay off until you opt in, and they never receive document content or personal information. In the default open-source/local setup, analytics are disabled.</p>
      </AnswerBlock>
      <AnswerBlock title="Optional shared templates">
        <p>If enabled by the site owner, DocForge can show a read-only catalog of curated Markdown templates loaded from Firebase Firestore. Only those public templates are fetched; your own documents, history, and personal templates remain in this browser. No account is required and no client writes are allowed.</p>
      </AnswerBlock>
      <AnswerBlock title="Your control">
        <p>You can clear your browser storage to remove local documents. Because data is local-first, clearing browser data removes locally stored DocForge content from that browser, and no server copy exists.</p>
      </AnswerBlock>
    </main>
  );
}

function NotFoundPage() {
  return (
    <main className="mkt-main" id="main">
      <p className="mkt-eyebrow">404</p>
      <h1>Page not found.</h1>
      <p className="mkt-lede">The page you requested does not exist. Use the links below to find a real DocForge page.</p>
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Open the editor</a>
        <a className="mkt-cta mkt-cta--secondary" href="/features/">Features</a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/">Guides</a>
      </div>
    </main>
  );
}

function pageForPath(pathname: string, route?: SeoRoute) {
  switch (normalizePathname(pathname)) {
    case "/features/": return <FeaturesPage route={route} />;
    case "/templates/": return <TemplatesPage route={route} />;
    case "/guides/": return <GuidesIndexPage route={route} />;
    case "/guides/markdown-to-docx/": return <MarkdownToDocxGuide route={route} />;
    case "/guides/markdown-to-word-with-math/": return <MathGuide route={route} />;
    case "/guides/markdown-table-to-word/": return <MarkdownTableToWordGuide route={route} />;
    case "/guides/local-first-markdown-editor/": return <LocalFirstMarkdownEditorPage route={route} />;
    case "/compare/": return <ComparePage route={route} />;
    case "/faq/": return <FaqPage route={route} />;
    case "/about/": return <AboutPage route={route} />;
    case "/privacy/": return <PrivacyPage route={route} />;
    default: return <NotFoundPage />;
  }
}

export function MarketingPage({ pathname }: { pathname: string }) {
  const route = getSeoRoute(pathname);
  useEffect(() => {
    if (route) {
      applySeo(route);
    } else {
      applyNotFoundSeo();
    }
  }, [route, pathname]);

  return (
    <div className="mkt-shell">
      <a className="mkt-skip" href="#main">Skip to content</a>
      <SiteHeader />
      {pageForPath(pathname, route)}
      <SiteFooter />
      <JsonLd data={buildJsonLd(pathname)} />
    </div>
  );
}
