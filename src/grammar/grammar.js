/*
 * The Grammar page: grammar learnt from the learner's own saved sentences.
 *
 *   Overview   every grammar point LingoLens knows, by level, with how many of the learner's
 *              sentences use it (found by the rules in src/shared/grammar.js, plus the points an
 *              AI explanation found and the rules missed)
 *   A point    its pattern and explanation, and the learner's sentences that use it, each with
 *              the Grammar panel (src/ui/grammar-panel.js) for a fuller explanation by AI
 *   Practice   the marked words of each sentence are mixed, and the learner puts them back in order
 *
 * Practice results are kept on this computer and count for the streak and the daily goal, but never
 * change the review schedule in the sheet.
 */
import '../ui/report-errors.js';
import '../shared/common.js';
import { h, send } from '../ui/dom.js';
import { createAiSettings } from '../ui/ai-settings.js';
import { createGrammarPanel, forgetAiStatus } from '../ui/grammar-panel.js';
import { createVocabStore } from '../ui/vocab-store.js';
import { sentenceFromExample } from '../shared/sentence-practice.js';
import { todayStr } from '../shared/srs.js';
import { GRAMMAR_POINTS, NOTES_KEY, explanationOf, groupByPoint, isRightOrder, orderExercise, pointOf, pointsBySentence } from '../shared/grammar.js';

const $ = (id) => document.getElementById(id);
const store = createVocabStore();

const STORE_KEY = 'grammarPractice'; // { [point id]: { tried, right, last } }
const ROUND = 8;
const LEVEL_NAMES = { A1: 'Beginner', A2: 'Elementary', B1: 'Intermediate', B2: 'Upper intermediate', C1: 'Advanced', C2: 'Proficient' };

let groups = {}; // { [point id]: [{ text, key, word, type, meaning, match, byAi }] }
let stats = {};
let openPoint = '';
let openPanel = null; // { text, panel } of the sentence whose Grammar panel is open
const practice = { id: '', items: [], index: 0, chosen: [], checked: false, right: 0 };

const lang = () => store.settings.meaningLang || 'en';
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function showOnly(id) {
  for (const section of ['loading', 'notice', 'overview', 'point', 'practice']) $(section).hidden = section !== id;
}

function notice(title, text) {
  $('notice-title').textContent = title;
  $('notice-text').textContent = text;
  showOnly('notice');
}

/* ---------- the learner's sentences ---------- */

/** Each saved example as the sentence with its word, once: [{ text, key, word, type, meaning }]. */
function savedSentences() {
  const seen = new Set();
  const out = [];
  for (const entry of store.byKey.values()) {
    for (const example of entry.examplesText || []) {
      const text = sentenceFromExample(example, entry) || (example.length <= 300 ? example.trim() : '');
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push({ text, key: entry.key, word: entry.word, type: entry.type || '', meaning: entry.meaning || '' });
    }
  }
  return out;
}

async function load() {
  const { [NOTES_KEY]: notes, [STORE_KEY]: saved } = await chrome.storage.local.get([NOTES_KEY, STORE_KEY]);
  stats = saved || {};
  groups = groupByPoint(savedSentences(), pointsBySentence(notes));
}

/* ---------- overview ---------- */

function statText(id) {
  const s = stats[id];
  return s?.tried ? `Practised ${plural(s.tried, 'time')}, ${s.right} right` : '';
}

function showOverview() {
  openPoint = '';
  openPanel = null;
  history.replaceState(null, '', location.pathname);
  const used = GRAMMAR_POINTS.filter((p) => groups[p.id]?.length);
  const sentences = new Set(Object.values(groups).flatMap((list) => list.map((s) => s.text)));
  $('summary').textContent = used.length
    ? `LingoLens found ${plural(used.length, 'grammar point')} in ${sentences.size} of your sentences. Points that are not in your sentences yet have an example of their own.`
    : 'None of the grammar points was found in your sentences yet. Each point still has an example of its own.';
  const card = (p) => {
    const count = groups[p.id]?.length || 0;
    return h(
      'button',
      { class: `point-card${count ? '' : ' none'}`, type: 'button', 'data-point': p.id, onclick: () => showPoint(p.id) },
      h('span', { class: 'point-card-name' }, p.name),
      h('span', { class: 'point-card-count' }, count ? `In ${count} of your sentences` : 'Not in your sentences yet'),
      statText(p.id) ? h('span', { class: 'point-card-stat' }, statText(p.id)) : null
    );
  };
  // The points in the learner's own sentences come first, the most used first; then every point by level.
  const mostUsed = used.slice().sort((a, b) => groups[b.id].length - groups[a.id].length);
  const levels = [...new Set(GRAMMAR_POINTS.map((p) => p.level))];
  $('levels').replaceChildren(
    used.length ? h('section', { class: 'level found' }, h('h3', null, 'In your sentences'), h('div', { class: 'point-cards' }, ...mostUsed.map(card))) : '',
    ...levels.map((level) =>
      h('section', { class: 'level' }, h('h3', null, `${level} `, h('span', { class: 'muted' }, LEVEL_NAMES[level])), h('div', { class: 'point-cards' }, ...GRAMMAR_POINTS.filter((p) => p.level === level).map(card)))
    )
  );
  showOnly('overview');
}

