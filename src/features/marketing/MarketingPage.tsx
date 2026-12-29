import { useEffect } from "react";
import { ArrowRight, FileText, Lock, Sigma, Table2, Code2, Download } from "lucide-react";
import { getSeoRoute, normalizePathname, SEO_ROUTES } from "@/config/seoRoutes";
import { absoluteUrl, siteConfig } from "@/config/site";
import { applySeo } from "@/seo/useSeo";
import { BUILT_IN_TEMPLATES } from "@/config/templates";
import "./marketing.css";

function JsonLd({ data }: { data: Record<string, unknown> }) {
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
          <a href="/guides/markdown-to-docx/">Markdown to DOCX</a>
          <a href="/faq/">FAQ</a>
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

function AnswerBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mkt-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function FaqList({ items }: { items: { q: string; a: string }[] }) {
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

const FAQ_ITEMS = [
  { q: "What is DocForge?", a: "DocForge is a local-first, browser-based Markdown editor that turns Markdown, LaTeX math, code, and tables into export-ready DOCX and PDF documents. It runs in your browser and does not require an account." },
  { q: "Can DocForge convert Markdown to DOCX?", a: "Yes. DocForge exports Markdown to a Word (.docx) file with native headings, paragraphs, lists, tables, code blocks, and editable math equations (OMML). You can also apply a DOCX template font style before export." },
  { q: "Does DocForge support LaTeX math equations?", a: "Yes. DocForge renders inline math (for example $E = mc^2$) and block math in the live preview using KaTeX, and exports equations to DOCX as editable Word math (OMML) rather than flat images." },
  { q: "Is DocForge private? Where are documents stored?", a: "DocForge is local-first. Documents, templates, and version history are stored in your browser's IndexedDB on your device. Core editing and export happen locally in the browser. No account or backend document upload is required." },
  { q: "Do I need to create an account?", a: "No. DocForge works without sign-up. Open the editor, create a document, and export when ready." },
  { q: "Can I export to PDF?", a: "Yes. DocForge uses the browser print dialog for PDF export. The print layout is optimized for a clean document page and hides the app chrome." },
  { q: "What Markdown features are supported?", a: "DocForge supports common Markdown including headings, paragraphs, bold/italic, links, lists, blockquotes, code fences, tables, and LaTeX math. The preview sanitizes unsafe HTML and blocks unsafe link/image protocols." },
  { q: "Can I use my own Word template style?", a: "Yes. You can upload a .docx file and DocForge reads its default font style from word/styles.xml. The template style is applied on export; raw template bytes are not stored." },
  { q: "Does DocForge work offline?", a: "After the app loads, core editing and export run locally in the browser. Your documents are stored locally in IndexedDB, so you can keep working with local content without a backend." },
  { q: "Is DocForge free?", a: "Yes. DocForge is free to use and does not require an account." },
];

function FeaturesPage() {
  const features = [
    { icon: FileText, title: "Markdown editor with live preview", body: "Write or paste Markdown and see a sanitized live preview. The editor supports common Markdown syntax used in AI output and technical notes." },
    { icon: Sigma, title: "LaTeX math, rendered and exportable", body: "Use inline ($...$) and block ($$...$$) LaTeX math. DocForge renders math in the preview and exports equations to Word as editable OMML math." },
    { icon: Table2, title: "Real tables and structure", body: "Markdown tables become real document tables. Headings, lists, blockquotes, and nested lists keep their structure for readable exports." },
    { icon: Code2, title: "Code blocks that stay readable", body: "Fenced code blocks are preserved with monospace formatting and code-aware styling, useful for technical docs and developer notes." },
    { icon: Download, title: "DOCX and PDF export", body: "Export a native .docx file for Word-compatible editing, or use the print dialog for PDF. Filenames are sanitized and exports run locally." },
    { icon: Lock, title: "Local-first by default", body: "Documents, templates, and version history are stored in your browser (IndexedDB). No account, no backend document upload." },
  ];
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Features", path: "/features/" }]} />
      <p className="mkt-eyebrow">Features</p>
      <h1>Features built for real Markdown-to-document work.</h1>
      <p className="mkt-lede">DocForge focuses on the hard parts of exporting AI and technical writing: math, tables, code, and document-ready Word output. Everything runs in your browser.</p>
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
        <p>DocForge is a local-first Markdown to DOCX editor. Unlike many online converters, it keeps your documents in your browser, supports LaTeX math export to editable Word equations (OMML), and handles structured content like tables and code blocks. It is designed for people who paste AI output or technical Markdown and need a clean, export-ready document.</p>
      </AnswerBlock>
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Open the editor <ArrowRight size={15} aria-hidden="true" /></a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/markdown-to-docx/">Read the Markdown to DOCX guide</a>
      </div>
    </main>
  );
}

function TemplatesPage() {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Templates", path: "/templates/" }]} />
      <p className="mkt-eyebrow">Templates</p>
      <h1>Templates for technical and structured writing.</h1>
      <p className="mkt-lede">Start with a built-in Markdown template, or save your own. Templates are stored locally in your browser and can be applied to a new document in one click.</p>
      <AnswerBlock title="Built-in templates">
        <p>DocForge includes starter and scientific templates that demonstrate real formatting: headings, lists, tables, code blocks, and LaTeX math.</p>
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
        <p>You can save the current document as a reusable Markdown template. User templates are stored in IndexedDB in your browser. You can also upload a DOCX style template to control the default font used in Word export.</p>
      </AnswerBlock>
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Open the editor <ArrowRight size={15} aria-hidden="true" /></a>
      </div>
    </main>
  );
}

