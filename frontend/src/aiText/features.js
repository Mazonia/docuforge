/**
 * Text analysis shared by the AI-text detector in the browser and by the training
 * script in tools/ai-detector. Both import this file, so a passage is measured the
 * same way when the model is trained, tested and used.
 *
 * Nothing here touches the DOM or the network.
 */

export const HASH_BITS = 17;
export const HASH_SIZE = 1 << HASH_BITS;
export const MIN_WORDS = 60;

// ---------------------------------------------------------------------------
// Hidden-character checks
// ---------------------------------------------------------------------------

const ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF\u00AD]/g;

// Cyrillic / Greek letters that look like Latin ones, used to fool detectors.
const HOMOGLYPHS = {
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i', ѕ: 's', ј: 'j', ԁ: 'd', һ: 'h', ӏ: 'l', ո: 'n',
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', У: 'Y', І: 'I', Ѕ: 'S', Ј: 'J',
  ο: 'o', α: 'a', ν: 'v', ρ: 'p', Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X',
};
const HOMOGLYPH_RE = new RegExp(`[${Object.keys(HOMOGLYPHS).join('')}]`, 'g');

/** Finds invisible characters and look-alike letters hidden inside Latin words. */
export function inspectCharacters(raw) {
  const text = String(raw || '');
  // Joiners next to non-Latin scripts or emoji are normal, so only count those between Latin letters or spaces.
  let invisible = 0;
  for (const m of text.matchAll(ZERO_WIDTH)) {
    const before = text[m.index - 1] || ' ';
    const after = text[m.index + 1] || ' ';
    if (m.index > 0 && /[A-Za-z0-9\s.,]/.test(before) && /[A-Za-z0-9\s.,]/.test(after)) invisible += 1;
  }
  let lookalikes = 0;
  for (const w of text.match(/\p{L}+/gu) || []) {
    if (/[A-Za-z]/.test(w)) lookalikes += (w.match(HOMOGLYPH_RE) || []).length;
  }
  return { invisible, lookalikes };
}

// ---------------------------------------------------------------------------
// Clean-up
// ---------------------------------------------------------------------------

const REFERENCE_HEADING = /^\s*(?:\d+\.?\s*)?(references|bibliography|works cited|reference list)\s*:?\s*$/i;

