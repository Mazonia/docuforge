/**
 * Runs the finished detector, exactly as the app does, on passages it never saw in
 * training and writes the results the app shows under "How accurate is this?".
 *
 * Usage: node evaluate.mjs <corpus.jsonl> <report.json>
 */
import fs from 'node:fs';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { detect, parseModel } from '../../frontend/src/aiText/detector.js';

const dir = fileURLToPath(new URL('../../frontend/src/aiText/', import.meta.url));
const bin = fs.readFileSync(`${dir}model.bin`);
const model = parseModel(JSON.parse(fs.readFileSync(`${dir}model.json`, 'utf8')), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));

const GROUPS = {
  exam2026: (r) => (r.label ? `2026|${r.model}` : `human|${r.domain === 'wikipedia' ? 'Wikipedia articles (before 2022)' : 'Academic papers, non-English-speaking countries'}`),
  exam_essays: (r) => `2026|${r.model}`,
  exam_ielts: () => 'human|Practice essays by English learners (IELTS)',
  TOEFL_real_91: () => 'human|Test essays by English learners (TOEFL)',
  CollegeEssay_real_70: () => 'human|US college admission essays',
  CS224N_real_145: () => 'human|Stanford student project abstracts',
  attack_polish: () => 'edited|AI text polished by another AI',
  attack_dipper: () => 'edited|AI text run through a paraphrasing tool',
  attack_back_translation: () => 'edited|AI text translated and back',
};

const tally = {}; const fam = { asked: 0, named: 0, right: 0 };
for await (const line of readline.createInterface({ input: fs.createReadStream(process.argv[2]) })) {
  const r = JSON.parse(line);
  if (r.role !== 'exam' || !GROUPS[r.source]) continue;
  const d = detect(model, r.text);
  if (d.status !== 'ok') continue;
  const key = GROUPS[r.source](r);
  const t = (tally[key] ||= { n: 0, strong: 0, some: 0, unclear: 0, human: 0 });
  t.n += 1; t[d.level] += 1;
  if (d.attribution && model.families.some((f) => f.id === r.family) && key.startsWith('2026')) {
    fam.asked += 1;
    if (d.attribution.sure) { fam.named += 1; if (d.attribution.ranked[0].id === r.family) fam.right += 1; }
  }
}
const rows = Object.entries(tally).map(([k, t]) => { const [kind, name] = k.split('|'); return { kind, name, ...t }; })
  .sort((a, b) => a.kind.localeCompare(b.kind) || b.strong / b.n - a.strong / a.n);
const sum = (kind) => rows.filter((r) => r.kind === kind).reduce((a, r) => ({ n: a.n + r.n, strong: a.strong + r.strong, some: a.some + r.some, unclear: a.unclear + r.unclear, human: a.human + r.human }), { n: 0, strong: 0, some: 0, unclear: 0, human: 0 });
const report = { totals: { human: sum('human'), ai2026: sum('2026'), edited: sum('edited') }, rows, family: fam };
fs.writeFileSync(process.argv[3], `${JSON.stringify(report, null, 1)}\n`);
const pc = (a, n) => `${((100 * a) / n).toFixed(1)}%`.padStart(7);
for (const r of rows) console.log(r.kind.padEnd(7), String(r.n).padStart(4), 'strong', pc(r.strong, r.n), 'some', pc(r.some, r.n), 'unclear', pc(r.unclear, r.n), 'human', pc(r.human, r.n), r.name);
console.log(JSON.stringify(report.totals), fam);
