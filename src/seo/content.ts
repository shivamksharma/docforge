export interface FaqItem {
  q: string;
  a: string;
}

export interface HowToStepContent {
  name: string;
  text: string;
}

export const HOME_FAQS: readonly FaqItem[] = [
  {
    q: "What is DocForge?",
    a: "DocForge is a free, local-first browser workbench that converts Markdown, LaTeX math, code, and tables into export-ready DOCX and PDF documents without an account.",
  },
  {
    q: "Is DocForge private?",
    a: "Yes. Documents, version history (last 20 snapshots), and templates are stored in your browser's IndexedDB. Core editing and export run locally; no backend document upload is required.",
  },
  {
    q: "Can it export LaTeX math to Word?",
    a: "Yes. DocForge previews inline ($...$) and block ($$...$$) math with KaTeX and exports equations to DOCX as editable Word math (OMML), not flat images.",
  },
  {
    q: "Does DocForge convert Markdown tables to Word tables?",
    a: "Yes. Markdown pipe tables export as native Word tables with a shaded header row and support for inline bold, italic, code, and math inside cells.",
  },
];

export const FAQ_ITEMS: readonly FaqItem[] = [
  {
    q: "What is DocForge?",
    a: "DocForge is a local-first, browser-based Markdown editor that turns Markdown, LaTeX math, code, and tables into export-ready DOCX and PDF documents. It runs in your browser and does not require an account.",
  },
  {
    q: "Can DocForge convert Markdown to DOCX?",
    a: "Yes. DocForge exports Markdown to a Word (.docx) file with native headings, paragraphs, lists, tables, code blocks, and editable math equations (OMML). You can also apply a DOCX template font style before export.",
  },
  {
    q: "Does DocForge support LaTeX math equations?",
    a: "Yes. DocForge renders inline math (for example $E = mc^2$) and block math in the live preview using KaTeX, and exports equations to DOCX as editable Word math (OMML) rather than flat images.",
  },
  {
    q: "Does DocForge convert Markdown tables to real Word tables?",
    a: "Yes. Markdown pipe tables export as native Word tables with a shaded header row. Table cells support inline bold, italic, code, and LaTeX math runs, and adjacent empty cells are grouped into column spans.",
  },
  {
    q: "Is DocForge private? Where are documents stored?",
    a: "DocForge is local-first. Documents, templates, and version history are stored in your browser's IndexedDB on your device. Core editing and export happen locally in the browser. No account or backend document upload is required.",
  },
  {
    q: "Do I need to create an account?",
    a: "No. DocForge works without sign-up. Open the editor, create a document, and export when ready.",
  },
  {
    q: "Can I export to PDF?",
    a: "Yes. DocForge uses the browser print dialog for PDF export. The print layout is optimized for a clean document page and hides the app chrome.",
  },
  {
    q: "What Markdown features are supported?",
    a: "DocForge supports common Markdown including headings, paragraphs, bold/italic, links, lists, blockquotes, code fences, tables, and LaTeX math. The preview sanitizes unsafe HTML and blocks unsafe link/image protocols.",
  },
  {
    q: "Can I use my own Word template style?",
    a: "Yes. You can upload a .docx file (up to 5 MB) and DocForge reads its default font style from word/styles.xml. The template style is applied on export; raw template bytes are not stored.",
  },
  {
    q: "Does DocForge work offline?",
    a: "Once the app has loaded, core editing, preview, templates, and export run locally in the browser without calling a backend. Your documents are stored locally in IndexedDB.",
  },
  {
    q: "Is DocForge free?",
    a: "Yes. DocForge is free to use and does not require an account.",
  },
  {
    q: "How is DocForge different from cloud Markdown editors?",
    a: "DocForge focuses on local-first Markdown-to-DOCX/PDF conversion with math, tables, and code. It stores documents in your browser instead of a cloud account, and it does not provide multi-user real-time collaboration. See the comparison page for an honest breakdown.",
  },
];

