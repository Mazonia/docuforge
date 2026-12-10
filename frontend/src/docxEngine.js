/**
 * DocuForge in-browser DOCX engine.
 *
 * Mirrors backend/processor.py so the static (GitHub Pages / offline) build can:
 *   - scan a template for [placeholders] and writable content slots,
 *   - render the structured live preview,
 *   - generate the finished .docx entirely in the browser.
 *
 * Slot ids, markup rules and formatting inheritance match the Python engine, so
 * the same UI state works against either backend.
 */
import JSZip from 'jszip';

export const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';
const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';

const BODY_MARKER_WORDS = [
  'body', 'content', 'message', 'letter', 'main text', 'text', 'paragraph',
  'description', 'details', 'notes', 'summary', 'introduction', 'write here',
  'insert text', 'your text', 'cover letter', 'scope', 'remarks', 'comments',
];
const NON_BLANK_TAGS = new Set([
  'drawing', 'pict', 'object', 'fldSimple', 'fldChar', 'sectPr',
  'footnoteReference', 'endnoteReference', 'sym', 'AlternateContent',
]);
const IMAGE_TAGS = new Set(['drawing', 'pict', 'AlternateContent']);

const PPR_ORDER = [
  'pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr',
  'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap',
  'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd',
  'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc',
  'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle',
  'rPr', 'sectPr', 'pPrChange',
];
const RPR_ORDER = [
  'rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike',
  'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden',
  'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr',
  'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath',
];

// filepath -> { buffer: ArrayBuffer, name }
const templateStore = new Map();

export function isBrowserTemplate(template) {
  return Boolean(template?.filepath && templateStore.has(template.filepath));
}

// ---------------------------------------------------------------------------
// XML helpers
// ---------------------------------------------------------------------------

const children = (el) => Array.from(el.childNodes).filter((n) => n.nodeType === 1);
const child = (el, name) => children(el).find((c) => c.localName === name) || null;
const wAttr = (el, name) => (el ? el.getAttributeNS(W_NS, name) || el.getAttribute(`w:${name}`) || '' : '');

function descendants(el, predicate) {
  const out = [];
  const walk = (node) => {
    for (const c of children(node)) {
      if (predicate(c)) out.push(c);
      walk(c);
    }
  };
  walk(el);
  return out;
}

function elementText(el) {
  let text = '';
  const walk = (node) => {
    for (const c of children(node)) {
      const n = c.localName;
      if (n === 't') text += c.textContent || '';
      else if (n === 'tab') text += '\t';
      else if (n === 'br' || n === 'cr') text += '\n';
      else walk(c);
    }
  };
  walk(el);
  return text;
}

function isBlankParagraph(el) {
  if (el.localName !== 'p') return false;
  if (elementText(el).trim()) return false;
  return !descendants(el, (c) =>
    NON_BLANK_TAGS.has(c.localName) || (c.localName === 'br' && wAttr(c, 'type') === 'page')
  ).length;
}

function hasImage(el) {
  return descendants(el, (c) => IMAGE_TAGS.has(c.localName)).length > 0;
}

function bodyOf(xmlDoc) {
  return xmlDoc.getElementsByTagNameNS(W_NS, 'body')[0];
}

function bodyBlocks(xmlDoc) {
  return children(bodyOf(xmlDoc)).filter((c) => ['p', 'tbl', 'sdt'].includes(c.localName));
}

function makeW(xmlDoc, name, attrs = {}) {
  const el = xmlDoc.createElementNS(W_NS, `w:${name}`);
  for (const [k, v] of Object.entries(attrs)) el.setAttributeNS(W_NS, `w:${k}`, String(v));
  return el;
}

function insertOrdered(parent, node, order) {
  const rank = (name) => (order.includes(name) ? order.indexOf(name) : order.length);
  const r = rank(node.localName);
  const after = children(parent).find((c) => rank(c.localName) > r);
  parent.insertBefore(node, after || null);
}

// Paragraphs that belong to `p` itself (not to a nested text box paragraph).
function runsOf(p) {
  return descendants(p, (c) => c.localName === 'r').filter((r) => {
    let node = r.parentNode;
    while (node && node !== p) {
      if (node.localName === 'p') return false;
      node = node.parentNode;
    }
    return true;
  });
}

function runText(r) {
  let text = '';
  for (const c of children(r)) {
    if (c.localName === 't') text += c.textContent || '';
    else if (c.localName === 'tab') text += '\t';
    else if (c.localName === 'br' || c.localName === 'cr') text += '\n';
  }
  return text;
}

function setRunText(r, text) {
  for (const c of children(r)) {
    if (['t', 'tab', 'br', 'cr'].includes(c.localName)) r.removeChild(c);
  }
  const doc = r.ownerDocument;
  for (const piece of String(text).split(/(\n|\t)/)) {
    if (piece === '\n') r.appendChild(makeW(doc, 'br'));
    else if (piece === '\t') r.appendChild(makeW(doc, 'tab'));
    else if (piece) {
      const t = makeW(doc, 't');
      t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
      t.textContent = piece;
      r.appendChild(t);
    }
  }
}

