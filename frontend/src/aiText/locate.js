/**
 * Finds where the detector's cleaned sentences sit in the text the user typed, so a
 * single sentence or paragraph can be edited in place without touching the rest
 * (headings, lists, line breaks and other formatting are kept).
 */

const WORD = /[\p{L}\p{N}]+/gu;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Between two words: any punctuation or spacing, including citation marks like [12].
const GAP = '(?:[^\\p{L}\\p{N}]|\\[\\d[^\\]]{0,20}\\])+';

/** [start, end] of `snippet` in `raw`, searching from `from`; null when not found. */
export function locate(raw, snippet, from = 0) {
  const words = snippet.match(WORD);
  if (!words) return null;
  const re = new RegExp(words.map(esc).join(GAP), 'gu');
  re.lastIndex = from;
  const m = re.exec(raw);
  if (!m) return null;
  let end = m.index + m[0].length;
  const tail = raw.slice(end).match(/^[.!?…:;]*["'”’)\]]*/u);
  if (tail) end += tail[0].length;
  let start = m.index;
  if (/^["'“‘(]/u.test(snippet) && /["'“‘(]/u.test(raw[start - 1] || '')) start -= 1;
  return [start, end];
}

/** Spans for every sentence, in order. A sentence that cannot be found gets null. */
export function locateAll(raw, sentences) {
  const spans = [];
  let from = 0;
  for (const s of sentences) {
    const span = locate(raw, s.text, from);
    spans.push(span);
    if (span) from = span[1];
  }
  return spans;
}

/** Span covering a run of sentences (by index), or null if any edge is missing. */
export function unitSpan(spans, ix) {
  const first = spans[ix[0]];
  const last = spans[ix[ix.length - 1]];
  return first && last ? [first[0], last[1]] : null;
}

export function replaceSpan(raw, [start, end], text) {
  return raw.slice(0, start) + text + raw.slice(end);
}
