import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScanSearch, Feather, Gauge, X, Upload, Copy, Check, ArrowRight, AlertTriangle, Info, Undo2, FileInput, Pencil } from 'lucide-react';
import { useToast } from './ToastProvider';
import { detect, gradeUnits, loadModel, rateText, LEVELS } from '../aiText/detector';
import { humanize, applyEdits, writerNotes } from '../aiText/humanizer';
import { locateAll, unitSpan, replaceSpan } from '../aiText/locate';
import { readFileText } from '../aiText/extract';
import { countWords, MIN_WORDS } from '../aiText/features';
import report from '../aiText/report.json';

/**
 * AI Detector & Humanizer: checks text for AI writing and rewrites formulaic prose.
 * Both run on this device; the text is never uploaded.
 */

const TONE = {
  strong: { fg: '#DC2626', bg: 'rgba(220, 38, 38, 0.14)' },
  some: { fg: '#D97706', bg: 'rgba(217, 119, 6, 0.14)' },
  unclear: { fg: 'var(--text-secondary)', bg: 'transparent' },
  human: { fg: '#059669', bg: 'rgba(5, 150, 105, 0.12)' },
};

const card = { backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-color)' };
const subtle = { backgroundColor: 'var(--bg-subtle)', borderColor: 'var(--border-color)' };
const primary = { color: 'var(--text-primary)' };
const secondary = { color: 'var(--text-secondary)' };
const muted = { color: 'var(--text-muted)' };
const solid = { backgroundColor: 'var(--color-primary)', color: 'var(--color-primary-text)' };

// The body mounts only while the studio is open, so its state starts fresh each time.
export default function WritingStudio(props) {
  return props.isOpen ? <StudioBody {...props} /> : null;
}

function StudioBody({ onClose, initialText = '', initialTab = 'check', onApply, applyLabel = 'Use this text' }) {
  const { addToast } = useToast();
  const [tab, setTab] = useState(initialTab);
  const [text, setText] = useState(initialText);
  const [model, setModel] = useState(null);
  const [modelError, setModelError] = useState('');
  const [isReading, setIsReading] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    let alive = true;
    loadModel().then((m) => alive && setModel(m)).catch((e) => alive && setModelError(e.message));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const openFile = async (file) => {
    if (!file) return;
    setIsReading(true);
    try {
      const t = await readFileText(file);
      if (!t.trim()) throw new Error('No text found. If this is a scanned document, it contains pictures of words, which cannot be read.');
      setText(t);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setIsReading(false);
    }
  };

  const copy = async (value) => {
    try {
      await navigator.clipboard.writeText(value);
      addToast('Copied.', 'success');
    } catch {
      addToast('Your browser blocked copying. Select the text and press Ctrl+C.', 'warning');
    }
  };

  const tabs = [
    ['check', 'Check for AI', ScanSearch],
    ['humanize', 'Humanize', Feather],
    ['accuracy', 'How accurate is this?', Gauge],
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm animate-fadeIn flex items-stretch sm:items-center justify-center sm:p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label="AI Detector and Humanizer"
        className="w-full max-w-6xl sm:h-[92vh] sm:rounded-2xl border shadow-2xl flex flex-col overflow-hidden" style={card}>
        <div className="flex items-center justify-between gap-3 px-5 pt-4">
          <div>
            <h3 className="text-base font-bold" style={primary}>AI Detector &amp; Humanizer</h3>
            <p className="text-xs" style={muted}>Your text stays on this device.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-2 rounded-lg cursor-pointer hover:bg-[var(--bg-subtle)]" style={secondary}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex gap-1 px-4 mt-2 border-b overflow-x-auto" style={{ borderColor: 'var(--border-color)' }} role="tablist">
          {tabs.map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
              className="text-xs px-3 py-2.5 border-b-2 flex items-center gap-2 cursor-pointer whitespace-nowrap font-semibold"
              style={{ color: tab === id ? 'var(--color-primary)' : 'var(--text-secondary)', borderColor: tab === id ? 'var(--color-primary)' : 'transparent' }}>
              <Icon className="w-3.5 h-3.5" />{label}
            </button>
          ))}
        </div>

        <input ref={fileRef} type="file" accept=".docx,.pdf,.txt,.md" className="hidden"
          onChange={(e) => { openFile(e.target.files?.[0]); e.target.value = ''; }} />

        <div className="flex-1 overflow-y-auto p-5">
          {modelError && <Notice tone="strong" icon={AlertTriangle}>{modelError} Reload the page and try again.</Notice>}
          {tab === 'check' && (
            <CheckTab model={model} text={text} setText={setText} onOpenFile={() => fileRef.current?.click()} isReading={isReading}
              onHumanize={() => setTab('humanize')} />
          )}
          {tab === 'humanize' && (
            <HumanizeTab model={model} text={text} setText={setText} onOpenFile={() => fileRef.current?.click()} isReading={isReading}
              onCopy={copy} onApply={onApply && ((t) => { onApply(t); onClose(); })} applyLabel={applyLabel} />
          )}
          {tab === 'accuracy' && <AccuracyTab />}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------

