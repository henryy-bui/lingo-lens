import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sleep } from './chrome.mjs';
import { SAMPLE_WORDS, patchWord, readWords, seedWords, setSettings, skipReason, startBrowser } from './setup.mjs';
import { pickKind } from '../../src/shared/practice.js';

/** A due word whose first card in a session is of the given kind. The kind depends on the due date. */
function dueWord(kind, fields) {
  for (let day = 1; day <= 28; day++) {
    const entry = { status: 'learning', interval: 3, row: 2, added: '2026-11-20', sources: [], ...fields, due: `2000-01-${String(day).padStart(2, '0')}` };
    if (pickKind(entry, { seed: 1 }) === kind) return entry;
  }
  throw new Error(`No due date gives a ${kind} card`);
}

describe('Review page', { skip: skipReason }, () => {
  let session;

  before(async () => {
    session = await startBrowser({ args: ['--use-fake-device-for-media-stream'] }); // a microphone that beeps
    const setup = await session.page('src/review/review.html');
    await setup.waitFor('document.readyState === "complete"');
    await seedWords(setup);
    await setSettings(setup, { reviewCards: 'flashcards' });
    await setup.close();
  });
  after(() => session?.close());

  test('the rule that lets YouTube clips play is in place', async () => {
    const page = await session.page('src/review/review.html');
    const rules = await page.eval(`chrome.declarativeNetRequest.getDynamicRules()`);
    const extId = await page.eval(`chrome.runtime.id`);
    const clip = rules.find((rule) => rule.id === 2);
    assert.equal(clip?.action.requestHeaders[0].value, `https://lingolens.${extId}/`);
    assert.deepEqual(clip.condition.initiatorDomains, [extId]);
    await page.close();
  });

  test('shows due words first, then new words, and moves on after an answer', async () => {
    const page = await session.page('src/review/review.html');
    await page.waitFor(`!document.querySelector('#card').hidden`);
    assert.equal(await page.eval(`document.querySelector('#card-word').textContent`), 'vocabulary');
    assert.equal(await page.eval(`document.querySelector('#card-ipa').textContent.trim()`), '/vəˈkæbjələri/');
    assert.equal(await page.eval(`document.querySelector('#progress').textContent`), '4 words left', 'one due word, one known word to check and two new words');

    await page.key(' ', { code: 'Space', text: ' ' });
    await page.waitFor(`!document.querySelector('#answer').hidden`);
    assert.equal(await page.eval(`document.querySelector('#card-meaning').textContent`), 'the words a person knows');
    await page.key('3', { code: 'Digit3', text: '3' });

    // A word marked as known comes back for a check, and stays known after "Good".
    await page.waitFor(`document.querySelector('#card-word').textContent === 'context'`);
    assert.equal(await page.eval(`document.querySelector('#card-kind').textContent`), 'Still known?');
    await page.key(' ', { code: 'Space', text: ' ' });
    await page.waitFor(`!document.querySelector('#answer').hidden`);
    assert.match(await page.eval(`document.querySelector('.rate[data-rating="good"]').textContent`), /6 mo/);
    await page.key('3', { code: 'Digit3', text: '3' });
    await page.waitFor(`document.querySelector('#card-word').textContent === 'remember'`);
    const context = (await readWords(page)).entries.find((entry) => entry.key === 'context');
    assert.equal(context.status, 'known');
    assert.ok(context.due > new Date().toISOString().slice(0, 10), 'the next check has a date');
    assert.equal((await page.eval(`chrome.storage.local.get('reviewLog')`)).reviewLog.checked, 1);
    assert.deepEqual(page.errors(), []);
    await page.close();
  });

  test('known words are not checked when the setting is off', async () => {
    const page = await session.page('src/review/review.html');
    await patchWord(page, 'context', { due: '' });
    await setSettings(page, { checkKnown: false });
    await page.reload();
    await page.waitFor(`!document.querySelector('#card').hidden`);
    assert.equal(await page.eval(`document.querySelector('#progress').textContent`), '2 words left');
    await setSettings(page, { checkKnown: true });
    await page.close();
  });

  test('reviews only the words passed from the PDF reader', async () => {
    const page = await session.page('src/review/review.html?from=Sample&w=take%20into%20account&w=context');
    await page.waitFor(`!document.querySelector('#card').hidden || !document.querySelector('#notice').hidden`);
    assert.equal(await page.eval(`document.querySelector('#focus-from').textContent`), 'Words from Sample');
    assert.equal(await page.eval(`document.querySelector('#card-word').textContent`), 'take into account', 'the known word "context" is left out');
    assert.equal(await page.eval(`document.querySelector('#progress').textContent`), '1 word left');
    await page.close();
  });

  /** Opens the review page with only this word saved and mixed cards on. */
  async function reviewOnly(entry) {
    const setup = await session.page('src/review/review.html');
    await setup.waitFor('document.readyState === "complete"');
    await seedWords(setup, [entry]);
    await setSettings(setup, { reviewCards: 'mixed' });
    await setup.close();
    const page = await session.page('src/review/review.html');
    await page.waitFor(`!document.querySelector('#card').hidden && !document.querySelector('#answer-form').hidden`);
    return page;
  }
  const typeAnswer = async (page, text) => {
    await page.eval(`(() => { const input = document.querySelector('#answer-input'); input.value = ${JSON.stringify(text)}; return true; })()`);
    await page.key('Enter', { code: 'Enter', text: '\r' });
    await page.waitFor(`!document.querySelector('#check-result').hidden`);
  };
  const focusedRating = (page) => page.eval(`document.activeElement.dataset.rating || ''`);

  test('asks for the word from its meaning, checks the typed answer and suggests a rating', async () => {
    const page = await reviewOnly(dueWord('spell', SAMPLE_WORDS[0]));
    assert.equal(await page.eval(`document.querySelector('#question-text').textContent`), 'the words a person knows');
    assert.equal(await page.eval(`document.querySelector('#card-word').hidden`), true, 'the word is hidden until the answer is checked');
    assert.equal(await page.eval(`document.activeElement.id`), 'answer-input');

    await typeAnswer(page, 'Vocabulary');
    assert.equal(await page.eval(`document.querySelector('#check-result').textContent`), 'Correct, well done.');
    assert.equal(await page.eval(`document.querySelector('#card-word').hidden`), false);
    assert.equal(await focusedRating(page), 'good');
    await page.key('3', { code: 'Digit3', text: '3' });
    await page.waitFor(`!document.querySelector('#notice').hidden`);
    assert.deepEqual(page.errors(), []);
    await page.close();
  });

  test('leaves the word out of a saved example and accepts another form of it as nearly right', async () => {
    const page = await reviewOnly(dueWord('gap', { ...SAMPLE_WORDS[1], examplesText: ['She remembered the name of the street.'] }));
    assert.equal(await page.eval(`document.querySelector('#question-text').textContent`), 'She  the name of the street.');
    await page.eval(`document.querySelector('#hint').click()`);
    assert.equal(await page.eval(`document.querySelector('#hint-text').textContent`), 'r _ _ _ _ _ _ _ _ _');

    await typeAnswer(page, 'remember');
    assert.equal(await page.eval(`document.querySelector('#check-result').textContent`), 'Right word. This sentence uses "remembered".');
    assert.equal(await page.eval(`document.querySelector('#question-text mark').textContent`), 'remembered');
    assert.equal(await focusedRating(page), 'hard');
    assert.deepEqual(page.errors(), []);
    await page.close();
  });

  test('a sentence card reads the whole example aloud and asks for the missing word', async () => {
    const page = await reviewOnly(dueWord('hear', { ...SAMPLE_WORDS[1], examplesText: ['She remembered the name of the street.'] }));
    assert.equal(await page.eval(`document.querySelector('#question-text').textContent`), 'She  the name of the street.');
    assert.equal(await page.eval(`document.querySelector('#question-play').hidden`), false);
    await page.eval(`(() => { window.spoken = []; speechSynthesis.speak = (said) => window.spoken.push(said.text); document.querySelector('#question-play').click(); return true; })()`);
    assert.deepEqual(await page.waitFor(`window.spoken.length && window.spoken`), ['She remembered the name of the street.'], 'the sentence, not the word alone');

    await typeAnswer(page, 'remembered');
    assert.equal(await page.eval(`document.querySelector('#check-result').textContent`), 'Correct, well done.');
    assert.equal(await page.eval(`document.querySelector('#question-text mark').textContent`), 'remembered');
    assert.equal(await focusedRating(page), 'good');
    assert.deepEqual(page.errors(), []);
    await page.close();
  });

  test('a listening card shows the answer when the learner does not know it', async () => {
    const page = await reviewOnly(dueWord('listen', SAMPLE_WORDS[0]));
    assert.equal(await page.eval(`document.querySelector('#question-play').hidden`), false);
    assert.equal(await page.eval(`document.querySelector('#card-ipa').hidden`), true, 'the pronunciation would give the word away');
    await page.eval(`document.querySelector('#give-up').click()`);
    await page.waitFor(`!document.querySelector('#answer').hidden`);
    assert.equal(await page.eval(`document.querySelector('#check-result').textContent`), 'The answer is "vocabulary".');
    assert.equal(await focusedRating(page), 'again');
    await page.close();
  });

  test('a pronunciation saved with the stress in the wrong place is corrected', async () => {
    const setup = await session.page('src/review/review.html');
    await setup.waitFor('document.readyState === "complete"');
    await seedWords(setup, [{ ...SAMPLE_WORDS[0], key: 'retrieval', word: 'retrieval', meaning: 'getting something back', ipa: '/rɪtˈrivəl/' }]);
    await setSettings(setup, { reviewCards: 'flashcards' });
    // The words were loaded again, as from the sheet, so the background checks their pronunciation.
    await setup.waitFor(`chrome.storage.local.get(null).then((all) => Object.keys(all).filter((k) => k.startsWith('vocabBucket')).flatMap((k) => all[k]).concat(all.vocab?.entries || [])[0]?.ipa === '/rɪˈtrivəl/')`, 10000);
    const change = await setup.eval(`chrome.storage.local.get('outbox').then(({ outbox }) => outbox.items.find((item) => item.key === 'retrieval')?.fields)`);
    assert.deepEqual(change, { ipa: '/rɪˈtrivəl/' }, 'the sheet gets the corrected pronunciation too');
    await setup.close();
    const page = await session.page('src/review/review.html');
    await page.waitFor(`!document.querySelector('#card').hidden`);
    assert.equal(await page.eval(`document.querySelector('#card-ipa').textContent`), '/rɪˈtrivəl/');
    await page.close();
  });

  test('flashcards only shows every word as a classic card', async () => {
    const page = await reviewOnly(dueWord('spell', SAMPLE_WORDS[0]));
    await page.eval(`(() => { const select = document.querySelector('#card-style'); select.value = 'flashcards'; select.dispatchEvent(new Event('change')); return true; })()`);
    await page.waitFor(`document.querySelector('#answer-form').hidden && !document.querySelector('#show').hidden`);
    assert.equal(await page.eval(`document.querySelector('#card-word').textContent`), 'vocabulary');
    await page.waitFor(`chrome.storage.sync.get('settings').then(({ settings }) => settings.reviewCards === 'flashcards')`);

    // The end of the review shows the streak and the daily goal.
    await page.key(' ', { code: 'Space', text: ' ' });
    await page.waitFor(`!document.querySelector('#answer').hidden`);
    await page.key('3', { code: 'Digit3', text: '3' });
    const line = await page.waitFor(`document.querySelector('.goal-line')?.textContent`);
    assert.match(line, /^Day streak: \d+ days?\. (Today|Daily goal reached): \d+ of 20 answers\.$/);
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/review-finished.png`);
    await page.close();
  });

  test('a daily limit of reviews holds the rest back, and more can be asked for', async () => {
    const setup = await session.page('src/review/review.html');
    await setup.waitFor('document.readyState === "complete"');
    const due = (key, row, day) => ({ key, word: key, type: 'noun', meaning: `meaning of ${key}`, status: 'learning', due: day, interval: 3, row, added: '2026-11-20', sources: [], examples: 0 });
    await seedWords(setup, [due('later', 2, '2000-01-03'), due('first', 3, '2000-01-01'), due('second', 4, '2000-01-02')]);
    await setup.eval(`chrome.storage.local.remove(['reviewLog', 'reviewHistory', 'progressSync']).then(() => true)`);
    await setSettings(setup, { reviewsPerDay: 1, reviewCards: 'flashcards' });
    await setup.close();
    const page = await session.page('src/review/review.html');
    await page.waitFor(`!document.querySelector('#card').hidden`);
    assert.equal(await page.eval(`document.querySelector('#card-word').textContent`), 'first', 'the longest overdue word');
    assert.equal(await page.eval(`document.querySelector('#progress').textContent`), '1 word left');
    await page.key(' ', { code: 'Space', text: ' ' });
    await page.waitFor(`!document.querySelector('#answer').hidden`);
    await page.key('3', { code: 'Digit3', text: '3' });
    const held = await page.waitFor(`document.querySelector('.held-line')?.textContent`);
    assert.equal(held, '2 more reviews wait for another day, because of your daily limit.');
    assert.equal((await page.eval(`chrome.storage.local.get('reviewLog')`)).reviewLog.due, 1);
    await page.waitFor(`!!document.querySelector('.goal-line')`);

    await page.eval(`[...document.querySelectorAll('#notice button')].find((b) => b.textContent === 'Review 2 more now').click(), true`);
    await page.waitFor(`!document.querySelector('#card').hidden && document.querySelector('#card-word').textContent === 'second'`);
    assert.equal(await page.eval(`document.querySelector('#progress').textContent`), '2 words left');
    await setSettings(page, { reviewsPerDay: 0 });
    assert.deepEqual(page.errors(), []);
    await page.close();
  });

  test('saying the word without a microphone says that none was found', async () => {
    const page = await session.page('src/review/review.html');
    await page.waitFor(`!document.querySelector('#card').hidden`);
    if (await page.eval(`!!(window.SpeechRecognition || window.webkitSpeechRecognition)`)) {
      // The same answers as on a computer with no microphone, also when the tests run on one that has it.
      await page.eval(`(() => {
        navigator.mediaDevices.enumerateDevices = async () => [];
        navigator.permissions.query = async () => ({ state: 'prompt' });
        return true;
      })()`);
      await page.eval(`document.querySelector('#speak-word').click(), true`);
      await page.waitFor(`document.querySelector('#speak-result').classList.contains('problem')`);
      assert.match(await page.eval(`document.querySelector('#speak-result').textContent`), /^No microphone was found/);
    }
    assert.deepEqual(page.errors(), []);
    await page.close();
  });

  test('a recording plays after the word has been read, and is gone on the next card', async () => {
    const page = await session.page('src/review/review.html');
    await session.browser.send('Browser.setPermission', { permission: { name: 'microphone' }, setting: 'granted', origin: `chrome-extension://${session.browser.extId}` });
    await page.waitFor(`!document.querySelector('#card').hidden`);
    // A voice that takes a moment, and a note of everything that happens, in order.
    await page.eval(`(() => {
      window.events = [];
      window.SpeechSynthesisUtterance = class extends EventTarget { constructor(text) { super(); this.text = text; } };
      speechSynthesis.getVoices = () => [{ name: 'Test', lang: 'en-US' }];
      speechSynthesis.speak = (said) => {
        said.dispatchEvent(new Event('start'));
        setTimeout(() => { window.events.push('word read'); said.dispatchEvent(new Event('end')); }, 400);
      };
      const { start } = AudioBufferSourceNode.prototype;
      AudioBufferSourceNode.prototype.start = function (...args) { window.events.push('recording'); return start.apply(this, args); };
      const { getUserMedia } = navigator.mediaDevices;
      navigator.mediaDevices.getUserMedia = async (...args) => (window.stream = await getUserMedia.apply(navigator.mediaDevices, args));
      return true;
    })()`);
    const result = `document.querySelector('#speak-result').textContent`;
    await page.key('r', { code: 'KeyR', text: 'r' });
    await page.waitFor(`${result}.startsWith('Recording. Say "')`);
    await sleep(1200);
    await page.key('r', { code: 'KeyR', text: 'r' });
    await page.waitFor(`${result} === 'This is you.'`);
    assert.deepEqual(await page.eval(`window.events`), ['word read', 'recording'], 'the word is read to its end first');
    assert.equal(await page.eval(`window.stream.getTracks().every((track) => track.readyState === 'ended')`), true, 'the microphone is off again');
    await page.waitFor(`${result}.startsWith('Do they sound the same?')`);
    if (process.env.LINGOLENS_SHOTS) await page.screenshot(`${process.env.LINGOLENS_SHOTS}/review-recording.png`);

    await page.eval(`document.querySelector('#take-mine').click(), true`);
    await page.waitFor(`window.events.length === 3 && ${result}.startsWith('Do they')`);
    assert.equal(await page.eval(`window.events[2]`), 'recording');
    await page.key(' ', { code: 'Space', text: ' ' });
    await page.waitFor(`!document.querySelector('#answer').hidden`);
    assert.equal(await page.eval(`document.querySelector('#take').hidden`), false, 'it stays while the answer is shown');
    await page.key('1', { code: 'Digit1', text: '1' });
    await page.waitFor(`document.querySelector('#take').hidden && document.querySelector('#speak-result').hidden`);
    assert.deepEqual(page.errors(), []);
    await page.close();
  });
});
