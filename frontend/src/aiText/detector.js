/**
 * AI-text detector. Runs entirely on the user's device.
 *
 * A linear model (trained by tools/ai-detector) scores the wording, sentence
 * structure and style of a passage. The score itself means nothing to a reader, so
 * it is reported as two measured rates: how many human-written and how many
 * AI-written test passages of similar length scored at least this high.
 */
import { cleanText, splitSentences, tokenize, analysePassage, inspectCharacters, countWords, englishShare, hashKey, STYLE_FEATURES, HASH_SIZE, MIN_WORDS } from './features.js';

/** model.json + model.bin -> model. Kept free of fetch() so tests can load it in Node. */
export function parseModel(meta, buffer) {
  const all = new Int8Array(buffer);
  const vec = (k) => all.subarray(k * HASH_SIZE, (k + 1) * HASH_SIZE);
  if (all.length !== HASH_SIZE * (1 + meta.families.length)) throw new Error('The detector model file is incomplete.');
  return { ...meta, weights: vec(0), familyWeights: meta.families.map((_, i) => vec(i + 1)) };
}

let modelPromise = null;
export function loadModel() {
  if (!modelPromise) {
    modelPromise = (async () => {
      const [{ default: meta }, resp] = await Promise.all([
        import('./model.json'),
        fetch(new URL('./model.bin', import.meta.url)),
      ]);
      if (!resp.ok) throw new Error('The detector model could not be loaded.');
      return parseModel(meta, await resp.arrayBuffer());
    })().catch((err) => { modelPromise = null; throw err; });
  }
  return modelPromise;
}

function styleZ(model, style) {
  return style.map((v, i) => Math.max(-4, Math.min(4, (v - model.styleMean[i]) / model.styleSd[i])));
}

function rawScore(model, a) {
  let s = 0;
  for (const [h, v] of a.ngrams) s += model.weights[h] * v;
  s = s * model.scale + model.intercept;
  styleZ(model, a.style).forEach((z, i) => { s += z * model.styleWeights[i]; });
  return s;
}

const bucketFor = (model, words) => model.calibration.find((b) => words < b.maxWords) || model.calibration[model.calibration.length - 1];

/** Share of reference scores that are >= score, from a sorted table of [score, share] points. */
function shareAbove(table, score) {
  if (score <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i += 1) {
    if (score <= table[i][0]) {
      const [x0, y0] = table[i - 1]; const [x1, y1] = table[i];
      return x1 === x0 ? y1 : y0 + ((y1 - y0) * (score - x0)) / (x1 - x0);
    }
  }
  return table[table.length - 1][1];
}

/** Verdict levels, from the measured error rates. */
export const LEVELS = {
  strong: { label: 'Strong signs of AI writing', short: 'Strong AI signs' },
  some: { label: 'Some signs of AI writing', short: 'Some AI signs' },
  unclear: { label: 'Can’t tell', short: 'Unclear' },
  human: { label: 'Reads like human writing', short: 'Human-like' },
};

function levelFor(humanRate, aiRate) {
  if (humanRate <= 0.01) return 'strong';
  if (humanRate <= 0.05) return 'some';
  if (aiRate >= 0.95) return 'human';
  return 'unclear';
}

function grade(model, words, score) {
  const b = bucketFor(model, words);
  const humanRate = shareAbove(b.human, score);
  const aiRate = shareAbove(b.ai, score);
  return { score, humanRate, aiRate, level: levelFor(humanRate, aiRate) };
}

/** Groups sentences into passages of about 180 words; a short tail joins the last one. */
function passagesOf(sentences, counts, target = 180) {
  const out = [];
  let cur = []; let n = 0;
  sentences.forEach((_, i) => {
    cur.push(i); n += counts[i];
    if (n >= target) { out.push(cur); cur = []; n = 0; }
  });
  if (cur.length) {
    if (n < MIN_WORDS && out.length) out[out.length - 1].push(...cur);
    else out.push(cur);
  }
  return out;
}