// ---------------------------------------------------------------------------
// Placeholders
// ---------------------------------------------------------------------------

function generateCleanLabel(clause) {
  const l = clause.toLowerCase();
  if (['is free', 'setup fee', 'subsidized', 'surcharge'].some((w) => l.includes(w))) return 'Fee & Subsidy Terms';
  if (['service fee', 'logistics fee', 'deducts'].some((w) => l.includes(w))) return 'Fee Rate Protocol';
  if (['payout', 'transfer', 'timing'].some((w) => l.includes(w))) return 'Payout / Transfer Window';
  return clause.length > 30 ? `${clause.slice(0, 28)}...` : clause;
}

function inferType(key) {
  const l = key.toLowerCase();
  if (['signature', 'stamp'].some((w) => l.includes(w))) return 'signature';
  if (['email', 'mail'].some((w) => l.includes(w))) return 'email';
  if (['fee', 'price', 'amount', 'cost', 'rate', 'percentage', '%', 'commission'].some((w) => l.includes(w)) || key.trim() === 'X') return 'number';
  if (['date', 'deadline'].some((w) => l.includes(w))) return 'date';
  return 'text';
}

export function extractPlaceholders(text) {
  const seen = new Set();
  const list = [];
  const clauseRegex = /\[([^[\]]*\[[^[\]]+\][^[\]]*)\]/g;
  let m;
  while ((m = clauseRegex.exec(text)) !== null) {
    const raw = m[0];
    const inner = m[1].trim();
    if (seen.has(raw)) continue;
    seen.add(raw);
    const options = inner.includes('/') ? inner.split('/').map((o) => o.trim()).filter(Boolean) : [];
    list.push({
      raw, key: inner, label: generateCleanLabel(inner), type: 'clause',
      is_clause: true, is_conditional: options.length > 0, options,
      suggested: options[0] || inner,
    });
  }
  const simpleRegex = /\[([^[\]\n\r]+)\]/g;
  while ((m = simpleRegex.exec(text)) !== null) {
    const raw = m[0];
    const inner = m[1].trim();
    if (!inner || seen.has(raw)) continue;
    seen.add(raw);
    let key = inner;
    let filter = '';
    if (inner.includes(':') && !inner.toLowerCase().startsWith('http')) {
      const idx = inner.indexOf(':');
      key = inner.slice(0, idx).trim();
      filter = inner.slice(idx + 1).trim();
    }
    list.push({
      raw, key, filter, label: key, type: inferType(key),
      is_clause: false, is_conditional: false, options: [], suggested: '',
    });
  }
  return list;
}

function annotatePlaceholders(list, chunks) {
  const fullText = chunks.join('\n');
  const standalone = new Set(chunks.map((c) => c.trim()));
  return list.map((item) => {
    const keyLower = String(item.key || '').toLowerCase();
    const isStandalone = standalone.has(item.raw);
    const multiline = (item.is_clause || isStandalone || BODY_MARKER_WORDS.some((w) => keyLower.includes(w)))
      && !['date', 'email', 'signature', 'number'].includes(item.type);
    const snippets = [];
    for (const chunk of chunks) {
      const pos = chunk.indexOf(item.raw);
      if (pos === -1) continue;
      const start = Math.max(0, pos - 40);
      const end = Math.min(chunk.length, pos + item.raw.length + 40);
      snippets.push(`${start > 0 ? '...' : ''}${chunk.slice(start, end)}${end < chunk.length ? '...' : ''}`);
      if (snippets.length >= 3) break;
    }
    return {
      ...item,
      occurrences: fullText.split(item.raw).length - 1,
      multiline,
      standalone: isStandalone,
      snippets,
    };
  });
}

// ---------------------------------------------------------------------------
// Content slots
// ---------------------------------------------------------------------------

function snippet(text, length = 34, fromEnd = false) {
  const clean = text.split(/\s+/).filter(Boolean).join(' ');
  if (clean.length <= length) return clean;
  return fromEnd ? `…${clean.slice(-length).trimStart()}` : `${clean.slice(0, length).trimEnd()}…`;
}

function describeBlock(el, fromEnd) {
  if (el.localName === 'tbl') return 'the table';
  const text = elementText(el).trim();
  if (text) return `“${snippet(text, 34, fromEnd)}”`;
  if (hasImage(el)) return 'the logo / image';
  return 'the section break';
}

