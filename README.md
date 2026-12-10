# DocuForge Studio ⚡
### High-Performance Word (.docx) & PDF Template Engine with Multi-Client Batch Studio

[![Deploy to GitHub Pages](https://github.com/Mazonia/docuforge/actions/workflows/pages.yml/badge.svg)](https://github.com/Mazonia/docuforge/actions/workflows/pages.yml)
[![Live Demo on GitHub Pages](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-00CED1?style=for-the-badge&logo=github)](https://mazonia.github.io/docuforge/)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669?style=for-the-badge)](./LICENSE)

DocuForge Studio is a high-performance document automation workspace designed for businesses, law firms, and agencies that prepare tailored proposals, agreements, contracts, and quotes from Microsoft Word (`.docx`) and PDF templates.

It replaces fragile legacy Mail Merge tools with **run-safe OpenXML AST substitution**, **margin-locked coordinate preservation**, and **native Microsoft Word COM automation** for pixel-perfect PDF export with zero layout drift.

🌐 **Try the interactive online demo directly in your browser:**  
**[https://mazonia.github.io/docuforge/](https://mazonia.github.io/docuforge/)**

---

## 🌟 Key Features

0. **Write Into Any Template (blank letterheads included)**:
   - Upload any `.docx`, whether it's an empty letterhead or a document that already has text. DocuForge finds the **writable spaces**: the blank body of a letterhead, blank lines between paragraphs (e.g. between *“Dear Sir,”* and *“Yours faithfully,”*), and the start / end of the document.
   - Type into the **Write into your template** panel, or click a **✎ Write here** marker in the live preview. Your text is placed in that spot with the template's own font, size, indentation and spacing, exactly as if you had typed it in Word. Logos, headers, footers and section breaks are left untouched.
   - Light formatting: blank line = new paragraph, `**bold**`, `*italic*`, `# Heading`, `- bullets`, `1. numbered` items.
   - Type `[Client Name]` (any `[Field]`) inside your text and it becomes a fill-in field, so one body text can be personalized for every row in the batch grid.
   - Multi-line values for a placeholder that sits on its own line (e.g. `[Body]`) become real paragraphs; inline placeholders get proper line breaks.

0b. **PDF Templates That Keep Their Design**:
   - Upload a PDF letterhead, letter, form or certificate. Each page's artwork (logos, colour bands, patterns, signatures, stamps, QR codes and the letterhead's own contact lines) is kept pixel-for-pixel as a background behind the text, at the original page size.
   - Body text and every `[Placeholder]` become real, editable Word text at the same position, size, weight and colour. Common PDF fonts are mapped to metric-compatible Windows fonts (Times / Nimbus Roman → Times New Roman, Helvetica → Arial, ...) so lines and pages don't grow.
   - Empty areas become writable spaces, and margins are fitted to the empty part of the page, so typed text never runs over the artwork.
   - Works in the local app and fully in the browser on the online demo (via pdf.js). Password-protected or broken PDFs get a clear message.

0c. **Drag-and-Drop Placement — decide where everything sits**:
   - DocuForge auto-decides a sensible page layout the moment a template loads, then lets you move anything. Open **Layout & placement**, hit **Auto-arrange**, and references and dates drop into place near the top of the page.
   - Add movable **Reference / Our Ref**, **Serial No.**, **Date**, **Address block**, a positioned **Body box**, or any **Custom** field. Each one is a real, absolutely-positioned Word text frame (`w:framePr`) anchored to the page, so it floats exactly where you put it without shifting the letterhead, logos, headers or footers.
   - Click **Place** and drag a field anywhere in the live preview; drag its right edge to resize. Or fine-tune position (X / Y), width, alignment and font size by hand. Positions are stored as percentages of the page, so they map 1:1 from the preview to the printed `.docx` and PDF.
   - Field text accepts `[Fields]`, so one placed reference or serial is personalised for every row in the batch grid. Verify the exact result any time in the **Realistic Word / PDF** view.
   - Works in the local app (python-docx + Word COM) and fully in the browser on the online demo.

1. **Smart Bracket Placeholder Scanner (`[...]`)**:
   - Recursively inspects Word `.docx` documents across all paragraphs, tables, headers, and footers.
   - Detects dynamic fields: e.g. `[Business Name]`, `[Title and Last Name]`, `[service type]`, `[amount]`, `[payout timing]`.
   - Automatically handles conditional option clauses (e.g. `[is fully subsidized by Galactic Council / carries an auxiliary warp-cell surcharge of [amount] Credits]`) with dropdowns and freeform editing.

2. **Visual Point-and-Click Placeholder Tagging**:
   - Highlight any word or sentence in the live document preview to immediately summon a dark turquoise tag pill: `Turn into Placeholder`.
   - Instantly converts the selected phrase into a dynamic variable without having to re-edit the source Word document or manually type brackets.

3. **Selective Formula & Field Calculator Modal**:
   - Dedicated "Calculate Formulas" modal with field-specific targeting (Base Amount, Modifier / Fee %, and Target Field).
   - Prompts users when calculations have already been applied once to prevent accidental compounding.
   - Computes percentages, surcharges, fee deductions, and multiplication products cleanly.

4. **Tri-Mode Document Previews**:
   - **`Live Markup`**: Real-time reactive preview with user values filled into variables and highlighted tags.
   - **`Raw Template`**: View the original unmodified source template with initial bracket variables intact for direct before-and-after comparison.
   - **`Realistic Word / PDF`**: 130 DPI authentic print rendering via Microsoft Word COM with genuine page breaks, inline PDF viewer, and page budget warning alerts.

5. **Dynamic Date & Currency Formatters**:
   - Built-in formatting filters:
     - `currency:USD`, `currency:GHS`, `currency:EUR`, `currency:GBP`, `currency:CREDITS`.
     - `words`: Converts numeric amounts to formal written English words (e.g. `45,000` $\rightarrow$ *"Forty-Five Thousand"*).
     - Standardized date formatting (`date:long`, `date:iso`).

6. **Smart Conditional Paragraph & Clause Guards**:
   - Interactive toggle switches allow users to selectively include or strike out entire optional paragraphs or legal clauses (such as warranty terms or auxiliary fee clauses) before generating final Word and PDF files.

7. **Page Budget Guard**:
   - Set a target page count (e.g., 2 pages). Real-time page budget counter in the realistic Word/PDF preview alerts you immediately if text inputs push the document over budget.

8. **Email Dispatch Modal & Local SMTP Integration**:
   - Review and send generated personalized PDFs directly to client inboxes with custom subject lines and bodies containing dynamic placeholder variables.
   - Uses local standard SMTP (TLS/SSL/Plain) with zero cloud vendor lock-in.

9. **Digital Signature Placeholder Anchor (`[Signature]` / `[Company Stamp]`)**:
   - Interactive HTML5 canvas with stylus and touch support to draw signatures, plus a transparent PNG upload tab.
   - Automatically embeds vector-clean signatures into Word tables and PDF pages directly replacing the placeholder anchor without shifting borders or margins.

11. **Writing Studio — AI-Text Detector & Humanizer** (`frontend/src/aiText/`, `tools/ai-detector/`):
    - **On-device detector.** A quantised linear model (≈1.2 MB) scores a passage on its wording, sentence structure and 40 interpretable style measurements. Nothing is uploaded. It was trained on human and AI text from eight model families — GPT/OpenAI, Claude/Anthropic, Gemini & Gemma/Google, Llama/Meta, Qwen, DeepSeek, Mistral and Grok — across essays, encyclopedic and academic prose, chat answers and Q&A.
    - **Honest reporting.** Instead of one made-up percentage, the verdict shows two *measured* rates: how often human-written and AI-written test passages of the same length score at least this high. The score is **calibrated leave-one-source-out**, so the error rates reflect the drop that comes with unfamiliar writing. Long texts are marked passage-by-passage, so mixed human/AI documents show *where*.
    - **Verified, not claimed.** On text held out of training, the model flags **≈0.6%** of genuinely human passages as "strong AI" (worst case US college essays at ~3%) while giving "some" or "strong" to **~57%** of passages from 2026 models. Frontier models (Claude Opus 5, Sonnet 5.5) largely evade it — the *How accurate is this?* tab reports this plainly rather than hiding it. See [`tools/ai-detector/README.md`](tools/ai-detector/README.md) to reproduce.
    - **Hidden-text checks.** Invisible zero-width characters and look-alike (Cyrillic/Greek) letters used to fool detectors are detected, counted and stripped before scoring.
    - **Humanizer.** Rewrites formulaic prose — stock words ("delve", "leverage", "crucial"), filler openers, "plays a vital role" clichés, dash pairs and uniform sentence lengths — into plainer language. Every edit is shown with its reason and is individually reversible; quotations, citations, numbers and `[fields]` are never touched. It adds **no** hidden characters or deliberate errors, shows a before/after detector result, and lists the things only the author can fix.

10. **Multi-Template Workspace Drawer**:
    - Switch between preset templates (e.g., *Nova Vanguard Space Ranger Contract*) or custom uploads while retaining all recipient matrix rows, formulas, and digital signatures in the active session.

11. **Multi-Client Tabular Matrix (Batch Studio)**:
    - Responsive spreadsheet grid where rows correlate to individual clients so data is never cross-contaminated.
    - Direct **Copy & Paste** support from Microsoft Excel and Google Sheets.
    - **Export CSV Template** and **Import CSV / TSV** parser with UTF-8 BOM resilience and RFC 4180 multi-line quote handling.
    - One-click batch generation packaged into an organized `.zip` bundle.

12. **Enterprise Security & Offline Privacy**:
    - Strict path traversal guards preventing directory escape.
    - XSS-safe HTML preview escaping.
    - Maximum upload size enforcement (50MB) and strict filetype whitelisting (`.docx`, `.pdf`).
    - 100% offline & private: zero external telemetry, zero cloud AI tokens, zero data leaving your machine.

---

## 🤖 Search, Answer & Generative Engine Optimization (SEO / AEO / GEO)

DocuForge is built with search and generative engine indexing in mind:
- **AEO (Answer Engine Optimization)**: Embedded `application/ld+json` Schema.org `FAQPage` and `SoftwareApplication` graphs providing direct answers for Perplexity, ChatGPT Search, Bing Copilot, and Google AI Overviews.
- **GEO (Generative Engine Optimization)**: Semantic entity definitions and structured data trees for LLM scrapers and agentic assistants.
- **SEO**: Complete OpenGraph, Twitter Card, `robots.txt`, and XML sitemap specifications.

---

## 🚀 Quick Start (Local Setup with Full Word COM)

### 1. Requirements
- Windows 10/11 with Python 3.10+
- Microsoft Word (for native COM PDF export; fallback mode available)
- Node.js 18+ (for frontend development)

### 2. Launching DocuForge
```powershell
# Clone the repository
git clone https://github.com/Mazonia/docuforge.git
cd docuforge

# Launch backend and UI
python run.py
```
Open your browser at **`http://127.0.0.1:8000`**.

---

## 🌐 Online Demo (GitHub Pages)

Experience DocuForge Studio directly in any modern browser without installing local dependencies:
👉 **[https://mazonia.github.io/docuforge/](https://mazonia.github.io/docuforge/)**

The online version runs a full in-browser Word engine (`frontend/src/docxEngine.js`): upload a `.docx` or `.pdf`, fill fields, write into the template and download the finished `.docx` (single or batch `.zip`). Nothing is uploaded anywhere. PDF export and realistic page rendering need the local app because they use Microsoft Word.

---

## 📁 Repository Structure

```
docuforge/
├── .github/
│   └── workflows/
│       └── pages.yml        # Automated GitHub Pages CI/CD workflow
├── backend/
│   ├── main.py              # FastAPI REST server & path-safe inline PDF viewer
│   ├── processor.py         # Run-safe XML engine, bracket scanner, Word COM export
│   ├── pdf_import.py        # PDF -> design-preserving, editable DOCX template
│   ├── samples/             # Bundled templates (Nova Vanguard Space Ranger Contract)
│   ├── output/              # Generated DOCX, PDF, and ZIP archives
│   └── static/              # Production React SPA build
├── docs/                    # GitHub Pages production deployment root
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── Header.jsx              # App bar, theme toggle, drawer & signature triggers
│   │   │   ├── AboutModal.jsx          # About DocuForge, AEO/GEO FAQ & architecture
│   │   │   ├── FileDropzone.jsx        # Template upload for DOCX and PDF
│   │   │   ├── ContentComposer.jsx     # "Write into your template" free-text panel
│   │   │   ├── LayoutPanel.jsx         # Layout & placement: add/edit movable overlay fields
│   │   │   ├── LayoutOverlay.jsx       # Draggable / resizable field boxes on the page canvas
│   │   │   ├── SingleForm.jsx          # Single document form with formula calculator & clauses
│   │   │   ├── BatchGrid.jsx           # Multi-client spreadsheet grid with batch formulas & email
│   │   │   ├── DocumentPreview.jsx     # Interactive live, raw & realistic preview with budget guard
│   │   │   ├── CsvImportModal.jsx      # CSV/Excel batch data importer with BOM support
│   │   │   ├── FormulaModal.jsx        # Field-specific formula calculator with repeat warnings
│   │   │   ├── SignatureModal.jsx      # HTML5 canvas drawing & stamp PNG upload
│   │   │   ├── EmailDispatchModal.jsx  # Local SMTP email dispatcher with personalized variables
│   │   │   ├── TemplateDrawer.jsx      # Multi-template drawer retaining recipient data
│   │   │   └── WelcomeFeatures.jsx     # Hero home page, capabilities grid & demo launcher
│   │   ├── layout.js                   # Overlay field kinds, factory & auto-layout suggestion
│   │   ├── docxEngine.js               # In-browser scan / preview / .docx generation (mirrors processor.py)
│   │   ├── pdfImport.js                # In-browser PDF import via pdf.js (mirrors pdf_import.py)
│   │   ├── demoData.js                 # Offline demo dataset for GitHub Pages
│   │   ├── App.jsx                     # Root state & responsive layout
│   │   └── index.css                   # Executive palette (#00CED1) & tactile CSS
│   ├── public/
│   │   ├── robots.txt                  # SEO crawler directives
│   │   └── sitemap.xml                 # XML Sitemap
│   ├── index.html                      # SEO, AEO & GEO JSON-LD schemas
│   └── vite.config.js
├── tests/
│   ├── test_security_and_features.py   # Pytest security and functional test suite
│   ├── test_content_insertion.py       # Writing free text into blank / filled templates
│   ├── test_pdf_import.py              # PDF letterheads/letters keep design, text editable
│   └── test_overlay_fields.py          # Movable overlay fields become positioned page frames
├── LICENSE                  # MIT License (Mazonia 2026)
├── run.py                   # Python launcher
├── start.bat                # Windows one-click runner
└── README.md
```

---

## 📄 License
MIT License. Created by [Mazonia](https://github.com/Mazonia).
