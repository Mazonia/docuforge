import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  PenLine,
  Bold,
  Italic,
  Heading,
  List,
  ListOrdered,
  Braces,
  Eraser,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  MapPin,
  ScanSearch
} from 'lucide-react';

/**
 * "Write into your template" panel.
 * Lets the user pick a writable space detected in the template (blank letterhead
 * body, gap between paragraphs, start / end of document) and type free text that
 * is placed there using the template's own formatting.
 */
export default function ContentComposer({
  template,
  insertions,
  setInsertions,
  activeSlotId,
  setActiveSlotId,
  focusSignal = 0,
  compact = false,
  onOpenStudio
}) {
  const slots = template?.content_slots || [];
  const placeholders = template?.placeholders || [];
  const textareaRef = useRef(null);
  const [isFieldMenuOpen, setIsFieldMenuOpen] = useState(false);

  const filledCount = slots.filter(s => (insertions[s.id] || '').trim()).length;
  const wantsExpanded = template?.is_blank_body || placeholders.length === 0 || filledCount > 0;
  const [isExpanded, setIsExpanded] = useState(wantsExpanded);

  // Re-evaluate the default open state whenever a new template is loaded.
  useEffect(() => {
    setIsExpanded(template?.is_blank_body || (template?.placeholders || []).length === 0);
  }, [template?.filepath]);

  const activeSlot = useMemo(
    () => slots.find(s => s.id === activeSlotId) || slots.find(s => s.primary) || slots[0],
    [slots, activeSlotId]
  );
  const value = activeSlot ? (insertions[activeSlot.id] || '') : '';

  // Jump here when a "Write here" marker in the preview is clicked.
  useEffect(() => {
    if (!focusSignal) return;
    setIsExpanded(true);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus({ preventScroll: true });
      }
    });
  }, [focusSignal]);

  // Auto-grow the textarea with its content.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, compact ? 120 : 200), 640)}px`;
  }, [value, isExpanded, compact]);

  if (!slots.length) return null;

  const setValue = (next) => {
    if (!activeSlot) return;
    setInsertions(prev => ({ ...prev, [activeSlot.id]: next }));
  };

  const restoreSelection = (start, end) => {
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(start, end);
      }
    });
  };

  const wrapSelection = (marker) => {
    const el = textareaRef.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const selected = value.slice(s, e) || 'text';
    setValue(value.slice(0, s) + marker + selected + marker + value.slice(e));
    restoreSelection(s + marker.length, s + marker.length + selected.length);
  };

  const prefixLines = (makePrefix) => {
    const el = textareaRef.current;
    if (!el) return;
    const { selectionStart: s, selectionEnd: e } = el;
    const lineStart = value.lastIndexOf('\n', s - 1) + 1;
    const nextBreak = value.indexOf('\n', e);
    const lineEnd = nextBreak === -1 ? value.length : nextBreak;
    const lines = value.slice(lineStart, lineEnd).split('\n');
    const updated = lines
      .map((line) => line.replace(/^(#{1,3}\s+|[-*•]\s+|\d{1,3}[.)]\s+)/, ''))
      .map((line, i) => makePrefix(i) + line)
      .join('\n');
    setValue(value.slice(0, lineStart) + updated + value.slice(lineEnd));
    restoreSelection(lineStart, lineStart + updated.length);
  };

  const insertAtCursor = (text) => {
    const el = textareaRef.current;
    const s = el ? el.selectionStart : value.length;
    const e = el ? el.selectionEnd : value.length;
    setValue(value.slice(0, s) + text + value.slice(e));
    restoreSelection(s + text.length, s + text.length);
    setIsFieldMenuOpen(false);
  };

  const words = value.trim() ? value.trim().split(/\s+/).length : 0;
  const isBlank = template?.is_blank_body;

  const toolbarButton = (title, Icon, onClick, label) => (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="h-7 min-w-7 px-1.5 rounded-md flex items-center justify-center gap-1 text-[11px] font-semibold transition-colors cursor-pointer hover:bg-[var(--color-primary-light)]"
      style={{ color: 'var(--text-secondary)' }}
    >
      <Icon className="w-3.5 h-3.5" />
      {label && <span>{label}</span>}
    </button>
  );

  return (
    <div
      className="rounded-2xl border shadow-xs overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-card)',
        borderColor: isExpanded ? 'var(--color-primary)' : 'var(--border-color)'
      }}
    >
      {/* Header */}
      <button
        type="button"
        onClick={() => setIsExpanded(v => !v)}
        className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left cursor-pointer"
      >
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--color-primary-light)', color: 'var(--color-primary)' }}>
            <PenLine className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <h4 className="font-semibold text-sm" style={{ color: 'var(--text-primary)' }}>
              Write into your template
            </h4>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {isBlank
                ? 'This template has no body text yet. Type below and it is placed inside the letterhead in the template’s own font and spacing.'
                : `${slots.length} writable space${slots.length === 1 ? '' : 's'} found. Pick one (or click “Write here” in the preview) and type. Your text takes on the template’s formatting.`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {filledCount > 0 && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1"
              style={{ backgroundColor: 'var(--color-secondary-light)', color: 'var(--color-secondary)' }}>
              <CheckCircle2 className="w-3 h-3" />
              {filledCount} filled
            </span>
          )}
          {isExpanded
            ? <ChevronUp className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
            : <ChevronDown className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />}
        </div>
      </button>

      {isExpanded && (
        <div className="px-5 pb-5 space-y-3">
          {/* Where to insert */}
          {slots.length > 1 && (
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider mb-1.5" style={{ color: 'var(--text-secondary)' }}>
                Insert at
              </label>
              <div className="relative">
                <MapPin className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: 'var(--color-primary)' }} />
                <select
                  value={activeSlot?.id || ''}
                  onChange={(e) => setActiveSlotId(e.target.value)}
                  className="w-full text-xs pl-8 pr-3 py-2.5 rounded-xl border focus:outline-none cursor-pointer"
                  style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)', color: 'var(--text-primary)' }}
                >
                  {slots.map(s => (
                    <option key={s.id} value={s.id}>
                      {(insertions[s.id] || '').trim() ? '✓ ' : ''}{s.label}{s.primary ? '  (suggested)' : ''}
                    </option>
                  ))}
                </select>
              </div>
              {activeSlot?.hint && (
                <p className="text-[11px] mt-1" style={{ color: 'var(--text-muted)' }}>{activeSlot.hint}</p>
              )}
            </div>
          )}

          {/* Editor */}
          <div className="rounded-xl border focus-within:border-[var(--color-primary)] transition-colors"
            style={{ backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' }}>
            <div className="flex flex-wrap items-center gap-0.5 px-2 py-1.5 border-b" style={{ borderColor: 'var(--border-color)' }}>
              {toolbarButton('Bold (**text**)', Bold, () => wrapSelection('**'))}
              {toolbarButton('Italic (*text*)', Italic, () => wrapSelection('*'))}
              {toolbarButton('Heading (# )', Heading, () => prefixLines(() => '## '))}
              {toolbarButton('Bulleted list (- )', List, () => prefixLines(() => '- '))}
              {toolbarButton('Numbered list (1. )', ListOrdered, () => prefixLines(i => `${i + 1}. `))}
              {placeholders.length > 0 && (
                <div className="relative">
                  {toolbarButton('Insert a fill-in field', Braces, () => setIsFieldMenuOpen(v => !v), 'Field')}
                  {isFieldMenuOpen && (
                    <div className="absolute z-20 mt-1 left-0 w-64 max-h-60 overflow-y-auto rounded-xl border shadow-lg p-1"
                      style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)' }}>
                      {placeholders.filter(p => p.type !== 'clause').map(p => (
                        <button
                          key={p.raw}
                          type="button"
                          onClick={() => insertAtCursor(p.raw)}
                          className="w-full text-left text-xs px-2.5 py-1.5 rounded-lg truncate cursor-pointer hover:bg-[var(--color-primary-light)]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <span className="font-mono">{p.raw}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="flex-1" />
              {onOpenStudio && value.trim().split(/\s+/).length >= 40 &&
                toolbarButton('Check for AI writing and humanize this text', ScanSearch, () => onOpenStudio(value, activeSlot.id), 'AI check')}
              {value && toolbarButton('Clear this space', Eraser, () => setValue(''), 'Clear')}
            </div>
            <textarea
              ref={textareaRef}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              spellCheck
              placeholder={isBlank
                ? 'Dear [Client Name],\n\nType your letter, memo or proposal here…\n\nUse a blank line between paragraphs, **bold**, *italic*, # headings, - bullets and 1. numbered lists.'
                : 'Type the text to place here…\n\nTip: type [Field Name] anywhere to create a fill-in field for each document.'}
              className="w-full text-sm leading-relaxed px-3.5 py-3 bg-transparent resize-none focus:outline-none"
              style={{ color: 'var(--text-primary)', minHeight: compact ? 120 : 200 }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span>
              <code className="font-mono">**bold**</code> · <code className="font-mono">*italic*</code> · <code className="font-mono"># Heading</code> · <code className="font-mono">- bullet</code> · <code className="font-mono">1. item</code> · <code className="font-mono">[Field]</code>
            </span>
            <span>{words} word{words === 1 ? '' : 's'}</span>
          </div>

          {/* Other filled spaces */}
          {filledCount > 0 && slots.length > 1 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {slots.filter(s => (insertions[s.id] || '').trim()).map(s => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setActiveSlotId(s.id)}
                  className="text-[11px] px-2.5 py-1 rounded-lg border truncate max-w-full cursor-pointer"
                  style={{
                    backgroundColor: s.id === activeSlot?.id ? 'var(--color-primary-light)' : 'var(--bg-subtle)',
                    borderColor: s.id === activeSlot?.id ? 'var(--color-primary)' : 'var(--border-color)',
                    color: 'var(--text-secondary)'
                  }}
                  title={s.label}
                >
                  ✓ {s.label.length > 48 ? `${s.label.slice(0, 46)}…` : s.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