function Notice({ tone = 'unclear', icon: Icon = Info, children }) {
  return (
    <div className="rounded-xl border p-3 mb-3 text-xs flex gap-2.5 leading-relaxed" style={{ ...subtle, ...secondary }}>
      <Icon className="w-4 h-4 shrink-0 mt-0.5" style={{ color: TONE[tone].fg }} />
      <div>{children}</div>
    </div>
  );
}

function Editor({ text, setText, onOpenFile, isReading, children }) {
  const words = countWords(text);
  return (
    <div className="flex flex-col h-full min-h-[320px]">
      <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label="Text to check"
        placeholder={`Paste at least ${MIN_WORDS} words of English prose here, or open a Word, PDF or text file. A few hundred words gives a more reliable answer.`}
        className="flex-1 min-h-[280px] w-full rounded-xl border p-3.5 text-sm leading-relaxed resize-none focus:outline-none focus:border-[var(--color-primary)]"
        style={{ ...subtle, ...primary }} />
      <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
        <div className="flex items-center gap-2">
          <button type="button" onClick={onOpenFile} disabled={isReading}
            className="btn-tactile text-xs font-semibold px-3 py-2 rounded-xl border flex items-center gap-1.5 cursor-pointer" style={{ ...card, ...primary }}>
            <Upload className="w-3.5 h-3.5" />{isReading ? 'Reading…' : 'Open file'}
          </button>
          <span className="text-xs" style={muted}>{words.toLocaleString()} word{words === 1 ? '' : 's'}</span>
        </div>
        {children}
      </div>
    </div>
  );
}