function MarkdownToDocxGuide() {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Guides", path: "/guides/markdown-to-docx/" }, { name: "Markdown to DOCX", path: "/guides/markdown-to-docx/" }]} />
      <p className="mkt-eyebrow">Guide</p>
      <h1>How to convert Markdown to DOCX.</h1>
      <p className="mkt-lede">To convert Markdown to DOCX in DocForge, paste your Markdown into the editor, review the live preview, then export as a Word (.docx) file. The export keeps headings, lists, tables, code blocks, and math structure.</p>
      <AnswerBlock title="Quick answer">
        <p>DocForge converts Markdown to a native Word document in your browser. No account is required and your document content stays local. This is useful when you have AI-generated Markdown, technical notes, or documentation that needs to become an editable .docx file.</p>
      </AnswerBlock>
      <AnswerBlock title="Steps">
        <ol className="mkt-steps">
          <li><strong>Open the editor.</strong> Go to <a href="/">DocForge</a> and create a document.</li>
          <li><strong>Paste Markdown.</strong> Add headings, lists, tables, code fences, and math (for example <code>$E = mc^2$</code>).</li>
          <li><strong>Check the preview.</strong> Use the live preview to confirm formatting and fix any malformed math.</li>
          <li><strong>Export DOCX.</strong> Open Export and download the .docx file. You can optionally choose a DOCX style template for the default font.</li>
        </ol>
      </AnswerBlock>
      <AnswerBlock title="What gets preserved">
        <ul className="mkt-list">
          <li>Headings, paragraphs, bold/italic, links, and blockquotes</li>
          <li>Bulleted and numbered lists (including nested lists)</li>
          <li>Tables (including table structure used in Markdown)</li>
          <li>Code blocks with monospace formatting</li>
          <li>LaTeX math exported as editable Word equations (OMML)</li>
        </ul>
      </AnswerBlock>
      <AnswerBlock title="When to use this workflow">
        <p>Use Markdown-to-DOCX export when you need a Word file for sharing, editing, or submission but your source is Markdown. Common cases include AI chat output, README drafts, technical reports, lab notes, and documentation.</p>
      </AnswerBlock>
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Convert Markdown now <ArrowRight size={15} aria-hidden="true" /></a>
        <a className="mkt-cta mkt-cta--secondary" href="/guides/markdown-to-word-with-math/">Math export guide</a>
      </div>
    </main>
  );
}

