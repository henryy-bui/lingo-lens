import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { RICH_BOOK, makeZip } from '../epub-fixture.mjs';
import { sleep } from './chrome.mjs';
import { dropSamplePdf, seedWords, setSettings, skipReason, startBrowser } from './setup.mjs';

/*
 * Selecting a longer passage: the free translation of every sentence at once, and the translation
 * with AI that fits the text around it. Local stand ins answer for Google and for the Anthropic API.
 */
const KEY = `sk-ant-api03-${'t'.repeat(40)}good`;
const BEFORE = 'The actor forgot his lines on opening night.';
const PASSAGE = 'It was a terrible play, and the whole house was silent. Nobody in the front row dared to look at him.';
const AFTER = 'The critics left before the end.';
const ENDING = 'The curtain fell early.'; // another context than above, whose translation is already kept
const PHRASES = [
  { quote: 'dared to look', phrase: 'dare to look', type: 'collocation', meaning: 'dám nhìn' },
  { quote: 'the front row', phrase: 'the front row', type: 'phrase', meaning: 'hàng ghế đầu' },
  { quote: 'not in the passage', phrase: 'not in the passage', type: 'phrase', meaning: 'không có' },
];
const IN_CONTEXT = 'Đó là một vở kịch dở tệ, và cả khán phòng im lặng.';
const ARTICLE = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Theatre</title><body style="font: 18px/1.6 serif; width: 640px; margin: 40px"><nav>Home Tickets Contact</nav><main><h1>A bad night at the theatre</h1><p>${BEFORE}</p><p id="passage">${PASSAGE}</p><p>${AFTER}</p></main><footer>All rights reserved</footer></body></html>`;

function startServices() {
  const google = [];
  const ai = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/article') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(ARTICLE);
    if (url.pathname === '/favicon.ico') return res.writeHead(204).end();
    const json = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    if (url.pathname === '/translate_a/single') {
      const q = url.searchParams.get('q');
      google.push(q);
      return json(200, [(q.match(/[^.]+\.?\s*/g) || []).map((part) => [`<${part.trim()}> `, part])]);
    }
    if (!url.pathname.startsWith('/v1/')) return res.writeHead(404).end();
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      ai.push(body.messages[0].content);
      json(200, { id: 'msg_test', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ translation: IN_CONTEXT, phrases: PHRASES }) }] });
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ origin: `http://127.0.0.1:${server.address().port}`, google, ai, close: () => new Promise((done) => server.close(done)) })));
}

const FREE = PASSAGE.split('. ').map((s) => `<${s.replace(/\.$/, '')}.>`).join(' ');
const root = `document.querySelector('lingolens-root').shadowRoot`;
const middle = (el) => `(() => { const b = ${el}; if (!b || b.hidden || !b.offsetHeight) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`;

