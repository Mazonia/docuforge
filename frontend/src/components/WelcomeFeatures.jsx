import React from 'react';
import {
  Sparkles,
  Rocket,
  ScanLine,
  Layers,
  ShieldCheck,
  Table,
  Eye,
  Lock,
  ArrowRight,
  FileText,
  FileCheck2,
  LayoutTemplate,
  MousePointerClick,
  PenLine,
  Upload,
} from 'lucide-react';

const scrollToTop = () => window.scrollTo({ top: 0, behavior: 'smooth' });

export default function WelcomeFeatures({ onLoadDemo, isDemoLoading }) {
  return (
    <div className="space-y-10 mt-4 animate-in fade-in slide-in-from-bottom-2 duration-300">

      {/* ---------------------------------------------------------------- */}
      {/* Hero                                                             */}
      {/* ---------------------------------------------------------------- */}
      <section className="relative overflow-hidden rounded-3xl border"
        style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-card)' }}>
        {/* Ambient glow */}
        <div className="absolute -top-28 -right-24 w-[28rem] h-[28rem] rounded-full blur-3xl pointer-events-none opacity-25"
          style={{ background: 'radial-gradient(circle, #00CED1 0%, transparent 70%)' }} />
        <div className="absolute -bottom-32 -left-24 w-[26rem] h-[26rem] rounded-full blur-3xl pointer-events-none opacity-20"
          style={{ background: 'radial-gradient(circle, #059669 0%, transparent 70%)' }} />

        <div className="relative z-10 px-6 py-12 md:px-14 md:py-16 max-w-4xl">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full mb-5"
            style={{ backgroundColor: 'var(--color-primary-light)', color: 'var(--color-primary)' }}>
            <Sparkles className="w-3.5 h-3.5" />
            Word &amp; PDF template engine
          </span>

          <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight leading-[1.05]"
            style={{ color: 'var(--text-primary)' }}>
            Turn one letterhead into<br className="hidden md:block" />
            <span style={{ color: 'var(--color-primary)' }}> a thousand finished documents.</span>
          </h1>

          <p className="mt-5 text-sm md:text-base leading-relaxed max-w-2xl" style={{ color: 'var(--text-secondary)' }}>
            Drop an empty letterhead or an existing document. DocuForge finds the writable spaces,
            lets you <strong style={{ color: 'var(--text-primary)' }}>place references, serials and dates exactly where you want them</strong>,
            fills <code className="font-mono text-[0.85em] px-1 rounded bg-black/5 dark:bg-white/10">[fields]</code> from a form or a spreadsheet,
            and exports pixel-perfect <strong style={{ color: 'var(--text-primary)' }}>.docx &amp; PDF</strong> — all on your machine.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <button
              onClick={onLoadDemo}
              disabled={isDemoLoading}
              className="btn-tactile text-sm font-bold px-6 py-3 rounded-xl flex items-center justify-center gap-2 shadow-md cursor-pointer"
              style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-primary-text)' }}
            >
              <Rocket className="w-4 h-4" />
              <span>{isDemoLoading ? 'Loading demo…' : 'Try the live demo'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={scrollToTop}
              className="btn-tactile text-sm font-semibold px-6 py-3 rounded-xl border flex items-center justify-center gap-2 cursor-pointer"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
            >
              <Upload className="w-4 h-4" style={{ color: 'var(--color-secondary)' }} />
              <span>Upload your template</span>
            </button>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            <span className="flex items-center gap-1.5"><Lock className="w-3.5 h-3.5" /> 100% offline &amp; private</span>
            <span className="flex items-center gap-1.5"><FileText className="w-3.5 h-3.5" /> .docx &amp; .pdf in</span>
            <span className="flex items-center gap-1.5"><FileCheck2 className="w-3.5 h-3.5" /> Word-perfect out</span>
            <span className="flex items-center gap-1.5"><Table className="w-3.5 h-3.5" /> Batch from CSV</span>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* How it works                                                     */}
      {/* ---------------------------------------------------------------- */}
      <section>
        <SectionLabel>How DocuForge works</SectionLabel>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Step n="1" title="Drop a template" tint="primary"
            body={<>Upload any <code className="font-mono">.docx</code> or <code className="font-mono">.pdf</code> — a blank letterhead or a full document. Fields and writable spaces are detected instantly.</>} />
          <Step n="2" title="Write &amp; place" tint="secondary"
            body={<>Type into the letterhead, then drag references, serials and dates to the exact spot on the page. DocuForge suggests a layout automatically.</>} />
          <Step n="3" title="Export" tint="accent"
            body={<>Generate one document, or a whole batch zipped from a spreadsheet — as Word-perfect <code className="font-mono">.docx</code> and PDF.</>} />
        </div>
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Capabilities                                                     */}
      {/* ---------------------------------------------------------------- */}
      <section>
        <SectionLabel>Core capabilities</SectionLabel>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <Feature icon={LayoutTemplate} tint="primary" title="Drag-and-drop placement"
            body="Decide where the text area, references and serial numbers sit on the page. DocuForge auto-places them, and you drag to fine-tune — anchored exactly on the printed page." />
          <Feature icon={PenLine} tint="secondary" title="Write into any template"
            body="Blank letterheads included. Type your letter and it flows into the template's own font, size and spacing — logos, headers and footers untouched." />
          <Feature icon={ScanLine} tint="primary" title="Smart bracket scanner"
            body="Recursively parses Word and PDF documents for [Placeholders], amounts, dates and slash-separated conditional clauses — automatically." />
          <Feature icon={Layers} tint="secondary" title="Run-safe OpenXML engine"
            body="Maps character spans across Word's split run tags in place, preserving original fonts, sizes, colours and line spacing with zero drift." />
          <Feature icon={Table} tint="primary" title="Multi-client batch matrix"
            body="Populate a spreadsheet grid, paste straight from Excel or import CSV, and generate 100+ personalised documents into a tidy ZIP." />
          <Feature icon={Eye} tint="accent" title="Live, raw & Word-COM previews"
            body="Switch between a reactive markup preview, the untouched template, and authentic Microsoft Word pages with a live page-budget guard." />
          <Feature icon={MousePointerClick} tint="secondary" title="Point-and-click tagging"
            body="Highlight any phrase in the preview to turn it into a reusable fill-in field — no need to re-edit the source document." />
          <Feature icon={ShieldCheck} tint="primary" title="Zero-shift margin safety"
            body="Inspects document relationships to avoid phantom header margins, so anchored letterheads and 2-page layouts never spill onto extra pages." />
          <Feature icon={ScanLine} tint="accent" title="AI-text detector & humanizer"
            body="Check any text for AI-generated writing and see which passages look machine-written, then rewrite stock phrasing into plainer prose — every change explained, and all on your device." />
          <Feature icon={Lock} tint="accent" title="Offline & private"
            body="No cloud tokens, no telemetry, no data leaving your machine. Parsing, editing, detection and PDF export all run locally." />
        </div>
      </section>

      {/* ---------------------------------------------------------------- */}
      {/* Demo card                                                        */}
      {/* ---------------------------------------------------------------- */}
      <section className="relative overflow-hidden rounded-2xl border p-6 md:p-7 flex flex-col md:flex-row items-start md:items-center justify-between gap-5"
        style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}>
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--color-primary-light)', color: 'var(--color-primary)' }}>
            <Rocket className="w-6 h-6" />
          </div>
          <div>
            <h4 className="font-bold text-base" style={{ color: 'var(--text-primary)' }}>
              Nova Vanguard Space Ranger Contract
            </h4>
            <p className="text-xs mt-1 max-w-2xl leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Explore everything instantly with a fictional deep-space contract: 11 bracket placeholders,
              nested conditional clauses, three pre-filled recipients and a ready-to-drag field layout.
            </p>
          </div>
        </div>
        <button
          onClick={onLoadDemo}
          disabled={isDemoLoading}
          className="btn-tactile text-xs font-bold px-4 py-2.5 rounded-xl flex items-center gap-2 shrink-0 shadow-xs cursor-pointer"
          style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-primary-text)' }}
        >
          <Sparkles className="w-4 h-4" />
          <span>{isDemoLoading ? 'Loading…' : 'Load demo template'}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </section>
    </div>
  );
}

