import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BOOK, RICH_BOOK, makeZip } from '../epub-fixture.mjs';
import { seedWords, setSettings, skipReason, startBrowser } from './setup.mjs';
import { sleep } from './chrome.mjs';

/* EPUB books: open one in the library, read it in the book reader, and save words from it. */
describe('EPUB books', { skip: skipReason }, () => {
  let session;
  let page;
  let library;

  /** Hands a file to the "Open a book or PDF" button, as if the learner had chosen it. */
  const choose = (buffer, name) =>
    page.eval(`(() => {
      const bytes = Uint8Array.from(atob('${Buffer.from(buffer).toString('base64')}'), (c) => c.charCodeAt(0));
      const dt = new DataTransfer();
      dt.items.add(new File([bytes], ${JSON.stringify(name)}, { type: 'application/epub+zip' }));
      const input = document.querySelector('#book-input');
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    })()`);
  const bookShown = () => page.waitFor(`location.pathname.endsWith('/book.html') && !!document.querySelector('#message')?.hidden`);
  const openLibrary = async () => {
    await page.goto(library);
    await page.waitFor(`!document.querySelector('#library-view').hidden`);
  };
  const shot = (name) => process.env.LINGOLENS_SHOTS && page.screenshot(`${process.env.LINGOLENS_SHOTS}/${name}.png`);
  const click = (selector) => page.eval(`document.querySelector(${JSON.stringify(selector)}).click(), true`);
  const section = () => page.eval(`document.querySelector('#section').textContent`);
  const contents = (label) => page.eval(`[...document.querySelectorAll('.entry-go')].find((b) => b.textContent === ${JSON.stringify(label)}).click(), true`);
  /** The middle of some words in the text, scrolled into view. */
  const wordsAt = (words) =>
    page.eval(`(() => {
      const walker = document.createTreeWalker(document.querySelector('#book-text'), NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const at = walker.currentNode.data.indexOf(${JSON.stringify(words)});
        if (at < 0) continue;
        walker.currentNode.parentElement.scrollIntoView({ block: 'center' });
        const range = document.createRange();
        range.setStart(walker.currentNode, at);
        range.setEnd(walker.currentNode, at + ${words.length});
        const r = range.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2, r.left, r.right];
      }
    })()`);
  const marked = (name) => page.eval(`[...CSS.highlights.get('${name}')].map((r) => { const range = document.createRange(); range.setStart(r.startContainer, r.startOffset); range.setEnd(r.endContainer, r.endOffset); return range.toString(); })`);
  /** The first paragraph on screen and where it stands. */
  const place = () => page.eval(`(() => { const p = [...document.querySelectorAll('#book-text p')].find((el) => el.getBoundingClientRect().bottom > 60); return { id: p.textContent.slice(0, 12), top: Math.round(p.getBoundingClientRect().top) }; })()`);
  const formOpen = () => page.waitFor(`!!document.querySelector('.sf-card') && !document.querySelector('.sf-card').hidden`);
  const closeForm = async () => {
    await page.key('Escape');
    await page.waitFor(`document.querySelector('.sf-card').hidden`);
  };

  before(async () => {
    session = await startBrowser();
    page = await session.page('src/text/text.html');
    await page.waitFor(`document.readyState === 'complete'`);
    library = await page.eval(`location.href`);
    await seedWords(page);
    await setSettings(page, { levelMarks: 'B2' });
    await openLibrary();
  });
  after(() => session?.close());

  test('a file that is not a book and a protected book are refused with a clear reason', async () => {
    await choose(new TextEncoder().encode('just some words').buffer, 'notes.epub');
    await page.waitFor(`document.querySelector('#book-note').textContent === 'This file is not an EPUB book or a PDF, or it is damaged.'`);
    const locked = { ...BOOK, 'META-INF/encryption.xml': '<encryption><EncryptedData><CipherData><CipherReference URI="OEBPS/text/ch%201.xhtml"/></CipherData></EncryptedData></encryption>' };
    await choose(makeZip(locked), 'locked.epub');
    await page.waitFor(`document.querySelector('#book-note').textContent.startsWith('This book is copy protected')`);
    assert.equal(await page.eval(`document.querySelectorAll('#book-list li').length`), 0);
  });

  test('a book shows its headings, pictures, tables, code and lists as they are', async () => {
    await choose(makeZip(RICH_BOOK), 'rich.epub');
    await bookShown();
    assert.equal(await page.eval(`document.title`), 'The Rich Garden | LingoLens');
    assert.equal(await section(), '1. Everything');
    assert.deepEqual(await page.eval(`['h1', 'h2', 'figcaption', 'th', 'td', 'pre code', 'blockquote p', 'ol li'].map((s) => document.querySelectorAll('#book-text ' + s).length)`), [1, 2, 1, 2, 2, 1, 1, 2]);
    assert.equal(await page.eval(`document.querySelector('#book-text ol').start`), 3);
    assert.match(await page.eval(`document.querySelector('#book-text pre').innerText`), /'code';\n {2}remember/, 'code keeps its lines and spaces');
    await page.waitFor(`document.querySelectorAll('#book-text img.waiting').length === 0`);
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('#book-text img')].map((i) => [i.naturalWidth > 0, i.classList.contains('lost')])`), [[true, false], [false, true], [true, false]], 'the picture and the drawing are shown, and a missing one is not');
    assert.match(await page.eval(`document.querySelector('#book-text').innerText`), /\[A picture that is missing\]/);
    await shot('book-rich');
  });

  test('styles of the book give headings their look, and nothing more', async () => {
    const [weight, position, color, image] = await page.eval(`(() => { const s = getComputedStyle(document.querySelector('.bk-headline')); return [s.fontWeight, s.position, s.color, s.backgroundImage]; })()`);
    assert.deepEqual([weight, position, image], ['700', 'static', 'none']);
    assert.notEqual(color, 'rgb(255, 0, 0)');
    assert.notEqual(await page.eval(`getComputedStyle(document.querySelector('header.bar')).display`), 'none', 'a class of the book never reaches the page around it');
  });

  test('saved and harder words are marked without changing the text, also when a word is in two styles', async () => {
    await page.waitFor(`CSS.highlights.get('lv-mastered')?.size >= 1`);
    assert.deepEqual(await marked('lv-known'), ['remember', 'vocabulary']);
    assert.deepEqual(await marked('lv-mastered'), ['context'], 'a word marked as known looks different, and program code is left alone');
    assert.ok((await marked('lv-level-c1')).includes('scrutinize'));
    assert.equal(await page.eval(`document.querySelectorAll('#book-text mark').length`), 0);
    const [x, y] = await wordsAt('context into');
    await page.hover(x - 25, y);
    await page.waitFor(`!document.querySelector('#tip').hidden`);
    assert.match(await page.eval(`document.querySelector('#tip').innerText`), /^context/);
  });

  test('a double click saves a word with its sentence, and the page is not drawn again', async () => {
    const [x, y] = await wordsAt('scrutinize');
    await page.eval(`window.pageThen = document.querySelector('.book-page'), true`);
    const top = await page.eval(`scrollY`);
    await page.click(x, y, 2);
    await formOpen();
    assert.match(await page.eval(`document.querySelector('.sf-card').innerText`), /They scrutinize every sentence and take the context into account\./);
    await closeForm();
    await page.eval(`(async () => {
      const all = await chrome.storage.local.get(null);
      const key = Object.keys(all).find((k) => k.startsWith('vocabBucket') && all[k].length);
      all[key].push({ key: 'sentence', word: 'sentence', type: 'noun', meaning: 'câu', status: '', row: 900 });
      await chrome.storage.local.set({ [key]: all[key] });
    })()`);
    await page.waitFor(`[...CSS.highlights.get('lv-known')].some((r) => r.startContainer.data.slice(r.startOffset, r.endOffset) === 'sentence')`);
    assert.equal(await page.eval(`window.pageThen.isConnected`), true);
    assert.equal(await page.eval(`scrollY`), top, 'and the page did not move');
  });

  test('a selection over two paragraphs can be translated', async () => {
    const [, y1, left] = await wordsAt('Good learners');
    const [, y2, , right] = await page.eval(`(() => { const p = [...document.querySelectorAll('#book-text p')].find((el) => el.textContent.startsWith('The second paragraph')); const range = document.createRange(); range.setStart(p.firstChild, 0); range.setEnd(p.firstChild, 20); const r = range.getBoundingClientRect(); return [0, r.top + r.height / 2, r.left, r.right]; })()`);
    await page.drag([left + 1, y1], [right, y2]);
    await page.waitFor(`!document.querySelector('#save-bubble').hidden`);
    assert.equal(await page.eval(`document.querySelector('#save-bubble').title`), 'Translate this text, or pick a word from it');
    await page.key('Escape');
  });

  test('a note opens in a small box, and Back returns after following a link', async () => {
    const [x, y] = await page.eval(`(() => { const a = document.querySelector('#book-text a[data-note]'); a.scrollIntoView({ block: 'center' }); const r = a.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await page.click(x, y);
    await page.waitFor(`!document.querySelector('#note').hidden`);
    assert.match(await page.eval(`document.querySelector('#note').innerText`), /^The first note explains remembering\./);
    assert.equal(await section(), '1. Everything', 'the page stays');
    await shot('book-note');
    await page.key('Escape');
    assert.equal(await page.eval(`document.querySelector('#note').hidden`), true);

    const before = await place();
    await click('#book-text a[data-path]:not([data-note])');
    await page.waitFor(`document.querySelector('#section').textContent === '2. A long walk'`);
    assert.equal((await place()).id, 'Paragraph 30', 'the link leads to the paragraph it names');
    assert.equal(await page.eval(`document.querySelector('#go-back').hidden`), false);
    await click('#go-back');
    await page.waitFor(`document.querySelector('#section').textContent === '1. Everything'`);
    assert.deepEqual(await place(), before);
    assert.equal(await page.eval(`document.querySelector('#go-back').hidden`), true);

    await click('#book-text a[data-path]:not([data-note])');
    await page.waitFor(`document.querySelector('#section').textContent === '2. A long walk' && !document.querySelector('#go-back').hidden`);
    await page.eval(`(window.scrollBy(0, innerHeight * 2), true)`);
    await page.waitFor(`document.querySelector('#go-back').hidden`); // it is in the way of a learner who reads on
    await page.eval(`history.back(), true`);
    await page.waitFor(`document.querySelector('#section').textContent === '1. Everything'`);
  });

  test('the contents show every level and mark the section on screen', async () => {
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('.entry-go')].map((b) => b.textContent)`), ['1. Everything', 'Figures', 'Tables', '2. A long walk', '3. Trouble', '4. Two files', 'The second file', 'Notes']);
    await contents('Tables');
    await page.waitFor(`document.querySelector('.entry-go[aria-current]')?.textContent === 'Tables'`);
    assert.equal(await section(), 'Tables');
    await contents('2. A long walk');
    await page.waitFor(`document.querySelector('.entry-go[aria-current]')?.textContent === '2. A long walk'`);
    await shot('book-contents');
  });

  test('the place is kept when the text size, the page width or the window changes, and after a reload', async () => {
    await page.eval(`(document.querySelectorAll('#book-text p')[30].scrollIntoView(), window.scrollBy(0, 12), true)`);
    await sleep(600);
    const { id } = await place();
    assert.match(id, /^Paragraph \d+/);
    const same = async (why) => assert.equal((await place()).id, id, why);
    for (let i = 0; i < 3; i++) await click('#larger');
    await same('larger text');
    await click('[data-view="width"][value="narrow"]');
    await click('[data-view="line"][value="wide"]');
    await same('a narrow page with more space between the lines');
    await page.call('Emulation.setDeviceMetricsOverride', { width: 720, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await same('a small window');
    assert.equal(await page.eval(`document.querySelector('#sidebar').hidden`), true, 'where the sidebar would cover the text');
    await click('#sidebar-toggle');
    assert.equal(await page.eval(`document.querySelector('#sidebar').hidden`), false);
    await page.click(600, 500);
    await page.waitFor(`document.querySelector('#sidebar').hidden`);
    await page.call('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(600);
    await page.reload();
    await bookShown();
    await same('a reload');
    assert.equal(await page.eval(`document.querySelector('#size-now').textContent`), '24', 'the choices are kept too');
    assert.match(await page.eval(`document.querySelector('#place').textContent`), /^\d+%, (about \d+ min|less than 1 min) left in this chapter$/);
  });

  test('the colours can be light, sepia or dark', async () => {
    const seen = new Set();
    for (const theme of ['light', 'sepia', 'dark']) {
      await click(`[data-view="theme"][value="${theme}"]`);
      seen.add(await page.eval(`getComputedStyle(document.body).backgroundColor`));
      assert.equal(await page.eval(`document.documentElement.dataset.lvTheme`), theme === 'dark' ? 'dark' : 'light');
      await shot(`book-${theme}`);
    }
    assert.equal(seen.size, 3);
  });

  test('a page with bad markup is shown, and nothing in it runs or loads', async () => {
    await contents('3. Trouble');
    await page.waitFor(`document.querySelector('#section').textContent === '3. Trouble'`);
    await page.waitFor(`document.querySelectorAll('#book-text img.waiting').length === 0`);
    await page.eval(`document.querySelectorAll('#book-text *').forEach((el) => el.click()), true`);
    await sleep(300);
    const text = await page.eval(`document.querySelector('#book-text').innerText`);
    assert.match(text, /wants to run code/);
    assert.match(text, /The text of an unknown tag stays\./);
    assert.equal(await page.eval(`typeof window.hacked`), 'undefined');
    assert.equal(await page.eval(`document.querySelectorAll('#book-text :is(script, iframe, form, input, object, svg, base, link, style, [onclick], [onload], [onerror], [style])').length`), 0);
    assert.deepEqual(await page.eval(`performance.getEntriesByType('resource').map((r) => r.name).filter((name) => /^https?:/.test(name))`), [], 'nothing was asked from the internet');
  });

  test('the words to learn cover the whole chapter, and Show goes to each place a word is used', async () => {
    await contents('4. Two files');
    await page.waitFor(`document.querySelector('#section').textContent === '4. Two files'`);
    await click('#tab-learn');
    const row = `[...document.querySelectorAll('#panel-learn li')].find((li) => /^meticulous/.test(li.innerText))`;
    await page.waitFor(`/used 2 times/.test((${row})?.innerText)`);
    assert.equal(await page.eval(`document.querySelector('#learn-chapter').textContent`), '4. Two files');
    assert.equal(await page.eval(`[...document.querySelectorAll('#panel-learn li')].find((li) => /^resilient/.test(li.innerText)).querySelector('.ll-example').textContent`), 'Her garden is resilient in dry years.', 'without the numbers of its notes and their brackets');
    const show = () => page.eval(`(() => { const b = (${row}).querySelector('button'); b.focus(); b.click(); return true; })()`);
    const label = () => page.eval(`(${row}).querySelector('button').textContent`);
    const seen = (text) => page.waitFor(`(() => { const r = [...(CSS.highlights.get('lv-flash') || [])][0]; if (r?.startContainer.data !== ${JSON.stringify(text)} || r.toString() !== 'meticulous') return false; const { top } = r.getBoundingClientRect(); return top > 60 && top < innerHeight; })()`);
    await show();
    await seen('A meticulous gardener writes everything down.');
    assert.equal(await label(), '1 of 2');
    await show();
    await seen('Her notes are meticulous, and so are her tools.');
    assert.equal(await label(), '2 of 2');
    assert.equal(await section(), 'The second file', 'also in the next page of the same chapter');
    assert.equal(await page.eval(`document.activeElement === (${row}).querySelector('button')`), true, 'the button keeps the focus for the next place');
    await shot('book-learn');
    await click('#go-back');
    await page.waitFor(`document.querySelector('#section').textContent === '4. Two files'`);
    assert.equal(await page.eval(`scrollY`), 0, 'one step back leads to the place before the first word');
    await click('#tab-contents');
  });

  test('search finds words and phrases in the whole book, and Enter goes from place to place', async () => {
    await contents('1. Everything');
    await page.waitFor(`document.querySelector('#section').textContent === '1. Everything'`);
    await click('#find-open');
    assert.equal(await page.eval(`document.activeElement.className`), 'find-box');
    const find = async (words) => {
      await page.eval(`(() => { const b = document.querySelector('.find-box'); b.value = ${JSON.stringify(words)}; b.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await sleep(250);
      return page.waitFor(`(() => { const t = document.querySelector('.find-status').textContent; return /^Found|is not in/.test(t) && t; })()`);
    };
    assert.equal(await find('CONTEXT'), 'Found in 3 places.', 'in the text and in program code');
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('.find-list li')].map((li) => li.className || li.textContent.slice(0, 24))`), ['find-chapter', '\u2026They scrutinize every s', 'find-section', "const context = 'code'; ", "const context = 'code'; "]);
    assert.ok((await marked('lv-find')).every((words) => words === 'context'));
    await find('resilient');
    assert.equal(await page.eval(`document.querySelector('.find-go').textContent`), 'Her garden is resilient in dry years.', 'without the brackets of its notes');
    assert.equal(await find('meticulous'), 'Found in 2 places.');
    await page.key('Enter');
    await page.waitFor(`document.querySelector('#section').textContent === '4. Two files' && CSS.highlights.get('lv-find').size === 1`);
    await page.key('Enter');
    await page.waitFor(`document.querySelector('#section').textContent === 'The second file'`);
    assert.equal(await page.eval(`document.querySelector('.find-go[aria-current]').textContent`), 'Her notes are meticulous, and so are her tools.');
    await shot('book-find');
    assert.equal(await find('etic'), 'Found in 2 places inside other words.');
    assert.equal(await find('take the   context'), 'Found in 1 place.', 'a phrase, however the spaces are typed');
    assert.equal(await find('elephant'), '\u201celephant\u201d is not in this book.');
    assert.equal(await find('.*'), '\u201c.*\u201d is not in this book.');
    await click('#go-back');
    await page.waitFor(`document.querySelector('#section').textContent === '1. Everything'`);
    await page.eval(`document.querySelector('.find-box').focus(), true`);
    await page.key('Escape');
    assert.equal(await page.eval(`document.querySelector('.find-box').value`), '');
    assert.equal(await page.eval(`CSS.highlights.get('lv-find').size`), 0);
  });

  test('a bookmark keeps a place, shows next to the text, and leads back to it', async () => {
    await click('#tab-marks');
    assert.match(await page.eval(`document.querySelector('#panel-marks').innerText`), /no bookmarks in this book yet/);
    await contents('2. A long walk');
    await page.waitFor(`document.querySelector('#section').textContent === '2. A long walk'`);
    await page.eval(`(document.querySelector('#book-text p:nth-of-type(20)').scrollIntoView(), true)`);
    await sleep(500);
    const { id } = await place();
    const y = await page.eval(`scrollY`);
    await click('#bookmark');
    await page.waitFor(`document.querySelector('#bookmark').getAttribute('aria-pressed') === 'true' && document.querySelectorAll('.mark-row').length === 1`);
    assert.equal(await page.eval(`scrollY`), y, 'the text does not move');
    assert.ok((await page.eval(`document.querySelector('.bookmarked').textContent`)).startsWith(id));
    assert.match(await page.eval(`document.querySelector('.mark-go').innerText`), /^2\. A long walk\nParagraph \d+ tells a calm story.*\u2026\n\d+%, \w+ \d+, \d{4}$/);
    await shot('book-bookmarks');

    await contents('1. Everything');
    await page.waitFor(`document.querySelector('#section').textContent === '1. Everything'`);
    assert.equal(await page.eval(`document.querySelector('#bookmark').getAttribute('aria-pressed')`), 'false');
    await page.reload();
    await bookShown();
    await page.waitFor(`document.querySelectorAll('.mark-row').length === 1`);
    await page.eval(`document.querySelector('.mark-go').click(), true`);
    await page.waitFor(`document.querySelector('#section').textContent === '2. A long walk'`);
    assert.equal((await place()).id, id);
    assert.equal(await page.eval(`document.querySelectorAll('.bookmarked').length`), 1);
  });

  test('the library shows how much is read, opens the book at the same place, and removes it', async () => {
    await contents('2. A long walk');
    await page.waitFor(`document.querySelector('#section').textContent === '2. A long walk'`);
    await page.eval(`(document.querySelectorAll('#book-text p')[40].scrollIntoView(), true)`);
    await sleep(600);
    const { id } = await place();
    await openLibrary();
    assert.match(await page.eval(`document.querySelector('#book-list .book').innerText`), /^The Rich Garden\nEPUB Ada Reader\n\d+% read\s+Remove$/);
    await page.waitFor(`document.querySelector('#book-list .cover img')?.naturalWidth === 40`);
    assert.equal(await page.eval(`document.querySelector('#library-view > :not([hidden])').id`), 'books', 'a learner with books finds them at the top');
    await shot('library');
    await click('#book-list .book-open');
    await bookShown();
    assert.equal((await place()).id, id);

    await openLibrary();
    await choose(makeZip(RICH_BOOK), 'rich.epub');
    await bookShown();
    assert.equal((await place()).id, id, 'the same file chosen again goes on at the same place');
    await page.waitFor(`document.querySelectorAll('.mark-row').length === 1`);
    const kept = `chrome.storage.local.get(null).then((all) => Object.keys(all).filter((key) => key.startsWith('bookmarks-')).length)`;
    assert.equal(await page.eval(kept), 1, 'with its bookmarks');
    const files = `new Promise((resolve) => { const open = indexedDB.open('lingolens-books'); open.onsuccess = () => { const keys = open.result.transaction('files').objectStore('files').getAllKeys(); keys.onsuccess = () => { open.result.close(); resolve(keys.result.filter((key) => !key.startsWith('cover-')).length); }; }; })`;
    assert.equal(await page.eval(files), 1, 'and its older copy is not left on the computer');

    await openLibrary();
    await page.eval(`(window.confirm = (text) => ((window.asked = text), false), true)`);
    await click('#book-list .danger');
    await page.waitFor(`!!window.asked`);
    assert.equal(await page.eval(`window.asked`), 'Remove "The Rich Garden"? Its bookmark is removed too.');
    assert.equal(await page.eval(`document.querySelectorAll('#book-list li').length`), 1);
    await page.eval(`(window.confirm = () => true, true)`);
    await click('#book-list .danger');
    await page.waitFor(`document.querySelectorAll('#book-list li').length === 0`);
    assert.equal(await page.eval(files), 0);
    await click('#toast-undo');
    await page.waitFor(`document.querySelectorAll('#book-list li').length === 1`);
    assert.equal(await page.eval(kept), 1, 'Undo brings the bookmarks back');
    await click('#book-list .book-open');
    await bookShown();
    assert.equal((await place()).id, id, 'and the book opens at the same place');
    await openLibrary();
    await page.eval(`(window.confirm = () => true, true)`);
    await click('#book-list .danger');
    await page.waitFor(`document.querySelectorAll('#book-list li').length === 0`);
    assert.equal(await page.eval(files), 0);
    assert.equal(await page.eval(kept), 0);
  });

  test('the keys move through the book, search, bookmark and change the text size', async () => {
    await choose(makeZip(RICH_BOOK), 'rich.epub');
    await bookShown();
    await page.waitFor(`!document.querySelector('#bookmark').disabled`);
    const onSection = (name) => page.waitFor(`document.querySelector('#section').textContent === ${JSON.stringify(name)}`);
    await onSection('1. Everything');
    await page.key('ArrowRight');
    await onSection('2. A long walk');
    assert.equal(await page.eval(`document.querySelector('#go-back').hidden`), true);
    await page.key('ArrowLeft');
    await onSection('1. Everything');

    await page.key('b');
    await page.waitFor(`document.querySelector('#bookmark').getAttribute('aria-pressed') === 'true'`);
    await page.key('b');
    await page.waitFor(`document.querySelector('#bookmark').getAttribute('aria-pressed') === 'false'`);
    const size = () => page.eval(`Number(document.querySelector('#size-now').textContent)`);
    const before = await size();
    await page.key('-');
    assert.ok((await size()) < before);
    await page.key('+');
    assert.equal(await size(), before);
    await page.key('w');
    assert.equal(await page.eval(`document.querySelector('#panel-learn').hidden`), false);
    await page.key('w');
    assert.equal(await page.eval(`document.querySelector('#sidebar').hidden`), true, 'the same key closes it');
    await page.key('c');
    assert.equal(await page.eval(`document.querySelector('#panel-contents').hidden || document.querySelector('#sidebar').hidden`), false);

    await page.eval(`(() => { const p = [...document.querySelectorAll('#book-text p')].find((el) => el.textContent.startsWith('Good learners')); getSelection().selectAllChildren(p.querySelector('em')); return true; })()`);
    await page.key('s');
    await formOpen();
    assert.equal(await page.eval(`document.querySelector('.sf-word').value`), 'remember');
    await page.key('ArrowRight');
    assert.equal(await section(), '1. Everything', 'the keys belong to the form while it is open');
    await closeForm();

    await page.key('f', { modifiers: 2 });
    assert.equal(await page.eval(`document.activeElement.className`), 'find-box');
    await page.key('b', { text: 'b' });
    assert.equal(await page.eval(`document.querySelector('.find-box').value`), 'b', 'typing is never a shortcut');
    assert.equal(await page.eval(`document.querySelector('#bookmark').getAttribute('aria-pressed')`), 'false');
    await page.eval(`document.activeElement.blur(), true`);
    await page.key('?');
    await page.waitFor(`document.querySelector('#keys').open`);
    assert.match(await page.eval(`document.querySelector('#keys').innerText`), /Bookmark this place, or remove its bookmark/);
    await shot('book-keys');
    await page.key('Escape');
    await page.waitFor(`!document.querySelector('#keys').open`);
  });

  test('pages are turned instead of scrolled, with the same places, search, bookmarks and saving', async () => {
    await openLibrary();
    const LONG = { ...RICH_BOOK, 'OEBPS/content.opf': RICH_BOOK['OEBPS/content.opf'].replace('The Rich Garden', 'The Long Garden') };
    const file = Object.keys(LONG).find((name) => String(LONG[name]).includes('A long walk</h1>'));
    const filler = Array.from({ length: 60 }, (_, i) => `<p id="walk${i}">Walk number ${i} goes along the quiet river, over the old bridge and past the mill, where the path turns to the hills and the wind is always a little colder than before.</p>`).join('');
    LONG[file] = String(LONG[file]).replace('</h1>', `</h1>${filler}`).replace('</body>', '<p>The zanzibar ends the walk.</p></body>');
    await choose(makeZip(LONG), 'long.epub');
    await bookShown();
    await page.waitFor(`!document.querySelector('#bookmark').disabled`);
    const pages = async () => (await page.eval(`document.querySelector('#page-now').textContent`)).match(/\d+/g).map(Number);
    const onPage = (number) => page.waitFor(`document.querySelector('#page-now').textContent.startsWith('Page ${number} of')`);
    const onSection = (name) => page.waitFor(`document.querySelector('#section').textContent === ${JSON.stringify(name)}`);
    const choosePages = (value) => page.eval(`(document.querySelector('[data-view="flow"][value="${value}"]').click(), true)`);
    /** The paragraphs of the walk that begin on the page on screen. */
    const walks = () => page.eval(`(() => { const box = document.querySelector('#book-text').getBoundingClientRect(); return [...document.querySelectorAll('[id*="walk"], #book-text p')].filter((p) => /^Walk number/.test(p.textContent)).filter((p) => { const r = p.getClientRects()[0]; return r.left >= box.left && r.right <= box.right && r.bottom <= box.bottom + 1; }).map((p) => Number(p.textContent.match(/\\d+/)[0])); })()`);

    /** All paragraphs of the walk of which at least a line is on screen. */
    const visible = () => page.eval(`(() => { const box = document.querySelector('#book-text').getBoundingClientRect(); return [...document.querySelectorAll('#book-text p')].filter((p) => /^Walk number/.test(p.textContent) && [...p.getClientRects()].some((r) => r.left >= box.left && r.right <= box.right)).map((p) => Number(p.textContent.match(/\\d+/)[0])); })()`);

    await choosePages('pages');
    await onPage(1);
    await page.waitFor(`!document.querySelector('#book-text img.waiting')`);
    await sleep(100);
    await page.eval(`(document.querySelector('#book-text a[data-note]').click(), true)`);
    await page.waitFor(`!document.querySelector('#note').hidden`);
    assert.ok(await page.eval(`(() => { const r = document.querySelector('#note').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()`), 'a note opens next to its number');
    await page.key('Escape');
    for (let [at, all] = await pages(); at < all; at++) {
      await page.key('PageDown');
      await onPage(at + 1);
    }
    await onSection('Tables');
    await page.key('PageDown');
    await onSection('2. A long walk');
    await onPage(1);
    assert.equal(await page.eval(`scrollY`), 0);
    const [, count] = await pages();
    assert.ok(count > 2, `the long part has pages, and not ${count}`);

    const seen = [];
    for (let i = 1; i <= count; i++) {
      await onPage(i);
      seen.push(...(await walks()));
      if (i < count) await page.key(i % 2 ? 'ArrowRight' : ' ');
    }
    assert.deepEqual([...new Set(seen)], Array.from({ length: 60 }, (_, i) => i), 'every paragraph is on a page, in order');
    await page.key('Home');
    await onPage(1);
    await page.key('End');
    await onPage(count);

    // One movement of the wheel turns one page, however many small steps it sends.
    await page.eval(`(() => { for (const deltaY of [-30, -60, -40, -20, -8, -3]) document.querySelector('#book-text').dispatchEvent(new WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true })); return true; })()`);
    await onPage(count - 1);

    // The place stays in another size, in the other way to read, and after the book is opened again.
    await page.key('Home');
    await page.key('ArrowRight');
    await onPage(2);
    const [held] = await walks();
    const [reading] = await visible();
    assert.ok(held > 0 && reading > 0);
    await page.key('+');
    assert.ok((await visible()).includes(reading));
    await page.key('-');
    await onPage(2);
    assert.equal((await walks())[0], held);
    await choosePages('scroll');
    assert.ok(await page.eval(`scrollY > 200`));
    assert.equal(await page.eval(`getComputedStyle(document.querySelector('#turn-on')).display`), 'none');
    await choosePages('pages');
    await onPage(2);
    await sleep(600);
    await page.reload();
    await bookShown();
    await onPage(2);
    assert.equal((await walks())[0], held);
    await shot('book-pages');

    await page.key('b');
    await page.waitFor(`document.querySelector('#bookmark').getAttribute('aria-pressed') === 'true'`);
    await page.key('ArrowRight');
    await page.waitFor(`document.querySelector('#bookmark').getAttribute('aria-pressed') === 'false'`);
    await page.key('ArrowLeft');
    await page.waitFor(`document.querySelector('#bookmark').getAttribute('aria-pressed') === 'true'`);
    await page.key('b');

    await page.key('/', { text: '/' });
    await page.eval(`(() => { const box = document.querySelector('.find-box'); box.value = 'zanzibar'; box.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await page.waitFor(`document.querySelector('#panel-find').innerText.includes('zanzibar')`);
    await page.key('Enter');
    await page.waitFor(`(() => { const [now, all] = document.querySelector('#page-now').textContent.match(/\\d+/g); return now === all; })()`);

    // The arrow before the first page leads to the last page of the part before.
    await page.eval(`document.activeElement.blur(), true`);
    await page.key('Home');
    await onPage(1);
    await page.key('ArrowLeft');
    await onSection('Tables');
    const [at, all] = await pages();
    assert.equal(at, all);
    await choosePages('scroll');
  });

  test('the library holds twenty books, never drops one by itself, and shows a title where there is no cover', async () => {
    await openLibrary();
    const mine = (await page.eval(`chrome.storage.local.get('epubBooks')`)).epubBooks.find((one) => one.title === 'The Rich Garden');
    const others = Array.from({ length: 19 }, (_, i) => ({ id: `other${i}`, title: `Book ${i}`, author: '', parts: 1, progress: i === 0 ? 1 : 0, at: '2026-12-01T08:00:00.000Z' }));
    await page.eval(`chrome.storage.local.set({ epubBooks: ${JSON.stringify([...others, mine])} })`);
    await openLibrary();
    await page.reload();
    // The books that were never opened on this computer wait under Library, and the one that was is under Reading.
    await page.waitFor(`document.querySelectorAll('#book-list li').length === 1 && document.querySelector('#shelf-tabs [data-tab="here"]').getAttribute('aria-pressed') === 'true'`);
    assert.equal(await page.eval(`[...document.querySelectorAll('#shelf-tabs button')].map((button) => button.firstChild.textContent + ' ' + button.lastChild.textContent).join(', ')`), 'Reading 1, Library 20');
    await click('#shelf-tabs [data-tab="all"]');
    await page.waitFor(`document.querySelectorAll('#book-list li').length === 20`);
    assert.equal(await page.eval(`document.querySelector('#book-list .book-name').textContent`), 'The Rich Garden', 'the book read last comes first');
    assert.match(await page.eval(`[...document.querySelectorAll('#book-list .book')].find((li) => li.innerText.startsWith('Book 0')).innerText`), /Finished/);
    await choose(makeZip(BOOK), 'garden.epub');
    await page.waitFor(`document.querySelector('#book-note').textContent.startsWith('Your library holds 20 books')`);
    assert.equal(await page.eval(`document.querySelectorAll('#book-list li').length`), 20);
    await page.eval(`chrome.storage.local.set({ epubBooks: [] })`);
    await openLibrary();
    await page.reload();
    await choose(makeZip(BOOK), 'garden.epub');
    await bookShown();
    await openLibrary();
    await page.waitFor(`document.querySelector('#book-list .no-cover')?.textContent === 'The Quiet & Curious Garden'`);
  });

  test('a book kept by an older version opens at the chapter it was at, also from its old address', async () => {
    await choose(makeZip(BOOK), 'garden.epub');
    await bookShown();
    await sleep(600);
    const id = await page.eval(`new URLSearchParams(location.search).get('id')`);
    await openLibrary();
    await page.eval(`chrome.storage.local.set({ epubBooks: [{ id: ${JSON.stringify(id)}, title: 'The Quiet & Curious Garden', author: 'Ada Reader', chapters: 2, chapter: 1, at: '2026-12-10T08:00:00.000Z' }] })`);
    await page.goto(`${library}#book=${id}&ch=1`);
    await page.reload();
    await bookShown();
    await page.waitFor(`/^Chapter Two|^The list/.test(document.querySelector('#section').textContent)`);
    assert.match(await page.eval(`document.querySelector('#book-text').innerText`), /This habit is profound/);
    await page.goto(`${library.replace('text/text.html', 'book/book.html')}?id=gone`);
    await page.waitFor(`/no longer on this computer/.test(document.querySelector('#message').textContent)`);
  });

  test('the look chosen in the book is kept for the other computers, and a look chosen there is shown here', async () => {
    await openLibrary();
    await choose(makeZip(BOOK), 'garden.epub');
    await bookShown();
    await click('[data-view="font"][value="serif"]');
    await page.waitFor(`chrome.storage.local.get('viewPrefs').then(({ viewPrefs }) => JSON.parse(viewPrefs?.['lingolens-book-view'] || '{}').font === 'serif')`);
    // As the background stores it after another computer chose larger text and the dark colours.
    const view = JSON.parse(await page.eval(`localStorage.getItem('lingolens-book-view')`));
    const stored = async (change) => page.eval(`chrome.storage.local.set({ viewPrefs: { 'lingolens-book-view': ${JSON.stringify(JSON.stringify({ ...view, ...change }))} } })`);
    await stored({ size: 30, theme: 'dark' });
    await page.waitFor(`document.querySelector('#size-now').textContent === '30' && document.documentElement.dataset.theme === 'dark'`);
    assert.equal(await page.eval(`document.documentElement.dataset.font`), 'serif');
    // A choice that arrived while the book was closed is there before the book is drawn.
    await openLibrary();
    await stored({ size: 14, theme: 'sepia' });
    await page.eval(`history.back(), true`);
    await bookShown();
    await page.waitFor(`document.querySelector('#size-now').textContent === '14' && document.documentElement.dataset.theme === 'sepia'`);
  });

  test('a learner who keeps no copies reads a book from its own file, and chooses it again to go on', async () => {
    const fileKeys = () =>
      page.eval(`new Promise((resolve) => { const open = indexedDB.open('lingolens-books', 1); open.onsuccess = () => { const keys = open.result.transaction('files').objectStore('files').getAllKeys(); keys.onsuccess = () => resolve(keys.result.map(String)); }; })`);
    await setSettings(page, { levelMarks: 'B2', keepBooks: false });
    await page.eval(`chrome.storage.local.set({ epubBooks: [] })`);
    await openLibrary();
    await page.reload();
    await page.waitFor(`!document.querySelector('#library-view').hidden`);
    await choose(makeZip(BOOK), 'garden.epub');
    await bookShown();
    const id = await page.eval(`new URLSearchParams(location.search).get('id')`);
    const keys = await fileKeys();
    assert.equal(keys.includes(id), false, 'no copy of the book is kept');
    assert.equal(keys.includes('handed-over'), false, 'what the library handed over is taken at once');
    await contents('Chapter Two: Habits');
    await page.waitFor(`/^Chapter Two|^The list/.test(document.querySelector('#section').textContent)`);
    await sleep(700); // the place is kept a moment after the page settles

    await page.reload();
    await page.waitFor(`/is not kept in LingoLens/.test(document.querySelector('#message').textContent)`);
    const pick = (buffer) =>
      page.eval(`(() => {
        const bytes = Uint8Array.from(atob('${buffer}'), (c) => c.charCodeAt(0));
        const dt = new DataTransfer();
        dt.items.add(new File([bytes], 'again.epub', { type: 'application/epub+zip' }));
        const input = document.querySelector('#message input[type=file]');
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
    await pick(Buffer.from(makeZip(RICH_BOOK)).toString('base64'));
    await page.waitFor(`/That file is not/.test(document.querySelector('#message').textContent)`);
    await pick(Buffer.from(makeZip(BOOK)).toString('base64'));
    await bookShown();
    await page.waitFor(`/^Chapter Two|^The list/.test(document.querySelector('#section').textContent)`);
    assert.equal((await fileKeys()).includes(id), false);
    await setSettings(page, { levelMarks: 'B2', keepBooks: true });
  });

  test('no errors were logged', async () => {
    assert.deepEqual(page.errors(), []);
  });
});
