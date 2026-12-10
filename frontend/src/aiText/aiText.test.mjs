/**
 * Regression tests for the AI detector and humanizer engines. No test runner is
 * configured for the frontend, so these use Node's built-in one: run `node --test`
 * in this folder.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanText, inspectCharacters, countWords, englishShare } from './features.js';
import { humanize, applyEdits, segment } from './humanizer.js';
import { detect, gradeUnits, parseModel } from './detector.js';
import { locate, locateAll, unitSpan, replaceSpan } from './locate.js';

const dir = new URL('.', import.meta.url);
const bin = fs.readFileSync(new URL('model.bin', dir));
const model = parseModel(JSON.parse(fs.readFileSync(new URL('model.json', dir), 'utf8')), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));

const AI = `In today's rapidly evolving digital landscape, artificial intelligence has emerged as a pivotal force reshaping how organizations operate. By leveraging advanced machine learning, businesses can unlock unprecedented insights, streamline operations, and foster a culture of innovation. It is important to note that this integration is not merely a technological upgrade; it represents a fundamental shift in how value is created and delivered. Moreover, companies that embrace these cutting-edge tools position themselves to navigate the complexities of the modern marketplace with agility and confidence.`;

test('segment is lossless', () => {
  for (const t of [AI, 'Dr. Smith went to Washington. He saw the U.S. Capitol.\n\n- one\n- two', '# Heading\nShort.']) {
    assert.equal(segment(t).map((p) => p.text).join(''), t);
  }
});

test('humanizer leaves quotes, citations, numbers and [fields] untouched', () => {
  const t = 'The report (Mensah, 2021) states "we must delve into the data" for [Client Name], totalling 45,000 units.';
  const { pieces, edits } = humanize(t, { strength: 'strong', contractions: true });
  const out = applyEdits({ pieces, edits });
  for (const frag of ['"we must delve into the data"', '(Mensah, 2021)', '[Client Name]', '45,000']) {
    assert.ok(out.includes(frag), `lost: ${frag}`);
  }
});

test('humanizer adds no hidden characters and really changes stock prose', () => {
  const { pieces, edits } = humanize(AI, { strength: 'balanced' });
  const out = applyEdits({ pieces, edits });
  assert.equal(inspectCharacters(out).invisible, 0);
  assert.equal(inspectCharacters(out).lookalikes, 0);
  assert.ok(edits.length >= 4);
  assert.ok(!/\bleveraging\b|\bfoster\b|it is important to note/i.test(out));
});

test('cleanText strips zero-width characters and homoglyphs', () => {
  const sneaky = 'The​ cа​t sat.'.replace('ca', 'cа'); // Cyrillic a
  assert.ok(!/[​]/.test(cleanText(sneaky)));
  const ins = inspectCharacters('finаnce'); // Cyrillic а inside a Latin word
  assert.ok(ins.lookalikes >= 1);
});

test('detector refuses short and non-English input', () => {
  assert.equal(detect(model, 'Too short to judge.').status, 'short');
  const fr = 'Bonjour, ceci est un texte entièrement rédigé en français afin de vérifier que le détecteur refuse les langues autres que l’anglais, car il n’a été entraîné que sur des textes anglais et toute réponse serait une supposition hasardeuse et trompeuse pour l’utilisateur final.';
  assert.equal(detect(model, fr).status, 'language');
});

test('detector flags formulaic AI prose and clears a plain human account', () => {
  const ai = detect(model, AI);
  assert.equal(ai.status, 'ok');
  assert.ok(ai.humanRate <= 0.05, `humanRate ${ai.humanRate}`);
  assert.ok(['strong', 'some'].includes(ai.level));
  assert.ok(ai.phrases.length > 0);

  const human = `We tested the valve for three days before the pipe failed anyway. The crew on the night shift had warned me about the pressure gauge in bay four, and they were right. I should have listened the first time instead of waiting for the second leak to prove the point to everyone on the floor. My old foreman used to say a gauge never lies, it just waits for you to stop looking. He was gruff about it, but he kept us out of trouble more than once, and I still hear his voice whenever a reading drifts past the red line.`;
  const h = detect(model, human);
  assert.equal(h.status, 'ok');
  assert.ok(h.level !== 'strong', `human got ${h.level}`);
});

test('long text is split into multiple scored passages', () => {
  const r = detect(model, `${AI}\n\n${AI}\n\n${AI}`); // ~249 words, past the ~180-word passage cut
  assert.ok(r.passages.length >= 2, `passages ${r.passages.length}`);
  assert.ok(Number.isFinite(r.score));
  assert.ok(r.words >= r.passages.reduce((n, p) => n + p.words, 0) - 5);
});

test('gradeUnits returns a mark per paragraph and per sentence', () => {
  const r = detect(model, `${AI}\n\n${AI}\n\n${AI}`);
  const passages = gradeUnits(model, r, 'passage');
  const paras = gradeUnits(model, r, 'paragraph');
  const sents = gradeUnits(model, r, 'sentence');
  assert.equal(passages.length, r.passages.length);
  assert.equal(paras.length, 3, `paragraphs ${paras.length}`);
  assert.equal(sents.length, r.sentences.length);
  // Every unit covers at least its own sentences and carries a level.
  for (const u of [...paras, ...sents]) {
    assert.ok(u.sentences.length >= 1);
    assert.ok(['strong', 'some', 'unclear', 'human'].includes(u.level));
  }
  // A single short sentence has to borrow context to reach the minimum.
  assert.ok(sents.some((u) => u.withContext));
});

test('locate maps a cleaned sentence back onto the raw text, punctuation and citations included', () => {
  const raw = 'We tested the valve [1] for three days.\n\nThe crew had warned me about it, and they were right.';
  const r = detect(model, `${raw}\n\n${AI}`);
  const spans = locateAll(`${raw}\n\n${AI}`, r.sentences);
  assert.ok(spans[0], 'first sentence not located');
  const first = `${raw}\n\n${AI}`.slice(spans[0][0], spans[0][1]);
  assert.ok(first.startsWith('We tested the valve'));
  assert.ok(first.includes('[1]'), 'citation marker dropped from span');
  assert.ok(first.trimEnd().endsWith('days.'), `span ended at: ${JSON.stringify(first)}`);
  // Replacing a located span leaves the rest of the document byte-for-byte intact.
  const edited = replaceSpan(`${raw}\n\n${AI}`, spans[0], 'We checked the valve.');
  assert.ok(edited.startsWith('We checked the valve.'));
  assert.ok(edited.includes(AI));
});

test('unitSpan spans a run of sentences and survives a missing edge', () => {
  const spans = [[0, 5], [6, 12], null, [20, 30]];
  assert.deepEqual(unitSpan(spans, [0, 1]), [0, 12]);
  assert.equal(unitSpan(spans, [2, 3]), null);
  assert.equal(locate('no words here!!!', '12345'), null); // snippet with no word characters
});

test('countWords and englishShare behave', () => {
  assert.equal(countWords('one two three'), 3);
  assert.ok(englishShare('the cat is on the mat and it is happy') > 0.4);
});
