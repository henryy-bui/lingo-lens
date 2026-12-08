import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { sleep } from './chrome.mjs';
import { seedWords, setSettings, skipReason, startBrowser } from './setup.mjs';

/*
 * Bilingual stories. The extension copy talks to a local stand in for the Anthropic API, which
 * records each request and answers with a story, so no test calls the real API.
 */
const KEY = `sk-ant-api03-${'s'.repeat(40)}tory`;
const WORDS = [
  { key: 'give up', word: 'give up', type: 'phrasal verb', meaning: 'từ bỏ', status: 'learning', due: '2000-01-01', interval: 3, ease: 2.5, row: 2, examples: 0, examplesText: [], sources: [] },
  { key: 'high leverage', word: 'high leverage', type: 'collocation', meaning: 'hiệu quả cao', status: '', due: '', row: 3, examples: 0, examplesText: [], sources: [] },
  { key: 'traction', word: 'traction', type: 'noun', meaning: 'sức hút', status: 'learning', due: '2099-01-01', interval: 30, ease: 2.5, row: 4, examples: 0, examplesText: [], sources: [] },
  { key: 'context', word: 'context', type: 'noun', meaning: 'ngữ cảnh', status: 'known', row: 5, examples: 0, examplesText: [], sources: [] },
];
const STORY = {
  title_en: 'The Last Cigarette',
  title_translation: 'Điếu thuốc cuối cùng',
  paragraphs: [
    { speaker: '', sentences: [{ en: 'Minh finally gave up smoking last spring.', translation: 'Mùa xuân năm ngoái, cuối cùng Minh đã bỏ thuốc lá.' }, { en: 'The cravings were strong at first.', translation: 'Lúc đầu, những cơn thèm rất mạnh.' }] },
    { speaker: '', sentences: [{ en: 'Walking every evening was a high leverage habit for him.', translation: 'Đi bộ mỗi tối là một thói quen rất hiệu quả với anh.' }] },
  ],
  new_words: [{ word: 'cravings', type: 'noun', meaning: 'cơn thèm' }],
};

function startFakeAnthropic() {
  const requests = [];
  const state = { busyOnce: false };
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      requests.push({ path: req.url, headers: req.headers, body });
      const send = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
      if (req.headers['x-api-key'] !== KEY) return send(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
      if (req.url === '/v1/messages/count_tokens') return send(200, { input_tokens: 300 });
      if (state.busyOnce) {
        state.busyOnce = false;
        return send(529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } });
      }
      send(200, { id: 'msg_story', type: 'message', role: 'assistant', model: body.model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(STORY) }] });
    });
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve({ origin: `http://127.0.0.1:${server.address().port}`, requests, state, close: () => new Promise((done) => server.close(done)) }))
  );
}

