#!/usr/bin/env node
/*
 * Measures what LingoLens costs: the size of the package, the scripts each kind of page loads,
 * how long those scripts take to start, and how many waits a word lookup needs. Run it before and
 * after a change that is meant to make the extension faster:
 *
 *   npm run measure              the numbers that need no browser
 *   npm run measure -- --browser also times a long page and the save form in headless Chrome
 *   npm run measure -- --vocab   also times one review answer with 2,000 and 10,000 saved words
 *   npm run measure -- --json    prints the numbers as JSON, for comparing two runs
 *
 * The lookup numbers use a pretend network where every request takes 100 ms, so they show how
 * many requests wait for each other, whatever the real connection is like.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGED = ['manifest.json', 'icons', 'src', 'vendor']; // the same list as "npm run package"
const LATENCY_MS = 100;

const read = (path) => readFileSync(join(ROOT, path), 'utf8');

function sizeOf(path) {
  const full = join(ROOT, path);
  const stat = statSync(full);
  if (!stat.isDirectory()) return stat.size;
  return readdirSync(full).reduce((sum, name) => sum + sizeOf(join(path, name)), 0);
}

/** The bytes in the package, in total and for each top folder. */
export function packageSize() {
  const parts = Object.fromEntries(PACKAGED.map((path) => [path, sizeOf(path)]));
  return { total: Object.values(parts).reduce((a, b) => a + b, 0), parts };
}

