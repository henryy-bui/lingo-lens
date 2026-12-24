/*
 * Shared set up for the browser tests: a copy of the extension that already has access to all
 * websites (so no permission prompt is needed), a small local web server, and sample words.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findChrome, launch, sleep } from './chrome.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FIXTURES = join(ROOT, 'tests', 'e2e', 'fixtures');
export const SAMPLE_PDF = join(ROOT, 'src', 'welcome', 'sample.pdf');

/** Skip the browser tests (with a reason) when Chrome is not installed. */
export const skipReason = findChrome() ? false : 'Chrome was not found. Set CHROME_PATH to run the browser tests.';

/**
 * Copies the extension to a temporary folder. The copy's manifest grants access to all websites,
 * which a learner would grant in Chrome's permission prompt, and the Udemy scripts also run on
 * the local test server, so the Udemy support can be tested against a page shaped like Udemy's.
 */
/**
 * A copy of the extension for the tests. With anthropicOrigin, the AI features talk to that local server
 * instead of api.anthropic.com or Amazon Bedrock (under /bedrock/{region}/, and /bedrock-runtime/{region}/ for Amazon's models), so no test ever calls a real API.
 */
export function extensionCopy({ anthropicOrigin = '', translateOrigin = '', selfCheckSeconds = 0 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'lingolens-ext-'));
  for (const part of ['manifest.json', 'icons', 'src', 'vendor']) cpSync(join(ROOT, part), join(dir, part), { recursive: true });
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  manifest.host_permissions = [...new Set([...(manifest.host_permissions || []), '<all_urls>'])];
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  // Let the Udemy, Coursera and Netflix scripts run on the local test server too (a test turns on one of them).
  const background = join(dir, 'src', 'background', 'pages.js');
  const code = readFileSync(background, 'utf8');
  const udemy = "const UDEMY_MATCHES = ['https://*.udemy.com/*'];";
  if (!code.includes(udemy)) throw new Error('UDEMY_MATCHES was not found in background/pages.js');
  const coursera = "const COURSERA_MATCHES = ['https://*.coursera.org/*'];";
  if (!code.includes(coursera)) throw new Error('COURSERA_MATCHES was not found in background/pages.js');
  const netflix = "const NETFLIX_MATCHES = ['https://www.netflix.com/*'];";
  if (!code.includes(netflix)) throw new Error('NETFLIX_MATCHES was not found in background/pages.js');
  writeFileSync(
    background,
    code
      .replace(udemy, "const UDEMY_MATCHES = ['https://*.udemy.com/*', 'http://127.0.0.1/*'];")
      .replace(coursera, "const COURSERA_MATCHES = ['https://*.coursera.org/*', 'http://127.0.0.1/*'];")
      .replace(netflix, "const NETFLIX_MATCHES = ['https://www.netflix.com/*', 'http://127.0.0.1/*'];")
  );
  if (selfCheckSeconds) {
    // The lecture bar's self check waits for half a minute of playing; a test can make that shorter.
    const bar = join(dir, 'src', 'content', 'video-bar.js');
    const source = readFileSync(bar, 'utf8');
    const wait = 'const SELF_CHECK_SECONDS = 30;';
    if (!source.includes(wait)) throw new Error('SELF_CHECK_SECONDS was not found in video-bar.js');
    writeFileSync(bar, source.replace(wait, `const SELF_CHECK_SECONDS = ${Number(selfCheckSeconds)};`));
  }
  if (translateOrigin) {
    // The free translations come from this local server instead of Google.
    const dictionary = join(dir, 'src', 'lib', 'dictionary.js');
    const source = readFileSync(dictionary, 'utf8');
    const google = "'https://translate.googleapis.com/translate_a/single'";
    if (!source.includes(google)) throw new Error('TRANSLATE_URL was not found in dictionary.js');
    writeFileSync(dictionary, source.replace(google, `'${translateOrigin}/translate_a/single'`));
  }
  if (anthropicOrigin) {
    const providers = join(dir, 'src', 'shared', 'ai-providers.js');
    const source = readFileSync(providers, 'utf8');
    const anthropic = "'https://api.anthropic.com/v1/'";
    const bedrock = '`https://bedrock-mantle.${region}.api.aws/anthropic/v1/`';
    const runtime = '`https://bedrock-runtime.${region}.amazonaws.com/`';
    if (!source.includes(anthropic) || !source.includes(bedrock) || !source.includes(runtime)) throw new Error('The API addresses were not found in ai-providers.js');
    writeFileSync(
      providers,
      source
        .replace(anthropic, `'${anthropicOrigin}/v1/'`)
        .replace(bedrock, `\`${anthropicOrigin}/bedrock/\${region}/anthropic/v1/\``)
        .replace(runtime, `\`${anthropicOrigin}/bedrock-runtime/\${region}/\``)
    );
  }
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.pdf': 'application/pdf', '.vtt': 'text/vtt; charset=utf-8', '.ttml': 'application/ttml+xml; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.mp4': 'video/mp4', '.webm': 'video/webm' };

/** Serves tests/e2e/fixtures and the sample PDF on 127.0.0.1. Returns { origin, requests, close() }; requests lists the paths asked for. */
export async function startServer() {
  const requests = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const path = decodeURIComponent(url.pathname);
    requests.push(path);
    // A subtitle file asked for in another language (YouTube's tlang) is served from the fixture of that language.
    const tlang = url.searchParams.get('tlang');
    const file = path === '/sample.pdf' ? SAMPLE_PDF : normalize(join(FIXTURES, tlang ? `${path}.${tlang}` : path));
    if (!file.startsWith(FIXTURES) && file !== SAMPLE_PDF) {
      res.writeHead(403).end();
      return;
    }
    try {
      const body = readFileSync(file);
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'access-control-allow-origin': '*' });
      res.end(body);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { origin: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((resolve) => server.close(resolve)) };
}