/** Phrases in the text that moved the score up the most. */
function phraseEvidence(model, tokenSentences, ngrams, limit = 8) {
  const best = new Map();
  for (const toks of tokenSentences) {
    for (let n = 2; n <= 3; n += 1) {
      for (let i = 0; i + n <= toks.length; i += 1) {
        const g = toks.slice(i, i + n);
        if (g.some((t) => t.startsWith('<') || /^[^a-z,\u2014]/.test(t)) || g[g.length - 1] === ',') continue;
        const key = `${n} ${g.join(' ')}`;
        if (best.has(key)) continue;
        const h = hashKey(key);
        best.set(key, model.weights[h] * (ngrams.get(h) || 0) * model.scale);
      }
    }
  }
  const picked = [];
  for (const [key, v] of [...best.entries()].sort((a, b) => b[1] - a[1])) {
    if (v <= 0.01 || picked.length >= limit) break;
    const text = key.slice(2).replace(/^, /, '').replace(/ ,/g, ',');
    if (picked.some((p) => p.includes(text) || text.includes(p))) continue;
    picked.push(text);
  }
  return picked;
}

const STYLE_NOTES = {
  sentLenCv: ['Sentence length variation', (v) => v.toFixed(2), 'Little variation between sentence lengths', 'Plenty of variation between sentence lengths'],
  sentLenMean: ['Average sentence length', (v) => `${v.toFixed(0)} words`, 'Short sentences', 'Long sentences'],
  wordLen: ['Average word length', (v) => `${v.toFixed(1)} letters`, 'Short, everyday words', 'Long, formal words'],
  contraction: ['Contractions', (v) => `${v.toFixed(1)} per 100 words`, 'Few contractions', 'Many contractions'],
  firstPerson: ['First person (I, we, my)', (v) => `${v.toFixed(1)} per 100 words`, 'Little first person', 'A lot of first person'],
  stockWord: ['Stock AI vocabulary', (v) => `${v.toFixed(1)} per 100 words`, 'Little stock vocabulary', 'A lot of stock vocabulary ("crucial", "foster", "landscape" …)'],
  stockPhrase: ['Stock phrases', (v) => `${v.toFixed(1)} per 100 words`, 'Few stock phrases', 'Many stock phrases ("plays a vital role" …)'],
  ingClause: ['Trailing "-ing" clauses', (v) => `${v.toFixed(1)} per 100 words`, 'Few trailing "-ing" clauses', 'Many trailing clauses like ", ensuring that …"'],
  triad: ['Lists of three or more', (v) => `${v.toFixed(1)} per 100 words`, 'Few lists', 'Many "X, Y, and Z" lists'],
  dash: ['Em dashes', (v) => `${v.toFixed(1)} per 100 words`, 'Few dashes', 'Many dashes'],
  variety: ['Vocabulary variety', (v) => `${Math.round(v * 100)}%`, 'Repeats its words often', 'Rarely repeats a word'],
  proper: ['Names', (v) => `${v.toFixed(1)} per 100 words`, 'Few names', 'Many names'],
  number: ['Numbers', (v) => `${v.toFixed(1)} per 100 words`, 'Few numbers', 'Many numbers'],
  nominal: ['Abstract nouns (-tion, -ment, -ity)', (v) => `${v.toFixed(1)} per 100 words`, 'Few abstract nouns', 'Many abstract nouns'],
};

/** Measurements outside the usual range for human writing, with the range itself. */
function styleEvidence(model, style) {
  const out = [];
  STYLE_FEATURES.forEach((k, i) => {
    const note = STYLE_NOTES[k];
    const ref = model.styleRange[k];
    if (!note || !ref) return;
    const v = style[i];
    const high = v > ref.p90; const low = v < ref.p10;
    if (!high && !low) return;
    const z = Math.max(-4, Math.min(4, (v - model.styleMean[i]) / model.styleSd[i]));
    const push = z * model.styleWeights[i];
    out.push({ key: k, name: note[0], value: note[1](v), usual: `${note[1](ref.p10).replace(/ (?:words|letters|per 100 words)$/, '')} to ${note[1](ref.p90)}`, text: low ? note[2] : note[3], push });
  });
  return out.sort((a, b) => Math.abs(b.push) - Math.abs(a.push)).slice(0, 6);
}

/** Which model family the wording resembles most. Null when the model is not sure enough. */
function attribute(model, a) {
  const z = styleZ(model, a.style);
  const logits = model.families.map((f, k) => {
    let s = 0;
    const w = model.familyWeights[k];
    for (const [h, v] of a.ngrams) s += w[h] * v;
    s = s * model.familyScale[k] + model.familyIntercept[k];
    z.forEach((x, i) => { s += x * model.familyStyle[k][i]; });
    return s / model.familyTemperature;
  });
  const top = Math.max(...logits);
  const exp = logits.map((l) => Math.exp(l - top));
  const sum = exp.reduce((x, y) => x + y, 0);
  const ranked = model.families.map((f, i) => ({ ...f, p: exp[i] / sum })).sort((x, y) => y.p - x.p);
  return { ranked, sure: ranked[0].p >= model.familyMinP };
}

