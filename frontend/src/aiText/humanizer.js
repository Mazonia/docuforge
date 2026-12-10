/**
 * Humanizer: edits formulaic, machine-sounding prose into plainer writing.
 *
 * It is rule-based and runs offline. Every edit is returned with its reason so the
 * writer can accept or reject it, and quotations, citations, [fields], links and
 * numbers are never altered. It does not insert hidden characters, look-alike
 * letters or deliberate mistakes.
 */

// ---------------------------------------------------------------------------
// Word choices: [stock forms] -> [plain forms], matched position by position
// ---------------------------------------------------------------------------

const WORDS = [
  ['delve into', 'delves into', 'delved into', 'delving into'], ['look at', 'looks at', 'looked at', 'looking at'],
  ['utilize', 'utilizes', 'utilized', 'utilizing', 'utilization'], ['use', 'uses', 'used', 'using', 'use'],
  ['utilise', 'utilises', 'utilised', 'utilising', 'utilisation'], ['use', 'uses', 'used', 'using', 'use'],
  ['leverages', 'leveraged', 'leveraging'], ['uses', 'used', 'using'],
  ['underscores', 'underscored', 'underscoring'], ['shows', 'showed', 'showing'],
  ['showcase', 'showcases', 'showcased', 'showcasing'], ['show', 'shows', 'showed', 'showing'],
  ['foster', 'fosters', 'fostered', 'fostering'], ['encourage', 'encourages', 'encouraged', 'encouraging'],
  ['bolster', 'bolsters', 'bolstered', 'bolstering'], ['support', 'supports', 'supported', 'supporting'],
  ['garner', 'garners', 'garnered', 'garnering'], ['get', 'gets', 'got', 'getting'],
  ['facilitate', 'facilitates', 'facilitated', 'facilitating'], ['help', 'helps', 'helped', 'helping'],
  ['elucidate', 'elucidates', 'elucidated', 'elucidating'], ['explain', 'explains', 'explained', 'explaining'],
  ['embark on', 'embarks on', 'embarked on', 'embarking on'], ['start', 'starts', 'started', 'starting'],
  ['commence', 'commences', 'commenced', 'commencing'], ['start', 'starts', 'started', 'starting'],
  ['enhance', 'enhances', 'enhanced', 'enhancing', 'enhancement', 'enhancements'], ['improve', 'improves', 'improved', 'improving', 'improvement', 'improvements'],
  ['mitigate', 'mitigates', 'mitigated', 'mitigating'], ['reduce', 'reduces', 'reduced', 'reducing'],
  ['pivotal', 'crucial', 'paramount', 'indispensable'], ['important', 'important', 'very important', 'necessary'],
  ['multifaceted', 'intricate', 'nuanced'], ['complex', 'complex', 'subtle'],
  ['intricacies', 'nuances'], ['details', 'details'],
  ['myriad of', 'plethora of', 'multitude of'], ['number of', 'number of', 'number of'],
  ['seamless', 'seamlessly'], ['smooth', 'smoothly'],
  ['meticulous', 'meticulously'], ['careful', 'carefully'],
  ['groundbreaking', 'transformative'], ['new', 'major'],
  ['invaluable', 'profound', 'profoundly'], ['very useful', 'deep', 'deeply'],
  ['numerous', 'subsequently'], ['many', 'later'],
  ['prior to', 'subsequent to', 'in order to', 'so as to'], ['before', 'after', 'to', 'to'],
  ['due to the fact that', 'owing to the fact that', 'in light of the fact that', 'despite the fact that'], ['because', 'because', 'because', 'although'],
  ['with regard to', 'pertaining to'], ['about', 'about'],
  ['in the event that', 'at this point in time', 'for the purpose of', 'in close proximity to'], ['if', 'now', 'for', 'near'],
  ['has the ability to', 'is able to', 'are able to'], ['can', 'can', 'can'],
  ['in the realm of', 'within the realm of', 'the realm of'], ['in', 'in', 'the area of'],
  ['a rich tapestry of', 'a tapestry of', 'an intricate tapestry of'], ['a mix of', 'a mix of', 'a mix of'],
  ['a testament to', 'stands as a testament to', 'serves as a testament to'], ['proof of', 'is proof of', 'is proof of'],
  ['ever-evolving', 'ever-changing', 'fast-paced'], ['changing', 'changing', 'fast'],
  ['cutting-edge', 'state-of-the-art'], ['modern', 'modern'],
  ['a wide array of', 'a diverse range of', 'a wide variety of', 'a diverse array of'], ['a range of', 'a range of', 'a variety of', 'a range of'],
  ['harness', 'harnesses', 'harnessed', 'harnessing'], ['use', 'uses', 'used', 'using'],
  ['delve', 'delves', 'delved', 'delving'], ['explore', 'explores', 'explored', 'exploring'],
  ['navigate', 'navigates', 'navigated', 'navigating'], ['handle', 'handles', 'handled', 'handling'],
  ['boast', 'boasts', 'boasted', 'boasting'], ['have', 'has', 'had', 'having'],
  ['robust', 'comprehensive', 'holistic', 'vast'], ['strong', 'thorough', 'overall', 'large'],
  ['aforementioned'], ['earlier'],
  ['vital', 'imperative', 'quintessential'], ['important', 'necessary', 'typical'],
];