describe('Bilingual stories', { skip: skipReason }, () => {
  let api;
  let session;
  let popup;
  let page;

  const text = (selector) => page.eval(`document.querySelector(${JSON.stringify(selector)}).textContent`);
  const visible = (selector) => `!!document.querySelector(${JSON.stringify(selector)}) && !document.querySelector(${JSON.stringify(selector)}).closest('[hidden]')`;
  const texts = (selector) => page.eval(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((el) => el.textContent)`);

  before(async () => {
    api = await startFakeAnthropic();
    session = await startBrowser({ anthropicOrigin: api.origin });
    popup = await session.page('src/popup/popup.html');
    await popup.waitFor(`document.readyState === 'complete'`);
    await seedWords(popup, WORDS);
    await setSettings(popup, { meaningLang: 'vi' });
    page = await session.page('src/stories/stories.html');
  });
  after(async () => {
    await session?.close();
    await api?.close();
  });

  test('the library starts empty, with the words that need practice chosen for a new story', async () => {
    await page.waitFor(visible('#library-view'));
    assert.equal(await page.eval(visible('#library-empty')), true);
    assert.deepEqual((await texts('.word-chip > span')).sort(), ['give up', 'high leverage', 'traction'], 'known words are left out');
    assert.equal(await page.eval(`document.querySelector('#lang').value`), 'vi');
    assert.equal(await text('#write'), 'Set up AI to write stories');
  });

  test('words can be left out and added back', async () => {
    await page.eval(`document.querySelector('[aria-label="Leave out traction"]').click(), true`);
    assert.deepEqual((await texts('.word-chip > span')).sort(), ['give up', 'high leverage']);
    await page.eval(`(() => { const i = document.querySelector('#add-word'); i.value = 'traction'; i.form.requestSubmit(); return true; })()`);
    assert.deepEqual((await texts('.word-chip > span')).sort(), ['give up', 'high leverage', 'traction']);
  });

  test('without a key, Write opens the AI settings, and a saved key shows the story cost', async () => {
    await page.eval(`document.querySelector('#write').click(), true`);
    await page.waitFor(`document.querySelector('#ai-dialog').open`);
    assert.equal(await text('#ai-dialog-title'), 'Write stories with AI');
    assert.equal(await page.eval(`!!document.querySelector('#ai-enabled')`), false, 'stories have no on and off switch');
    assert.match(await page.eval(`document.querySelector('#ai-model').selectedOptions[0].textContent`), /^Claude Opus 5\.5, about 5 US cents per story$/);
    await page.eval(`document.querySelector('#ai-key').focus(), true`);
    await page.call('Input.insertText', { text: KEY });
    await page.key('Enter', { text: '\r' });
    await page.waitFor(`document.querySelector('#ai-form-status').classList.contains('done')`);
    assert.equal(await text('#ai-form-status'), 'Saved. You can ask Claude for a story now.');
    await page.eval(`document.querySelector('#ai-close').click(), true`);
    assert.equal(await text('#write'), 'Write my story');
    assert.match(await text('#write-note'), /Written by Claude Opus 5\.5, about 5 US cents per story/);
  });

  test('Claude writes the story, and it opens side by side with its translation', async () => {
    await page.eval(`(() => { const s = document.querySelector('#kind'); s.value = 'story'; s.dispatchEvent(new Event('change')); document.querySelector('#topic').value = 'quitting smoking'; return true; })()`);
    const before = api.requests.length;
    await page.eval(`document.querySelector('#write').click(), true`);
    await page.waitFor(visible('#reader-view'));
    assert.match(await page.eval(`location.hash`), /^#read=s/);
    assert.equal(await text('#story-title'), 'The Last Cigarette');
    assert.equal(await text('#story-title-tr'), 'Điếu thuốc cuối cùng');
    assert.deepEqual(await page.eval(`[...document.querySelectorAll('.pair')].map((p) => [p.querySelector('.en').textContent, p.querySelector('.tr').textContent])`), STORY.paragraphs.flatMap((p) => p.sentences.map((s) => [s.en, s.translation])));
    assert.deepEqual(await texts('#story-body mark.saved'), ['gave up', 'high leverage']);
    assert.deepEqual(await texts('#story-body mark.fresh'), ['cravings']);
    assert.match(await text('#saved-list'), /traction.*not in the text/s);
    assert.match(await text('#new-list'), /cravings.*cơn thèm.*Save/s);

    const sent = api.requests.slice(before);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].body.model, 'claude-opus-5-5');
    assert.match(sent[0].body.system, /whose own language is Vietnamese/);
    assert.match(sent[0].body.messages[0].content, /<word>give up \(phrasal verb\): từ bỏ<\/word>/);
    assert.match(sent[0].body.messages[0].content, /<topic>quitting smoking<\/topic>/);
  });

  test('a new word shows its meaning and can be saved with its sentence', async () => {
    await page.eval(`document.querySelector('#story-body mark.fresh').click(), true`);
    await page.waitFor(visible('#word-pop'));
    assert.match(await text('#word-pop'), /cravings.*noun.*cơn thèm.*Save to my words/s);
    await page.eval(`[...document.querySelectorAll('#word-pop button')].find((b) => b.textContent === 'Save to my words').click(), true`);
    await page.waitFor(`!document.querySelector('.sf-card').hidden`);
    assert.equal(await page.eval(`document.querySelector('.sf-word').value`), 'cravings');
    assert.match(await page.eval(`document.querySelector('.sf-card').textContent`), /The cravings were strong at first\./);
    await page.key('Escape');
    await page.waitFor(`document.querySelector('.sf-card').hidden`);
  });

  test('any selected words can be saved too', async () => {
    await page.eval(`(() => {
      const line = document.querySelectorAll('.pair .en')[0];
      const node = [...line.childNodes].find((n) => n.nodeType === 3 && n.textContent.includes('smoking'));
      const at = node.textContent.indexOf('smoking');
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + 'smoking'.length);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
      line.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
      return true;
    })()`);
    await page.waitFor(visible('#save-bubble'));
    await page.eval(`document.querySelector('#save-bubble').click(), true`);
    await page.waitFor(`!document.querySelector('.sf-card').hidden`);
    assert.equal(await page.eval(`document.querySelector('.sf-word').value`), 'smoking');
    await page.key('Escape');
  });

  test('English first and Vietnamese first open each sentence\'s other language on click', async () => {
    await page.eval(`document.querySelector('#modes [data-mode="en"]').click(), true`);
    await page.waitFor(`document.querySelectorAll('.sentence').length === 3`);
    assert.equal(await page.eval(`getComputedStyle(document.querySelector('.sentence .reveal')).display`), 'none');
    await page.eval(`document.querySelector('.sentence').click(), true`);
    assert.equal(await page.eval(`document.querySelector('.sentence').classList.contains('open')`), true);
    assert.equal(await page.eval(`document.querySelector('.sentence .reveal').textContent`), STORY.paragraphs[0].sentences[0].translation);

    assert.equal(await text('#modes [data-mode="tr"]'), 'Vietnamese first');
    await page.eval(`document.querySelector('#modes [data-mode="tr"]').click(), true`);
    assert.equal(await page.eval(`document.querySelector('.sentence > :first-child').textContent`), STORY.paragraphs[0].sentences[0].translation);
    assert.equal(await page.eval(`document.querySelector('.sentence .reveal').textContent`), STORY.paragraphs[0].sentences[0].en);
    assert.equal(await page.eval(`chrome.storage.local.get('storyPrefs').then((s) => s.storyPrefs.mode)`), 'tr');
    await page.eval(`document.querySelector('#modes [data-mode="both"]').click(), true`);
  });

  test('the story is kept in the library, marked as read, and still there after a reload', async () => {
    await page.eval(`document.querySelector('#back').click(), true`);
    await page.waitFor(visible('#library-view'));
    assert.equal(await page.eval(`document.querySelectorAll('.story-item').length`), 1);
    assert.match(await text('.story-item'), /The Last Cigarette.*Điếu thuốc cuối cùng.*Short story · B1 · 23 words/s);
    assert.equal(await page.eval(`!!document.querySelector('.story-item .badge')`), false, 'read already, so not marked New');
    await page.reload();
    await page.waitFor(visible('#library-view'));
    await page.eval(`document.querySelector('.story-open').click(), true`);
    await page.waitFor(visible('#reader-view'));
    assert.equal(await text('#story-title'), 'The Last Cigarette');
  });

  test('when Anthropic is busy, the library says so and nothing is added', async () => {
    await page.eval(`document.querySelector('#back').click(), true`);
    await page.waitFor(visible('#library-view'));
    api.state.busyOnce = true;
    await page.eval(`document.querySelector('#write').click(), true`);
    await page.waitFor(visible('#write-error'));
    assert.match(await text('#write-error'), /Anthropic is busy right now/);
    assert.equal(await page.eval(`chrome.storage.local.get('stories').then((s) => s.stories.length)`), 1);
  });

  test('a story can be deleted with a second click', async () => {
    await page.eval(`document.querySelector('.story-item .danger').click(), true`);
    assert.equal(await text('.story-item .danger'), 'Click again to delete');
    await page.eval(`document.querySelector('.story-item .danger').click(), true`);
    await page.waitFor(`document.querySelectorAll('.story-item').length === 0`);
    assert.deepEqual(await page.eval(`chrome.storage.local.get('stories').then((s) => s.stories)`), []);
  });

  test('a story can come from the learner\'s own AI chat by copy and paste, and nothing is sent', async () => {
    const before = api.requests.length;
    await page.eval(`(() => {
      Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async (text) => { window.copied = text; } });
      document.querySelector('#topic').value = 'a first job';
      document.querySelector('#paste-story').open = true;
      document.querySelector('#paste-story-panel-copy').click();
      return true;
    })()`);
    await page.waitFor(visible('#paste-story-panel-status'));
    assert.match(await text('#paste-story-panel-status'), /^Copied\./);
    const copied = await page.eval(`window.copied`);
    assert.match(copied, /whose own language is Vietnamese/);
    assert.match(copied, /<topic>a first job<\/topic>/);
    assert.match(copied, /Reply with one JSON object inside a single ```json code block/);

    // The learner changes the topic after copying: the story still belongs to the request copied.
    await page.eval(`(() => {
      document.querySelector('#topic').value = 'something else';
      document.querySelector('#paste-story-panel-reply').value = 'Sure! I will write it now.';
      document.querySelector('#paste-story-panel-read').click();
      return true;
    })()`);
    await page.waitFor(`document.querySelector('#paste-story-panel-status').classList.contains('problem')`);
    assert.match(await text('#paste-story-panel-status'), /copy the whole reply/);

    await page.eval(`(() => {
      document.querySelector('#paste-story-panel-reply').value = ${JSON.stringify(`Here is your story.\n\n\`\`\`json\n${JSON.stringify(STORY, null, 2)}\n\`\`\``)};
      document.querySelector('#paste-story-panel-read').click();
      return true;
    })()`);
    await page.waitFor(visible('#reader-view'));
    assert.equal(await text('#story-title'), 'The Last Cigarette');
    assert.match(await text('#story-meta'), /Topic: a first job · written by your own AI chat/);
    assert.equal(api.requests.length, before, 'nothing goes to Anthropic');
  });

  test('the popup, the review page and Sentence practice lead here', async () => {
    assert.equal(await popup.eval(`!!document.querySelector('#open-stories')`), true);
    for (const path of ['src/review/review.html', 'src/sentences/sentences.html']) {
      const other = await session.page(path);
      try {
        await other.waitFor(`document.readyState === 'complete'`);
        assert.equal(await other.eval(`document.querySelector('a[href="../stories/stories.html"]').textContent`), 'Stories');
      } finally {
        await other.close();
      }
    }
  });

  test('no errors were logged', async () => {
    await sleep(200);
    assert.deepEqual(page.errors(), []);
  });
});
