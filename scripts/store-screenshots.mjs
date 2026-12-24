/*
 * Makes the Chrome Web Store screenshots (1280 x 800) in store/, using the same headless Chrome
 * set up as the browser tests and a set of example words. YouTube and Udemy cannot be loaded here,
 * so their screenshots are taken by hand (see docs/store-listing.md).
 *
 *   node scripts/store-screenshots.mjs
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { sleep } from '../tests/e2e/chrome.mjs';
import { ROOT, dropSamplePdf, seedWords, setSettings, startBrowser, startServer } from '../tests/e2e/setup.mjs';
import { addDays, todayStr } from '../src/shared/srs.js';

const OUT = join(ROOT, 'store');
mkdirSync(OUT, { recursive: true });
const today = todayStr();

const YT = 'https://www.youtube.com/watch?v=aaaaaaaaaaa&t=95s';
const WORDS = [
  ['vocabulary', 'noun', 'all the words a person knows or uses', '/vəˈkæbjələri/', 'learning', 0, YT, 'Reading widely is the best way to grow your vocabulary.'],
  ['remember', 'verb', 'to keep something in your mind', '/rɪˈmembər/', 'learning', 2, 'https://www.bbc.com/news/articles/x', 'I will always remember the first time I heard her sing.'],
  ['take into account', 'collocation', 'to consider something when you decide', '', 'learning', 1, YT, 'You need to take the weather into account when you plan the trip.'],
  ['context', 'noun', 'the words and situation around something', '/ˈkɒntekst/', 'known', 9, 'lingolens-sample.pdf (local file), page 1', 'A word met inside a real sentence comes with its context.'],
  ['resilient', 'adjective', 'able to recover quickly from difficulties', '/rɪˈzɪliənt/', '', 0, 'lingolens-sample.pdf (local file), page 1', 'Children who grow up with two languages often become remarkably resilient learners.'],
  ['gradual', 'adjective', 'happening slowly over a long time', '/ˈɡrædʒuəl/', 'learning', 4, 'https://www.theguardian.com/science/x', 'Building a rich vocabulary is a gradual process.'],
  ['collocation', 'noun', 'words that are often used together', '/ˌkɒləˈkeɪʃn/', 'learning', 3, 'https://www.udemy.com/course/english/learn/lecture/1?start=60', 'Notice the collocations that go with each word.'],
  ['genuinely', 'adverb', 'truly, really', '/ˈdʒenjuɪnli/', 'learning', 6, YT, 'Read things you genuinely enjoy.'],
  ['run out of', 'phrasal verb', 'to have no more of something left', '', 'learning', 0, YT, 'We ran out of time before the last question.'],
  ['scrutiny', 'noun', 'careful and detailed examination', '/ˈskruːtɪni/', '', 0, 'https://www.bbc.com/news/articles/y', 'The plan came under close scrutiny.'],
  ['encounter', 'noun', 'a meeting, often one that is not planned', '/ɪnˈkaʊntər/', 'learning', 5, 'lingolens-sample.pdf (local file), page 2', 'Each encounter is a small, free review.'],
  ['profound', 'adjective', 'very great or strong', '/prəˈfaʊnd/', 'known', 20, YT, 'The book had a profound effect on me.'],
];

function exampleWords() {
  const entries = [];
  WORDS.forEach(([word, type, meaning, ipa, status, dueIn, source, example], i) => {
    entries.push({
      key: word, word, type, meaning, ipa, status,
      due: status === 'learning' ? addDays(today, dueIn - 1) : '',
      interval: status ? 3 : null, ease: status ? 2.5 : null,
      row: i + 2, added: addDays(today, -i * 3), sources: [source], examples: 1, examplesText: [example],
    });
  });
  // Older words, spread over the last ten weeks, so the progress page has a history.
  const older = 'abandon accurate achieve adapt adequate allocate ambiguous analyse anticipate apparent approach arbitrary assess assume attain bias brief capable coherent compile concept conclude conduct consistent constraint contrary convey crucial deduce derive devote diminish distinct diverse elaborate emerge emphasis enhance ensure evident evolve exceed exclude explicit facilitate feasible fluctuate fundamental guarantee hence hypothesis identical ignorant illustrate implement imply incentive inevitable infer inherent initiate insight integral intense interpret intrinsic justify'.split(' ');
  older.forEach((word, i) => {
    const status = i % 5 === 0 ? 'known' : i % 3 === 0 ? '' : 'learning';
    entries.push({
      key: word, word, type: '', meaning: '', status,
      due: status === 'learning' ? addDays(today, (i % 7) - 1) : '',
      row: entries.length + 2, added: addDays(today, -7 - ((i * 5) % 63)),
      sources: [[YT, 'https://www.bbc.com/news/a', 'report.pdf (local file), page 3', 'https://www.udemy.com/course/x/learn/lecture/2', 'https://www.theguardian.com/a'][i % 5]],
      examples: 1,
    });
  });
  return entries;
}

function exampleHistory() {
  const history = {};
  const pattern = [12, 18, 9, 0, 22, 15, 11, 25, 14, 8, 19, 0, 16, 21, 13, 10, 24, 17, 0, 20, 15, 12, 26, 18, 9, 14, 23, 16, 19, 12];
  pattern.forEach((reviewed, i) => {
    if (reviewed) history[addDays(today, i - pattern.length + 1)] = { reviewed, fresh: Math.round(reviewed / 4) };
  });
  return history;
}

const server = await startServer();
const session = await startBrowser({ width: 1280, height: 800 });
try {
  const setup = await session.page('src/help/help.html');
  await setup.waitFor('document.readyState === "complete"');
  await seedWords(setup, exampleWords());
  await setup.eval(`chrome.storage.local.set({ reviewHistory: ${JSON.stringify(exampleHistory())}, authAccount: { email: 'learner@example.com', name: 'Sam Lee' } }).then(() => true)`);
  await setSettings(setup, { levelMarks: 'C1', webHighlight: true, meaningLang: 'vi' });
  await setup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.length > 0)`);

  // 1. The reader with the Words panel.
  const reader = await session.page('src/text/text.html');
  await reader.waitFor(`document.querySelector('#library-view')?.hidden === false`);
  await dropSamplePdf(reader);
  await reader.eval(`document.querySelector('#words-toggle').click(), true`);
  await reader.waitFor(`!document.querySelector('#panel-words .scanning') && document.querySelectorAll('.word-item').length >= 4`);
  await sleep(800);
  await reader.screenshot(join(OUT, '1-reader.png'));

  // 2. Highlighting on a website, with the meaning of one word shown.
  const web = await session.browser.open(`${server.origin}/store-article.html`);
  await web.waitFor(`(CSS.highlights.get('lingolens-learning')?.size || 0) > 4`);
  const point = await web.eval(`(() => { const r = [...CSS.highlights.get('lingolens-learning')].find((x) => x.toString() === 'gradual').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await web.hover(point[0], point[1]);
  await web.waitFor(`!document.querySelector('lingolens-root')?.shadowRoot?.querySelector('.tip')?.hidden`);
  await web.screenshot(join(OUT, '2-website.png'));

  // 3. A review card with its answer.
  const review = await session.page('src/review/review.html');
  await review.waitFor(`!document.querySelector('#card').hidden`);
  await review.key(' ', { code: 'Space', text: ' ' });
  await review.waitFor(`!document.querySelector('#answer').hidden`);
  await sleep(300);
  await review.screenshot(join(OUT, '3-review.png'));

  // 4. Progress.
  const progress = await session.page('src/progress/progress.html');
  await progress.waitFor(`document.querySelectorAll('#chart-weeks .slot').length === 12`);
  await sleep(300);
  await progress.screenshot(join(OUT, '4-progress.png'));

  // 5. Welcome.
  const welcome = await session.page('src/welcome/welcome.html');
  await welcome.waitFor(`document.querySelector('#step-sheet').classList.contains('done')`);
  await welcome.screenshot(join(OUT, '5-welcome.png'));

  console.log(`Saved 5 screenshots in ${OUT}`);
} finally {
  await session.close();
  await server.close();
}
