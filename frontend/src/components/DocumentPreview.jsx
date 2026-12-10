import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Eye, 
  FileText, 
  ZoomIn, 
  ZoomOut, 
  CheckCircle, 
  Sparkles, 
  Printer, 
  Layers, 
  RefreshCw,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
  BookmarkCheck,
  PlusCircle,
  PenLine,
  Image as ImageIcon,
  LayoutTemplate as LayoutIcon,
  Download
} from 'lucide-react';
import { isBrowserTemplate, renderPreviewInBrowser, generateDocxInBrowser } from '../docxEngine';
import { serializeFields } from '../layout';
import LayoutOverlay from './LayoutOverlay';

// Legacy fallback for the static demo descriptor (no real .docx available).
function sampleParagraphElements(template, replacements = {}, signatureDataUrl = null) {
  const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return (template.sample_paragraphs || []).map(p => {
    let html = esc(p.text);
    for (const [k, v] of Object.entries(replacements)) {
      if (/signature|stamp/i.test(k) && signatureDataUrl?.startsWith('data:image/')) {
        html = html.split(esc(k)).join(`<img src="${esc(signatureDataUrl)}" class="inline-block h-8 max-w-[140px] border-b border-dashed border-teal-500 align-middle my-1" />`);
      } else if (v) {
        html = html.split(esc(k)).join(`<span class="doc-filled">${esc(v)}</span>`);
      }
    }
    html = html.replace(/\[([^[\]\n\r<>]+)\]/g, '<span class="doc-placeholder">[$1]</span>');
    return { type: 'paragraph', is_heading: p.is_heading, rendered_html: html };
  });
}

async function loadPreviewElements(template, body) {
  // Templates opened by the in-browser engine are unknown to the server.
  if (isBrowserTemplate(template)) {
    return renderPreviewInBrowser(template.filepath, {
      replacements: body.replacements,
      hiddenClauses: body.hidden_clauses,
      signatureDataUrl: body.signature_data_url,
      insertions: body.insertions
    });
  }
  try {
    const resp = await fetch('/api/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (resp.ok) {
      const data = await resp.json();
      if (Array.isArray(data.elements)) return data.elements;
    }
  } catch (err) {
    // Backend not running: show the bundled demo description instead.
  }
  return sampleParagraphElements(template, body.replacements, body.signature_data_url);
}

function InsertedBlocks({ blocks }) {
  let number = 0;
  return blocks.map((b, i) => {
    if (b.kind !== 'number') number = 0;
    if (b.kind === 'blank') return <div key={i} className="h-3" />;
    if (b.kind === 'h1') return <h3 key={i} className="font-bold text-base md:text-lg pt-1" dangerouslySetInnerHTML={{ __html: b.html }} />;
    if (b.kind === 'h2') return <h4 key={i} className="font-bold text-sm md:text-base pt-1" dangerouslySetInnerHTML={{ __html: b.html }} />;
    if (b.kind === 'h3') return <h5 key={i} className="font-bold pt-1" dangerouslySetInnerHTML={{ __html: b.html }} />;
    if (b.kind === 'bullet' || b.kind === 'number') {
      number += 1;
      return (
        <div key={i} className="flex gap-2 pl-5">
          <span className="shrink-0 w-4 text-right">{b.kind === 'bullet' ? '•' : (b.marker || `${number}.`)}</span>
          <span dangerouslySetInnerHTML={{ __html: b.html }} />
        </div>
      );
    }
    return <p key={i} className="leading-relaxed" dangerouslySetInnerHTML={{ __html: b.html }} />;
  });
}