const PHRASES = [
  [/\bplay(s|ed|ing)? an? (?:crucial|vital|pivotal|key|central|essential|critical|fundamental|significant) role in\b/gi,
    (m, s) => ({ s: 'matters in', ed: 'mattered in', ing: 'mattering in' }[(s || '').toLowerCase()] || 'matter in'), 'Stock phrase "plays a … role"'],
  [/\b(?:serves|stands) as (an?|the)\b/gi, 'is $1', '"Serves as" where "is" does the job'],
  [/\bserved as (an?|the)\b/gi, 'was $1', '"Served as" where "was" does the job'],
  [/\bserve as (an?|the)?\b ?/gi, (m, a) => (a ? `act as ${a} ` : 'act as '), '"Serve as" replaced with a plainer verb'],
  [/\bnot only ((?:(?!\bnot only\b)[^.;:])+?),? but also\b/gi, '$1 and', '"Not only … but also" pattern'],
  [/\b(?:it is|it's) (?:important|crucial|essential|vital|worth) (?:to )?(?:note|noting|remember|mention|mentioning|recognize|recognise|emphasize|understand) that /gi, '', 'Filler announcement before the point'],
  [/\b(?:one must|we must|we should) (?:acknowledge|recognize|recognise) that /gi, '', 'Filler announcement before the point'],
  [/\b(?:it is|it's) (?:evident|clear|apparent|obvious|undeniable) that /gi, '', 'Filler announcement before the point'],
  [/\bpave(s|d)? the way for\b/gi, (m, s) => ({ s: 'makes way for', d: 'made way for' }[s] || 'make way for'), 'Cliché "pave the way"'],
  [/\bshed(s|ding)? (?:some |much-needed )?light on\b/gi, (m, s) => ({ s: 'explains', ding: 'explaining' }[s] || 'explain'), 'Cliché "shed light on"'],
  [/\bharness(es|ed|ing)? the (?:power|potential) of\b/gi, (m, s) => ({ es: 'uses', ed: 'used', ing: 'using' }[s] || 'use'), 'Cliché "harness the power of"'],
  [/\bunlock(s|ed|ing)? the (?:full )?potential of\b/gi, (m, s) => ({ s: 'makes the most of', ed: 'made the most of', ing: 'making the most of' }[s] || 'make the most of'), 'Cliché "unlock the potential"'],
  [/\bnavigat(?:e|es|ing) the (?:complexit(?:y|ies)|intricacies|nuances) of\b/gi, 'work through', 'Cliché "navigate the complexities of"'],
  [/\ba key aspect of\b/gi, 'a main part of', 'Padded phrase "a key aspect of"'],
  [/\ba game[- ]?changer\b/gi, 'a big change', 'Cliché "game-changer"'],
  [/\bat the end of the day,? /gi, '', 'Filler "at the end of the day"'],
  [/\bwhen it comes down to it,? /gi, '', 'Filler "when it comes down to it"'],
];

// Openers that can be dropped without changing what the sentence says.
const OPENERS = [
  [/^(?:furthermore|moreover|additionally|in addition|notably|importantly|ultimately|overall|indeed|essentially|consequently|subsequently|hence|crucially|significantly|interestingly|remarkably),\s+/i, 'Formulaic transition at the start of a sentence'],
  [/^(?:in conclusion|to conclude|in summary|to summarize|to sum up|in essence),\s+/i, 'Formulaic conclusion opener'],
  [/^in (?:today's|the modern|this) (?:[\w-]+,? ){0,3}(?:world|age|era|landscape|society|environment),\s+/i, 'Generic scene-setting opener'],
  [/^(?:it is worth noting|it should be noted|needless to say|as we all know|it goes without saying)(?: that)?,?\s+/i, 'Filler announcement before the point'],
  [/^(?:when it comes to) ([^,]{3,40}), /i, 'Padding opener', 'For $1, '],
];

// ", ensuring that ..." -> ". This ensures that ..."
const TAIL_VERBS = {
  ensuring: 'ensures', allowing: 'allows', enabling: 'enables', making: 'makes', helping: 'helps', reducing: 'reduces', improving: 'improves',
  enhancing: 'improves', highlighting: 'shows', emphasizing: 'stresses', underscoring: 'shows', demonstrating: 'shows', reflecting: 'reflects',
  leading: 'leads', resulting: 'results', contributing: 'contributes', providing: 'provides', creating: 'creates', giving: 'gives', fostering: 'encourages',
  promoting: 'promotes', strengthening: 'strengthens', increasing: 'increases', preventing: 'prevents', facilitating: 'helps',
};

const CONTRACTIONS = [
  [/\b(do|does|did|is|are|was|were|has|have|had|would|could|should) not\b/gi, "$1n't"], [/\bcannot\b/gi, "can't"], [/\bwill not\b/gi, "won't"],
  [/\b(it|that|there|he|she|what) is(?= (?:a|an|the|not|very|also|still|just|only|because|about|more|less|hard|easy|clear|possible|likely|important|\w+ing)\b)/gi, "$1's"],
  [/\b(they|we|you) are(?= \w)/gi, "$1're"], [/\bI am(?= \w)/g, "I'm"], [/\b(I|we|you|they) have(?= (?:been|seen|had|made|done|found|become|\w+ed)\b)/gi, "$1've"],
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const upperFirst = (s) => s.replace(/^(["'(\s]*)([a-z])/, (m, p, c) => p + c.toUpperCase());
const wordCount = (s) => (s.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).length;
const articleFor = (next) => (/^(?:use|useful|uni|one|eu)/i.test(next) ? 'a' : /^[aeiou]/i.test(next) ? 'an' : 'a');

function matchCase(source, target) {
  if (/^[A-Z][^A-Z]*$/.test(source)) return target[0].toUpperCase() + target.slice(1);
  return target;
}

const WORD_RULES = [];
for (let i = 0; i < WORDS.length; i += 2) WORDS[i].forEach((w, k) => WORD_RULES.push([w, WORDS[i + 1][k]]));
WORD_RULES.sort((a, b) => b[0].length - a[0].length);
const WORD_MAP = new Map(WORD_RULES);
const WORD_RE = new RegExp(`\\b(?:(an?) )?(${WORD_RULES.map(([w]) => esc(w)).join('|')})\\b`, 'gi');

// Quotations, citations, [fields], links, e-mail addresses and inline code stay as written.
const PROTECT = /"[^"\n]{1,400}"|“[^”\n]{1,400}”|\[[^\]\n]+\]|\((?:[^()\n]*\b(?:1[89]|20)\d\d[a-z]?[^()\n]*)\)|https?:\/\/\S+|\S+@\S+\.\w+|`[^`\n]+`/g;

function protect(text) {
  const kept = [];
  return { text: text.replace(PROTECT, (m) => { kept.push(m); return `\uE000${kept.length - 1}\uE001`; }), kept };
}
const restore = (text, kept) => text.replace(/\uE000(\d+)\uE001/g, (m, n) => kept[Number(n)]);

const ABBREV = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|Fig|Eq|No|Vol|al|Inc|Ltd|Jr|Sr|e\.g|i\.e|cf|approx)|\b[A-Z])\.$/;

/** Cuts text into pieces that join back into exactly the same text. */
export function segment(text) {
  const out = [];
  for (const line of text.split(/(\n+)/)) {
    if (!line) continue;
    if (/^\n+$/.test(line)) { out.push({ text: line, kind: 'gap' }); continue; }
    const lead = line.match(/^\s*(?:#{1,6}\s+|[-*+•]\s+|\d{1,3}[.)]\s+|>\s*)?/)[0];
    if (lead) out.push({ text: lead, kind: 'gap' });
    const body = line.slice(lead.length);
    if (/#/.test(lead) || (!/[.!?:]["'”’)]*\s*$/.test(body) && wordCount(body) < 12)) { out.push({ text: body, kind: 'heading' }); continue; }
    let start = 0;
    for (const m of body.matchAll(/[.!?]+["'”’)\]]*\s+(?=["'“‘([]?[A-Z0-9])/g)) {
      const end = m.index + m[0].length;
      if (ABBREV.test(body.slice(start, end).trimEnd())) continue;
      const piece = body.slice(start, end);
      const trail = piece.match(/\s*$/)[0];
      out.push({ text: piece.slice(0, piece.length - trail.length), kind: 'sentence' });
      out.push({ text: trail, kind: 'gap' });
      start = end;
    }
    const rest = body.slice(start);
    const trail = rest.match(/\s*$/)[0];
    if (rest.trim()) out.push({ text: rest.slice(0, rest.length - trail.length), kind: 'sentence' });
    if (trail) out.push({ text: trail, kind: 'gap' });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Edits on one sentence
// ---------------------------------------------------------------------------

const SUBJECT = "(?:it|this|that|these|those|they|he|she|we|you|I|there|the|a|an|its|their|our|many|some|most)";
const FINITE = /\b(?:is|are|was|were|has|have|had|can|could|will|would|should|may|might|must|does|do|did|\w{3,}(?:s|ed))\b/;

function fixDashes(s, note) {
  let out = s;
  const pair = /\s*(?:—|--|\s–\s)\s*([^—]{2,90}?)\s*(?:—|--|\s–\s)\s*(?=[a-z])/;
  if (pair.test(out)) { out = out.replace(pair, (m, inner) => (inner.includes(',') ? ` (${inner}) ` : `, ${inner}, `)); note('Dash pair replaced with commas or brackets'); }
  out = out.replace(/(\S)\s*(?:—|--|\s–\s)\s*(\S[^—]*)$/, (m, before, rest) => {
    note('Dash replaced with ordinary punctuation');
    const clause = new RegExp(`^${SUBJECT}\\s+(?:\\w+\\s+){0,3}`, 'i').test(rest) && FINITE.test(rest.split(/\s+/).slice(0, 5).join(' ')) && wordCount(rest) > 4;
    return clause ? `${before}. ${upperFirst(rest)}` : `${before}, ${rest}`;
  });
  return out;
}

function splitTail(s, note) {
  const m = s.match(/^(.{35,}?), (?:thereby |thus |further )?([a-z]+ing)\s+([^,;:]{8,}[.!]?)$/);
  if (!m || !TAIL_VERBS[m[2]]) return s;
  // "X, making it ..." after a list or an opening clause is not a trailing remark.
  if (!FINITE.test(m[1]) || /\b(?:and|or)$/.test(m[1])) return s;
  if (/^(?:by|while|when|after|before|if|although|because|since|as)\b/i.test(m[1]) && !m[1].includes(',')) return s;
  note(`Trailing "${m[2]} …" clause made into its own sentence`);
  return `${m[1]}. This ${TAIL_VERBS[m[2]]} ${m[3]}`;
}

function splitLong(s, note, limit) {
  if (wordCount(s) < limit) return s;
  const re = new RegExp(`, (and|but|so) (?=${SUBJECT}\\s+\\w+)`, 'g');
  for (const m of s.matchAll(re)) {
    const left = s.slice(0, m.index); const right = s.slice(m.index + m[0].length);
    // A comma just before the break usually means a list, which must stay whole.
    if (wordCount(left) < 9 || wordCount(right) < 7 || /,[^,]{0,30}$/.test(left)) continue;
    if (!FINITE.test(right.split(/\s+/).slice(0, 7).join(' '))) continue;
    note('Long sentence split in two');
    const joiner = m[1] === 'and' ? '' : `${upperFirst(m[1])} `;
    return `${left}. ${joiner}${joiner ? right : upperFirst(right)}`;
  }
  const semi = s.match(/^(.{40,}?); (?:however, |therefore, |moreover, )?([a-z].{25,})$/);
  if (semi) { note('Semicolon replaced with a full stop'); return `${semi[1]}. ${upperFirst(semi[2])}`; }
  return s;
}

function editSentence(original, opts) {
  const reasons = [];
  const note = (r) => { if (!reasons.includes(r)) reasons.push(r); };
  const { text, kept } = protect(original);
  let s = text;

  for (const [re, why, to = ''] of OPENERS) {
    const m = s.match(re);
    if (m && wordCount(s.slice(m[0].length)) >= 4) { s = upperFirst(s.replace(re, to)); note(why); }
  }
  for (const [re, to, why] of PHRASES) {
    const next = s.replace(re, to);
    if (next !== s) { s = upperFirst(next); note(why); }
  }
  s = s.replace(WORD_RE, (m, art, w, offset, whole) => {
    const plain = WORD_MAP.get(w.toLowerCase());
    if (!plain) return m;
    // Leave names ("Foster", "Paramount"), "foster care", and nouns such as "a showcase".
    if (/^[A-Z]/.test(w) && /[\w,)] $/.test(whole.slice(0, offset + m.length - w.length))) return m;
    if (/^foster$/i.test(w) && /^ (?:care|parent|child|home|famil)/i.test(whole.slice(offset + m.length))) return m;
    if (art && /^(?:showcase|foster)$/i.test(w)) return m;
    // "a plethora of" -> "a number of", but "myriad of" with no article needs one.
    note(`"${w.toLowerCase()}" → "${plain}"`);
    const body = matchCase(w, plain);
    if (!art) return /^(?:myriad|plethora|multitude) of$/i.test(w) ? `a ${body}` : body;
    if (/^(?:a|an|proof|many|is) ?/.test(plain) && /^(?:a |an |proof|many|is )/.test(`${plain} `)) return body;
    const a = articleFor(plain);
    return `${/^[A-Z]/.test(art) ? upperFirst(a) : a} ${body}`;
  });
  if (opts.dashes) s = fixDashes(s, note);
  if (opts.strength !== 'light') {
    s = splitTail(s, note);
    s = splitLong(s, note, opts.strength === 'strong' ? 24 : 32);
  }
  if (opts.contractions) {
    let next = s;
    for (const [re, to] of CONTRACTIONS) next = next.replace(re, to);
    if (next !== s) { s = next; note('Contractions, as in everyday writing'); }
  }
  s = s.replace(/ {2,}/g, ' ').replace(/ ([,.;:!?])/g, '$1').replace(/,\s*,/g, ',').replace(/,\./g, '.');
  return { after: restore(s, kept), reasons };
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

/**
 * @param {string} text
 * @param {{strength?: 'light'|'balanced'|'strong', contractions?: boolean, dashes?: boolean}} options
 * @returns {{pieces: Array, edits: Array}} pieces join into the document; each edit points at one piece
 */
export function humanize(text, options = {}) {
  const opts = { strength: 'balanced', contractions: false, dashes: true, ...options };
  const pieces = segment(String(text || ''));
  const edits = [];
  pieces.forEach((p, i) => {
    if (p.kind !== 'sentence') return;
    const { after, reasons } = editSentence(p.text, opts);
    if (reasons.length && after.trim() && after !== p.text) edits.push({ id: i, before: p.text, after, reasons });
  });
  return { pieces, edits };
}

/** Rebuilds the document using the accepted edits (a Set of edit ids; all when omitted). */
export function applyEdits({ pieces, edits }, accepted = null) {
  const byId = new Map(edits.map((e) => [e.id, e]));
  return pieces.map((p, i) => (byId.has(i) && (!accepted || accepted.has(i)) ? byId.get(i).after : p.text)).join('');
}

const VAGUE = /\b(?:many (?:people|experts|researchers|studies)|experts (?:say|believe|agree)|studies (?:show|suggest)|research (?:shows|suggests)|it is (?:widely|generally|commonly) (?:believed|accepted|known)|various|significant(?:ly)? (?:impact|improve|affect)|a better future|for (?:generations|years) to come)\b/i;

/** Things rules cannot fix: points for the writer, based on the text as it stands. */
export function writerNotes(text) {
  const sentences = segment(text).filter((p) => p.kind === 'sentence').map((p) => p.text);
  const notes = [];
  const lens = sentences.map(wordCount);
  if (lens.length >= 5) {
    const m = lens.reduce((a, b) => a + b, 0) / lens.length;
    const cv = Math.sqrt(lens.reduce((a, b) => a + (b - m) ** 2, 0) / lens.length) / m;
    if (cv < 0.33) notes.push({ title: 'Sentences are all about the same length', detail: `They average ${Math.round(m)} words with little variation. Make a point in five or six words somewhere, and let another run longer.` });
  }
  const vague = sentences.filter((s) => VAGUE.test(s));
  if (vague.length) notes.push({ title: `${vague.length} vague claim${vague.length === 1 ? '' : 's'}`, detail: 'Name the study, person or figure, or cut the claim.', example: vague[0] });
  const concrete = sentences.filter((s) => /\d/.test(s) || /\s[A-Z][a-z]+/.test(s.slice(1))).length;
  if (sentences.length >= 5 && concrete / sentences.length < 0.2) notes.push({ title: 'Few specifics', detail: 'Most sentences contain no name, number, place or date. Details only you know are the strongest sign of a real author.' });
  const triads = sentences.filter((s) => /\b[\w-]+, [\w-]+(?: [\w-]+)?,? and [\w-]+/.test(s));
  if (triads.length >= 3 && triads.length / sentences.length > 0.25) notes.push({ title: `${triads.length} lists of three`, detail: 'Keep the ones that are real lists. Cut the rest to the one or two items that matter.', example: triads[0] });
  if (!/\b(?:I|we|my|our)\b/.test(text) && sentences.length >= 6) notes.push({ title: 'No first-person voice', detail: 'If the format allows it, say what you did, saw or think.' });
  return notes;
}