/** Removes hidden characters, list/Markdown markup, headings and the reference list. */
export function cleanText(raw) {
  let t = String(raw || '').replace(/\r\n?/g, '\n').replace(ZERO_WIDTH, '');
  t = t.replace(/\p{L}+/gu, (w) => (/[A-Za-z]/.test(w) ? w.replace(HOMOGLYPH_RE, (c) => HOMOGLYPHS[c]) : w));
  t = t
    .replace(/[\u2018\u2019\u201B\u02BC\u0060\u00B4]/g, "'")
    .replace(/[\u201C\u201D\u201E\u00AB\u00BB]/g, '"')
    .replace(/''/g, '"')
    .replace(/[\u00A0\u2000-\u200A\u202F\t]/g, ' ')
    .replace(/\u2026/g, '...')
    .replace(/\s*(?:---|--|\u2014|\u2015)\s*/g, ' \u2014 ')
    .replace(/ \u2013 /g, ' \u2014 ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]\n]*)\]\((?:[^)\n]*)\)/g, '$1')
    .replace(/https?:\/\/\S+|www\.\S+/g, '')
    .replace(/\[([^\]\n]{1,80})\]/g, (m, inner) => (/^[\d,;\s\u2013-]+$/.test(inner) ? '' : inner))
    .replace(/\*\*|__|~~/g, '')
    .replace(/(^|\s)[*_]([^*_\n]+)[*_](?=[\s.,;:!?]|$)/g, '$1$2');

  const lines = t.split('\n');
  const refAt = lines.findIndex((l, i) => i > lines.length * 0.4 && REFERENCE_HEADING.test(l));
  const kept = refAt === -1 ? lines : lines.slice(0, refAt);

  // Re-join hard-wrapped lines, then drop headings and other fragments.
  const paras = [];
  let cur = '';
  const flush = () => { if (cur.trim()) paras.push(cur.trim()); cur = ''; };
  for (const rawLine of kept) {
    const wasList = /^\s*(?:#{1,6}\s|[-*+\u2022\u25CF\u25AA]\s|\d{1,3}[.)]\s|>|\|)/.test(rawLine);
    const line = rawLine.replace(/^\s*(?:#{1,6}\s+|[-*+\u2022\u25CF\u25AA]\s+|\d{1,3}[.)]\s+|>\s*)/, '').trim();
    if (!line || /^[-=_*|\s:]+$/.test(line)) { flush(); continue; }
    if (wasList) { flush(); cur = line; flush(); continue; }
    if (cur && (cur.length < 45 || /[.!?]["')]?$/.test(cur))) flush();
    cur = cur ? `${cur} ${line}` : line;
  }
  flush();

  return paras
    .filter((p) => /[.!?]["')]?$/.test(p) || p.split(/\s+/).length >= 12)
    .map((p) => p
      .replace(/\s+([,.;:!?%)])/g, '$1')
      .replace(/([(])\s+/g, '$1')
      .replace(/\b(\w+)\s+(n't|'s|'re|'ve|'ll|'d|'m)\b/gi, '$1$2')
      .replace(/\s{2,}/g, ' ')
      .trim())
    .join('\n');
}

const ABBREV = /(?:\b(?:mr|mrs|ms|dr|prof|st|vs|etc|fig|eq|no|vol|al|inc|ltd|jr|sr|dept|approx|cf|e\.g|i\.e|u\.s|u\.k|a\.m|p\.m)|\b[A-Z])\.$/i;

/** Splits into sentences, keeping the offsets so the UI can highlight them. */
export function splitSentences(text) {
  const out = [];
  const re = /[^\n]+/g;
  for (const para of text.matchAll(re)) {
    const s = para[0];
    let start = 0;
    const stop = /[.!?]+["')\]]*(?=\s+["'([]?[A-Z0-9\u00C0-\u024F])/g;
    for (const m of s.matchAll(stop)) {
      const end = m.index + m[0].length;
      const piece = s.slice(start, end);
      if (m[0] === '.' && ABBREV.test(piece.trimEnd())) continue;
      if (piece.trim()) out.push({ text: piece.trim(), para: para.index });
      start = end;
    }
    const rest = s.slice(start).trim();
    if (rest) out.push({ text: rest, para: para.index });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

const TOKEN_RE = /[A-Za-z\u00C0-\u024F]+(?:'[A-Za-z]+)?|\d+(?:[.,]\d+)*|\.\.\.|[.,;:!?()"\u2014%$&/-]/g;

const FUNCTION_WORDS = new Set((
  'a an the this that these those my your his her its our their i you he she it we they me him us them who whom whose which what '
  + 'and or but nor so yet for if because although though while whereas unless until since when where why how as than whether '
  + 'of in on at by to from with without within into onto upon about above below over under between among through during before after against across along around behind beyond despite toward towards via per like '
  + 'is are was were be been being am do does did done doing have has had having can could will would shall should may might must '
  + 'not no never only also just even still very more most much many some any all both each every either neither few several such other another same own too quite rather almost often always sometimes usually '
  + 'there here then now thus therefore however moreover furthermore additionally consequently nevertheless instead indeed perhaps '
  + "don't doesn't didn't isn't aren't wasn't weren't can't couldn't won't wouldn't shouldn't it's i'm i've i'd i'll you're you've you'll he's she's we're we've they're they've that's there's what's let's "
  + 'one two first second up down out off back away again once'
).split(/\s+/));

const SUFFIXES = ['ization', 'ational', 'ation', 'ition', 'tion', 'sion', 'ment', 'ness', 'ity', 'ance', 'ence', 'ship', 'ism', 'ist', 'ous', 'ive', 'ful', 'less', 'able', 'ible', 'ical', 'ic', 'al', 'ary', 'ize', 'ing', 'ed', 'ly', 'er', 'es', 's'];

function skeletonOf(tok) {
  if (tok === '<n>' || tok === '<p>' || !/[a-z]/.test(tok)) return tok;
  if (FUNCTION_WORDS.has(tok)) return tok;
  for (const s of SUFFIXES) if (tok.length > s.length + 2 && tok.endsWith(s)) return `~${s}`;
  return '~';
}

/** Word tokens for one sentence. Names and numbers are masked so topics count for less. */
export function tokenize(sentence) {
  const raw = sentence.match(TOKEN_RE) || [];
  const out = [];
  let first = true;
  for (const t of raw) {
    if (/^\d/.test(t)) { out.push('<n>'); first = false; continue; }
    if (/^[A-Za-z\u00C0-\u024F]/.test(t)) {
      const low = t.toLowerCase();
      if (!first && /^[A-Z\u00C0-\u00DE]/.test(t) && t !== 'I' && !t.startsWith("I'")) out.push('<p>');
      else out.push(low);
      first = false;
    } else {
      out.push(t);
      if (t === ':' || t === '"') first = true;
    }
  }
  return out;
}

const isWord = (t) => /[a-z\u00DF-\u024F]/.test(t) || t === '<p>';

export function countWords(text) {
  return (String(text || '').match(/[A-Za-z0-9\u00C0-\u024F]+(?:['-][A-Za-z0-9]+)*/g) || []).length;
}

/** Share of words that are common English function words: about 0.40-0.55 for English prose. */
export function englishShare(text) {
  const words = (String(text || '').toLowerCase().match(/[\p{L}']+/gu) || []);
  if (!words.length) return 0;
  return words.filter((w) => FUNCTION_WORDS.has(w)).length / words.length;
}

// ---------------------------------------------------------------------------
// Hashed n-grams
// ---------------------------------------------------------------------------

export function hashKey(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) & (HASH_SIZE - 1);
}

/** Returns Map<hashIndex, value>. Word and syntax groups are each L2-normalised. */
export function ngramFeatures(tokenSentences) {
  const word = new Map();
  const syn = new Map();
  const add = (m, key) => { const h = hashKey(key); m.set(h, (m.get(h) || 0) + 1); };
  for (const toks of tokenSentences) {
    const n = toks.length;
    const skel = toks.map(skeletonOf);
    for (let i = 0; i < n; i += 1) {
      add(word, `1 ${toks[i]}`);
      if (i + 1 < n) add(word, `2 ${toks[i]} ${toks[i + 1]}`);
      if (i + 2 < n) {
        add(word, `3 ${toks[i]} ${toks[i + 1]} ${toks[i + 2]}`);
        add(syn, `s3 ${skel[i]} ${skel[i + 1]} ${skel[i + 2]}`);
      }
      if (i + 1 < n) add(syn, `s2 ${skel[i]} ${skel[i + 1]}`);
      if (i + 3 < n) add(syn, `s4 ${skel[i]} ${skel[i + 1]} ${skel[i + 2]} ${skel[i + 3]}`);
    }
    if (n > 1) {
      add(word, `^ ${toks[0]}`);
      add(word, `^ ${toks[0]} ${toks[1]}`);
      add(syn, `^ ${skel[0]} ${skel[1]}${n > 2 ? ` ${skel[2]}` : ''}`);
      add(syn, `$ ${skel[n - 2]} ${skel[n - 1]}`);
    }
  }
  const out = new Map();
  for (const m of [word, syn]) {
    let norm = 0;
    for (const [k, v] of m) { const x = 1 + Math.log(v); m.set(k, x); norm += x * x; }
    norm = Math.sqrt(norm) || 1;
    for (const [k, v] of m) out.set(k, (out.get(k) || 0) + v / norm);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Style measurements
// ---------------------------------------------------------------------------

const STOCK_WORDS = new Set((
  'delve delves delving tapestry testament underscore underscores underscoring underscored pivotal crucial vital intricate intricacies multifaceted nuanced '
  + 'landscape realm realms paramount foster fosters fostering fostered leverage leverages leveraging harness harnessing showcase showcases showcasing '
  + 'navigate navigating robust seamless seamlessly comprehensive holistic transformative groundbreaking enhance enhances enhancing enhanced '
  + 'profound profoundly vibrant bustling myriad plethora intertwined interplay elevate elevating unlock unlocking embark journey resonate resonates '
  + 'compelling meticulous meticulously invaluable indelible enduring evolving ever-evolving notably importantly ultimately furthermore moreover additionally '
  + 'highlights highlighting emphasizes emphasizing facilitate facilitates ensuring align aligns aligned beacon synergy empower empowers empowering'
).split(/\s+/));

const STOCK_PHRASES = [
  /\bit(?:'s| is) (?:important|worth|crucial|essential|vital) (?:to )?(?:note|noting|remember|mention|mentioning|recognize|understand)\b/gi,
  /\bplay(?:s|ed|ing)? an? (?:\w+ )?(?:crucial|vital|key|pivotal|significant|important|central|essential) (?:role|part)\b/gi,
  /\bin (?:today's|the (?:modern|digital|ever|contemporary))\b/gi,
  /\b(?:not only|not just|not merely|more than just)\b/gi,
  /\bin (?:conclusion|summary|essence)\b/gi,
  /\ba (?:wide )?(?:range|variety|array|wealth|testament|reminder) (?:of|to)\b/gi,
  /\b(?:serves?|served|stands?|stood) as (?:a|an|the)\b/gi,
  /\b(?:rich|complex|delicate|intricate) (?:history|tapestry|interplay|balance|web)\b/gi,
  /\b(?:one of the most|when it comes to|at its core|that being said|by understanding|by embracing)\b/gi,
];

const CONTRACTION = /\b\w+(?:n't|'re|'ve|'ll|'m|'d)\b|\b(?:it|that|there|he|she|what|who|let|here)'s\b/gi;

export const STYLE_FEATURES = [
  'sentLenMean', 'sentLenCv', 'shortSent', 'longSent', 'sentLenStep', 'paraLenCv',
  'comma', 'semicolon', 'colon', 'dash', 'question', 'exclaim', 'paren', 'quote', 'hyphen',
  'contraction', 'firstPerson', 'secondPerson', 'variety', 'hapax', 'wordLen', 'longWord', 'veryLongWord',
  'functionShare', 'adverb', 'ingClause', 'triad', 'stockWord', 'stockPhrase', 'openerVariety', 'theOpener',
  'number', 'proper', 'andRate', 'ofRate', 'thatRate', 'passive', 'nominal', 'allLowerStart', 'ellipsis',
];

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };

/** Interpretable measurements, in the order of STYLE_FEATURES. Rates are per 100 words. */
export function styleFeatures(sentences, tokenSentences) {
  const text = sentences.map((s) => s.text).join(' ');
  const toks = tokenSentences.flat();
  const words = toks.filter(isWord);
  const W = Math.max(words.length, 1);
  const per = (n) => (100 * n) / W;
  const count = (re) => (text.match(re) || []).length;
  const lens = tokenSentences.map((t) => t.filter((x) => isWord(x) || x === '<n>').length).filter((n) => n > 0);
  const S = Math.max(lens.length, 1);
  const plain = words.filter((w) => w !== '<p>');

  // Distinct words inside a moving 50-word window: comparable across lengths.
  let variety = 0;
  const win = Math.min(50, words.length);
  if (win > 0) {
    const steps = Math.max(1, words.length - win + 1);
    let n = 0;
    for (let i = 0; i < steps; i += Math.max(1, Math.floor(steps / 20))) { variety += new Set(words.slice(i, i + win)).size / win; n += 1; }
    variety /= n;
  }
  const freq = new Map();
  for (const w of plain.slice(0, 200)) freq.set(w, (freq.get(w) || 0) + 1);
  const hapax = [...freq.values()].filter((v) => v === 1).length / Math.max(freq.size, 1);

  const paraLens = new Map();
  sentences.forEach((s, i) => paraLens.set(s.para, (paraLens.get(s.para) || 0) + (tokenSentences[i]?.length || 0)));
  const pl = [...paraLens.values()];

  let ing = 0; let triad = 0; let passive = 0;
  for (const t of tokenSentences) {
    for (let i = 0; i < t.length; i += 1) {
      if (t[i] === ',' && t[i + 1] && /^[a-z]{3,}ing$/.test(t[i + 1])) ing += 1;
      if (t[i] === ',' && (t[i + 1] === 'and' || t[i + 1] === 'or')) {
        for (let j = Math.max(0, i - 5); j < i; j += 1) if (t[j] === ',') { triad += 1; break; }
      }
      if (/^(?:is|are|was|were|be|been|being)$/.test(t[i]) && t[i + 1] && (/ed$/.test(t[i + 1]) || /ed$/.test(t[i + 2] || ''))) passive += 1;
    }
  }
  const openers = tokenSentences.map((t) => t.find(isWord)).filter(Boolean);
  const steps = lens.slice(1).map((n, i) => Math.abs(n - lens[i]));
  const avgLen = mean(lens) || 1;
  const stockPhrase = STOCK_PHRASES.reduce((n, re) => n + count(re), 0);
  const of = (re) => words.filter((w) => re.test(w)).length;

  const v = {
    sentLenMean: avgLen,
    sentLenCv: lens.length > 1 ? sd(lens) / avgLen : 0.4,
    shortSent: lens.filter((n) => n < 9).length / S,
    longSent: lens.filter((n) => n > 30).length / S,
    sentLenStep: steps.length ? mean(steps) / avgLen : 0.4,
    paraLenCv: pl.length > 1 ? sd(pl) / (mean(pl) || 1) : 0.4,
    comma: per(toks.filter((t) => t === ',').length),
    semicolon: per(toks.filter((t) => t === ';').length),
    colon: per(toks.filter((t) => t === ':').length),
    dash: per(toks.filter((t) => t === '\u2014').length),
    question: per(toks.filter((t) => t === '?').length),
    exclaim: per(toks.filter((t) => t === '!').length),
    paren: per(toks.filter((t) => t === '(').length),
    quote: per(toks.filter((t) => t === '"').length),
    hyphen: per(toks.filter((t) => t === '-').length),
    contraction: per(count(CONTRACTION)),
    firstPerson: per(of(/^(?:i|me|my|mine|we|us|our|ours|i'm|i've|i'd|i'll|we're|we've)$/)),
    secondPerson: per(of(/^(?:you|your|yours|you're|you've|you'll)$/)),
    variety,
    hapax,
    wordLen: mean(plain.map((w) => w.length)),
    longWord: per(plain.filter((w) => w.length >= 8).length),
    veryLongWord: per(plain.filter((w) => w.length >= 12).length),
    functionShare: per(words.filter((w) => FUNCTION_WORDS.has(w)).length),
    adverb: per(of(/^[a-z]{3,}ly$/)),
    ingClause: per(ing),
    triad: per(triad),
    stockWord: per(words.filter((w) => STOCK_WORDS.has(w)).length),
    stockPhrase: per(stockPhrase),
    openerVariety: new Set(openers).size / Math.max(openers.length, 1),
    theOpener: openers.filter((w) => w === 'the' || w === 'this').length / S,
    number: per(toks.filter((t) => t === '<n>').length),
    proper: per(words.filter((w) => w === '<p>').length),
    andRate: per(of(/^and$/)),
    ofRate: per(of(/^of$/)),
    thatRate: per(of(/^that$/)),
    passive: per(passive),
    nominal: per(of(/(?:tion|sion|ment|ness|ity|ance|ence)s?$/)),
    allLowerStart: sentences.filter((s) => /^[a-z]/.test(s.text)).length / S,
    ellipsis: per(toks.filter((t) => t === '...').length),
  };
  return STYLE_FEATURES.map((k) => (Number.isFinite(v[k]) ? v[k] : 0));
}

/** Everything the model needs for one passage of already-clean text. */
export function analysePassage(sentences) {
  const tokenSentences = sentences.map((s) => tokenize(s.text));
  return {
    words: tokenSentences.reduce((n, t) => n + t.filter((x) => isWord(x) || x === '<n>').length, 0),
    ngrams: ngramFeatures(tokenSentences),
    style: styleFeatures(sentences, tokenSentences),
  };
}