/**
 * @returns {{status:'ok'|'short'|'language', words:number, ...}}
 */
export function detect(model, raw) {
  const characters = inspectCharacters(raw);
  const text = cleanText(raw);
  const words = countWords(text);
  const base = { words, characters, minWords: MIN_WORDS };
  // Checked on the raw text too, so a page of headings or another language says why it was refused.
  if (countWords(raw) >= 15 && englishShare(raw) < 0.2) return { ...base, status: 'language' };
  if (words < MIN_WORDS) return { ...base, status: 'short' };

  const sentences = splitSentences(text);
  const tokenSentences = sentences.map((s) => tokenize(s.text));
  const counts = sentences.map((s) => countWords(s.text));
  const whole = analysePassage(sentences);

  const groups = passagesOf(sentences, counts);
  const passages = groups.map((ix) => {
    const a = ix.length === sentences.length ? whole : analysePassage(ix.map((i) => sentences[i]));
    return { sentences: ix, words: a.words, ...grade(model, a.words, rawScore(model, a)) };
  });
  // Long documents: the average of their passages, so one odd paragraph cannot decide it.
  const total = passages.reduce((n, p) => n + p.words, 0);
  const score = passages.reduce((n, p) => n + p.score * p.words, 0) / total;
  const overall = grade(model, whole.words, score);

  const strongWords = passages.filter((p) => p.level === 'strong').reduce((n, p) => n + p.words, 0);
  const humanWords = passages.filter((p) => p.level === 'human').reduce((n, p) => n + p.words, 0);
  const mixed = passages.length >= 3 && strongWords / total >= 0.15 && humanWords / total >= 0.15;

  const aiLike = overall.level === 'strong' || overall.level === 'some';
  return {
    ...base,
    status: 'ok',
    ...overall,
    passages,
    sentences,
    strongShare: strongWords / total,
    mixed,
    phrases: aiLike ? phraseEvidence(model, tokenSentences, whole.ngrams) : [],
    style: styleEvidence(model, whole.style),
    attribution: overall.level === 'strong' && model.families.length ? attribute(model, whole) : null,
  };
}

/**
 * Grades a checked text by passage (~180 words), paragraph or sentence.
 * Paragraphs and sentences under the minimum length are judged together with their
 * neighbours until there is enough text, and `withContext` says so.
 * @returns {Array<{sentences:number[], words:number, level:string, humanRate:number, aiRate:number, withContext:boolean}>}
 */
export function gradeUnits(model, result, mode = 'passage') {
  if (!result || result.status !== 'ok') return [];
  if (mode === 'passage') return result.passages.map((p) => ({ ...p, withContext: false }));
  const S = result.sentences;
  const counts = S.map((s) => countWords(s.text));
  const groups = [];
  if (mode === 'paragraph') {
    S.forEach((s, i) => {
      const last = groups[groups.length - 1];
      if (last && S[last[0]].para === s.para) last.push(i); else groups.push([i]);
    });
  } else {
    S.forEach((_, i) => groups.push([i]));
  }
  return groups.map((ix) => {
    let lo = ix[0]; let hi = ix[ix.length - 1];
    let n = ix.reduce((t, i) => t + counts[i], 0);
    // Widen evenly on both sides so the unit stays in the middle of its context.
    while (n < MIN_WORDS && (lo > 0 || hi < S.length - 1)) {
      if (hi < S.length - 1) { hi += 1; n += counts[hi]; }
      if (n < MIN_WORDS && lo > 0) { lo -= 1; n += counts[lo]; }
    }
    const a = analysePassage(S.slice(lo, hi + 1));
    return { sentences: ix, words: a.words, withContext: hi - lo + 1 > ix.length, ...grade(model, a.words, rawScore(model, a)) };
  });
}

/** "about 1 in 250" style wording for a small rate. */
export function rateText(rate, floor = 0.001) {
  if (rate <= floor) return `fewer than 1 in ${Math.round(1 / floor).toLocaleString()}`;
  if (rate < 0.1) return `about 1 in ${Math.round(1 / rate)}`;
  return `about ${Math.round(rate * 100)} in 100`;
}