function RateBar({ label, rate, color }) {
  const shown = rate <= 0.001 ? 'under 0.1%' : rate < 0.1 ? `${(rate * 100).toFixed(1)}%` : `${Math.round(rate * 100)}%`;
  return (
    <div>
      <div className="flex justify-between gap-3 text-xs mb-1" style={secondary}>
        <span>{label}</span><span className="font-semibold tabular-nums" style={primary}>{shown}</span>
      </div>
      <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--bg-subtle)' }}>
        <div className="h-full rounded-full" style={{ width: `${Math.max(rate * 100, 0.8)}%`, backgroundColor: color }} />
      </div>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <section className="rounded-xl border p-4" style={card}>
      <h4 className="text-xs font-bold mb-2" style={primary}>{title}</h4>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Check for AI
// ---------------------------------------------------------------------------

const MODES = [
  ['passage', 'Passages', 'Marks blocks of about 180 words.'],
  ['paragraph', 'Paragraphs', 'One mark per paragraph. Short ones are judged with the text around them.'],
  ['sentence', 'Sentences', 'One mark per sentence, each judged with the sentences around it.'],
];

function CheckTab({ model, text, setText, onOpenFile, isReading, onHumanize }) {
  const [checked, setChecked] = useState(null); // { text, result }
  const [mode, setMode] = useState('passage');
  const [show, setShow] = useState(() => new Set(['strong', 'some', 'unclear', 'human']));
  const [selected, setSelected] = useState(null); // index into units
  const result = checked && checked.text === text ? checked.result : null;

  const run = () => { setSelected(null); setChecked({ text, result: detect(model, text) }); };

  const units = useMemo(() => (result?.status === 'ok' ? gradeUnits(model, result, mode) : []), [model, result, mode]);
  const spans = useMemo(() => (result?.status === 'ok' ? locateAll(checked.text, result.sentences) : []), [result, checked]);

  const changeMode = (m) => { setMode(m); setSelected(null); };
  const toggleLevel = (k) => setShow((prev) => {
    const next = new Set(prev);
    if (next.has(k)) next.delete(k); else next.add(k);
    return next.size ? next : prev; // never hide everything
  });

  const selectedUnit = selected != null ? units[selected] : null;
  const selectedSpan = selectedUnit ? unitSpan(spans, selectedUnit.sentences) : null;
  const selectedSlice = selectedSpan ? checked.text.slice(selectedSpan[0], selectedSpan[1]) : '';

  // Replace one unit in the raw text with new wording, then check again.
  const applyUnit = (newText) => {
    if (!selectedSpan) return;
    const raw = replaceSpan(checked.text, selectedSpan, newText);
    setSelected(null);
    setText(raw);
    setChecked({ text: raw, result: detect(model, raw) });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 lg:h-full">
      <div className="min-h-0">
        {result?.status === 'ok'
          ? <MarkedText result={result} units={units} mode={mode} setMode={changeMode} show={show} toggleLevel={toggleLevel}
              selected={selected} onSelect={setSelected} onEdit={() => { setSelected(null); setChecked(null); }} />
          : (
            <Editor text={text} setText={setText} onOpenFile={onOpenFile} isReading={isReading}>
              <button type="button" onClick={run} disabled={!model || !text.trim()}
                className="btn-tactile text-xs font-bold px-5 py-2.5 rounded-xl flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed" style={solid}>
                <ScanSearch className="w-4 h-4" />{model ? 'Check text' : 'Loading…'}
              </button>
            </Editor>
          )}
      </div>
      <div className="space-y-3 lg:overflow-y-auto min-h-0" aria-live="polite">
        {!result && (
          <div className="rounded-xl border p-5 text-xs leading-relaxed space-y-2" style={{ ...subtle, ...secondary }}>
            <p className="font-semibold text-sm" style={primary}>What you’ll get</p>
            <p>A verdict, with how often human writing and AI writing score the same way in tests. The text is marked part by part, so a document that mixes both shows where.</p>
            <p>No detector can prove who wrote something. Don’t use this alone to accuse anyone.</p>
          </div>
        )}
        {result && result.status !== 'ok' && <Refusal result={result} />}
        {result?.status === 'ok' && selectedUnit && (
          <UnitPanel unit={selectedUnit} slice={selectedSlice} canApply={!!selectedSpan} onApply={applyUnit} onClose={() => setSelected(null)} />
        )}
        {result?.status === 'ok' && !selectedUnit && <Verdict result={result} onHumanize={onHumanize} />}
      </div>
    </div>
  );
}

function UnitPanel({ unit, slice, canApply, onApply, onClose }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(slice);
  const tone = TONE[unit.level];
  const hz = useMemo(() => humanize(slice, { strength: 'balanced' }), [slice]);
  const rewritten = useMemo(() => applyEdits(hz), [hz]);
  const noun = unit.sentences.length > 1 ? 'passage' : 'sentence';

  return (
    <section className="rounded-xl border p-4 space-y-3" style={{ ...card, borderLeft: `4px solid ${tone.fg}` }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-base font-bold" style={{ color: tone.fg }}>{LEVELS[unit.level].label}</p>
          <p className="text-[11px] mt-0.5" style={muted}>
            This {noun}, {unit.words} words{unit.withContext ? ', judged together with the text around it' : ''}.
          </p>
        </div>
        <button type="button" onClick={onClose} className="text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0" style={{ color: 'var(--color-primary)' }}>
          <Undo2 className="w-3.5 h-3.5" />Back
        </button>
      </div>

      {editing ? (
        <>
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} aria-label="Edit this part"
            className="w-full min-h-[160px] rounded-xl border p-3 text-sm leading-relaxed resize-y focus:outline-none focus:border-[var(--color-primary)]" style={{ ...subtle, ...primary }} />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onApply(draft)} disabled={!canApply || !draft.trim() || draft === slice}
              className="btn-tactile text-xs font-bold px-4 py-2 rounded-xl flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed" style={solid}>
              <Check className="w-3.5 h-3.5" />Save and re-check
            </button>
            <button type="button" onClick={() => setEditing(false)} className="text-xs font-semibold px-4 py-2 rounded-xl border cursor-pointer" style={{ ...card, ...primary }}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <div className="rounded-lg border p-3 text-sm leading-relaxed" style={{ ...subtle, ...primary }}>{slice}</div>
          {hz.edits.length > 0 && (
            <>
              <p className="text-[11px] font-semibold" style={secondary}>Suggested rewrite</p>
              <div className="rounded-lg border p-3 text-sm leading-relaxed" style={{ ...subtle, ...primary }}>{rewritten}</div>
            </>
          )}
          {!canApply && <p className="text-[11px]" style={muted}>This part can’t be located for editing in the text as typed. Edit it in the box on the left instead.</p>}
          <div className="flex flex-wrap gap-2">
            {hz.edits.length > 0 && (
              <button type="button" onClick={() => onApply(rewritten)} disabled={!canApply}
                className="btn-tactile text-xs font-bold px-4 py-2 rounded-xl flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed" style={solid}>
                <Feather className="w-3.5 h-3.5" />Use the rewrite
              </button>
            )}
            <button type="button" onClick={() => { setDraft(slice); setEditing(true); }} disabled={!canApply}
              className="btn-tactile text-xs font-semibold px-4 py-2 rounded-xl border flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed" style={{ ...card, ...primary }}>
              <Pencil className="w-3.5 h-3.5" />Edit by hand
            </button>
          </div>
          {hz.edits.length === 0 && (
            <p className="text-[11px]" style={muted}>No stock wording to swap here. If this reads like AI, rewrite it in your own words with details only you know.</p>
          )}
        </>
      )}
    </section>
  );
}