/* ---------- one point ---------- */

/** The sentence with the part that shows the point marked. */
function markedSentence({ text, match }) {
  return [text.slice(0, match.start), h('mark', { class: 'grammar-mark' }, text.slice(match.start, match.end)), text.slice(match.end)];
}

function exercisesFor(id) {
  return (groups[id] || []).filter((s) => orderExercise(s.text, s.match));
}

function showPoint(id) {
  const p = pointOf(id);
  if (!p) return showOverview();
  if (openPoint !== id) openPanel = null;
  openPoint = id;
  history.replaceState(null, '', `${location.pathname}?point=${id}`);
  $('point-name').textContent = p.name;
  $('point-level').textContent = p.level;
  $('point-form').textContent = p.form;
  $('point-use').textContent = explanationOf(p, lang());
  $('point-use').lang = lang() === 'vi' ? 'vi' : 'en';
  $('point-example').textContent = `For example: ${p.example}`;

  const mine = groups[id] || [];
  const practisable = exercisesFor(id).length;
  $('practise').disabled = false;
  $('practise-note').textContent = practisable
    ? `With ${plural(Math.min(ROUND, practisable), 'of your sentences', 'of your sentences')}${practisable < 3 ? ' and the example above' : ''}. ${statText(id)}`.trim()
    : 'With the example above, until you save sentences that use this point.';
  $('mine-title').textContent = mine.length ? `Your sentences (${mine.length})` : 'Your sentences';
  $('mine').replaceChildren(...mine.map(sentenceItem));
  $('mine-empty').hidden = mine.length > 0;
  $('mine-empty').textContent = 'None of your saved sentences uses this point yet. When you save words from videos, articles and books, sentences that use it will appear here.';
  showOnly('point');
}

function sentenceItem(sentence) {
  const open = openPanel?.text === sentence.text;
  return h(
    'li',
    { class: 'mine-item' },
    h(
      'div',
      { class: 'mine-line' },
      h('p', { lang: 'en' }, ...markedSentence(sentence)),
      h('button', { class: `btn small grammar-toggle${open ? ' on' : ''}`, type: 'button', 'aria-expanded': String(open), onclick: () => toggleSentence(sentence) }, 'Explain')
    ),
    h('p', { class: 'mine-word muted small' }, `Saved with "${sentence.word}"`, sentence.byAi ? ', point found by AI' : ''),
    open ? openPanel.panel.el : null
  );
}

function toggleSentence(sentence) {
  openPanel =
    openPanel?.text === sentence.text
      ? null
      : { text: sentence.text, panel: createGrammarPanel({ sentence: sentence.text, word: { word: sentence.word, type: sentence.type, meaning: sentence.meaning }, lang: lang(), openSettings: () => aiSettings.open() }) };
  $('mine').replaceChildren(...(groups[openPoint] || []).map(sentenceItem));
}

/* ---------- practice ---------- */