export const MARKDOWN_TO_DOCX_FAQS: readonly FaqItem[] = [
  {
    q: "How do I convert Markdown to DOCX?",
    a: "Open DocForge, paste or write Markdown in the editor, check the live preview, choose Export DOCX, and download the .docx file. The conversion runs in your browser and keeps headings, lists, tables, code blocks, and editable math.",
  },
  {
    q: "Does converting Markdown to DOCX upload my document?",
    a: "No. DocForge generates the .docx file locally in your browser using the docx library. There is no backend document upload and no account required for core editing and export.",
  },
  {
    q: "What Markdown features are preserved in DOCX?",
    a: "Headings, paragraphs, bold and italic text, bulleted and numbered lists (including nested lists), blockquotes, tables, fenced code blocks with styling, and LaTeX math exported as editable OMML equations.",
  },
  {
    q: "Can I control the default font in the exported Word file?",
    a: "Yes. Upload a .docx style template and DocForge reads its default font from word/styles.xml, then applies that font on export. Only the validated template metadata is stored; raw template bytes are not kept.",
  },
  {
    q: "Does DocForge work offline for Markdown-to-DOCX conversion?",
    a: "After the app loads, conversion runs entirely in the browser with no backend call. The heavy docx and zip libraries are loaded on demand when you export.",
  },
];

export const MATH_GUIDE_FAQS: readonly FaqItem[] = [
  {
    q: "How do I write inline and block math in Markdown?",
    a: "Use single dollar signs for inline math, such as $E = mc^2$, and double dollar signs on their own block for display math, such as $$\\int_0^1 x^2 dx = \\frac{1}{3}$$. Code fences and inline code are left untouched.",
  },
  {
    q: "Are exported Word equations editable or images?",
    a: "They are editable Word math. DocForge converts supported LaTeX math into Office Math Markup Language (OMML) in the .docx file, so equations can be edited in Microsoft Word.",
  },
  {
    q: "What happens if my LaTeX is malformed?",
    a: "The live preview shows an explicit invalid-math indicator instead of crashing or silently dropping the formula, so you can fix the syntax before exporting.",
  },
  {
    q: "Does every LaTeX package work?",
    a: "No. DocForge targets common document math (fractions, roots, Greek letters, operators, subscripts, superscripts, matrices, integrals, and sums). Full TeX packages or custom macros may render differently in preview or export.",
  },
];

export const TABLE_GUIDE_FAQS: readonly FaqItem[] = [
  {
    q: "Does a Markdown table become a real Word table?",
    a: "Yes. GFM pipe tables are converted into native DOCX table rows and cells using the docx library, not pasted as plain text or an image.",
  },
  {
    q: "Is the header row styled in the exported table?",
    a: "Yes. The first row is treated as the header and receives a light shading fill (#EDEDEB) in the Word table.",
  },
  {
    q: "Can table cells contain math, code, or formatting?",
    a: "Yes. Cell text supports inline LaTeX math (exported as OMML), inline code (Courier New with light shading), bold, and italic runs.",
  },
  {
    q: "Are Markdown column alignments and widths preserved in DOCX?",
    a: "The live preview reflects Markdown alignment hints, but the exported Word table uses Word's default auto-sizing rather than fixed column widths. For precise page layout, adjust the table in Word after export.",
  },
];

export const LOCAL_FIRST_FAQS: readonly FaqItem[] = [
  {
    q: "What does local-first mean in DocForge?",
    a: "Your documents, version history, templates, and preferences are stored in your browser's IndexedDB on your device. Core editing, preview, DOCX generation, and PDF print run locally without a backend.",
  },
  {
    q: "Does DocForge work offline?",
    a: "Once the app has loaded, core editing, preview, templates, and export run locally without calling a backend. The first visit still needs to download the static app assets. There is no account or document sync server.",
  },
  {
    q: "Where is my data stored, and how do I remove it?",
    a: "Documents and history live in the browser database (IndexedDB, database name docforge-db); a small theme preference is mirrored in localStorage. Deleting a document removes it and its versions, or you can clear site data in your browser.",
  },
  {
    q: "Is DocForge free, and does it require an account?",
    a: "DocForge is free to use and has no sign-up or login. Core features work without any account or backend service.",
  },
  {
    q: "Does DocForge support multiple documents and version history?",
    a: "Yes. The document library supports creating, switching, renaming, deleting, and paginating documents. Autosave is debounced by 400 ms, the last 20 versions are kept per document, and open tabs stay in sync.",
  },
];

