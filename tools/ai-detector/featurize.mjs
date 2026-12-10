/**
 * Turns corpus.jsonl into the numeric arrays train.py reads, using the app's own
 * feature code. Usage: node featurize.mjs <corpus.jsonl> <out-dir>
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { cleanText, splitSentences, analysePassage, countWords, englishShare, STYLE_FEATURES, HASH_SIZE, MIN_WORDS } from '../../frontend/src/aiText/features.js';

const [, , input, outDir] = process.argv;
let seed = 12345;
const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

const ptr = [0]; const idxParts = []; const valParts = []; const style = [];
const meta = fs.createWriteStream(path.join(outDir, 'meta.jsonl'));
let nnz = 0; let rows = 0;

/** One or two passages of 60-350 words per document, cut at sentence ends. */
function passages(sentences, role) {
  const out = []; let i = 0;
  const limit = role === 'exam' ? 1 : 2;
  while (i < sentences.length && out.length < limit) {
    const target = role === 'exam' ? 350 : Math.round(MIN_WORDS + (rand() ** 1.4) * 290);
    const cur = []; let n = 0;
    while (i < sentences.length && n < target) { cur.push(sentences[i]); n += countWords(sentences[i].text); i += 1; }
    if (n >= MIN_WORDS) out.push(cur);
  }
  return out;
}

for await (const line of readline.createInterface({ input: fs.createReadStream(input), crlfDelay: Infinity })) {
  const r = JSON.parse(line);
  const text = cleanText(r.text);
  if (englishShare(text) < 0.22) continue;
  for (const p of passages(splitSentences(text), r.role)) {
    const a = analysePassage(p);
    const keys = Uint32Array.from(a.ngrams.keys()); const vals = Float32Array.from(a.ngrams.values());
    idxParts.push(Buffer.from(keys.buffer)); valParts.push(Buffer.from(vals.buffer));
    nnz += keys.length; ptr.push(nnz); style.push(...a.style); rows += 1;
    const { id, label, source, domain, model, family, role, group } = r;
    meta.write(`${JSON.stringify({ id, label, source, domain, model, family, role, group, words: a.words, ...(process.env.TEXT ? { text: p.map((s) => s.text).join(' ') } : {}) })}\n`);
  }
}
meta.end();
fs.writeFileSync(path.join(outDir, 'ptr.u32'), Buffer.from(Uint32Array.from(ptr).buffer));
fs.writeFileSync(path.join(outDir, 'idx.u32'), Buffer.concat(idxParts));
fs.writeFileSync(path.join(outDir, 'val.f32'), Buffer.concat(valParts));
fs.writeFileSync(path.join(outDir, 'style.f32'), Buffer.from(Float32Array.from(style).buffer));
fs.writeFileSync(path.join(outDir, 'info.json'), JSON.stringify({ rows, hash: HASH_SIZE, style: STYLE_FEATURES }));
console.log({ rows, nnz });
