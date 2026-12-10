/**
 * Regression tests for the Writing Studio engines. No test runner is configured for
 * the frontend, so these use Node's built-in one: run `node --test` in this folder.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanText, inspectCharacters, countWords, englishShare } from './features.js';
import { humanize, applyEdits, segment } from './humanizer.js';
import { detect, parseModel } from './detector.js';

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

test('countWords and englishShare behave', () => {
  assert.equal(countWords('one two three'), 3);
  assert.ok(englishShare('the cat is on the mat and it is happy') > 0.4);
});
