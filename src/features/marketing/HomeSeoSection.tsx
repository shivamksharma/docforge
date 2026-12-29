import { siteConfig } from "@/config/site";

const faqs = [
  { q: "What is DocForge?", a: "DocForge is a local-first browser editor that converts Markdown, LaTeX math, code, and tables into export-ready DOCX and PDF documents." },
  { q: "Is DocForge private?", a: "Yes. Documents are stored locally in your browser (IndexedDB). Core editing and export run locally and do not require an account." },
  { q: "Can it export LaTeX math to Word?", a: "Yes. DocForge exports math to DOCX as editable Word equations (OMML), not images." },
];

function homeJsonLd() {
  const site = siteConfig.siteUrl;
  const sameAs = [siteConfig.githubUrl, siteConfig.googleBusinessProfileUrl].filter(Boolean);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${site}/#organization`,
        "name": "DocForge",
        "url": `${site}/`,
        ...(sameAs.length ? { sameAs } : {}),
      },
      {
        "@type": "WebSite",
        "@id": `${site}/#website`,
        "url": `${site}/`,
        "name": "DocForge",
        "description": "Local-first browser workbench for converting Markdown, LaTeX math, code, and tables into export-ready DOCX and PDF documents.",
        "inLanguage": "en",
        "publisher": { "@id": `${site}/#organization` },
      },
      {
        "@type": "WebApplication",
        "@id": `${site}/#app`,
        "name": "DocForge",
        "url": `${site}/`,
        "applicationCategory": "ProductivityApplication",
        "operatingSystem": "Any (browser)",
        "browserRequirements": "Requires a modern web browser with JavaScript enabled.",
        "description": "DocForge is a local-first browser-based Markdown editor that turns Markdown, LaTeX math, code, and tables into export-ready DOCX and PDF documents.",
        "isAccessibleForFree": true,
        "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" },
        "featureList": [
          "Markdown editor with live sanitized preview",
          "LaTeX inline and block math rendering",
          "Native DOCX export with editable OMML equations",
          "PDF export via browser print",
          "Tables, code blocks, and nested lists",
          "DOCX template style upload",
          "Local-first IndexedDB storage",
          "No account required"
        ],
        "publisher": { "@id": `${site}/#organization` }
      }
    ],
  };
}

export function HomeSeoSection() {
  return (
    <section className="home-seo" aria-labelledby="home-seo-heading">
      <div className="home-seo-inner">
        <p className="mkt-eyebrow">Markdown to DOCX, done locally</p>
        <h2 id="home-seo-heading">A browser workbench for clean, export-ready documents.</h2>
        <p className="home-seo-lede">
          DocForge turns Markdown, LaTeX math, code blocks, and tables into polished Word and PDF documents. It is local-first: your content stays in your browser, with no account and no backend document upload.
        </p>
        <div className="home-seo-grid">
          <div className="home-seo-card"><h3>Markdown to DOCX</h3><p>Export native Word documents with headings, lists, tables, code blocks, and editable equations.</p></div>
          <div className="home-seo-card"><h3>LaTeX math support</h3><p>Write inline or block LaTeX and preview it live. Export equations as editable OMML in DOCX.</p></div>
          <div className="home-seo-card"><h3>Local-first privacy</h3><p>Documents, templates, and version history are stored in IndexedDB on your device.</p></div>
        </div>
        <div className="home-seo-links">
          <a href="/features/">See features</a>
          <a href="/guides/markdown-to-docx/">Markdown to DOCX guide</a>
          <a href="/guides/markdown-to-word-with-math/">Math export guide</a>
          <a href="/faq/">FAQ</a>
          <a href="/privacy/">Privacy</a>
          {siteConfig.githubUrl ? <a href={siteConfig.githubUrl} rel="noopener noreferrer" target="_blank">GitHub</a> : null}
        </div>
        <div className="home-seo-faq">
          <h3>Quick answers</h3>
          <dl>
            {faqs.map(f => (<div key={f.q} className="home-seo-faq-item"><dt>{f.q}</dt><dd>{f.a}</dd></div>))}
          </dl>
        </div>
      </div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homeJsonLd()) }} />
    </section>
  );
}