export function findContentSlots(xmlDoc) {
  const blocks = bodyBlocks(xmlDoc);
  const hasText = blocks.some((b) => elementText(b).trim());
  const slots = [];
  const n = blocks.length;
  let i = 0;
  while (i < n) {
    if (!isBlankParagraph(blocks[i])) { i += 1; continue; }
    const start = i;
    while (i < n && isBlankParagraph(blocks[i])) i += 1;
    const gap = blocks.slice(start, i);
    const prev = start > 0 ? blocks[start - 1] : null;
    const next = i < n ? blocks[i] : null;
    const plural = gap.length !== 1 ? 's' : '';
    let label;
    let hint;
    if (!hasText || (!prev && !next)) {
      label = 'Document body';
      hint = 'Blank template — your text becomes the body of the document.';
    } else if (prev && next) {
      label = `Between ${describeBlock(prev, true)} and ${describeBlock(next, false)}`;
      hint = `${gap.length} blank line${plural} in the template`;
    } else if (prev) {
      label = `After ${describeBlock(prev, true)} (end of document)`;
      hint = `${gap.length} blank line${plural} at the end`;
    } else {
      label = `Before ${describeBlock(next, false)} (top of document)`;
      hint = `${gap.length} blank line${plural} at the top`;
    }
    slots.push({ id: `gap-${start}`, kind: 'gap', label, hint, blank_lines: gap.length, position: start, _gap: gap, _prev: prev, _next: next });
  }
  if (n && !isBlankParagraph(blocks[0])) {
    slots.unshift({
      id: 'start', kind: 'start', label: `Top of document (before ${describeBlock(blocks[0], false)})`,
      hint: 'Adds new paragraphs at the very beginning', blank_lines: 0, position: -1,
      _gap: [], _prev: null, _next: blocks[0],
    });
  }
  if (!n || !isBlankParagraph(blocks[n - 1])) {
    slots.push({
      id: 'end', kind: 'end',
      label: n ? `End of document (after ${describeBlock(blocks[n - 1], true)})` : 'Document body',
      hint: 'Adds new paragraphs after the last line', blank_lines: 0, position: n,
      _gap: [], _prev: n ? blocks[n - 1] : null, _next: null,
    });
  }
  const gaps = slots.filter((s) => s.kind === 'gap');
  const primary = gaps.length
    ? gaps.reduce((best, s) => (s.blank_lines > best.blank_lines ? s : best), gaps[0])
    : slots[slots.length - 1];
  slots.forEach((s) => { s.primary = s === primary; });
  return slots;
}

const publicSlots = (slots) => slots.map((s) => Object.fromEntries(Object.entries(s).filter(([k]) => !k.startsWith('_'))));

// ---------------------------------------------------------------------------
// Light markdown (same rules as the Python engine)
// ---------------------------------------------------------------------------

const INLINE_TOKEN = /(\*\*[^*\n]+?\*\*|__[^_\n]+?__|\*[^*\n]+?\*|_[^_\n]+?_)/g;
const isAlnum = (ch) => /[\p{L}\p{N}]/u.test(ch);

export function parseInlineMarkup(line) {
  const spans = [];
  let pos = 0;
  let m;
  INLINE_TOKEN.lastIndex = 0;
  while ((m = INLINE_TOKEN.exec(line)) !== null) {
    const token = m[0];
    const before = m.index > 0 ? line[m.index - 1] : ' ';
    const end = m.index + token.length;
    const after = end < line.length ? line[end] : ' ';
    if (isAlnum(before) || isAlnum(after)) continue;
    if (m.index > pos) spans.push({ text: line.slice(pos, m.index), bold: false, italic: false });
    if (token.startsWith('**') || token.startsWith('__')) spans.push({ text: token.slice(2, -2), bold: true, italic: false });
    else spans.push({ text: token.slice(1, -1), bold: false, italic: true });
    pos = end;
  }
  if (pos < line.length) spans.push({ text: line.slice(pos), bold: false, italic: false });
  return spans.filter((s) => s.text);
}