function SectionLabel({ children }) {
  return (
    <div className="flex items-center gap-2 mb-4">
      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: 'var(--color-primary)' }} />
      <h3 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>{children}</h3>
    </div>
  );
}

const TINTS = {
  primary: ['var(--color-primary-light)', 'var(--color-primary)'],
  secondary: ['var(--color-secondary-light)', 'var(--color-secondary)'],
  accent: ['var(--color-accent-light)', 'var(--color-accent)'],
};

function Feature({ icon: Icon, title, body, tint = 'primary' }) {
  const [bg, fg] = TINTS[tint] || TINTS.primary;
  return (
    <div className="rounded-2xl border p-5 space-y-2.5 transition-all shadow-xs hover:-translate-y-0.5 hover:border-[var(--color-primary)]"
      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)' }}>
      <div className="w-10 h-10 rounded-xl flex items-center justify-center shadow-xs" style={{ backgroundColor: bg, color: fg }}>
        <Icon className="w-5 h-5 stroke-[2]" />
      </div>
      <h4 className="font-bold text-sm" style={{ color: 'var(--text-primary)' }}>{title}</h4>
      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{body}</p>
    </div>
  );
}

function Step({ n, title, body, tint = 'primary' }) {
  const [bg, fg] = TINTS[tint] || TINTS.primary;
  return (
    <div className="p-5 rounded-2xl border space-y-2" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)' }}>
      <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-bold" style={{ backgroundColor: bg, color: fg }}>{n}</span>
      <h5 className="font-bold text-sm" style={{ color: 'var(--text-primary)' }}>{title}</h5>
      <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>{body}</p>
    </div>
  );
}