/**
 * Starts Chrome with a fresh copy of the extension. Returns { browser, page(path), close() }.
 * A new install opens the welcome page in a tab of its own. It is closed (unless keepWelcome is
 * set), because it would become the active tab and Chrome pauses drawing in background tabs.
 */
export async function startBrowser({ keepWelcome = false, anthropicOrigin = '', translateOrigin = '', selfCheckSeconds = 0, ...options } = {}) {
  const ext = extensionCopy({ anthropicOrigin, translateOrigin, selfCheckSeconds });
  const browser = await launch({ extensionPath: ext.dir, ...options });
  const started = Date.now();
  let welcome = null;
  while (!welcome && Date.now() - started < 5000) {
    welcome = (await browser.targets()).find((t) => t.type === 'page' && t.url.endsWith('/src/welcome/welcome.html'));
    if (!welcome) await sleep(100);
  }
  if (welcome && !keepWelcome) await browser.send('Target.closeTarget', { targetId: welcome.targetId });
  return {
    browser,
    page: (path, opts) => browser.open(`chrome-extension://${browser.extId}/${path}`, opts),
    async close() {
      await browser.close();
      ext.remove();
    },
  };
}

export const SAMPLE_WORDS = [
  { key: 'vocabulary', word: 'vocabulary', type: 'noun', meaning: 'the words a person knows', ipa: '/vəˈkæbjələri/', status: 'learning', due: '2000-01-01', interval: 3, row: 2, added: '2026-11-20', sources: ['https://www.youtube.com/watch?v=abcdefghijk&t=30s'], examples: 1 },
  { key: 'remember', word: 'remember', type: 'verb', meaning: 'to keep something in your mind', status: '', row: 3, added: '2026-11-28', sources: ['https://example.com/article'], examples: 1 },
  { key: 'take into account', word: 'take into account', type: 'phrase', meaning: 'to consider something when you decide', status: '', row: 4, added: '2026-12-01', sources: [], examples: 0 },
  { key: 'context', word: 'context', type: 'noun', meaning: 'the words around a word', status: 'known', row: 5, added: '2026-10-02', sources: ['lingolens-sample.pdf (local file), page 1'], examples: 1 },
];

/** Stores sample words and a connected sheet, as if the learner had signed in and synced. */
export function seedWords(page, entries = SAMPLE_WORDS) {
  return page.eval(`(async () => {
    // In buckets, as the background stores them. A page that has not loaded the cache script stores
    // them the old way, under one key, which pages still read and the background moves to buckets.
    const vocab = { sheetKey: 'test-sheet:0', entries: ${JSON.stringify(entries)}, loadedAt: Date.now() };
    if (globalThis.LVVocab) await globalThis.LVVocab.replace(vocab);
    else await chrome.storage.local.set({ vocab });
    await chrome.storage.sync.set({ sheetConfig: { spreadsheetId: 'test-sheet', sheetId: 0, spreadsheetTitle: 'Test words', sheetTitle: 'Words', url: 'https://docs.google.com/spreadsheets/d/test-sheet' } });
    return true;
  })()`);
}

/** The cached words as pages read them: { sheetKey, loadedAt, entries } in the order of the sheet's rows, or null. */
export function readWords(page) {
  return page.eval(`(async () => {
    const all = await chrome.storage.local.get(null);
    if (!all.vocabMeta) return all.vocab || null;
    const rowOf = (entry) => (entry.row > 0 ? entry.row : Infinity);
    const entries = Object.keys(all).filter((key) => key.startsWith('vocabBucket')).flatMap((key) => all[key]);
    return { ...all.vocabMeta, entries: entries.sort((a, b) => rowOf(a) - rowOf(b)) };
  })()`);
}

/** Changes one cached word as the background does after a review answer: only its bucket is written. */
export function patchWord(page, key, fields) {
  return page.eval(`(async () => {
    const all = await chrome.storage.local.get(null);
    for (const [name, value] of Object.entries(all)) {
      const list = name.startsWith('vocabBucket') ? value : name === 'vocab' ? value.entries : null;
      const entry = list?.find((e) => e.key === ${JSON.stringify(key)});
      if (!entry) continue;
      Object.assign(entry, ${JSON.stringify(fields)});
      await chrome.storage.local.set({ [name]: value });
      return true;
    }
    return false;
  })()`);
}

/** Changes settings the way the popup does. */
export function setSettings(page, patch) {
  return page.eval(`(async () => {
    const { settings } = await chrome.storage.sync.get('settings');
    await chrome.storage.sync.set({ settings: { ...(settings || {}), ...${JSON.stringify(patch)} } });
    return true;
  })()`);
}

/** Opens the sample PDF in the reader by dropping it on the page, as a learner would. */
/** Drops the sample PDF on the library, which opens it in the PDF reader. */
export async function dropSamplePdf(page) {
  const b64 = readFileSync(SAMPLE_PDF).toString('base64');
  await page.eval(`(async () => {
    const bytes = Uint8Array.from(atob('${b64}'), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'lingolens-sample.pdf', { type: 'application/pdf' }));
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    return true;
  })()`);
  await page.waitFor(`document.querySelector('#screen').hidden && document.querySelectorAll('.page .textLayer span').length > 10`, 20000);
}