export function parseContentBlocks(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.map((rawLine) => {
    const line = rawLine.replace(/\s+$/, '');
    const stripped = line.trim();
    if (!stripped) return { kind: 'blank', spans: [] };
    let m = stripped.match(/^(#{1,3})\s+(.*)$/);
    if (m) return { kind: `h${m[1].length}`, spans: parseInlineMarkup(m[2]) };
    m = stripped.match(/^[-*•]\s+(.*)$/);
    if (m) return { kind: 'bullet', marker: '•', spans: parseInlineMarkup(m[1]) };
    m = stripped.match(/^(\d{1,3}[.)])\s+(.*)$/);
    if (m) return { kind: 'number', marker: m[1], spans: parseInlineMarkup(m[2]) };
    return { kind: 'p', spans: parseInlineMarkup(line) };
  });
}

// ---------------------------------------------------------------------------
// Building paragraphs that match the template
// ---------------------------------------------------------------------------

function firstTextRunRpr(p) {
  for (const r of runsOf(p)) {
    if (runText(r).trim()) {
      const rpr = child(r, 'rPr');
      return rpr ? rpr.cloneNode(true) : null;
    }
  }
  return null;
}

function referenceFormatting(ref, fallback) {
  let ppr = null;
  let rpr = null;
  for (const cand of [ref, fallback]) {
    if (!cand || cand.localName !== 'p') continue;
    const srcPpr = child(cand, 'pPr');
    if (!ppr && srcPpr) ppr = srcPpr.cloneNode(true);
    if (!rpr) {
      rpr = firstTextRunRpr(cand);
      if (!rpr && srcPpr) {
        const mark = child(srcPpr, 'rPr');
        if (mark) rpr = mark.cloneNode(true);
      }
    }
    if (ppr && rpr) break;
  }
  if (ppr) {
    for (const c of children(ppr)) {
      if (['sectPr', 'numPr', 'pageBreakBefore', 'framePr', 'rPr', 'pPrChange'].includes(c.localName)) ppr.removeChild(c);
    }
    const pStyle = child(ppr, 'pStyle');
    if (pStyle) {
      const id = wAttr(pStyle, 'val').toLowerCase();
      if (['heading', 'title', 'list', 'toc', 'caption'].some((w) => id.includes(w))) ppr.removeChild(pStyle);
    }
  }
  if (rpr) {
    const drop = ['vanish', 'specVanish', 'webHidden', 'rStyle', 'rPrChange', 'ins', 'del', 'moveFrom', 'moveTo', 'b', 'bCs', 'i', 'iCs', 'u', 'highlight'];
    for (const c of children(rpr)) if (drop.includes(c.localName)) rpr.removeChild(c);
  }
  return { ppr, rpr };
}

function baseSizeHalfPoints(rpr, xmlDoc, stylesDoc) {
  const sz = rpr && child(rpr, 'sz');
  if (sz && /^\d+$/.test(wAttr(sz, 'val'))) return parseInt(wAttr(sz, 'val'), 10);
  if (stylesDoc) {
    const styles = stylesDoc.getElementsByTagNameNS(W_NS, 'style');
    for (const st of Array.from(styles)) {
      if (wAttr(st, 'styleId') === 'Normal') {
        const s = descendants(st, (c) => c.localName === 'sz')[0];
        if (s && /^\d+$/.test(wAttr(s, 'val'))) return parseInt(wAttr(s, 'val'), 10);
      }
    }
    const def = descendants(stylesDoc.documentElement, (c) => c.localName === 'rPrDefault')[0];
    const s = def && descendants(def, (c) => c.localName === 'sz')[0];
    if (s && /^\d+$/.test(wAttr(s, 'val'))) return parseInt(wAttr(s, 'val'), 10);
  }
  return 22;
}

function makeRun(xmlDoc, span, baseRpr, { bold = false, size = null } = {}) {
  const r = makeW(xmlDoc, 'r');
  const rpr = baseRpr ? baseRpr.cloneNode(true) : makeW(xmlDoc, 'rPr');
  const setFlag = (name) => { if (!child(rpr, name)) insertOrdered(rpr, makeW(xmlDoc, name), RPR_ORDER); };
  if (span.bold || bold) { setFlag('b'); setFlag('bCs'); }
  if (span.italic) { setFlag('i'); setFlag('iCs'); }
  if (size) {
    for (const name of ['sz', 'szCs']) {
      for (const c of children(rpr)) if (c.localName === name) rpr.removeChild(c);
      insertOrdered(rpr, makeW(xmlDoc, name, { val: size }), RPR_ORDER);
    }
  }
  if (children(rpr).length) r.appendChild(rpr);
  setRunText(r, span.text);
  return r;
}

function buildContentParagraphs(text, ref, xmlDoc, stylesDoc, fallback = null) {
  const blocks = parseContentBlocks(text);
  if (!blocks.length) return [];
  const { ppr: pprTpl, rpr: rprTpl } = referenceFormatting(ref, fallback);
  const baseSize = baseSizeHalfPoints(rprTpl, xmlDoc, stylesDoc);
  return blocks.map((block) => {
    const p = makeW(xmlDoc, 'p');
    const ppr = pprTpl ? pprTpl.cloneNode(true) : makeW(xmlDoc, 'pPr');
    const { kind } = block;
    if (kind === 'bullet' || kind === 'number') {
      let baseLeft = 0;
      for (const c of children(ppr)) {
        if (c.localName === 'ind') {
          const v = wAttr(c, 'left') || wAttr(c, 'start') || '0';
          baseLeft = /^-?\d+$/.test(v) ? parseInt(v, 10) : 0;
          ppr.removeChild(c);
        }
      }
      insertOrdered(ppr, makeW(xmlDoc, 'ind', { left: baseLeft + 720, hanging: 360 }), PPR_ORDER);
    }
    if (kind.startsWith('h') && !child(ppr, 'keepNext')) insertOrdered(ppr, makeW(xmlDoc, 'keepNext'), PPR_ORDER);
    if (children(ppr).length) p.appendChild(ppr);

    if (kind === 'blank') {
      if (rprTpl) {
        let pprEl = child(p, 'pPr');
        if (!pprEl) { pprEl = makeW(xmlDoc, 'pPr'); p.insertBefore(pprEl, p.firstChild); }
        insertOrdered(pprEl, rprTpl.cloneNode(true), PPR_ORDER);
      }
      return p;
    }
    let size = null;
    let bold = false;
    if (kind === 'h1') { size = Math.round(baseSize * 1.45); bold = true; }
    if (kind === 'h2') { size = Math.round(baseSize * 1.25); bold = true; }
    if (kind === 'h3') { size = Math.round(baseSize * 1.1); bold = true; }
    if (kind === 'bullet' || kind === 'number') p.appendChild(makeRun(xmlDoc, { text: `${block.marker}\t` }, rprTpl));
    for (const span of block.spans) p.appendChild(makeRun(xmlDoc, span, rprTpl, { bold, size }));
    return p;
  });
}

// ---------------------------------------------------------------------------
// Overlay fields — movable, absolutely-positioned frames (mirrors
// apply_overlay_fields in backend/processor.py)
// ---------------------------------------------------------------------------

const DEFAULT_PAGE_W = 12240;
const DEFAULT_PAGE_H = 15840;

export function getPageDimensions(xmlDoc) {
  let width = DEFAULT_PAGE_W;
  let height = DEFAULT_PAGE_H;
  const sect = child(bodyOf(xmlDoc), 'sectPr');
  const pgSz = sect && child(sect, 'pgSz');
  if (pgSz) {
    const w = wAttr(pgSz, 'w');
    const h = wAttr(pgSz, 'h');
    if (/^\d+$/.test(w)) width = parseInt(w, 10);
    if (/^\d+$/.test(h)) height = parseInt(h, 10);
  }
  return { width, height };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function buildOverlayParagraph(xmlDoc, field, pageW, pageH) {
  const xPct = clamp(Number(field.xPct ?? 10), 0, 98);
  const yPct = clamp(Number(field.yPct ?? 10), 0, 98);
  const wPct = clamp(Number(field.wPct ?? 40), 5, 100);
  const frameW = Math.max(720, Math.round((wPct / 100) * pageW));
  const xTw = Math.round((xPct / 100) * pageW);
  const yTw = Math.round((yPct / 100) * pageH);
  let align = String(field.align || 'left').toLowerCase();
  if (!['left', 'center', 'right', 'both'].includes(align)) align = 'left';

  let sizeHalf = null;
  const fs = Number(field.fontSize);
  if (fs) sizeHalf = Math.max(8, Math.round(fs * 2));

  const p = makeW(xmlDoc, 'p');
  const ppr = makeW(xmlDoc, 'pPr');
  const frame = makeW(xmlDoc, 'framePr', {
    w: frameW, hRule: 'auto', wrap: 'around', vAnchor: 'page', hAnchor: 'page', x: xTw, y: yTw,
  });
  ppr.appendChild(frame);
  insertOrdered(ppr, makeW(xmlDoc, 'jc', { val: align }), PPR_ORDER);
  p.appendChild(ppr);

  const addTextRuns = (text, bold) => {
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    lines.forEach((line, li) => {
      if (li > 0) {
        const brRun = makeW(xmlDoc, 'r');
        brRun.appendChild(makeW(xmlDoc, 'br'));
        p.appendChild(brRun);
      }
      if (line === '') return;
      for (const span of parseInlineMarkup(line)) {
        p.appendChild(makeRun(xmlDoc, span, null, { bold: bold || span.bold, size: sizeHalf }));
      }
    });
  };

  const label = String(field.label || '').trim();
  const text = String(field.text || '');
  if (label && !text.includes('\n')) {
    p.appendChild(makeRun(xmlDoc, { text: `${label} ` }, null, { bold: true, size: sizeHalf }));
    addTextRuns(text, false);
  } else {
    if (label) {
      addTextRuns(label, true);
      if (text) {
        const brRun = makeW(xmlDoc, 'r');
        brRun.appendChild(makeW(xmlDoc, 'br'));
        p.appendChild(brRun);
      }
    }
    addTextRuns(text, false);
  }
  return p;
}

function applyOverlayFields(xmlDoc, overlayFields) {
  if (!overlayFields || !overlayFields.length) return 0;
  const { width, height } = getPageDimensions(xmlDoc);
  const body = bodyOf(xmlDoc);
  const sect = child(body, 'sectPr');
  let placed = 0;
  for (const field of overlayFields) {
    if (!field || typeof field !== 'object') continue;
    if (!String(field.text || '').trim() && !String(field.label || '').trim()) continue;
    const para = buildOverlayParagraph(xmlDoc, field, width, height);
    if (sect) body.insertBefore(para, sect);
    else body.appendChild(para);
    placed += 1;
  }
  return placed;
}

function cloneBlank(p) {
  const clone = p.cloneNode(true);
  for (const c of children(clone)) if (c.localName !== 'pPr') clone.removeChild(c);
  return clone;
}

function applyContentInsertions(xmlDoc, stylesDoc, insertions) {
  const wanted = Object.entries(insertions || {}).filter(([, v]) => v != null && String(v).trim());
  if (!wanted.length) return 0;
  const slots = new Map(findContentSlots(xmlDoc).map((s) => [s.id, s]));
  const body = bodyOf(xmlDoc);
  let filled = 0;
  for (const [slotId, text] of wanted) {
    const slot = slots.get(slotId);
    if (!slot) continue;
    const gap = slot._gap;
    const prev = slot._prev;
    const next = slot._next;
    let ref;
    let fallback = null;
    if (gap.length) {
      ref = gap[0];
      fallback = prev && prev.localName === 'p' ? prev : null;
    } else if (slot.kind === 'end') {
      ref = [...bodyBlocks(xmlDoc)].reverse().find((b) => b.localName === 'p' && elementText(b).trim()) || prev;
    } else {
      ref = next && next.localName === 'p' ? next : null;
    }
    const paras = buildContentParagraphs(text, ref, xmlDoc, stylesDoc, fallback);
    if (!paras.length) continue;

    if (gap.length) {
      const sequence = [];
      if (prev) sequence.push(gap[0]);
      sequence.push(...paras);
      if (next) sequence.push(gap.length >= 2 ? gap[gap.length - 1] : cloneBlank(gap[0]));
      const parent = gap[0].parentNode;
      const marker = xmlDoc.createComment('docuforge-slot');
      parent.insertBefore(marker, gap[0]);
      for (const el of gap) if (el.parentNode) el.parentNode.removeChild(el);
      for (const el of sequence) parent.insertBefore(el, marker);
      parent.removeChild(marker);
    } else if (slot.kind === 'start' && next) {
      for (const el of paras) next.parentNode.insertBefore(el, next);
    } else if (prev) {
      let cursor = prev;
      for (const el of paras) {
        cursor.parentNode.insertBefore(el, cursor.nextSibling);
        cursor = el;
      }
    } else {
      const sect = child(body, 'sectPr');
      for (const el of paras) body.insertBefore(el, sect);
    }
    filled += 1;
  }
  return filled;
}

function expandBlockPlaceholders(xmlDocs, stylesDoc, replacements) {
  const multi = Object.fromEntries(
    Object.entries(replacements || {})
      .filter(([, v]) => v != null && /[\r\n]/.test(String(v)))
      .map(([k, v]) => [k, String(v)])
  );
  if (!Object.keys(multi).length) return;
  for (const xmlDoc of xmlDocs) {
    const paras = Array.from(xmlDoc.getElementsByTagNameNS(W_NS, 'p'));
    for (const p of paras) {
      const text = elementText(p).trim();
      if (!(text in multi) || !p.parentNode) continue;
      const newParas = buildContentParagraphs(multi[text], p, xmlDoc, stylesDoc);
      if (!newParas.length) continue;
      for (const el of newParas) p.parentNode.insertBefore(el, p);
      p.parentNode.removeChild(p);
    }
  }
}

// ---------------------------------------------------------------------------
// Run-safe replacement (same algorithm as replace_in_paragraph in Python)
// ---------------------------------------------------------------------------

function replaceInParagraph(p, search, value) {
  const replacement = String(value).replace(/\r\n?/g, '\n');
  let loops = 50;
  while (loops-- > 0) {
    const runs = runsOf(p);
    if (!runs.length) return;
    const texts = runs.map(runText);
    const full = texts.join('');
    const idx = full.indexOf(search);
    if (idx === -1) return;
    const endIdx = idx + search.length;
    const starts = [];
    let cur = 0;
    for (const t of texts) { starts.push(cur); cur += t.length; }
    let si = null;
    let ei = null;
    for (let i = 0; i < runs.length; i += 1) {
      const rs = starts[i];
      const re = rs + texts[i].length;
      if (si === null && rs <= idx && idx < re) si = i;
      if (rs < endIdx && endIdx <= re) { ei = i; break; }
    }
    if (si === null || ei === null) return;
    if (si === ei) {
      const off = idx - starts[si];
      setRunText(runs[si], texts[si].slice(0, off) + replacement + texts[si].slice(off + search.length));
    } else {
      setRunText(runs[si], texts[si].slice(0, idx - starts[si]) + replacement);
      for (let k = si + 1; k < ei; k += 1) setRunText(runs[k], '');
      setRunText(runs[ei], texts[ei].slice(endIdx - starts[ei]));
    }
  }
}

function replaceInDocs(xmlDocs, replacements) {
  const pairs = Object.entries(replacements || {})
    .filter(([k]) => k)
    .sort((a, b) => b[0].length - a[0].length);
  if (!pairs.length) return;
  for (const xmlDoc of xmlDocs) {
    for (const p of Array.from(xmlDoc.getElementsByTagNameNS(W_NS, 'p'))) {
      for (const [k, v] of pairs) {
        if (v == null) continue;
        if (runsOf(p).map(runText).join('').includes(k)) replaceInParagraph(p, k, v);
      }
    }
  }
}

function removeHiddenClauses(xmlDoc, hidden) {
  const phrases = (hidden || []).filter(Boolean);
  if (!phrases.length) return;
  for (const p of Array.from(xmlDoc.getElementsByTagNameNS(W_NS, 'p'))) {
    if (!p.parentNode) continue;
    const text = elementText(p);
    if (phrases.some((h) => text.includes(h))) p.parentNode.removeChild(p);
  }
}

// ---------------------------------------------------------------------------
// Package loading
// ---------------------------------------------------------------------------

async function openPackage(buffer) {
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw new Error('Invalid DOCX format: word/document.xml not found.');
  const parser = new DOMParser();
  const parse = (txt) => parser.parseFromString(txt, 'application/xml');
  const xmlDoc = parse(await docFile.async('text'));

  // Header / footer parts referenced from the main document.
  const partNames = [];
  const relsFile = zip.file('word/_rels/document.xml.rels');
  if (relsFile) {
    const rels = parse(await relsFile.async('text'));
    for (const rel of Array.from(rels.getElementsByTagNameNS(REL_NS, 'Relationship'))) {
      const type = rel.getAttribute('Type') || '';
      if (/\/(header|footer)$/.test(type)) {
        partNames.push({ kind: type.endsWith('header') ? 'header' : 'footer', path: `word/${rel.getAttribute('Target').replace(/^\/?word\//, '')}` });
      }
    }
  }
  const parts = [];
  for (const part of partNames) {
    const f = zip.file(part.path);
    if (f) parts.push({ ...part, xml: parse(await f.async('text')) });
  }
  const stylesFile = zip.file('word/styles.xml');
  const stylesDoc = stylesFile ? parse(await stylesFile.async('text')) : null;
  return { zip, xmlDoc, parts, stylesDoc };
}

function paragraphChunks(xmlDoc) {
  return Array.from(xmlDoc.getElementsByTagNameNS(W_NS, 'p'))
    .map((p) => elementText(p))
    .filter((t) => t.trim());
}

/** Body text of a .docx, one paragraph per line (headers and footers are left out). */
export async function readDocxText(file) {
  const { xmlDoc } = await openPackage(await file.arrayBuffer());
  return paragraphChunks(xmlDoc).join('\n\n');
}

/** Reads an uploaded .docx entirely in the browser and returns a template descriptor. */
export async function loadTemplateInBrowser(file) {
  const buffer = await file.arrayBuffer();
  const { xmlDoc, parts } = await openPackage(buffer);
  const filepath = `browser://${Date.now()}/${file.name}`;
  templateStore.set(filepath, { buffer, name: file.name });

  const chunks = [...paragraphChunks(xmlDoc), ...parts.flatMap((p) => paragraphChunks(p.xml))];
  const placeholders = annotatePlaceholders(extractPlaceholders(chunks.join('\n')), chunks);
  const blocks = bodyBlocks(xmlDoc);
  return {
    filename: file.name,
    filepath,
    filesize: file.size,
    paragraph_count: blocks.filter((b) => b.localName === 'p').length,
    table_count: xmlDoc.getElementsByTagNameNS(W_NS, 'tbl').length,
    word_count: chunks.join(' ').split(/\s+/).filter(Boolean).length,
    placeholders,
    content_slots: publicSlots(findContentSlots(xmlDoc)),
    is_blank_body: !blocks.some((b) => elementText(b).trim()),
    page: getPageDimensions(xmlDoc),
    browser_mode: true,
  };
}

// ---------------------------------------------------------------------------
// Preview (same element structure as /api/preview)
// ---------------------------------------------------------------------------

export function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function fillPreviewHtml(html, sourceText, sortedReps, signatureDataUrl) {
  let out = html;
  for (const [rawK, val] of sortedReps) {
    if (!sourceText.includes(rawK)) continue;
    const clean = val == null ? '' : String(val).trim();
    const escapedKey = escapeHtml(rawK);
    if (signatureDataUrl && /signature|stamp/i.test(rawK)) {
      if (signatureDataUrl.startsWith('data:image/')) {
        out = out.split(escapedKey).join(
          `<img src="${escapeHtml(signatureDataUrl)}" alt="Digital Signature" class="inline-block h-8 max-w-[140px] border-b border-dashed border-teal-500 align-middle my-1" />`
        );
      }
    } else if (clean) {
      const safeKey = rawK.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 25);
      const v = escapeHtml(clean).replace(/\r?\n/g, '<br/>');
      out = out.split(escapedKey).join(`<span class="doc-filled" data-key="${safeKey}">${v}</span>`);
    }
  }
  return out.replace(/\[([^[\]\n\r<>]+)\]/g, (m) => `<span class="doc-placeholder">${m}</span>`);
}

export function renderContentBlocksHtml(text, sortedReps = null, signatureDataUrl = null) {
  return parseContentBlocks(text).map((block) => {
    if (block.kind === 'blank') return { kind: 'blank', html: '' };
    let source = '';
    let html = block.spans.map((span) => {
      source += span.text;
      let piece = escapeHtml(span.text);
      if (span.bold) piece = `<strong>${piece}</strong>`;
      if (span.italic) piece = `<em>${piece}</em>`;
      return piece;
    }).join('');
    if (sortedReps) html = fillPreviewHtml(html, source, sortedReps, signatureDataUrl);
    return block.marker ? { kind: block.kind, html, marker: block.marker } : { kind: block.kind, html };
  });
}

export async function renderPreviewInBrowser(filepath, { replacements = {}, hiddenClauses = [], signatureDataUrl = null, insertions = {} } = {}) {
  const entry = templateStore.get(filepath);
  if (!entry) return [];
  const { xmlDoc, parts } = await openPackage(entry.buffer);
  const sortedReps = Object.entries(replacements || {}).sort((a, b) => b[0].length - a[0].length);
  const excluded = (hiddenClauses || []).filter(Boolean);
  const textHtml = (txt) => fillPreviewHtml(escapeHtml(txt), txt, sortedReps, signatureDataUrl);
  const slotElement = (slot) => {
    const typed = String(insertions?.[slot.id] || '');
    return {
      type: 'slot', slot_id: slot.id, label: slot.label, hint: slot.hint || '', primary: slot.primary,
      filled: Boolean(typed.trim()),
      blocks: typed.trim() ? renderContentBlocksHtml(typed, sortedReps, signatureDataUrl) : [],
    };
  };
  const elements = [];
  const partLines = (kind) => {
    const lines = [];
    for (const part of parts.filter((p) => p.kind === kind)) {
      for (const t of paragraphChunks(part.xml)) if (!lines.includes(t.trim())) lines.push(t.trim());
    }
    return lines;
  };
  const hasBackground = parts.some((p) => p.kind === 'header'
    && Array.from(p.xml.getElementsByTagName('wp:anchor')).some((a) => a.getAttribute('behindDoc') === '1'));
  if (hasBackground) elements.push({ type: 'image', label: 'Page design from your PDF (kept as the background)' });
  const header = partLines('header');
  if (header.length) elements.push({ type: 'header', rendered_html: header.map(textHtml).join('<br/>') });

  const slots = findContentSlots(xmlDoc);
  const gapStarts = new Map(slots.filter((s) => s.kind === 'gap').map((s) => [s.position, s]));
  const gapMembers = new Set(slots.flatMap((s) => s._gap));
  slots.filter((s) => s.kind === 'start').forEach((s) => elements.push(slotElement(s)));

  bodyBlocks(xmlDoc).forEach((block, idx) => {
    if (gapStarts.has(idx)) { elements.push(slotElement(gapStarts.get(idx))); return; }
    if (gapMembers.has(block)) return;
    if (block.localName === 'tbl') {
      const rows = descendants(block, (c) => c.localName === 'tr').map((tr) =>
        children(tr).filter((c) => c.localName === 'tc').map((tc) => {
          let cellText = descendants(tc, (c) => c.localName === 'p').map(elementText).join('\n').trim();
          if (excluded.some((h) => cellText.includes(h))) cellText = '';
          return textHtml(cellText).replace(/\n/g, '<br/>');
        })
      );
      if (rows.length) elements.push({ type: 'table', rows });
      return;
    }
    const txt = elementText(block);
    if (!txt.trim()) {
      if (hasImage(block)) elements.push({ type: 'image' });
      return;
    }
    if (excluded.some((h) => txt.includes(h))) return;
    const ppr = block.localName === 'p' ? child(block, 'pPr') : null;
    const styleId = wAttr(ppr && child(ppr, 'pStyle'), 'val');
    const jc = wAttr(ppr && child(ppr, 'jc'), 'val');
    const stripped = txt.trim();
    const blockValue = replacements?.[stripped];
    if (blockValue && String(blockValue).includes('\n') && stripped.startsWith('[')) {
      elements.push({ type: 'slot', slot_id: null, label: stripped, filled: true, blocks: renderContentBlocksHtml(String(blockValue), sortedReps, signatureDataUrl) });
      return;
    }
    elements.push({
      type: 'paragraph',
      style: styleId || 'Normal',
      is_heading: /heading|title/i.test(styleId),
      align: { center: 'center', right: 'right', end: 'right', both: 'justify' }[jc] || '',
      raw_text: txt,
      rendered_html: textHtml(txt).replace(/\n/g, '<br/>'),
    });
  });
  slots.filter((s) => s.kind === 'end').forEach((s) => elements.push(slotElement(s)));
  const footer = partLines('footer');
  if (footer.length) elements.push({ type: 'footer', rendered_html: footer.map(textHtml).join('<br/>') });
  return elements;
}

// ---------------------------------------------------------------------------
// Generation
// ---------------------------------------------------------------------------

/** Builds the finished .docx in the browser and returns it as a Blob. */
export async function generateDocxInBrowser(filepath, { replacements = {}, hiddenClauses = [], insertions = {}, overlayFields = [] } = {}) {
  const entry = templateStore.get(filepath);
  if (!entry) throw new Error('Template is no longer loaded in this browser tab. Please upload it again.');
  const { zip, xmlDoc, parts, stylesDoc } = await openPackage(entry.buffer);
  const allDocs = [xmlDoc, ...parts.map((p) => p.xml)];

  applyContentInsertions(xmlDoc, stylesDoc, insertions);
  applyOverlayFields(xmlDoc, overlayFields);
  expandBlockPlaceholders(allDocs, stylesDoc, replacements);
  removeHiddenClauses(xmlDoc, hiddenClauses);
  replaceInDocs(allDocs, replacements);

  const serializer = new XMLSerializer();
  zip.file('word/document.xml', serializer.serializeToString(xmlDoc));
  for (const part of parts) zip.file(part.path, serializer.serializeToString(part.xml));
  return zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    compression: 'DEFLATE',
  });
}