function MathGuide() {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Guides", path: "/guides/markdown-to-docx/" }, { name: "Markdown to Word with math", path: "/guides/markdown-to-word-with-math/" }]} />
      <p className="mkt-eyebrow">Guide</p>
      <h1>Markdown to Word with editable LaTeX math.</h1>
      <p className="mkt-lede">DocForge renders LaTeX math in the browser and exports it to DOCX as editable Word math (OMML). This means equations remain editable in Word instead of being pasted as images.</p>
      <AnswerBlock title="Quick answer">
        <p>If you need Markdown with LaTeX equations in a Word document, write math using <code>$...$</code> for inline equations and <code>$$...$$</code> for block equations. DocForge previews the math with KaTeX and includes the equation in the exported .docx as editable OMML.</p>
      </AnswerBlock>
      <AnswerBlock title="Supported math workflow">
        <ul className="mkt-list">
          <li><strong>Inline math:</strong> <code>$E = mc^2$</code> renders inside a sentence.</li>
          <li><strong>Block math:</strong> <code>$$...$$</code> renders as a centered equation block.</li>
          <li><strong>Preview errors:</strong> malformed LaTeX is shown as an explicit error so you can fix it before export.</li>
          <li><strong>Word export:</strong> equations are converted to editable OMML in the DOCX file.</li>
        </ul>
      </AnswerBlock>
      <AnswerBlock title="Example">
        <pre className="mkt-code"><code>{`# Energy-mass relation

Inline: $E = mc^2$

Block:

$$\\int_{-\\infty}^{\\infty} e^{-x^2} dx = \\sqrt{\\pi}$$`}</code></pre>
      </AnswerBlock>
      <AnswerBlock title="Limitations to know">
        <p>DocForge targets common Markdown and LaTeX math used in documents. Very complex LaTeX packages or macros may not render or export identically to a full TeX engine. The preview shows rendering issues before you export.</p>
      </AnswerBlock>
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Try the editor <ArrowRight size={15} aria-hidden="true" /></a>
      </div>
    </main>
  );
}

function FaqPage() {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "FAQ", path: "/faq/" }]} />
      <p className="mkt-eyebrow">FAQ</p>
      <h1>Frequently asked questions.</h1>
      <p className="mkt-lede">Direct answers about DocForge's Markdown support, math export, privacy, and local-first storage.</p>
      <FaqList items={FAQ_ITEMS} />
      <div className="mkt-cta-row">
        <a className="mkt-cta" href="/">Open the editor <ArrowRight size={15} aria-hidden="true" /></a>
      </div>
    </main>
  );
}

function AboutPage() {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "About", path: "/about/" }]} />
      <p className="mkt-eyebrow">About</p>
      <h1>About DocForge.</h1>
      <p className="mkt-lede">DocForge is a local-first document workbench for turning Markdown, math, code, and tables into export-ready documents without giving up privacy.</p>
      <AnswerBlock title="Why DocForge exists">
        <p>AI tools and technical workflows often produce Markdown with equations, tables, and code. Turning that into a clean Word or PDF document usually means manual cleanup. DocForge is designed to make that last step fast: paste, preview, fix, export.</p>
      </AnswerBlock>
      <AnswerBlock title="Product principles">
        <ul className="mkt-list">
          <li><strong>Local-first:</strong> documents live in your browser by default.</li>
          <li><strong>Useful exports:</strong> DOCX output should be editable, not a screenshot.</li>
          <li><strong>Honest scope:</strong> support common Markdown and math reliably; show errors clearly when something can't be rendered.</li>
          <li><strong>No friction:</strong> no account required to start.</li>
        </ul>
      </AnswerBlock>
      <AnswerBlock title="What DocForge is not">
        <p>DocForge is not a cloud document suite or a real-time collaborative backend. It is a browser-based editor focused on Markdown-to-document export and local privacy.</p>
      </AnswerBlock>
    </main>
  );
}

function PrivacyPage() {
  return (
    <main className="mkt-main" id="main">
      <Breadcrumb items={[{ name: "Home", path: "/" }, { name: "Privacy", path: "/privacy/" }]} />
      <p className="mkt-eyebrow">Privacy</p>
      <h1>Privacy and local-first storage.</h1>
      <p className="mkt-lede">DocForge is designed so your documents stay in your browser by default. Core editing and export run locally.</p>
      <AnswerBlock title="What stays on your device">
        <ul className="mkt-list">
          <li><strong>Documents and versions:</strong> stored in your browser's IndexedDB.</li>
          <li><strong>Templates and preferences:</strong> stored locally (IndexedDB/local storage as needed for UI state).</li>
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
        <p>You can clear your browser storage to remove local documents. Because data is local-first, clearing browser data removes locally stored DocForge content from that browser.</p>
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
      </div>
    </main>
  );
}

function pageForPath(pathname: string) {
  switch (normalizePathname(pathname)) {
    case "/features/": return <FeaturesPage />;
    case "/templates/": return <TemplatesPage />;
    case "/guides/markdown-to-docx/": return <MarkdownToDocxGuide />;
    case "/guides/markdown-to-word-with-math/": return <MathGuide />;
    case "/faq/": return <FaqPage />;
    case "/about/": return <AboutPage />;
    case "/privacy/": return <PrivacyPage />;
    default: return <NotFoundPage />;
  }
}