function shuffled(list, seed) {
  const out = list.slice();
  let s = seed || 1;
  for (let i = out.length - 1; i > 0; i -= 1) {
    s = (s * 1103515245 + 12345) % 2147483648;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function startPractice(id) {
  const p = pointOf(id);
  const seed = Date.now() % 100000;
  const items = shuffled(exercisesFor(id), seed)
    .slice(0, ROUND)
    .map((s, i) => ({ ...orderExercise(s.text, s.match, seed + i), word: s.word }));
  // A point with few sentences of the learner's own is practised with its example too.
  if (items.length < 3) {
    const [own] = groupByPoint([{ text: p.example }])[id] || [];
    const example = own && orderExercise(p.example, own.match, seed);
    if (example) items.push({ ...example, word: '' });
  }
  if (!items.length) return;
  Object.assign(practice, { id, items, index: 0, right: 0 });
  $('practice-name').textContent = p.name;
  showOnly('practice');
  showExercise();
}

function showExercise() {
  const item = practice.items[practice.index];
  practice.chosen = [];
  practice.checked = false;
  $('practice-count').textContent = `${practice.index + 1} of ${practice.items.length}`;
  $('practice-result').hidden = true;
  $('practice-next').hidden = true;
  $('practice-check').hidden = false;
  $('practice-clear').disabled = false;
  drawExercise(item);
  $('practice-words').querySelector('button')?.focus();
}

function drawExercise(item) {
  const slots = item.words.map((_, i) => {
    const at = practice.chosen[i];
    if (at == null) return h('span', { class: 'slot empty', 'aria-hidden': 'true' }, ' ');
    const word = item.words[at];
    return practice.checked
      ? h('span', { class: 'slot filled' }, word)
      : h('button', { class: 'slot filled', type: 'button', title: 'Take this word back', onclick: () => takeBack(i) }, word);
  });
  const resultClass = practice.checked ? (isRightOrder(chosenText(item), item.answer) ? ' right' : ' wrong') : '';
  $('practice-sentence').replaceChildren(item.before, h('span', { class: `slots${resultClass}` }, ...slots), item.after);
  $('practice-words').replaceChildren(
    ...item.words.map((word, i) => h('button', { class: 'word-tile', type: 'button', disabled: practice.checked || practice.chosen.includes(i), onclick: () => choose(i) }, word))
  );
  $('practice-check').disabled = practice.chosen.length !== item.words.length;
}

const chosenText = (item) => practice.chosen.map((i) => item.words[i]).join(' ');

function choose(index) {
  const item = practice.items[practice.index];
  if (practice.checked || practice.chosen.includes(index)) return;
  practice.chosen.push(index);
  drawExercise(item);
  if (practice.chosen.length === item.words.length) $('practice-check').focus();
  else $('practice-words').querySelector('button:not(:disabled)')?.focus();
}

function takeBack(slot) {
  practice.chosen.splice(slot, 1);
  drawExercise(practice.items[practice.index]);
}

async function check() {
  const item = practice.items[practice.index];
  if (practice.checked || practice.chosen.length !== item.words.length) return;
  practice.checked = true;
  const right = isRightOrder(chosenText(item), item.answer);
  if (right) practice.right += 1;
  drawExercise(item);
  const result = $('practice-result');
  result.className = `practice-result ${right ? 'right' : 'wrong'}`;
  result.replaceChildren(right ? 'Right, well done.' : 'Not quite. The sentence is: ', right ? '' : h('span', { lang: 'en' }, item.before, h('mark', { class: 'grammar-mark' }, item.answer), item.after));
  result.hidden = false;
  $('practice-check').hidden = true;
  $('practice-clear').disabled = true;
  $('practice-next').hidden = false;
  $('practice-next').textContent = practice.index + 1 < practice.items.length ? 'Next' : 'See how it went';
  $('practice-next').focus();

  const s = stats[practice.id] || { tried: 0, right: 0 };
  stats = { ...stats, [practice.id]: { tried: s.tried + 1, right: s.right + (right ? 1 : 0), last: todayStr() } };
  chrome.storage.local.set({ [STORE_KEY]: stats }).catch(() => {});
  send('PRACTICE_DONE').catch(() => {}); // counts for the streak and the daily goal, never for the review schedule
}

function next() {
  practice.index += 1;
  if (practice.index < practice.items.length) return showExercise();
  const id = practice.id;
  showPoint(id);
  $('practise-note').textContent = `Last round: ${practice.right} of ${practice.items.length} right. ${statText(id)}`;
  $('practise').focus();
}

/* ---------- AI settings ---------- */

const aiSettings = createAiSettings({
  title: 'Explain grammar with AI',
  intro: 'With your own key, Claude explains the grammar of any of your sentences in your language, checks the points LingoLens found by itself and adds new examples. An explanation is asked for only when you choose Explain with AI.',
  savedText: () => 'Saved. Choose Explain under any of your sentences, then Explain with AI.',
  onChange: () => {
    forgetAiStatus();
    if (openPoint && openPanel) {
      openPanel = null;
      showPoint(openPoint);
    }
  },
});

/* ---------- events and start ---------- */

$('back').addEventListener('click', showOverview);
$('practise').addEventListener('click', () => startPractice(openPoint));
$('practice-check').addEventListener('click', check);
$('practice-next').addEventListener('click', next);
$('practice-clear').addEventListener('click', () => {
  practice.chosen = [];
  drawExercise(practice.items[practice.index]);
});
$('practice-stop').addEventListener('click', () => showPoint(practice.id));
$('ai-settings').addEventListener('click', () => aiSettings.open());

(async () => {
  await Promise.all([store.ready, aiSettings.load()]);
  if (!store.configured) return notice('Connect your vocabulary sheet', 'Open the LingoLens popup, sign in with Google and connect your Google Sheet. The grammar in the sentences you save will then be shown here.');
  await load();
  const asked = new URLSearchParams(location.search).get('point');
  if (pointOf(asked)) showPoint(asked);
  else showOverview();
})().catch((err) => notice('The Grammar page could not open', err.message));