export const COMPARE_FAQS: readonly FaqItem[] = [
  {
    q: "Is DocForge a replacement for Microsoft Word or Google Docs?",
    a: "No. DocForge is a focused Markdown-to-DOCX/PDF workbench, not a full cloud office suite. It does not provide multi-user collaboration, comments, or track changes; it creates an editable .docx file you can open in Word-compatible software.",
  },
  {
    q: "Does DocForge support real-time collaboration?",
    a: "No. DocForge supports local cross-tab synchronization in the same browser, but it has no multi-user accounts, shared cloud documents, or live collaboration server.",
  },
  {
    q: "When should I choose a cloud editor instead of DocForge?",
    a: "Choose a cloud office suite or collaborative pad if you need shared team editing, cloud storage, comments, or approval workflows. Choose DocForge when you need private, local-first conversion of Markdown with tables, code, and LaTeX math into editable Word or PDF output.",
  },
  {
    q: "Is DocForge an alternative to online Markdown converters?",
    a: "It can be, when your priorities are local-first storage, no account, and editable DOCX output with OMML math and real tables. Online converters vary widely; verify their current features, privacy terms, and pricing before choosing.",
  },
];

export const MARKDOWN_TO_DOCX_STEPS: readonly HowToStepContent[] = [
  {
    name: "Open the editor",
    text: "Open DocForge in a modern browser. A blank document is ready immediately; no account is required.",
  },
  {
    name: "Paste Markdown",
    text: "Paste or write Markdown with headings, lists, tables, code fences, and LaTeX math ($...$ inline, $$...$$ block).",
  },
  {
    name: "Check the live preview",
    text: "Review the sanitized live preview and fix any malformed math or formatting before export.",
  },
  {
    name: "Export DOCX",
    text: "Choose Export DOCX, optionally select a DOCX style template for the default font, and download the .docx file generated in your browser.",
  },
];

export const TABLE_TO_WORD_STEPS: readonly HowToStepContent[] = [
  {
    name: "Write a GFM pipe table",
    text: "Add a Markdown table with a header row, separator row, and pipe-delimited data rows.",
  },
  {
    name: "Check the preview table",
    text: "Confirm columns, inline formatting, code, and math render correctly in the live preview.",
  },
  {
    name: "Export DOCX",
    text: "Open Export DOCX and download the document. The table is generated as a native Word table.",
  },
  {
    name: "Refine in Word if needed",
    text: "Open the .docx in Word-compatible software to adjust column widths or add merged layouts beyond Markdown's syntax.",
  },
];

export const COMPARE_ROWS: readonly {
  dimension: string;
  docforge: string;
  elsewhere: string;
}[] = [
  {
    dimension: "Primary workflow",
    docforge: "Markdown with tables, code, and LaTeX math → editable DOCX or print-to-PDF in the browser.",
    elsewhere: "Cloud office suites target general document editing; collaborative pads target shared plain text; online converters vary.",
  },
  {
    dimension: "Account required",
    docforge: "No account, sign-up, or login for core editing or export.",
    elsewhere: "Often requires an account or workspace; check each vendor's current terms.",
  },
  {
    dimension: "Where documents live",
    docforge: "Browser IndexedDB on your device; no document upload backend.",
    elsewhere: "Usually server-side/cloud storage; some tools offer self-hosting or offline modes.",
  },
  {
    dimension: "LaTeX math to editable Word equations",
    docforge: "Inline and block math previewed with KaTeX, exported to DOCX as editable OMML equations.",
    elsewhere: "Varies by product; check whether equations become editable Word math or images.",
  },
  {
    dimension: "Markdown tables in DOCX",
    docforge: "GFM pipe tables export as native Word tables with a shaded header row and inline cell formatting.",
    elsewhere: "Varies; verify table fidelity and styling in the target tool.",
  },
  {
    dimension: "Multi-user real-time collaboration",
    docforge: "Not supported. Only local cross-tab sync in the same browser.",
    elsewhere: "A core strength of cloud office suites and collaborative pads.",
  },
  {
    dimension: "DOCX style template font",
    docforge: "Upload a .docx (up to 5 MB) to read its default font from word/styles.xml for export; raw bytes are not stored.",
    elsewhere: "Varies; office suites usually have native style systems.",
  },
  {
    dimension: "Pricing model",
    docforge: "Free; no account or paid plan. Optional self-hosted analytics are owner-configured and consent-gated.",
    elsewhere: "Free tiers, subscriptions, or self-hosted licences vary by product; verify current pricing.",
  },
];

export const COMPETITOR_EXAMPLES =
  "People often evaluate cloud office suites such as ONLYOFFICE, collaborative pads such as Etherpad, and online Markdown/document editors such as WordCraft Online, superdoc, and document/ranuts projects. This listing is not an endorsement or a feature claim; products change, so verify current capabilities, privacy terms, and pricing with each vendor.";
