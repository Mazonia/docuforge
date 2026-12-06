import React, { useState, useRef } from 'react';
import {
  LayoutTemplate, Plus, Trash2, Wand2, ChevronDown, ChevronUp,
  AlignLeft, AlignCenter, AlignRight, Braces, Hash, Barcode,
  CalendarDays, MapPin, Type, Eye, EyeOff, X,
} from 'lucide-react';
import { FIELD_KINDS, FIELD_KIND_ORDER, makeField, suggestLayout } from '../layout';

const ICONS = { Hash, Barcode, CalendarDays, MapPin, AlignLeft, Type };

/**
 * "Layout & placement" panel. Lets the user decide where the reference, serial,
 * date, address, body box or any custom text sits on the page — DocuForge
 * proposes positions automatically, and everything can be dragged in the
 * preview or fine-tuned here.
 */
export default function LayoutPanel({
  template,
  fields,
  setFields,
  activeId,
  setActiveId,
  layoutMode,
  setLayoutMode,
}) {
  const [isExpanded, setIsExpanded] = useState(true);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [fieldMenuOpen, setFieldMenuOpen] = useState(false);
  const textRef = useRef(null);
  const placeholders = (template?.placeholders || []).filter((p) => p.type !== 'clause');

  const active = fields.find((f) => f.id === activeId) || null;

  const addField = (kind) => {
    const f = makeField(kind);
    setFields((prev) => [...prev, f]);
    setActiveId(f.id);
    setAddMenuOpen(false);
    setLayoutMode(true);
  };

  const updateActive = (patch) => {
    if (!active) return;
    setFields((prev) => prev.map((f) => (f.id === active.id ? { ...f, ...patch } : f)));
  };

  const removeField = (id) => {
    setFields((prev) => prev.filter((f) => f.id !== id));
    if (activeId === id) setActiveId(null);
  };

  const autoArrange = () => {
    const suggested = suggestLayout(template);
    setFields(suggested);
    setActiveId(suggested[0]?.id || null);
    setLayoutMode(true);
  };

  const insertPlaceholder = (raw) => {
    const el = textRef.current;
    const text = active?.text || '';
    const s = el ? el.selectionStart : text.length;
    const e = el ? el.selectionEnd : text.length;
    updateActive({ text: text.slice(0, s) + raw + text.slice(e) });
    setFieldMenuOpen(false);
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(s + raw.length, s + raw.length); } });
  };

  const alignBtn = (val, Icon) => (
    <button
      type="button"
      onClick={() => updateActive({ align: val })}
      className="flex-1 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer"
      style={{
        backgroundColor: active?.align === val ? 'var(--color-primary)' : 'var(--bg-subtle)',
        color: active?.align === val ? '#04171b' : 'var(--text-secondary)',
      }}
      title={`Align ${val}`}
    >
      <Icon className="w-3.5 h-3.5" />
    </button>
  );

  return (
    <div className="rounded-2xl border shadow-xs overflow-hidden"
      style={{ backgroundColor: 'var(--bg-card)', borderColor: layoutMode ? 'var(--color-primary)' : 'var(--border-color)' }}>

      {/* Header */}
      <div className="w-full px-5 py-4 flex items-center justify-between gap-3">
        <button type="button" onClick={() => setIsExpanded((v) => !v)} className="flex items-start gap-3 min-w-0 text-left cursor-pointer">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--color-primary-light)', color: 'var(--color-primary)' }}>
            <LayoutTemplate className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <h4 className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>Layout &amp; placement</h4>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              Place references, serials, dates &amp; text blocks anywhere on the page. Drag them in the preview.
            </p>
          </div>
        </button>
        <div className="flex items-center gap-2 shrink-0">
          {fields.length > 0 && (
            <button
              type="button"
              onClick={() => setLayoutMode((v) => !v)}
              className="btn-tactile text-[10px] font-bold px-2.5 py-1.5 rounded-lg border flex items-center gap-1 cursor-pointer"
              style={{
                backgroundColor: layoutMode ? 'var(--color-primary)' : 'var(--bg-subtle)',
                borderColor: layoutMode ? 'var(--color-primary)' : 'var(--border-color)',
                color: layoutMode ? '#04171b' : 'var(--text-secondary)',
              }}
              title="Toggle draggable field boxes in the preview"
            >
              {layoutMode ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              {layoutMode ? 'Placing' : 'Place'}
            </button>
          )}
          <button type="button" onClick={() => setIsExpanded((v) => !v)} className="cursor-pointer">
            {isExpanded ? <ChevronUp className="w-4 h-4" style={{ color: 'var(--text-muted)' }} /> : <ChevronDown className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />}
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="px-5 pb-5 space-y-3">
          {/* Add / auto-arrange toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <button
                type="button"
                onClick={() => setAddMenuOpen((v) => !v)}
                className="btn-tactile text-xs font-semibold px-3 py-2 rounded-xl border flex items-center gap-1.5 cursor-pointer"
                style={{ backgroundColor: 'var(--color-primary-light)', borderColor: 'var(--color-primary)', color: 'var(--color-primary)' }}
              >
                <Plus className="w-3.5 h-3.5" /> Add field
              </button>
              {addMenuOpen && (
                <div className="absolute z-30 mt-1 left-0 w-60 rounded-xl border shadow-lg p-1"
                  style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)' }}>
                  {FIELD_KIND_ORDER.map((kind) => {
                    const spec = FIELD_KINDS[kind];
                    const Icon = ICONS[spec.icon] || Type;
                    return (
                      <button key={kind} type="button" onClick={() => addField(kind)}
                        className="w-full text-left px-2.5 py-2 rounded-lg flex items-center gap-2.5 cursor-pointer hover:bg-[var(--color-primary-light)]">
                        <Icon className="w-4 h-4 shrink-0" style={{ color: 'var(--color-primary)' }} />
                        <span>
                          <span className="block text-xs font-semibold" style={{ color: 'var(--text-primary)' }}>{spec.name}</span>
                          <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>{spec.blurb}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={autoArrange}
              className="btn-tactile text-xs font-semibold px-3 py-2 rounded-xl border flex items-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)', color: 'var(--text-secondary)' }}
              title="Let DocuForge place a reference and date automatically"
            >
              <Wand2 className="w-3.5 h-3.5" /> Auto-arrange
            </button>

            {fields.length > 0 && (
              <button
                type="button"
                onClick={() => { setFields([]); setActiveId(null); }}
                className="btn-tactile text-xs font-medium px-3 py-2 rounded-xl border flex items-center gap-1.5 cursor-pointer"
                style={{ backgroundColor: 'transparent', borderColor: 'var(--border-color)', color: 'var(--text-muted)' }}
              >
                <X className="w-3.5 h-3.5" /> Clear
              </button>
            )}
          </div>

          {fields.length === 0 ? (
            <div className="rounded-xl border border-dashed px-4 py-6 text-center" style={{ borderColor: 'var(--border-color)' }}>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                No placed fields yet. Add a reference, serial or date — or hit <span className="font-semibold">Auto-arrange</span> and drag it where you like.
              </p>
            </div>
          ) : (
            <>
              {/* Field chips */}
              <div className="flex flex-wrap gap-1.5">
                {fields.map((f) => (
                  <button key={f.id} type="button" onClick={() => { setActiveId(f.id); setLayoutMode(true); }}
                    className="text-[11px] px-2.5 py-1 rounded-lg border flex items-center gap-1.5 max-w-full cursor-pointer"
                    style={{
                      backgroundColor: f.id === activeId ? 'var(--color-primary-light)' : 'var(--bg-subtle)',
                      borderColor: f.id === activeId ? 'var(--color-primary)' : 'var(--border-color)',
                      color: 'var(--text-secondary)',
                    }}>
                    <span className="font-semibold capitalize">{f.kind}</span>
                    <span className="truncate max-w-[120px] opacity-70">{f.label || f.text || ''}</span>
                  </button>
                ))}
              </div>

              {/* Active field editor */}
              {active && (
                <div className="rounded-xl border p-3 space-y-3" style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider capitalize" style={{ color: 'var(--color-primary)' }}>
                      {active.kind} field
                    </span>
                    <button type="button" onClick={() => removeField(active.id)}
                      className="text-[11px] font-semibold flex items-center gap-1 cursor-pointer text-rose-500 hover:text-rose-600">
                      <Trash2 className="w-3.5 h-3.5" /> Remove
                    </button>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: 'var(--text-secondary)' }}>Label (optional, bold)</label>
                    <input
                      type="text"
                      value={active.label}
                      onChange={(e) => updateActive({ label: e.target.value })}
                      placeholder="e.g. Our Ref:"
                      className="w-full text-xs px-3 py-2 rounded-lg border focus:outline-none"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>Text</label>
                      {placeholders.length > 0 && (
                        <div className="relative">
                          <button type="button" onClick={() => setFieldMenuOpen((v) => !v)}
                            className="text-[10px] font-semibold flex items-center gap-1 cursor-pointer" style={{ color: 'var(--color-primary)' }}>
                            <Braces className="w-3 h-3" /> Insert field
                          </button>
                          {fieldMenuOpen && (
                            <div className="absolute z-30 mt-1 right-0 w-56 max-h-52 overflow-y-auto rounded-xl border shadow-lg p-1"
                              style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)' }}>
                              {placeholders.map((p) => (
                                <button key={p.raw} type="button" onClick={() => insertPlaceholder(p.raw)}
                                  className="w-full text-left text-xs px-2.5 py-1.5 rounded-lg truncate cursor-pointer hover:bg-[var(--color-primary-light)]"
                                  style={{ color: 'var(--text-primary)' }}>
                                  <span className="font-mono">{p.raw}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    <textarea
                      ref={textRef}
                      value={active.text}
                      onChange={(e) => updateActive({ text: e.target.value })}
                      rows={active.kind === 'address' || active.kind === 'body' ? 4 : 2}
                      placeholder="Type text, or insert a [Field]…"
                      className="w-full text-xs px-3 py-2 rounded-lg border focus:outline-none resize-none leading-relaxed"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
                    />
                    <p className="text-[10px] mt-1" style={{ color: 'var(--text-muted)' }}>
                      Use <code className="font-mono">[Field]</code> tokens to pull values from the form / batch grid.
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex-1">
                      <label className="block text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: 'var(--text-secondary)' }}>Alignment</label>
                      <div className="flex gap-1">
                        {alignBtn('left', AlignLeft)}
                        {alignBtn('center', AlignCenter)}
                        {alignBtn('right', AlignRight)}
                      </div>
                    </div>
                    <div className="w-20">
                      <label className="block text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: 'var(--text-secondary)' }}>Font pt</label>
                      <input
                        type="number" min="6" max="48"
                        value={active.fontSize || ''}
                        onChange={(e) => updateActive({ fontSize: e.target.value ? Number(e.target.value) : null })}
                        placeholder="auto"
                        className="w-full text-xs px-2 py-2 rounded-lg border focus:outline-none"
                        style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {[['xPct', 'X %'], ['yPct', 'Y %'], ['wPct', 'Width %']].map(([key, label]) => (
                      <div key={key}>
                        <label className="block text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: 'var(--text-secondary)' }}>{label}</label>
                        <input
                          type="number" min="0" max="100"
                          value={Math.round(active[key])}
                          onChange={(e) => updateActive({ [key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
                          className="w-full text-xs px-2 py-2 rounded-lg border focus:outline-none"
                          style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