describe('Translating a longer passage', { skip: skipReason }, () => {
  let services;
  let session;
  let popup;

  before(async () => {
    services = await startServices();
    session = await startBrowser({ anthropicOrigin: services.origin, translateOrigin: services.origin });
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup);
    await setSettings(popup, { meaningLang: 'vi', webButton: true });
    await popup.eval(`chrome.storage.local.set({ aiCheck: { provider: 'anthropic', apiKey: '${KEY}', enabled: true } })`);
    await popup.waitFor(`chrome.scripting.getRegisteredContentScripts().then((s) => s.length > 0)`);
  });
  after(async () => {
    await session?.close();
    await services?.close();
  });

  test('on a website the Save button appears and every sentence is translated at once', async () => {
    const page = await session.browser.open(`${services.origin}/article`);
    await page.waitFor(`document.readyState === 'complete'`);
    const ends = await page.eval(`(() => {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector('#passage'));
      const boxes = [...range.getClientRects()];
      const last = boxes.at(-1);
      return [[boxes[0].left + 1, boxes[0].top + 8], [last.right - 1, last.top + 8]];
    })()`);
    await page.drag(ends[0], ends[1]);
    const bubble = await page.waitFor(middle(`document.querySelector('lingolens-root')?.shadowRoot?.querySelector('.bubble')`));
    await page.click(bubble[0], bubble[1]);
    const shown = await page.waitFor(`(() => { const t = document.querySelector('lingolens-root')?.shadowRoot?.querySelector('.sf-translation-text')?.textContent; return t?.startsWith('<') && t; })()`);
    assert.equal(shown, FREE);
    assert.equal(await page.eval(`${root}.querySelector('.sf-word').value`), '', 'no word is chosen for the learner');
    assert.equal(services.ai.length, 0, 'the AI is not asked by itself');
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/translate-website.png`);

    assert.equal(await page.eval(`${root}.querySelector('.sf-fields').hidden && !${root}.querySelector('.sf-hint').hidden`), true, 'reading comes first, the boxes for a word come later');
    await popup.eval(`chrome.storage.session.onChanged.addListener((c) => { if (c.pendingSelection?.newValue) window.__handed = c.pendingSelection.newValue; }), true`);

    // A website may not use the learner's key: the passage moves to the side panel, which Chrome opens after this click.
    const ai = await page.eval(middle(`${root}.querySelector('.sf-ai')`));
    await page.click(ai[0], ai[1]);
    const note = await page.waitFor(`(() => { const n = ${root}.querySelector('.sf-translation .sf-muted'); return !n.hidden && n.textContent; })()`);
    assert.equal(note, 'This text is now in the LingoLens side panel.');
    await popup.waitFor(`chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }).then((c) => c.length === 1)`);
    assert.equal(services.ai.length, 0, 'the side panel waits for a click');
    const handed = await popup.eval('window.__handed');
    assert.deepEqual(handed.context, { title: 'Theatre', heading: 'A bad night at the theatre', before: `A bad night at the theatre ${BEFORE}`, after: AFTER }, 'the menu and the footer are left out');
    await page.key('Escape');
    await page.waitFor(`${root}.querySelector('.sf-card').hidden`);
    assert.deepEqual(page.errors(), []);
  });

  test('choosing Translate does not stop the lookup of a word', async () => {
    const page = await session.page('src/sidepanel/sidepanel.html');
    await page.waitFor(`document.readyState === 'complete'`);
    await popup.eval(`chrome.storage.session.set({ pendingSelection: { text: ${JSON.stringify(PASSAGE)}, pageUrl: 'https://example.com/a', at: 1 } })`);
    await page.waitFor(`document.querySelector('.sf-translation-text')?.textContent.startsWith('<')`);
    // The answers come later than the click on Translate, as on a slow connection.
    await page.eval(`(() => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage = async (m) => {
        if (m.type === 'RELATED_WORDS') return { ok: true, data: {} };
        if (m.type !== 'LOOKUP') return send(m);
        await new Promise((r) => setTimeout(r, 400));
        return { ok: true, data: { term: m.term, definitions: [{ pos: 'adjective', text: 'making no sound' }], senseTranslation: 'im lặng', pos: 'adjective' } };
      };
      const word = document.querySelector('.sf-word');
      word.value = 'silent';
      word.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await page.waitFor(`document.querySelector('.sf-suggest').textContent === 'Looking up'`);
    await page.eval(`[...document.querySelectorAll('.sf-tools .sf-link')].find((b) => b.textContent === 'Translate').click(), true`);
    await page.waitFor(`document.querySelector('.sf-chip')?.textContent === 'im lặng'`);
    assert.deepEqual(page.errors(), []);
    await page.close?.();
  });

  test('the AI translation uses the text around the passage, and can run for every long selection', async () => {
    const page = await session.page('src/sidepanel/sidepanel.html');
    await page.waitFor(`document.readyState === 'complete'`);
    const hand = (extra) => popup.eval(`chrome.storage.session.set({ pendingSelection: ${JSON.stringify({ text: PASSAGE, pageUrl: 'https://example.com/a', ...extra })} })`);
    const translation = `document.querySelector('.sf-translation-text')?.textContent`;
    services.ai.length = 0;
    await hand({ fromForm: true, passage: true, term: '', source: 'https://example.com/a', context: { title: 'Theatre', before: BEFORE, after: AFTER }, at: 2 });
    await page.waitFor(`${translation}?.startsWith('<')`);
    await page.waitFor(`!document.querySelector('.sf-ai').hidden`);
    await page.eval(`document.querySelector('.sf-ai').click(), true`);
    await page.waitFor(`${translation} === ${JSON.stringify(IN_CONTEXT)}`);
    assert.ok(services.ai[0].includes('<title>Theatre</title>'));
    assert.ok(services.ai.some((c) => c.includes(`<text_before>${BEFORE}</text_before>`) && c.includes(`<passage>${PASSAGE}</passage>`) && c.includes(`<text_after>${AFTER}</text_after>`)), services.ai[0]);
    assert.match(await page.eval(`document.querySelector('.sf-translation .sf-muted').textContent`), /^Translated by .+ to fit the context\.$/);

    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/translate-ai.png`);

    // Once the learner chooses it, the next long selection is translated with AI by itself.
    await page.eval(`document.querySelector('.sf-always input').click(), true`);
    await popup.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings.aiTranslate === true && settings.meaningLang === 'vi')`);
    await hand({ text: `${PASSAGE} It was over.`, at: 3 });
    await page.waitFor(`document.querySelector('.sf-example').textContent.endsWith('over.') && ${translation} === ${JSON.stringify(IN_CONTEXT)}`);
    // A passage that a website handed over still waits for a click.
    const asked = services.ai.length;
    await hand({ fromForm: true, passage: true, text: `${PASSAGE} Really.`, term: '', source: '', context: null, at: 4 });
    await page.waitFor(`document.querySelector('.sf-example').textContent.endsWith('Really.') && ${translation}.endsWith('<Really.>') && !document.querySelector('.sf-ai').hidden`);
    assert.equal(services.ai.length, asked);
    assert.deepEqual(page.errors(), []);

    // When the key is gone, the free translation stays, and the choice can still be switched off.
    await popup.eval(`chrome.storage.local.remove('aiCheck')`);
    await hand({ text: `${PASSAGE} Again.`, at: 5 });
    await page.waitFor(`${translation}.endsWith('<Again.>') && /add your key/.test(document.querySelector('.sf-translation .sf-muted').textContent)`);
    await page.eval(`document.querySelector('.sf-always input').click(), true`);
    await popup.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings.aiTranslate === false)`);
    await popup.eval(`chrome.storage.local.set({ aiCheck: { provider: 'anthropic', apiKey: '${KEY}', enabled: true } })`);
  });

  test('a passage in a book is translated with the heading it stands under', async () => {
    const page = await session.page('src/text/text.html');
    await page.waitFor(`document.readyState === 'complete' && !document.querySelector('#library-view').hidden`);
    await page.eval(`(() => {
      const bytes = Uint8Array.from(atob('${Buffer.from(makeZip(RICH_BOOK)).toString('base64')}'), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], 'rich.epub'));
      const input = document.querySelector('#book-input');
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
    await page.waitFor(`location.pathname.endsWith('/book.html') && !!document.querySelector('#message')?.hidden`);
    await page.waitFor(`document.querySelectorAll('#book-text img.waiting').length === 0`);
    // The passage is under "Tables", and the top of the window still shows the section before it.
    const ends = await page.eval(`(() => {
      const from = document.querySelector('#book-text blockquote p');
      const to = document.querySelectorAll('#book-text ol li')[1];
      window.scrollBy(0, from.getBoundingClientRect().top - 640);
      const box = (el) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect(); };
      const [a, b] = [box(from), box(to)];
      return [[a.left + 1, a.top + a.height / 2], [b.right, b.top + b.height / 2]];
    })()`);
    await sleep(200);
    assert.notEqual(await page.eval(`document.querySelector('#section').textContent`), 'Tables');
    services.ai.length = 0;
    await page.drag(ends[0], ends[1]);
    const bubble = await page.waitFor(middle(`document.querySelector('#save-bubble')`));
    await page.click(bubble[0], bubble[1]);
    await page.waitFor(`document.querySelector('.sf-translation-text')?.textContent.startsWith('<') && !document.querySelector('.sf-ai').hidden`);
    await page.eval(`document.querySelector('.sf-ai').click(), true`);
    await page.waitFor(`document.querySelector('.sf-translation-text').textContent === ${JSON.stringify(IN_CONTEXT)}`);
    assert.ok(services.ai[0].includes('<title>The Rich Garden</title>'), services.ai[0]);
    assert.ok(services.ai[0].includes('<heading>1. Everything > Tables</heading>'), services.ai[0]);
    assert.ok(services.ai[0].includes('<passage>A quiet quote. Third point. Fourth point.</passage>'), services.ai[0]);
    await page.key('Escape');
    assert.deepEqual(page.errors(), []);
  });

  test('phrases worth learning come with the AI translation, and each is saved with its own sentence', async () => {
    const page = await session.page('src/sidepanel/sidepanel.html');
    await page.waitFor(`document.readyState === 'complete'`);
    await popup.eval(`chrome.storage.session.set({ pendingSelection: ${JSON.stringify({ text: PASSAGE, pageUrl: 'https://example.com/a', at: 7 })} })`);
    await page.waitFor(`document.querySelector('.sf-translation-text')?.textContent.startsWith('<') && !document.querySelector('.sf-ai').hidden`);
    assert.equal(await page.eval(`document.querySelector('.sf-phrases').hidden`), true, 'the free translation brings none');
    await page.eval(`(() => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      window.__saves = [];
      chrome.runtime.sendMessage = async (m) => {
        if (m.type !== 'SAVE_ENTRY') return send(m);
        window.__saves.push(m.entry);
        if (window.__saves.length === 1) return { ok: false, error: { code: 'X', message: 'The sheet is busy.' } };
        return { ok: true, data: { word: m.entry.word, status: 'created' } };
      };
      document.querySelector('.sf-ai').click();
      return true;
    })()`);
    await page.waitFor(`!document.querySelector('.sf-phrases').hidden`);
    const rows = `[...document.querySelectorAll('.sf-phrase-list li')].map((li) => [li.querySelector('b').textContent, li.querySelector('div > div').textContent, li.querySelector('button').textContent])`;
    assert.deepEqual(await page.eval(rows), [['dare to look', 'dám nhìn', 'Save'], ['the front row', 'hàng ghế đầu', 'Save']]);
    const save = async () => {
      const spot = await page.eval(`(() => { const r = document.querySelector('.sf-phrase-list button').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      await page.click(spot[0], spot[1]);
    };
    await save();
    await page.waitFor(`!document.querySelector('.sf-phrases .sf-error').hidden && document.querySelector('.sf-phrase-list button').textContent === 'Save'`);
    await save();
    await page.waitFor(`document.querySelector('.sf-phrase-list button').textContent === 'Saved'`);
    assert.equal(await page.eval(`document.querySelector('.sf-phrases .sf-error').hidden`), true);
    const saves = await page.eval('window.__saves');
    assert.equal(saves.length, 2);
    const { word, meaning, type, example, source } = saves[1];
    assert.deepEqual({ word, meaning, type, example }, { word: 'dare to look', meaning: 'dám nhìn', type: 'collocation', example: 'Nobody in the front row dared to look at him.' });
    assert.match(source, /^https:\/\/example\.com\/a/);
    assert.equal(await page.eval(`document.querySelector('.sf-card').hidden`), false, 'the form stays open for the next phrase');
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/translate-phrases.png`);
    await page.key('Escape');
    await page.waitFor(`document.querySelector('.sf-card').hidden`);
    assert.deepEqual(page.errors(), []);
  });

  test('a word picked in a passage is saved with its own sentence', async () => {
    const page = await session.page('src/sidepanel/sidepanel.html');
    await page.waitFor(`document.readyState === 'complete'`);
    const passage = 'The house was old and cold. Nobody spoke in the car. The house was silent all night.';
    await popup.eval(`chrome.storage.session.set({ pendingSelection: ${JSON.stringify({ text: passage, pageUrl: 'https://example.com/a', at: 6 })} })`);
    await page.waitFor(`document.querySelector('.sf-translation-text')?.textContent.startsWith('<')`);
    await page.eval(`(() => {
      const send = chrome.runtime.sendMessage.bind(chrome.runtime);
      window.__sent = [];
      chrome.runtime.sendMessage = async (m) => {
        window.__sent.push(m);
        if (m.type === 'RELATED_WORDS') return { ok: true, data: {} };
        if (m.type === 'LOOKUP') return { ok: true, data: { term: m.term, definitions: [{ pos: 'noun', text: 'a building to live in' }], pos: 'noun' } };
        if (m.type === 'SAVE_ENTRY') return { ok: true, data: { word: m.entry.word, status: 'created' } };
        return send(m);
      };
      return true;
    })()`);
    // The second "house" is clicked, so the third sentence is the one that counts.
    const spot = await page.eval(`(() => { const t = [...document.querySelectorAll('.sf-tok')].filter((x) => x.textContent === 'house')[1]; const r = t.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await page.click(spot[0], spot[1]);
    await page.waitFor(`!document.querySelector('.sf-fields').hidden && !!document.querySelector('.sf-chip')`);
    const text = (selector) => page.eval(`[...document.querySelectorAll('${selector}')].map((x) => x.textContent).join(' ')`);
    assert.equal(await text('.sf-tok.kept'), 'The house was silent all night.');
    assert.equal(await page.eval(`[...document.querySelectorAll('.sf-tok')].findIndex((x) => x.classList.contains('sel'))`), 12);
    assert.equal(await page.eval(`document.querySelector('.sf-translation').hidden`), false, 'the translation stays while a word is picked');
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/translate-pick.png`);
    await page.eval(`document.querySelector('.sf-foot .sf-btn').click(), true`);
    await page.waitFor(`document.querySelector('.sf-card').hidden`);
    const sent = await page.eval(`window.__sent.filter((m) => m.type === 'LOOKUP' || m.type === 'SAVE_ENTRY').map((m) => m.sentence || m.entry.example)`);
    assert.deepEqual([...new Set(sent)], ['The house was silent all night.']);
    assert.deepEqual(page.errors(), []);
  });

  test('a long selection in the PDF reader and in a pasted text is translated in the form', async () => {
    const reader = await session.page('src/text/text.html');
    await reader.waitFor(`document.querySelector('#library-view')?.hidden === false`);
    await dropSamplePdf(reader);
    // A real drag from the start of one line to the end of another, then a click on the round button.
    const select = async (page, ends, button) => {
      const [from, to] = await page.eval(ends);
      await page.drag(from, to);
      const spot = await page.waitFor(middle(`document.querySelector('${button}')`));
      const label = await page.eval(`document.querySelector('${button}').title`);
      await page.click(spot[0], spot[1]);
      return label;
    };
    const shown = (page) => page.waitFor(`(() => { const t = document.querySelector('.sf-translation-text')?.textContent; return t?.startsWith('<') && { t, word: document.querySelector('.sf-word').value, example: document.querySelector('.sf-example').textContent }; })()`);

    const lines = `[...document.querySelectorAll('.page[data-page-number="1"] .textLayer span:not(.markedContent)')].filter((s) => s.textContent.trim().split(' ').length > 6)`;
    await reader.waitFor(`${lines}.length > 2`);
    await sleep(500); // the reader scrolls to its place, which hides the round button
    const twoLines = `(() => { const l = ${lines}; const a = l[1].getBoundingClientRect(); const b = l[2].getBoundingClientRect(); return [[a.left + 2, a.top + a.height / 2], [b.right - 2, b.top + b.height / 2]]; })()`;
    assert.equal(await select(reader, twoLines, '#bubble'), 'Translate this text, or pick a word from it');
    const inPdf = await shown(reader);
    assert.equal(inPdf.word, '');
    assert.equal(services.google.at(-1), inPdf.example);
    services.ai.length = 0;
    await reader.waitFor(`!document.querySelector('.sf-ai').hidden`);
    await reader.eval(`document.querySelector('.sf-ai').click(), true`);
    await reader.waitFor(`document.querySelector('.sf-translation-text').textContent === ${JSON.stringify(IN_CONTEXT)}`);
    assert.match(services.ai[0], /<title>Learning Words from Real English<\/title>/);

    // At the end of a page, what follows comes from the next page.
    await reader.key('Escape');
    const pageTwo = await reader.eval(`(async () => { document.querySelector('.page[data-page-number="2"]').scrollIntoView({ block: 'center' }); return true; })()`);
    assert.ok(pageTwo);
    const nextLine = await reader.waitFor(`document.querySelector('.page[data-page-number="2"] .textLayer span:not(.markedContent)')?.textContent`);
    await reader.eval(`${lines}.at(-1).scrollIntoView({ block: 'center' }), true`);
    await sleep(700);
    services.ai.length = 0;
    await select(reader, `(() => { const l = ${lines}; const a = l.at(-2).getBoundingClientRect(); const b = l.at(-1).getBoundingClientRect(); return [[a.left + 2, a.top + a.height / 2], [b.right - 2, b.top + b.height / 2]]; })()`, '#bubble');
    await reader.waitFor(`document.querySelector('.sf-translation-text').textContent.startsWith('<') && !document.querySelector('.sf-ai').hidden`);
    await reader.eval(`document.querySelector('.sf-ai').click(), true`);
    await reader.waitFor(`document.querySelector('.sf-translation-text').textContent === ${JSON.stringify(IN_CONTEXT)}`);
    const following = services.ai[0].split('<text_after>')[1] || '';
    assert.ok(following.includes(nextLine.trim()), `${nextLine} in ${following}`);

    // Opened only now, because Chrome pauses the tab behind it.
    const text = await session.page('src/text/text.html');
    await text.waitFor(`!document.querySelector('#library-view').hidden`);
    await text.eval(`(() => { const t = document.querySelector('#paste-text'); t.value = ${JSON.stringify(`${BEFORE}\n${PASSAGE}\n${ENDING}`)}; t.dispatchEvent(new Event('input')); document.querySelector('#paste-form').requestSubmit(); return true; })()`);
    await text.waitFor(`document.querySelectorAll('#text-body p').length === 3`);
    const paragraph = `(() => { const r = document.createRange(); r.selectNodeContents(document.querySelectorAll('#text-body p')[1]); const boxes = [...r.getClientRects()]; const a = boxes[0]; const b = boxes.at(-1); return [[a.left + 1, a.top + a.height / 2], [b.right - 1, b.top + b.height / 2]]; })()`;
    await select(text, paragraph, '#save-bubble');
    assert.deepEqual(await shown(text), { t: FREE, word: '', example: PASSAGE });
    services.ai.length = 0;
    await text.waitFor(`!document.querySelector('.sf-ai').hidden`);
    await text.eval(`document.querySelector('.sf-ai').click(), true`);
    await text.waitFor(`document.querySelector('.sf-translation-text').textContent === ${JSON.stringify(IN_CONTEXT)}`);
    assert.ok(services.ai[0].includes(`<text_before>${BEFORE}</text_before>`) && services.ai[0].includes(`<text_after>${ENDING}</text_after>`), services.ai[0]);
    assert.deepEqual([...reader.errors(), ...text.errors()], []);
  });
});