function Refusal({ result }) {
  return (
    <Notice tone="some" icon={AlertTriangle}>
      <p className="font-semibold text-sm mb-1" style={primary}>{result.status === 'short' ? 'Not enough text to judge' : 'This doesn’t look like English prose'}</p>
      {result.status === 'short'
        ? `The detector needs at least ${result.minWords} words of full sentences and found ${result.words}. Headings, lists of fragments and references don’t count.`
        : 'The detector was trained on English only, so any answer here would be a guess.'}
    </Notice>
  );
}

function MarkedText({ result, units, mode, setMode, show, toggleLevel, selected, onSelect, onEdit }) {
  const levelOf = new Map();
  const counts = { strong: 0, some: 0, unclear: 0, human: 0 };
  units.forEach((u, n) => {
    counts[u.level] = (counts[u.level] || 0) + 1;
    u.sentences.forEach((i) => levelOf.set(i, { level: u.level, words: u.words, withContext: u.withContext, n }));
  });
  const paras = [];
  result.sentences.forEach((s, i) => {
    const last = paras[paras.length - 1];
    if (last && last.id === s.para) last.items.push([s, i]); else paras.push({ id: s.para, items: [[s, i]] });
  });
  return (
    <div className="flex flex-col h-full">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex rounded-xl border p-0.5" style={subtle} role="radiogroup" aria-label="What to mark">
          {MODES.map(([id, label, hint]) => (
            <button key={id} type="button" role="radio" aria-checked={mode === id} title={hint} onClick={() => setMode(id)}
              className="text-[11px] font-semibold px-2.5 py-1 rounded-lg cursor-pointer"
              style={mode === id ? solid : { color: 'var(--text-secondary)' }}>{label}</button>
          ))}
        </div>
        <button type="button" onClick={onEdit} className="text-xs font-semibold flex items-center gap-1.5 cursor-pointer" style={{ color: 'var(--color-primary)' }}>
          <Undo2 className="w-3.5 h-3.5" />Edit text
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5 mb-2">
        {Object.entries(LEVELS).map(([k, l]) => {
          const on = show.has(k);
          return (
            <button key={k} type="button" onClick={() => toggleLevel(k)} aria-pressed={on}
              title={on ? `Hide ${l.short.toLowerCase()}` : `Show ${l.short.toLowerCase()}`}
              className="text-[11px] px-2 py-1 rounded-lg border flex items-center gap-1.5 cursor-pointer"
              style={on ? { backgroundColor: TONE[k].bg, borderColor: TONE[k].fg, color: 'var(--text-primary)' } : { ...subtle, ...secondary, opacity: 0.55 }}>
              <span className="w-2.5 h-2.5 rounded" style={{ backgroundColor: TONE[k].fg }} />
              {l.short}<span className="font-semibold tabular-nums">{counts[k] || 0}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 rounded-xl border p-4 text-sm leading-loose lg:overflow-y-auto space-y-3" style={{ ...subtle, ...primary }}>
        {paras.map((p) => (
          <p key={p.id}>
            {p.items.map(([s, i]) => {
              const lv = levelOf.get(i);
              if (!lv) return <span key={i}>{s.text}{' '}</span>;
              const visible = show.has(lv.level);
              const isSel = selected === lv.n;
              return (
                <span key={i} role="button" tabIndex={0} onClick={() => onSelect(lv.n)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(lv.n); } }}
                  title={`${LEVELS[lv.level].label} — ${lv.words} words. Click to humanize or edit this part.`}
                  className="rounded px-0.5 cursor-pointer transition-opacity"
                  style={{
                    backgroundColor: visible ? TONE[lv.level].bg : 'transparent',
                    opacity: visible ? 1 : 0.4,
                    outline: isSel ? `2px solid ${TONE[lv.level].fg}` : 'none',
                    boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone',
                  }}>{s.text}{' '}</span>
              );
            })}
          </p>
        ))}
      </div>
      <p className="text-[11px] mt-2" style={muted}>
        Use the chips to show only certain marks. Click any marked part to humanize or edit just that part. Headings and reference lists are left out.
      </p>
    </div>
  );
}

function verdictSentence(r) {
  if (r.level === 'strong' || r.level === 'some') return `In tests, ${rateText(r.humanRate)} human-written passages this length scored this high.`;
  if (r.level === 'human') return `In tests, ${rateText(1 - r.aiRate)} AI-written passages this length scored this low. Newer models and heavily edited AI text can read this way too.`;
  return `Both human and AI writing often score like this: ${rateText(r.humanRate)} human passages and ${rateText(r.aiRate)} AI passages score this high or higher.`;
}

function Verdict({ result, onHumanize }) {
  const tone = TONE[result.level];
  const { invisible, lookalikes } = result.characters;
  const top = result.attribution?.ranked;
  return (
    <>
      <section className="rounded-xl border p-4" style={{ ...card, borderLeft: `4px solid ${tone.fg}` }}>
        <p className="text-lg font-bold" style={{ color: tone.fg }}>{LEVELS[result.level].label}</p>
        <p className="text-xs mt-1 mb-4 leading-relaxed" style={secondary}>{verdictSentence(result)}</p>
        <div className="space-y-2.5">
          <RateBar label="Human test passages scoring this high" rate={result.humanRate} color="#059669" />
          <RateBar label="AI test passages scoring this high" rate={result.aiRate} color="#DC2626" />
        </div>
        <p className="text-[11px] mt-3 leading-relaxed" style={muted}>
          {result.words < 150 ? 'This is a short text, so treat the result with extra caution. ' : ''}
          These are error rates from tests. They are not the chance that this text is AI-written, and they don’t prove who wrote it.
        </p>
      </section>

      {(invisible > 0 || lookalikes > 0) && (
        <Notice tone="strong" icon={AlertTriangle}>
          <span className="font-semibold" style={primary}>Hidden characters found. </span>
          {[invisible && `${invisible} invisible character${invisible === 1 ? '' : 's'}`, lookalikes && `${lookalikes} look-alike letter${lookalikes === 1 ? '' : 's'} from another alphabet`].filter(Boolean).join(' and ')}.
          {' '}These can come from copying out of an app, and they are also used to fool detectors. They were removed before checking.
        </Notice>
      )}

      {result.mixed && (
        <Notice tone="some">
          <span className="font-semibold" style={primary}>Parts of this text differ. </span>
          Some passages show strong AI signs and others read like human writing. The marked text shows which.
        </Notice>
      )}

      {top && (
        <Section title="Which AI?">
          {result.attribution.sure ? (
            <>
              <p className="text-xs mb-2 leading-relaxed" style={secondary}>The wording is closest to <span className="font-semibold" style={primary}>{top[0].name}</span>.</p>
              <div className="space-y-2">{top.slice(0, 3).map((f) => <RateBar key={f.id} label={f.name} rate={f.p} color="var(--color-primary)" />)}</div>
            </>
          ) : <p className="text-xs leading-relaxed" style={secondary}>It isn’t distinctive enough to name one. The nearest are {top.slice(0, 3).map((f) => f.name).join(', ')}.</p>}
          <p className="text-[11px] mt-2 leading-relaxed" style={muted}>
            A hint only. {report.family.named > 0 && `On 2026 models it had not seen, it named a family for ${report.family.named} of ${report.family.asked} flagged texts and was right ${report.family.right} times.`}
          </p>
        </Section>
      )}

      {result.phrases.length > 0 && (
        <Section title="Wording that raised the score">
          <div className="flex flex-wrap gap-1.5">
            {result.phrases.map((p) => <span key={p} className="text-[11px] px-2 py-1 rounded-lg border" style={{ ...subtle, ...secondary }}>{p}</span>)}
          </div>
          <p className="text-[11px] mt-2" style={muted}>People use these phrases too. It is the combination that counts.</p>
        </Section>
      )}

      {result.style.length > 0 && (
        <Section title="Unusual style measurements">
          <ul className="space-y-2">
            {result.style.map((s) => (
              <li key={s.key} className="text-xs flex justify-between gap-4" style={secondary}>
                <span>{s.text}</span>
                <span className="text-right shrink-0"><span className="font-semibold" style={primary}>{s.value}</span><br /><span className="text-[11px]" style={muted}>usual for people: {s.usual}</span></span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <button type="button" onClick={onHumanize}
        className="btn-tactile w-full text-xs font-semibold px-4 py-2.5 rounded-xl border flex items-center justify-center gap-2 cursor-pointer" style={{ ...card, ...primary }}>
        <Feather className="w-3.5 h-3.5" style={{ color: 'var(--color-primary)' }} />Humanize this text<ArrowRight className="w-3.5 h-3.5" />
      </button>
    </>
  );
}

// ---------------------------------------------------------------------------
// Humanize
// ---------------------------------------------------------------------------

const STRENGTHS = [
  ['light', 'Light', 'Swaps stock words and phrases'],
  ['balanced', 'Balanced', 'Also breaks up very long sentences'],
  ['strong', 'Strong', 'Breaks up more sentences'],
];

function HumanizeTab({ model, text, setText, onOpenFile, isReading, onCopy, onApply, applyLabel }) {
  const [source, setSource] = useState(null);
  const [strength, setStrength] = useState('balanced');
  const [contractions, setContractions] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [rejected, setRejected] = useState(new Set());

  const isActive = source !== null && source === text;
  const draft = useMemo(() => (isActive ? humanize(source, { strength, contractions }) : null), [isActive, source, strength, contractions]);

  // When "only flagged" is on, keep only edits that fall inside an AI-flagged passage.
  const flaggedSpans = useMemo(() => {
    if (!onlyFlagged || !model || !isActive) return null;
    const r = detect(model, source);
    if (r.status !== 'ok') return [];
    const sp = locateAll(source, r.sentences);
    return r.passages.filter((p) => p.level === 'strong' || p.level === 'some').map((p) => unitSpan(sp, p.sentences)).filter(Boolean);
  }, [onlyFlagged, model, isActive, source]);
  const pieceStart = useMemo(() => {
    const starts = []; let o = 0;
    (draft?.pieces || []).forEach((p) => { starts.push(o); o += p.text.length; });
    return starts;
  }, [draft]);
  const edits = useMemo(() => {
    if (!draft) return [];
    if (!flaggedSpans) return draft.edits;
    return draft.edits.filter((e) => flaggedSpans.some(([a, b]) => pieceStart[e.id] >= a && pieceStart[e.id] < b));
  }, [draft, flaggedSpans, pieceStart]);

  const accepted = useMemo(() => new Set(edits.map((e) => e.id).filter((id) => !rejected.has(id))), [edits, rejected]);
  const output = useMemo(() => (draft ? applyEdits({ pieces: draft.pieces, edits }, accepted) : ''), [draft, edits, accepted]);
  const notes = useMemo(() => (draft ? writerNotes(output) : []), [draft, output]);
  const scores = useMemo(() => {
    if (!model || !draft) return null;
    const before = detect(model, source);
    const after = detect(model, output);
    return before.status === 'ok' && after.status === 'ok' ? { before, after } : null;
  }, [model, draft, source, output]);

  const toggle = (id) => setRejected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const options = (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex rounded-xl border p-0.5" style={subtle} role="radiogroup" aria-label="How much to change">
        {STRENGTHS.map(([id, label, hint]) => (
          <button key={id} type="button" role="radio" aria-checked={strength === id} title={hint} onClick={() => setStrength(id)}
            className="text-xs font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
            style={strength === id ? solid : { color: 'var(--text-secondary)' }}>{label}</button>
        ))}
      </div>
      <label className="text-xs flex items-center gap-1.5 cursor-pointer" style={secondary}>
        <input type="checkbox" checked={contractions} onChange={(e) => setContractions(e.target.checked)} />Contractions (informal)
      </label>
      <label className="text-xs flex items-center gap-1.5 cursor-pointer" style={secondary} title="Leave parts that read as human-written untouched.">
        <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} />Only change flagged passages
      </label>
    </div>
  );

  if (!isActive) {
    return (
      <div className="flex flex-col h-full gap-3">
        {options}
        <div className="flex-1">
          <Editor text={text} setText={setText} onOpenFile={onOpenFile} isReading={isReading}>
            <button type="button" onClick={() => { setRejected(new Set()); setSource(text); }} disabled={!text.trim()}
              className="btn-tactile text-xs font-bold px-5 py-2.5 rounded-xl flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed" style={solid}>
              <Feather className="w-4 h-4" />Humanize
            </button>
          </Editor>
        </div>
        <p className="text-[11px] leading-relaxed" style={muted}>
          Replaces formulaic wording with plainer writing and shows every change for you to accept or undo. Quotations, citations, numbers and [fields] are never changed.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {options}
        <button type="button" onClick={() => setSource(null)} className="text-xs font-semibold flex items-center gap-1.5 cursor-pointer" style={{ color: 'var(--color-primary)' }}>
          <Undo2 className="w-3.5 h-3.5" />Back to the original
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <div className="lg:col-span-3 space-y-3">
          <div className="rounded-xl border p-4 text-sm leading-relaxed whitespace-pre-wrap max-h-[52vh] overflow-y-auto" style={{ ...subtle, ...primary }}>
            {draft.pieces.map((p, i) => {
              const edit = edits.find((e) => e.id === i);
              if (!edit) return <span key={i}>{p.text}</span>;
              const on = accepted.has(i);
              return (
                <button key={i} type="button" onClick={() => toggle(i)} title={on ? `Was: ${edit.before}` : 'Change undone. Click to restore it.'}
                  className="inline text-left cursor-pointer rounded px-0.5" style={{ backgroundColor: on ? 'var(--color-primary-light)' : 'transparent', textDecoration: on ? 'none' : 'underline dotted', font: 'inherit' }}>
                  {on ? edit.after : edit.before}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onCopy(output)} className="btn-tactile text-xs font-bold px-4 py-2.5 rounded-xl flex items-center gap-2 cursor-pointer" style={onApply ? { ...card, ...primary, border: '1px solid var(--border-color)' } : solid}>
              <Copy className="w-3.5 h-3.5" />Copy text
            </button>
            {onApply && (
              <button type="button" onClick={() => onApply(output)} className="btn-tactile text-xs font-bold px-4 py-2.5 rounded-xl flex items-center gap-2 cursor-pointer" style={solid}>
                <FileInput className="w-3.5 h-3.5" />{applyLabel}
              </button>
            )}
            <button type="button" onClick={() => { setText(output); setSource(null); }} className="btn-tactile text-xs font-semibold px-4 py-2.5 rounded-xl border flex items-center gap-2 cursor-pointer" style={{ ...card, ...primary }}>
              <Check className="w-3.5 h-3.5" />Keep and edit further
            </button>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-3">
          {scores && <BeforeAfter {...scores} />}
          {notes.length > 0 && (
            <Section title="Only you can fix these">
              <ul className="space-y-2.5">
                {notes.map((n) => (
                  <li key={n.title} className="text-xs leading-relaxed" style={secondary}>
                    <span className="font-semibold" style={primary}>{n.title}. </span>{n.detail}
                    {n.example && <span className="block mt-1 italic" style={muted}>“{n.example.length > 140 ? `${n.example.slice(0, 138)}…` : n.example}”</span>}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Section title={edits.length ? `${accepted.size} of ${edits.length} change${edits.length === 1 ? '' : 's'} applied` : 'No changes'}>
            {!edits.length && (
              <p className="text-xs leading-relaxed" style={secondary}>
                {onlyFlagged && flaggedSpans && flaggedSpans.length === 0
                  ? 'No passages were flagged, so nothing was changed. Turn off “Only change flagged passages” to edit the whole text.'
                  : 'No stock wording found. Anything left to improve is about content, so it needs you.'}
              </p>
            )}
            <ul className="space-y-3 max-h-[40vh] overflow-y-auto">
              {edits.map((e) => (
                <li key={e.id}>
                  <label className="flex gap-2 cursor-pointer text-xs leading-relaxed" style={secondary}>
                    <input type="checkbox" className="mt-0.5 shrink-0" checked={accepted.has(e.id)} onChange={() => toggle(e.id)} />
                    <span>
                      <span className="block line-through" style={muted}>{e.before}</span>
                      <span className="block" style={primary}>{e.after}</span>
                      <span className="block text-[11px] mt-0.5">{e.reasons.join('. ')}.</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}

function BeforeAfter({ before, after }) {
  const line = (name, r) => (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span style={secondary}>{name}</span>
      <span className="font-semibold" style={{ color: TONE[r.level].fg }}>{LEVELS[r.level].label}</span>
    </div>
  );
  const stillFlagged = after.level === 'strong' || after.level === 'some';
  return (
    <Section title="Detector result">
      <div className="space-y-1.5">{line('Before', before)}{line('After', after)}</div>
      <p className="text-[11px] mt-2.5 leading-relaxed" style={muted}>
        {stillFlagged
          ? 'Rewording alone rarely changes this much. Rewriting passages yourself, with your own details, does more. '
          : ''}
        Other detectors may disagree, and editing doesn’t change who wrote the text. Follow your school’s or client’s rules on AI use.
      </p>
    </Section>
  );
}

// ---------------------------------------------------------------------------
// Accuracy
// ---------------------------------------------------------------------------

const pct = (a, n) => `${n ? ((100 * a) / n).toFixed(a && a / n < 0.1 ? 1 : 0) : 0}%`;

function AccuracyTab() {
  const { human, ai2026 } = report.totals;
  const groups = [
    ['human', 'Human writing', 'A strong verdict here is a false alarm.'],
    ['2026', 'Current AI models, released after most of the training data', 'A strong verdict here is a correct catch.'],
    ['edited', 'AI text altered afterwards', 'From older models (2022 to 2023), which are easier to catch than current ones.'],
  ];
  return (
    <div className="max-w-3xl mx-auto space-y-5 text-sm leading-relaxed" style={secondary}>
      <div>
        <h4 className="text-base font-bold mb-1" style={primary}>Measured on text it had never seen</h4>
        <p>“Strong signs” was wrongly given to <strong style={primary}>{human.strong} of {human.n}</strong> human texts ({pct(human.strong, human.n)}) and correctly given to <strong style={primary}>{ai2026.strong} of {ai2026.n}</strong> texts by 2026 AI models ({pct(ai2026.strong, ai2026.n)}). It misses some AI writing on purpose: a lower bar would accuse more innocent writers.</p>
      </div>

      {groups.map(([kind, title, hint]) => (
        <div key={kind}>
          <h5 className="text-xs font-bold" style={primary}>{title}</h5>
          <p className="text-[11px] mb-2" style={muted}>{hint}</p>
          <div className="rounded-xl border overflow-x-auto" style={card}>
            <table className="w-full text-xs tabular-nums">
              <thead>
                <tr style={muted}>
                  {['Text', 'Samples', 'Strong', 'Some', 'Can’t tell', 'Human-like'].map((h, i) => <th key={h} className={`font-semibold px-3 py-2 whitespace-nowrap ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {report.rows.filter((r) => r.kind === kind).map((r) => (
                  <tr key={r.name} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                    <td className="px-3 py-2" style={primary}>{r.name}</td>
                    <td className="px-3 py-2 text-right">{r.n}</td>
                    <td className="px-3 py-2 text-right font-semibold" style={primary}>{pct(r.strong, r.n)}</td>
                    <td className="px-3 py-2 text-right">{pct(r.some, r.n)}</td>
                    <td className="px-3 py-2 text-right">{pct(r.unclear, r.n)}</td>
                    <td className="px-3 py-2 text-right">{pct(r.human, r.n)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <div>
        <h5 className="text-xs font-bold mb-1" style={primary}>What it can’t do</h5>
        <ul className="list-disc pl-5 space-y-1 text-xs">
          <li>Prove who wrote a text. It measures resemblance.</li>
          <li>Judge fewer than {MIN_WORDS} words, code, poetry, or any language other than English.</li>
          <li>Reliably catch AI text that someone has rewritten carefully, or models released after it was trained.</li>
          <li>Tell which company’s AI wrote something with confidence. That part is a hint.</li>
        </ul>
      </div>
    </div>
  );
}