/** The scripts each kind of page loads before it does anything, from the manifest and the background worker. */
export function pageScripts() {
  const manifest = JSON.parse(read('manifest.json'));
  const background = read('src/background/pages.js');
  const listed = (name) => {
    const found = background.match(new RegExp(`${name}[^\\[]*\\[([^\\]]*)\\]`));
    return found ? [...found[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
  };
  const youtube = manifest.content_scripts.filter((s) => s.matches.some((m) => m.includes('youtube.com'))).flatMap((s) => s.js || []);
  // A lecture site loads the shared subtitle bar and what it needs (barScripts), then its own script.
  const bar = listed('const barScripts').filter((file) => file.startsWith('src/'));
  const lecture = (site) => (bar.length ? [...bar, `src/content/${site}.js`] : []);
  return {
    website: listed('WEB_SCRIPT_FILES'),
    youtube,
    udemy: [...(bar.length ? ['src/content/udemy-hook.js'] : []), ...lecture('udemy')],
    coursera: lecture('coursera'),
    netflix: [...(bar.length ? ['src/content/netflix-hook.js'] : []), ...lecture('netflix')],
  };
}

export function pageScriptBytes() {
  return Object.fromEntries(Object.entries(pageScripts()).map(([page, files]) => [page, files.reduce((sum, file) => sum + sizeOf(file), 0)]));
}

/** The fastest of a few runs in milliseconds, so one pause of the computer does not count. */
function fastest(fn, runs = 5) {
  let best = Infinity;
  for (let i = 0; i < runs; i++) {
    const started = performance.now();
    fn();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}

/** How long the shared scripts of a page take to start in a fresh page, without the page's own script. */
function startTimes() {
  const out = {};
  for (const [page, files] of Object.entries(pageScripts())) {
    const shared = files.filter((file) => file.startsWith('src/shared/')).map((file) => new vm.Script(read(file), { filename: file }));
    out[page] = fastest(() => {
      const context = vm.createContext({});
      for (const script of shared) script.runInContext(context);
    });
  }
  return out;
}

/* ---------- lookups on a pretend network ---------- */

const KNOWN = new Set(['walk']); // the only word the pretend dictionary and thesaurus know
const THESAURUS_PAGE =
  '<section class="synonym-antonym-section"><div class="definition-block"><div class="part-of-speech-label">VERB</div><div class="definition"><span>move on foot</span></div>' +
  '<a class="word-chip similarity-100" href="#">stroll</a><a class="word-chip similarity--100" href="#">run</a></div></section>';

function pretendFetch(log) {
  return async (url) => {
    const { hostname, pathname, searchParams } = new URL(url);
    log.push(hostname + pathname);
    await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
    const word = decodeURIComponent(pathname.split('/').pop());
    if (hostname === 'api.dictionaryapi.dev') {
      if (!KNOWN.has(word)) return new Response('{}', { status: 404 });
      return Response.json([{ word, phonetic: '/wɔk/', meanings: [{ partOfSpeech: 'verb', definitions: [{ definition: 'To move on foot.' }] }] }]);
    }
    if (hostname === 'www.thesaurus.com') return KNOWN.has(word) ? new Response(THESAURUS_PAGE) : new Response('', { status: 404 });
    if (hostname === 'translate.googleapis.com') return Response.json(searchParams.has('dj') ? { sentences: [{ trans: 'đi bộ' }] } : [[['đi bộ', 'x']]]);
    return Response.json([]);
  };
}

/** The time and the number of requests for one call, with every request taking LATENCY_MS. */
async function timed(run) {
  const log = [];
  const original = globalThis.fetch;
  globalThis.fetch = pretendFetch(log);
  const started = performance.now();
  try {
    await run();
  } finally {
    globalThis.fetch = original;
  }
  return { ms: performance.now() - started, requests: log.length };
}

/** Looking up "walked", which only its base form "walk" has an entry for: the slowest common case. */
export async function lookupTimes() {
  const load = (path) => import(pathToFileURL(join(ROOT, path)).href);
  const [{ lookupInContext }, thesaurus] = await Promise.all([load('src/lib/context-meaning.js'), load('src/lib/thesaurus.js').catch(() => null)]);
  const out = {
    meaning: await timed(() => lookupInContext({ term: 'walked', sentence: 'She walked home after work.', lang: 'vi' })),
    meaningAgain: await timed(() => lookupInContext({ term: 'walked', sentence: 'She walked home after work.', lang: 'vi' })),
  };
  if (thesaurus) out.related = await timed(() => thesaurus.relatedWords({ term: 'walked', pos: 'verb' }));
  return out;
}

/* ---------- in a real browser ---------- */

async function browserTimes() {
  const { seedWords, setSettings, skipReason, startBrowser, startServer } = await import('../tests/e2e/setup.mjs');
  const { sleep } = await import('../tests/e2e/chrome.mjs');
  if (skipReason) return { skipped: skipReason };
  const server = await startServer();
  const session = await startBrowser();
  try {
    const popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup);
    await setSettings(popup, { webHighlight: true, webButton: true, levelMarks: 'B2' });
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.length > 0)`);
    const page = await session.browser.open(`${server.origin}/article.html`);
    await page.waitFor(`document.readyState === 'complete'`);
    await page.waitFor(`(CSS.highlights.get('lingolens-learning')?.size || 0) > 0`);

    // A long page arrives at once (as a feed or a chat does): paragraphs with one saved word in each.
    // The longest pause is the longest time the page could not react to the learner while they were marked.
    const count = 10000;
    const before = await page.eval(`CSS.highlights.get('lingolens-learning').size`);
    await page.eval(`(() => {
      const box = document.createElement('div');
      box.innerHTML = '<p>Learners who remember new words meet them in a meticulous and profound context.</p>'.repeat(${count});
      window.__pause = 0;
      new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__pause = Math.max(window.__pause, e.duration); }).observe({ type: 'longtask' });
      // Laying out the new paragraphs is the page's own work, so it is done before the clock starts.
      document.body.append(box);
      box.getBoundingClientRect();
      window.__added = performance.now();
      return true;
    })()`);
    // Wait until every paragraph is marked, or until no more are being marked (an unfinished scan).
    let marked = 0;
    let longPage = 0;
    for (let quiet = 0; quiet < 15 && marked < count; quiet++) {
      await sleep(100);
      const [now, at] = await page.eval(`[(CSS.highlights.get('lingolens-learning')?.size || 0) - ${before}, performance.now() - window.__added]`);
      if (now !== marked) {
        marked = now;
        longPage = at;
        quiet = 0;
      }
    }
    await sleep(300);
    const longestPause = await page.eval('window.__pause');

    // The save form on a real connection: how long until the meaning, and until the synonyms, are shown.
    const point = await page.eval(`(() => {
      const p = document.createElement('p');
      p.textContent = 'The evaluator decides whether further searches are warranted.';
      p.style.cssText = 'position: fixed; left: 40px; top: 40px; margin: 0; background: #ffffff;';
      document.body.append(p);
      const r = document.createRange();
      const i = p.textContent.indexOf('further');
      r.setStart(p.firstChild, i);
      r.setEnd(p.firstChild, i + 7);
      const b = r.getBoundingClientRect();
      return [b.left + b.width / 2, b.top + b.height / 2];
    })()`);
    await page.click(point[0], point[1], 2);
    const root = `document.querySelector('lingolens-root').shadowRoot`;
    const bubble = await page.waitFor(`(() => { const b = ${root}.querySelector('.bubble'); if (!b || b.hidden) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    const started = Date.now();
    await page.click(bubble[0], bubble[1]);
    await page.waitFor(`!!${root}.querySelector('.sf-chip')`, 20000);
    const formMeaning = Date.now() - started;
    const related = await page.waitFor(`(() => { const r = ${root}.querySelector('.sf-related'); return !!r && !r.hidden; })()`, 15000).then(() => Date.now() - started, () => null);
    await sleep(100);
    return { longPage, marked, paragraphs: count, longestPause, formMeaning, formRelated: related };
  } finally {
    await session.close();
    await server.close();
  }
}

/**
 * What one review answer costs with many saved words: the background changes one word in its cache,
 * and every open tab is told. Measured for each size in `sizes`:
 *   write      changing one word in the cache (what the background does)
 *   told       from that write until a page hears about the change
 *   pause      the longest time a website with highlighting on could not react, over five answers
 */
async function vocabChangeTimes(sizes = [2000, 10000]) {
  const { setSettings, skipReason, startBrowser, startServer } = await import('../tests/e2e/setup.mjs');
  const { sleep } = await import('../tests/e2e/chrome.mjs');
  if (skipReason) return { skipped: skipReason };
  const server = await startServer();
  const session = await startBrowser();
  const out = {};
  try {
    const popup = await session.page('src/help/help.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await setSettings(popup, { webHighlight: true, levelMarks: '' });
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.length > 0)`);
    for (const size of sizes) {
      // Words shaped like the real cache: a meaning, three clipped examples, two sources and review fields.
      const bytes = await popup.eval(`(async () => {
        const entries = Array.from({ length: ${size} }, (_, i) => ({
          key: 'word' + i, word: 'word' + i, ipa: '/ˈwɜːd/', meaning: 'the meaning of this word in my own language', type: 'noun', examples: 3,
          examplesText: ['An example sentence that uses the word in a context of normal length here.', 'A second example sentence of similar length for the same word.', 'And a third one that is a little shorter.'],
          sources: ['https://www.youtube.com/watch?v=abcdefghijk&t=120s', 'https://example.com/article'],
          added: '2026-01-01', status: 'learning', due: '2026-12-10', interval: 7, ease: 2.5, row: i + 2,
        }));
        entries[0] = { ...entries[0], key: 'remember', word: 'remember' };
        const vocab = { sheetKey: 'test-sheet:0', loadedAt: Date.now(), entries };
        await globalThis.LVVocab.replace(vocab);
        await chrome.storage.sync.set({ sheetConfig: { spreadsheetId: 'test-sheet', sheetId: 0, spreadsheetTitle: 'Test words', sheetTitle: 'Words', url: 'https://docs.google.com/spreadsheets/d/test-sheet' } });
        return JSON.stringify(vocab).length;
      })()`);
      const page = await session.browser.open(`${server.origin}/article.html`);
      await page.waitFor(`document.readyState === 'complete'`);
      await page.waitFor(`(CSS.highlights.get('lingolens-learning')?.size || 0) > 0`, 30000);
      await page.eval(`(() => {
        window.__pause = 0;
        new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__pause = Math.max(window.__pause, e.duration); }).observe({ type: 'longtask' });
        return true;
      })()`);
      const timings = await popup.eval(`(async () => {
        const runs = [];
        for (let i = 0; i < 5; i++) {
          let heard;
          const told = new Promise((resolve) => (heard = resolve));
          const listener = (changes, area) => { if (globalThis.LVVocab.touches(changes, area)) heard(performance.now()); };
          chrome.storage.onChanged.addListener(listener);
          const started = performance.now();
          await globalThis.LVVocab.patch(new Map([['word' + (1 + i), { status: 'learning', due: '2026-12-2' + i, interval: 9 + i }]]));
          const written = performance.now();
          const at = await told;
          chrome.storage.onChanged.removeListener(listener);
          runs.push({ write: written - started, told: at - started });
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        const middle = (key) => runs.map((r) => r[key]).sort((a, b) => a - b)[2];
        return { write: middle('write'), told: middle('told') };
      })()`);
      await sleep(800);
      out[size] = { bytes, ...timings, pause: await page.eval('window.__pause') };
      await page.close();
    }
    return out;
  } finally {
    await session.close();
    await server.close();
  }
}

/* ---------- report ---------- */

const kb = (bytes) => `${(bytes / 1024).toFixed(0)} KB`;
const ms = (value) => (value == null ? 'not shown' : `${value.toFixed(0)} ms`);

async function main() {
  const args = new Set(process.argv.slice(2));
  const result = { package: packageSize(), pageScriptBytes: pageScriptBytes(), startMs: startTimes(), lookups: await lookupTimes() };
  if (args.has('--browser')) result.browser = await browserTimes();
  if (args.has('--vocab')) result.vocab = await vocabChangeTimes();
  if (args.has('--json')) return console.log(JSON.stringify(result, null, 2));

  const rows = [
    ['Package', `${(result.package.total / 1024 / 1024).toFixed(2)} MB`],
    ...Object.entries(result.package.parts).map(([part, bytes]) => [`  ${part}`, kb(bytes)]),
    ...Object.entries(result.pageScriptBytes).map(([page, bytes]) => [`Scripts loaded on a ${page} page`, kb(bytes)]),
    ...Object.entries(result.startMs).map(([page, value]) => [`Shared scripts start on a ${page} page`, `${value.toFixed(1)} ms`]),
    [`Meaning of an inflected word (${LATENCY_MS} ms per request)`, `${ms(result.lookups.meaning.ms)}, ${result.lookups.meaning.requests} requests`],
    ['The same meaning asked again', `${ms(result.lookups.meaningAgain.ms)}, ${result.lookups.meaningAgain.requests} requests`],
  ];
  if (result.lookups.related) rows.push([`Synonyms of an inflected word (${LATENCY_MS} ms per request)`, `${ms(result.lookups.related.ms)}, ${result.lookups.related.requests} requests`]);
  if (result.browser?.skipped) rows.push(['Browser', result.browser.skipped]);
  else if (result.browser) {
    rows.push(['Marking 10,000 new paragraphs on a page', `${ms(result.browser.longPage)}, ${result.browser.marked} of ${result.browser.paragraphs} marked`]);
    rows.push(['  longest pause of the page meanwhile', ms(result.browser.longestPause)]);
    rows.push(['Save form: meaning shown (real network)', ms(result.browser.formMeaning)]);
    rows.push(['Save form: synonyms shown (real network)', ms(result.browser.formRelated)]);
  }
  for (const [size, v] of Object.entries(result.vocab?.skipped ? {} : result.vocab || {})) {
    rows.push([`One review answer with ${Number(size).toLocaleString('en')} saved words`, `cache ${kb(v.bytes)}`]);
    rows.push(['  the background changes the word in its cache', ms(v.write)]);
    rows.push(['  a page hears about the change', ms(v.told)]);
    rows.push(['  longest pause of a website with highlighting on', ms(v.pause)]);
  }
  const width = Math.max(...rows.map(([label]) => label.length));
  for (const [label, value] of rows) console.log(`${label.padEnd(width)}  ${value}`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