function PreviewElements({ elements, activeSlotId, onSelectSlot }) {
  return elements.map((item, idx) => {
    const type = item.type || 'paragraph';
    if (type === 'header' || type === 'footer') {
      return (
        <div key={idx}
          className={`text-[11px] text-center py-2 border-dashed ${type === 'header' ? 'border-b mb-4' : 'border-t mt-6'}`}
          style={{ borderColor: 'var(--border-color)', color: 'var(--text-muted)' }}>
          <span className="block text-[9px] font-bold uppercase tracking-widest mb-0.5 opacity-70">{type}</span>
          <span dangerouslySetInnerHTML={{ __html: item.rendered_html }} />
        </div>
      );
    }
    if (type === 'image') {
      return (
        <div key={idx} className="inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1.5 rounded-lg border"
          style={{ borderColor: 'var(--border-color)', color: 'var(--text-muted)', backgroundColor: 'var(--bg-subtle)' }}>
          <ImageIcon className="w-3.5 h-3.5" /> {item.label || 'Logo / image (kept as-is)'}
        </div>
      );
    }
    if (type === 'table') {
      return (
        <div key={idx} className="overflow-x-auto">
          <table className="w-full text-[11px] md:text-xs border-collapse">
            <tbody>
              {item.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c} className="border px-2 py-1.5 align-top" style={{ borderColor: 'var(--border-color)' }}
                      dangerouslySetInnerHTML={{ __html: cell }} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    if (type === 'slot') {
      const isActive = item.slot_id && item.slot_id === activeSlotId;
      if (item.filled) {
        return (
          <div key={idx}
            role={item.slot_id ? 'button' : undefined}
            tabIndex={item.slot_id ? 0 : undefined}
            onClick={() => item.slot_id && onSelectSlot?.(item.slot_id)}
            onKeyDown={(e) => { if (e.key === 'Enter' && item.slot_id) onSelectSlot?.(item.slot_id); }}
            className={`doc-inserted space-y-1.5 ${item.slot_id ? 'cursor-text' : ''} ${isActive ? 'doc-inserted-active' : ''}`}
            title={item.slot_id ? 'Your text. Click to edit.' : undefined}>
            <InsertedBlocks blocks={item.blocks || []} />
          </div>
        );
      }
      return (
        <button key={idx} type="button" onClick={() => onSelectSlot?.(item.slot_id)}
          className={`doc-slot ${item.primary ? 'doc-slot-primary' : ''} ${isActive ? 'doc-slot-active' : ''}`}
          title={item.label}>
          <PenLine className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{item.primary ? 'Write here: main writing space' : 'Write here'}</span>
          {item.hint && <span className="hidden md:inline opacity-60 truncate">· {item.hint}</span>}
        </button>
      );
    }
    if (item.is_heading) {
      return (
        <h3 key={idx} className="font-bold text-base md:text-lg pt-3 pb-1 border-b"
          style={{ borderColor: 'var(--border-color)', color: 'var(--text-primary)', textAlign: item.align || undefined }}
          dangerouslySetInnerHTML={{ __html: item.rendered_html }} />
      );
    }
    return (
      <p key={idx} className="leading-relaxed" style={{ textAlign: item.align || undefined }}
        dangerouslySetInnerHTML={{ __html: item.rendered_html }} />
    );
  });
}

export default function DocumentPreview({ 
  template, 
  insertions = {},
  activeSlotId = null,
  onSelectSlot,
  replacements, 
  activeLabel,
  hiddenClauses = [],
  signatureDataUrl = null,
  pageBudget = 2,
  onPageBudgetChange,
  onAddCustomFromSelection,
  layoutFields = [],
  layoutMode = false,
  activeFieldId = null,
  onSelectField,
  onChangeField,
  onDeselectField
}) {
  const [viewMode, setViewMode] = useState('interactive'); // 'interactive' | 'raw' | 'realistic'

  const pageAspect = template?.page?.width && template?.page?.height
    ? template.page.height / template.page.width
    : 11 / 8.5;

  // When placement mode turns on, make sure the draggable canvas is visible.
  useEffect(() => {
    if (layoutMode) setViewMode('interactive');
  }, [layoutMode]);
  const [zoom, setZoom] = useState(100);
  
  // Interactive view state (with user replacements)
  const [renderedParagraphs, setRenderedParagraphs] = useState([]);
  const [interactiveLoading, setInteractiveLoading] = useState(false);

  // Raw / Original template view state (unmodified before any replacements)
  const [rawParagraphs, setRawParagraphs] = useState([]);
  const [rawLoading, setRawLoading] = useState(false);

  // Realistic view state
  const [realisticPages, setRealisticPages] = useState([]);
  const [realisticPdfUrl, setRealisticPdfUrl] = useState(null);
  const [realisticLoading, setRealisticLoading] = useState(false);
  const [realisticFailed, setRealisticFailed] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);

  // In-browser page view: the generated .docx laid out as pages.
  const docxHostRef = useRef(null);
  const docxFrameRef = useRef(null);
  const [docxView, setDocxView] = useState({ status: 'idle', pages: 0, url: null, fit: 1 });
  const inBrowser = isBrowserTemplate(template);

  // Selected text state for adding custom placeholder
  const [selectedText, setSelectedText] = useState('');

  // 1. Live preview (debounced so typing stays smooth; old content stays visible meanwhile)
  useEffect(() => {
    if (!template?.filepath) {
      setRenderedParagraphs([]);
      return;
    }
    let isMounted = true;
    setInteractiveLoading(true);
    const timer = setTimeout(async () => {
      try {
        const elements = await loadPreviewElements(template, {
          template_path: template.filepath,
          replacements: replacements || {},
          hidden_clauses: hiddenClauses,
          signature_data_url: signatureDataUrl,
          insertions
        });
        if (isMounted) setRenderedParagraphs(elements);
      } catch (err) {
        console.error('Preview failed:', err);
      } finally {
        if (isMounted) setInteractiveLoading(false);
      }
    }, 250);
    return () => { isMounted = false; clearTimeout(timer); };
  }, [template?.filepath, template?.placeholders, replacements, hiddenClauses, signatureDataUrl, insertions]);

  // 2. Raw template preview (original unmodified document)
  useEffect(() => {
    if (!template?.filepath) {
      setRawParagraphs([]);
      return;
    }
    let isMounted = true;
    setRawLoading(true);
    loadPreviewElements(template, {
      template_path: template.filepath,
      replacements: {},
      hidden_clauses: [],
      signature_data_url: null,
      insertions: {}
    })
      .then(elements => { if (isMounted) setRawParagraphs(elements); })
      .catch(err => console.error('Raw preview failed:', err))
      .finally(() => { if (isMounted) setRawLoading(false); });
    return () => { isMounted = false; };
  }, [template?.filepath]);

  // Realistic pages are stale once the template changes.
  useEffect(() => {
    setRealisticPages([]);
    setRealisticPdfUrl(null);
    setRealisticFailed(false);
    setDocxView((v) => { if (v.url) URL.revokeObjectURL(v.url); return { status: 'idle', pages: 0, url: null, fit: 1 }; });
  }, [template?.filepath]);

  const fitPages = useCallback(() => {
    const host = docxHostRef.current; const frame = docxFrameRef.current;
    const page = host?.querySelector('section.docx');
    if (!page || !frame) return;
    const fit = Math.min(1, (frame.clientWidth - 24) / page.offsetWidth);
    setDocxView((v) => (Math.abs(v.fit - fit) > 0.01 ? { ...v, fit } : v));
  }, []);

  const renderDocxPages = useCallback(async () => {
    if (!template?.filepath || !docxHostRef.current) return;
    setDocxView((v) => ({ ...v, status: 'loading' }));
    let url = null;
    try {
      const blob = await generateDocxInBrowser(template.filepath, {
        replacements: replacements || {},
        hiddenClauses,
        insertions,
        overlayFields: serializeFields(layoutFields),
      });
      url = URL.createObjectURL(blob);
      const { renderAsync } = await import('docx-preview');
      const host = docxHostRef.current;
      if (!host) return;
      host.innerHTML = '';
      await renderAsync(blob, host, null, {
        className: 'docx', inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: false,
        renderHeaders: true, renderFooters: true, renderFootnotes: true, useBase64URL: true, experimental: true,
      });
      const pages = host.querySelectorAll('section.docx').length;
      if (!pages) throw new Error('no pages');
      setDocxView((v) => { if (v.url) URL.revokeObjectURL(v.url); return { status: 'ok', pages, url, fit: v.fit }; });
      requestAnimationFrame(fitPages);
    } catch (err) {
      console.error('Page view failed:', err);
      setDocxView((v) => { if (v.url && v.url !== url) URL.revokeObjectURL(v.url); return { status: 'error', pages: 0, url, fit: 1 }; });
    }
  }, [template?.filepath, replacements, hiddenClauses, insertions, layoutFields, fitPages]);

  // Page view follows edits (debounced) while it is open.
  useEffect(() => {
    if (viewMode !== 'realistic' || !inBrowser) return undefined;
    const t = setTimeout(renderDocxPages, 450);
    return () => clearTimeout(t);
  }, [viewMode, inBrowser, renderDocxPages]);

  useEffect(() => {
    if (viewMode !== 'realistic' || !inBrowser || !docxFrameRef.current) return undefined;
    const ro = new ResizeObserver(() => fitPages());
    ro.observe(docxFrameRef.current);
    return () => ro.disconnect();
  }, [viewMode, inBrowser, fitPages]);

  // 2. Fetch realistic preview
  const fetchRealisticPreview = async () => {
    if (!template?.filepath) return;
    if (isBrowserTemplate(template)) { renderDocxPages(); return; }
    setRealisticLoading(true);
    setRealisticFailed(false);
    let ok = false;
    try {
      const resp = await fetch('/api/preview/render-doc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          template_path: template.filepath,
          replacements: replacements || {},
          hidden_clauses: hiddenClauses,
          signature_data_url: signatureDataUrl,
          insertions,
          overlay_fields: layoutFields
        })
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.success && data.pages) {
          setRealisticPages(data.pages);
          setRealisticPdfUrl(data.pdf_url);
          setCurrentPage(0);
          ok = true;
        }
      }
    } catch (err) {
      console.error("Realistic preview error:", err);
    } finally {
      setRealisticLoading(false);
      if (!ok) setRealisticFailed(true);
    }
  };

  // Trigger realistic preview when switching to realistic mode
  useEffect(() => {
    if (viewMode === 'realistic' && realisticPages.length === 0 && !template?.browser_mode) {
      fetchRealisticPreview();
    }
  }, [viewMode]);

  const handleTextSelection = () => {
    const sel = window.getSelection();
    const text = sel ? sel.toString().trim() : '';
    if (text && text.length > 1 && text.length < 80) {
      setSelectedText(text);
    } else {
      setSelectedText('');
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const pageCount = inBrowser ? docxView.pages : realisticPages.length;
  const isOverBudget = pageBudget > 0 && pageCount > pageBudget;

  if (!template) {
    return (
      <div className="rounded-2xl border p-12 text-center flex flex-col items-center justify-center h-full min-h-[450px]"
        style={{
          backgroundColor: 'var(--bg-card)',
          borderColor: 'var(--border-color)'
        }}>
        <div className="w-12 h-12 rounded-2xl flex items-center justify-center mb-3"
          style={{ backgroundColor: 'var(--color-primary-light)', color: 'var(--color-primary)' }}>
          <FileText className="w-6 h-6 stroke-[1.8]" />
        </div>
        <h4 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          No Document Selected
        </h4>
        <p className="text-xs max-w-xs mt-1" style={{ color: 'var(--text-muted)' }}>
          Upload a Word (.docx) or PDF template to see a real-time live preview with dynamic placeholders.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border flex flex-col h-full overflow-hidden shadow-sm"
      style={{
        backgroundColor: 'var(--bg-card)',
        borderColor: 'var(--border-color)'
      }}>
      
      {/* Preview Header & View Mode Switcher */}
      <div className="p-3 border-b flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{
          backgroundColor: 'var(--bg-subtle)',
          borderColor: 'var(--border-color)'
        }}>
        
        {/* Left: View Mode Pills */}
        <div className="flex items-center space-x-1 p-0.5 rounded-lg border"
          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)' }}>
          <button
            type="button"
            onClick={() => setViewMode('interactive')}
            className={`btn-tactile text-[11px] font-semibold px-2.5 py-1 rounded-md transition-all cursor-pointer ${
              viewMode === 'interactive' ? 'shadow-xs' : 'opacity-70 hover:opacity-100'
            }`}
            style={{
              backgroundColor: viewMode === 'interactive' ? 'var(--color-primary)' : 'transparent',
              color: viewMode === 'interactive' ? '#FFFFFF' : 'var(--text-primary)'
            }}
          >
            Live Markup
          </button>

          <button
            type="button"
            onClick={() => setViewMode('raw')}
            className={`btn-tactile text-[11px] font-semibold px-2.5 py-1 rounded-md transition-all cursor-pointer ${
              viewMode === 'raw' ? 'shadow-xs' : 'opacity-70 hover:opacity-100'
            }`}
            style={{
              backgroundColor: viewMode === 'raw' ? 'var(--color-primary)' : 'transparent',
              color: viewMode === 'raw' ? '#FFFFFF' : 'var(--text-primary)'
            }}
          >
            Raw Template
          </button>

          <button
            type="button"
            onClick={() => setViewMode('realistic')}
            className={`btn-tactile text-[11px] font-semibold px-2.5 py-1 rounded-md transition-all cursor-pointer ${
              viewMode === 'realistic' ? 'shadow-xs' : 'opacity-70 hover:opacity-100'
            }`}
            style={{
              backgroundColor: viewMode === 'realistic' ? 'var(--color-primary)' : 'transparent',
              color: viewMode === 'realistic' ? '#FFFFFF' : 'var(--text-primary)'
            }}
          >
            Page view
          </button>
        </div>

        {/* Center: Page Budget Guard & Active Recipient Badge */}
        <div className="flex items-center gap-2">
          {viewMode === 'realistic' && pageCount > 0 && (
            <div className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold border transition-colors ${
              isOverBudget 
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-400' 
                : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
            }`}>
              {isOverBudget ? <AlertTriangle size={12} /> : <BookmarkCheck size={12} />}
              <span>
                {inBrowser ? 'About ' : ''}{pageCount} of {pageBudget || '∞'} page{pageBudget === 1 ? '' : 's'} {isOverBudget && '(over the limit)'}
              </span>
            </div>
          )}

          {activeLabel && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full truncate max-w-[150px]"
              style={{ backgroundColor: 'var(--color-secondary-light)', color: 'var(--color-secondary)' }}>
              {activeLabel}
            </span>
          )}
        </div>

        {/* Right: Controls */}
        <div className="flex items-center space-x-1.5">
          {viewMode === 'realistic' && (
            <button
              onClick={fetchRealisticPreview}
              disabled={realisticLoading || docxView.status === 'loading'}
              className="p-1 rounded-lg border hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              style={{ borderColor: 'var(--border-color)' }}
              title="Refresh the page view"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${realisticLoading || docxView.status === 'loading' ? 'animate-spin' : ''}`} style={{ color: 'var(--color-primary)' }} />
            </button>
          )}

          {/* Zoom controls */}
          <div className="flex items-center space-x-1 border rounded-lg px-1.5 py-0.5"
            style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-card)' }}>
            <button
              onClick={() => setZoom(prev => Math.max(60, prev - 10))}
              className="p-0.5 hover:text-[var(--color-primary)] transition-colors"
              title="Zoom out"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <span className="text-[10px] font-mono w-7 text-center" style={{ color: 'var(--text-secondary)' }}>
              {zoom}%
            </span>
            <button
              onClick={() => setZoom(prev => Math.min(140, prev + 10))}
              className="p-0.5 hover:text-[var(--color-primary)] transition-colors"
              title="Zoom in"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
          </div>

          {/* Print preview */}
          <button
            onClick={handlePrint}
            className="p-1 rounded-lg border hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            style={{ borderColor: 'var(--border-color)' }}
            title="Print or Save as PDF via browser"
          >
            <Printer className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
          </button>
        </div>
      </div>

      {/* Floating Selection Action: Visual Point-and-Click Placeholder Tagging */}
      {selectedText && (
        <div 
          className="text-xs px-4 py-2 flex items-center justify-between animate-fadeIn shadow-md border-b"
          style={{ 
            backgroundColor: '#00CED1', 
            color: '#021013',
            borderColor: '#00CED1'
          }}
        >
          <div className="flex items-center gap-2 truncate max-w-[280px]">
            <Sparkles size={14} className="shrink-0" />
            <span className="truncate">
              Selected text: <strong>"{selectedText}"</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (onAddCustomFromSelection) onAddCustomFromSelection(selectedText);
              setSelectedText('');
            }}
            className="font-bold flex items-center gap-1.5 px-3 py-1 bg-slate-950 text-white rounded-lg hover:bg-slate-900 transition-transform active:scale-95 cursor-pointer text-[11px]"
          >
            <PlusCircle size={13} className="text-[#00CED1]" />
            Turn into Placeholder
          </button>
        </div>
      )}

      {/* Document Sheet Display */}
      <div 
        onMouseUp={handleTextSelection}
        className="flex-1 overflow-y-auto p-4 md:p-6"
        style={{ backgroundColor: 'var(--bg-main)' }}
      >
        {viewMode === 'interactive' && layoutMode ? (
          /* Placement canvas: the printed page at true aspect ratio, with
             draggable field boxes on top and the live document faint behind. */
          <div className="mx-auto" style={{ maxWidth: '750px', width: '100%' }}>
            <div className="mb-3 flex items-center justify-center gap-2 text-[11px] font-medium" style={{ color: 'var(--color-primary)' }}>
              <LayoutIcon className="w-3.5 h-3.5" />
              <span>Placement mode — drag a box to move it, drag its right edge to resize. Check the result in “Page view”.</span>
            </div>
            <div
              onClick={() => onDeselectField?.()}
              className="relative mx-auto rounded-xl border shadow-md overflow-hidden"
              style={{
                width: '100%',
                aspectRatio: `${1} / ${pageAspect}`,
                backgroundColor: 'var(--bg-card)',
                borderColor: 'var(--border-color)',
                backgroundImage: 'linear-gradient(var(--border-subtle) 1px, transparent 1px), linear-gradient(90deg, var(--border-subtle) 1px, transparent 1px)',
                backgroundSize: '8% 6%',
              }}
            >
              {/* Faint document content for orientation */}
              <div className="absolute inset-0 p-[8%] overflow-hidden pointer-events-none"
                style={{ opacity: 0.35 }}>
                <div className="space-y-2 text-[9px] leading-relaxed [overflow-wrap:anywhere]" style={{ color: 'var(--text-secondary)' }}>
                  <PreviewElements elements={renderedParagraphs} activeSlotId={activeSlotId} onSelectSlot={() => {}} />
                </div>
              </div>
              {/* Margin guide */}
              <div className="absolute pointer-events-none rounded" style={{ inset: '6%', border: '1px dashed var(--border-color)' }} />
              <LayoutOverlay
                fields={layoutFields}
                activeId={activeFieldId}
                onSelect={onSelectField}
                onChange={onChangeField}
                replacements={replacements || {}}
              />
            </div>
          </div>
        ) : viewMode === 'interactive' ? (
          /* Mode 1: Interactive Live Markup Sheet (With User Replacements) */
          <div
            className="mx-auto rounded-xl border p-8 md:p-12 transition-transform shadow-md"
            style={{
              maxWidth: '750px',
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-color)',
              transform: `scale(${zoom / 100})`,
              transformOrigin: 'top center',
              minHeight: '850px'
            }}
          >
            {interactiveLoading && renderedParagraphs.length === 0 ? (
              <div className="flex items-center justify-center py-20 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Sparkles className="w-4 h-4 animate-spin mr-2" />
                <span>Building live preview...</span>
              </div>
            ) : renderedParagraphs.length === 0 ? (
              <div className="text-center py-20 text-xs" style={{ color: 'var(--text-muted)' }}>
                This template is empty. Use “Write into your template” to add text.
              </div>
            ) : (
              <div className={`space-y-3.5 text-xs md:text-sm leading-relaxed [overflow-wrap:anywhere] transition-opacity ${interactiveLoading ? 'opacity-80' : ''}`}
                style={{ color: 'var(--text-primary)' }}>
                <PreviewElements elements={renderedParagraphs} activeSlotId={activeSlotId} onSelectSlot={onSelectSlot} />
              </div>
            )}
          </div>
        ) : viewMode === 'raw' ? (
          /* Mode 2: Raw / Original Template View (Unmodified source document) */
          <div
            className="mx-auto rounded-xl border p-8 md:p-12 transition-transform shadow-md"
            style={{
              maxWidth: '750px',
              backgroundColor: 'var(--bg-card)',
              borderColor: 'var(--border-color)',
              transform: `scale(${zoom / 100})`,
              transformOrigin: 'top center',
              minHeight: '850px'
            }}
          >
            <div className="mb-4 pb-3 border-b flex items-center justify-between" style={{ borderColor: 'var(--border-color)' }}>
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                <span className="text-xs font-bold" style={{ color: 'var(--text-primary)' }}>Original Template Source View</span>
              </div>
              <span className="text-[10px] font-mono text-slate-400 bg-slate-800/80 px-2 py-0.5 rounded">
                Unmodified brackets intact
              </span>
            </div>

            {rawLoading ? (
              <div className="flex items-center justify-center py-20 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Sparkles className="w-4 h-4 animate-spin mr-2" />
                <span>Loading original template...</span>
              </div>
            ) : rawParagraphs.length === 0 ? (
              <div className="text-center py-20 text-xs" style={{ color: 'var(--text-muted)' }}>
                This template has no text yet.
              </div>
            ) : (
              <div className="space-y-3.5 text-xs md:text-sm leading-relaxed [overflow-wrap:anywhere]" style={{ color: 'var(--text-primary)' }}>
                <PreviewElements elements={rawParagraphs} activeSlotId={activeSlotId} onSelectSlot={onSelectSlot} />
              </div>
            )}
          </div>
        ) : (
          /* Mode 3: Page view */
          <div className="flex flex-col items-center space-y-6">
            {inBrowser ? (
              <div ref={docxFrameRef} className="w-full relative">
                {docxView.status === 'error' ? (
                  <PreviewUnavailable url={docxView.url} />
                ) : (
                  <>
                    {docxView.status !== 'ok' && (
                      <div className="py-24 text-center">
                        <RefreshCw className="w-7 h-7 animate-spin mx-auto mb-3" style={{ color: 'var(--color-primary)' }} />
                        <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>Preparing pages…</p>
                      </div>
                    )}
                    <div className="df-docx flex justify-center" style={{ display: docxView.status === 'ok' ? 'flex' : 'none' }}>
                      <div ref={docxHostRef} style={{ zoom: docxView.fit * (zoom / 100) }} />
                    </div>
                    {docxView.status === 'ok' && (
                      <p className="text-[11px] text-center mt-3" style={{ color: 'var(--text-muted)' }}>
                        Page breaks can differ slightly from Word. Download the document for the exact layout.
                      </p>
                    )}
                  </>
                )}
              </div>
            ) : realisticLoading ? (
              <div className="py-24 text-center">
                <RefreshCw className="w-8 h-8 animate-spin mx-auto mb-3" style={{ color: 'var(--color-primary)' }} />
                <p className="text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Preparing pages…
                </p>
              </div>
            ) : realisticFailed && realisticPages.length === 0 ? (
              <PreviewUnavailable />
            ) : realisticPages.length === 0 ? (
              <div className="py-20 text-center">
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  See the document as printed pages.
                </p>
                <button
                  onClick={fetchRealisticPreview}
                  className="btn-tactile mt-3 px-4 py-2 rounded-xl text-xs font-semibold shadow-xs"
                  style={{ backgroundColor: 'var(--color-primary)', color: '#FFFFFF' }}
                >
                  Show pages
                </button>
              </div>
            ) : (
              <>
                {/* Page Navigation */}
                <div className="flex items-center space-x-3 text-xs">
                  <button
                    onClick={() => setCurrentPage(prev => Math.max(0, prev - 1))}
                    disabled={currentPage === 0}
                    className="p-1 rounded border disabled:opacity-30"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                    Page {currentPage + 1} of {realisticPages.length}
                  </span>
                  <button
                    onClick={() => setCurrentPage(prev => Math.min(realisticPages.length - 1, prev + 1))}
                    disabled={currentPage >= realisticPages.length - 1}
                    className="p-1 rounded border disabled:opacity-30"
                    style={{ borderColor: 'var(--border-color)' }}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  {realisticPdfUrl && (
                    <a
                      href={realisticPdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="ml-3 text-[11px] font-semibold flex items-center space-x-1 underline"
                      style={{ color: 'var(--color-primary)' }}
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Open Full PDF</span>
                    </a>
                  )}
                </div>

                {/* Rendered Page Image */}
                <div
                  className="rounded-lg shadow-2xl border overflow-hidden bg-white transition-transform"
                  style={{
                    maxWidth: '850px',
                    transform: `scale(${zoom / 100})`,
                    transformOrigin: 'top center'
                  }}
                >
                  <img
                    src={realisticPages[currentPage]}
                    alt={`Document Page ${currentPage + 1}`}
                    className="w-full h-auto block select-none"
                  />
                </div>
              </>
            )}
          </div>
        )}
      </div>

    </div>
  );
}

function PreviewUnavailable({ url = null }) {
  return (
    <div className="py-20 text-center max-w-sm mx-auto">
      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
        The page view couldn’t load. Download the document to see it.
      </p>
      {url && (
        <a href={url} download="preview.docx"
          className="btn-tactile inline-flex items-center gap-1.5 mt-3 px-4 py-2 rounded-xl text-xs font-semibold"
          style={{ backgroundColor: 'var(--color-primary)', color: 'var(--color-primary-text)' }}>
          <Download className="w-3.5 h-3.5" />Download .docx
        </a>
      )}
    </div>
  );
}