function schemaForPath(pathname: string): Record<string, unknown> {
  const path = normalizePathname(pathname);
  const url = absoluteUrl(path);
  const route = getSeoRoute(path);
  const baseOrg = {
    "@type": "Organization",
    "@id": `${siteConfig.siteUrl}/#organization`,
    "name": "DocForge",
    "url": siteConfig.siteUrl,
    ...(siteConfig.githubUrl ? { "sameAs": [siteConfig.githubUrl] } : {}),
  };
  const website = {
    "@type": "WebSite",
    "@id": `${siteConfig.siteUrl}/#website`,
    "url": `${siteConfig.siteUrl}/`,
    "name": "DocForge",
    "inLanguage": "en",
    "publisher": { "@id": `${siteConfig.siteUrl}/#organization` },
  };
  const webPage = {
    "@type": "WebPage",
    "@id": `${url}#webpage`,
    "url": url,
    "name": route ? `${route.title} | DocForge` : "Not found | DocForge",
    "description": route?.description ?? "Page not found.",
    "isPartOf": { "@id": `${siteConfig.siteUrl}/#website` },
    "inLanguage": "en",
  };
  const graph: Record<string, unknown>[] = [baseOrg, website, webPage];

  if (path === "/faq/") {
    graph.push({
      "@type": "FAQPage",
      "@id": `${url}#faq`,
      "mainEntity": FAQ_ITEMS.map(item => ({
        "@type": "Question",
        "name": item.q,
        "acceptedAnswer": { "@type": "Answer", "text": item.a },
      })),
    });
  }
  if (path === "/guides/markdown-to-docx/") {
    graph.push({
      "@type": "HowTo",
      "@id": `${url}#howto`,
      "name": "How to convert Markdown to DOCX",
      "description": "Convert Markdown to a Word document using DocForge.",
      "totalTime": "PT2M",
      "tool": [{ "@type": "HowToTool", "name": "DocForge (browser editor)" }],
      "step": [
        { "@type": "HowToStep", "name": "Open the editor", "text": "Open DocForge and create a document." },
        { "@type": "HowToStep", "name": "Paste Markdown", "text": "Paste or write Markdown, including tables, code, or LaTeX math." },
        { "@type": "HowToStep", "name": "Check the preview", "text": "Review the live preview and fix formatting or math errors." },
        { "@type": "HowToStep", "name": "Export DOCX", "text": "Export the document as a .docx Word file." },
      ],
    });
    graph.push({
      "@type": "TechArticle",
      "@id": `${url}#article`,
      "headline": "How to convert Markdown to DOCX",
      "datePublished": "2026-12-27",
      "dateModified": "2026-12-27",
      "author": { "@id": `${siteConfig.siteUrl}/#organization` },
      "publisher": { "@id": `${siteConfig.siteUrl}/#organization` },
      "mainEntityOfPage": { "@id": `${url}#webpage` },
    });
  }
  if (path === "/guides/markdown-to-word-with-math/") {
    graph.push({
      "@type": "TechArticle",
      "@id": `${url}#article`,
      "headline": "Markdown to Word with editable LaTeX math",
      "datePublished": "2026-12-27",
      "dateModified": "2026-12-27",
      "author": { "@id": `${siteConfig.siteUrl}/#organization` },
      "publisher": { "@id": `${siteConfig.siteUrl}/#organization` },
      "mainEntityOfPage": { "@id": `${url}#webpage` },
    });
  }
  return { "@context": "https://schema.org", "@graph": graph };
}

export function MarketingPage({ pathname }: { pathname: string }) {
  const route = getSeoRoute(pathname);
  useEffect(() => {
    if (route) {
      applySeo(route);
      return;
    }
    document.title = "Page not found | DocForge";
    const robots = document.head.querySelector('meta[name="robots"]');
    if (robots) robots.setAttribute("content", "noindex,follow");
    const canonical = document.head.querySelector('link[rel="canonical"]');
    canonical?.remove();
    // Avoid sharing stale OG/Twitter from a previous route.
    for (const sel of ['meta[property="og:url"]','meta[property="og:title"]','meta[property="og:description"]','meta[name="twitter:title"]','meta[name="twitter:description"]']) {
      document.head.querySelector(sel)?.remove();
    }
  }, [route, pathname]);

  return (
    <div className="mkt-shell">
      <a className="mkt-skip" href="#main">Skip to content</a>
      <SiteHeader />
      {pageForPath(pathname)}
      <SiteFooter />
      <JsonLd data={schemaForPath(pathname)} />
    </div>
  );
}
