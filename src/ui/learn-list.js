/*
 * The "Words worth learning" list: harder words in a video or a PDF that the learner has not saved
 * yet (see suggest.js), each with its sentence. The learner ticks the ones they want and saves them
 * in one go. Each word gets the meaning the save form would have chosen first for its sentence.
 *
 * Shared by the PDF reader and by the YouTube and Udemy panels, which load it on demand. The styles
 * are exported as text, so a content script can put them in its own shadow root.
 */
import { h, send } from './dom.js';

export const LEARN_CSS = `
.ll { display: flex; flex-direction: column; gap: 8px; min-height: 0; color: var(--ll-text, #111111); font: 14px/1.45 Aptos, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
.ll-intro { margin: 0; color: var(--ll-muted, #374151); font-size: 13px; }
.ll-tools { display: flex; align-items: center; gap: 10px; }
.ll-tools .ll-spacer { flex: 1; }
.ll-link { padding: 0; border: 0; background: none; color: var(--ll-accent, #4338ca); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.ll-link:hover { text-decoration: underline; }
.ll-list { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.ll-item { display: flex; gap: 8px; align-items: flex-start; padding: 8px 10px; border: 1px solid var(--ll-line, #e5e7eb); border-radius: 10px; background: var(--ll-bg, #ffffff); }
.ll-item.ticked { border-color: var(--ll-accent, #4338ca); background: var(--ll-soft, #eef2ff); }
.ll-item input { flex: none; width: 16px; height: 16px; margin: 3px 0 0; accent-color: var(--ll-accent, #4f46e5); cursor: pointer; }
.ll-body { flex: 1; min-width: 0; }
.ll-head { display: flex; align-items: flex-start; gap: 6px; }
.ll-pick { display: flex; flex: 1; flex-wrap: wrap; align-items: baseline; gap: 4px 6px; min-width: 0; cursor: pointer; }
.ll-word { font-size: 15px; font-weight: 700; }
.ll-level { padding: 0 6px; border-radius: 6px; background: var(--ll-soft, #eef2ff); color: var(--ll-soft-text, #312e81); font-size: 11.5px; font-weight: 700; }
.ll-count { color: var(--ll-muted, #4b5563); font-size: 12.5px; }
.ll-example { margin: 2px 0 0; color: var(--ll-text, #1f2937); font-size: 13px; overflow-wrap: anywhere; }
.ll-example mark { padding: 0 1px; border-radius: 3px; background: var(--ll-mark, #fef08a); color: inherit; }
.ll-jump { flex: none; padding: 1px 8px; border: 1px solid var(--ll-line, #d1d5db); border-radius: 999px; background: var(--ll-bg, #ffffff); color: var(--ll-text, #374151); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
.ll-jump:hover { background: var(--ll-hover, #f3f4f6); }
.ll-foot { position: sticky; bottom: 0; display: flex; flex-direction: column; gap: 6px; padding: 8px 0 2px; background: var(--ll-bg, #ffffff); }
.ll-save { padding: 8px 14px; border: 0; border-radius: 10px; background: #4f46e5; color: #ffffff; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
.ll-save:hover:not(:disabled) { background: #4338ca; }
.ll-save:disabled { opacity: 0.5; cursor: default; }
.ll-status { margin: 0; color: var(--ll-muted, #374151); font-size: 13px; }
.ll-status.problem { color: var(--ll-problem, #991b1b); }
.ll-empty { margin: 0; color: var(--ll-muted, #4b5563); font-size: 13px; }
`;

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The example with the word marked where it appears. */
function markedExample(example, form) {
  const at = example.toLowerCase().indexOf(String(form).toLowerCase());
  if (at < 0) return [example];
  return [example.slice(0, at), h('mark', null, example.slice(at, at + form.length)), example.slice(at + form.length)];
}

/**
 * formatAt(at, word): the label of the place a word was found, such as "2:15" or "Page 4".
 * onJump(word): go to that place. It can return a new label for the button. sourceFor(word): the link saved with the word.
 * Returns { el, setWords(words, { from, reading, empty, total }) }, where total counts the words left out of a long list too.
 */
export function createLearnList({ formatAt, onJump, sourceFor, jumpTitle = 'Go to where it is used' }) {
  const el = h('div', { class: 'll' });
  const ticked = new Set();
  let words = [];
  let from = 'B2';
  let reading = false;
  let total = 0;
  let emptyText = '';
  let saving = false;
  let status = { text: '', problem: false };

  function setWords(list, options = {}) {
    words = list || [];
    from = options.from || from;
    reading = !!options.reading;
    total = options.total || 0;
    emptyText = options.empty || 'There are no harder words here that you have not saved yet.';
    // Words that were saved, or are no longer in the list, are no longer ticked.
    const present = new Set(words.map((w) => w.word));
    for (const word of [...ticked]) if (!present.has(word)) ticked.delete(word);
    render();
  }

  function toggle(word, on) {
    if (on) ticked.add(word);
    else ticked.delete(word);
    render();
  }

  function jump(item, button) {
    const label = onJump(item);
    if (typeof label === 'string') button.textContent = label; // in place, so the button keeps the focus
  }

  function row(item) {
    const checked = ticked.has(item.word);
    const box = h('input', { type: 'checkbox', 'aria-label': `Choose ${item.word}`, checked, disabled: saving, onchange: (event) => toggle(item.word, event.target.checked) });
    return h(
      'li',
      { class: `ll-item${checked ? ' ticked' : ''}` },
      box,
      h(
        'div',
        { class: 'll-body' },
        h(
          'div',
          { class: 'll-head' },
          h(
            'span',
            { class: 'll-pick', onclick: () => !saving && toggle(item.word, !ticked.has(item.word)) },
            h('span', { class: 'll-word' }, item.word),
            h('span', { class: 'll-level', title: `${item.level} word` }, item.level),
            h('span', { class: 'll-count' }, item.count === 1 ? 'used once' : `used ${item.count} times`)
          ),
          onJump ? h('button', { class: 'll-jump', type: 'button', title: jumpTitle, onclick: (event) => jump(item, event.currentTarget) }, formatAt(item.at, item)) : null
        ),
        h('p', { class: 'll-example' }, markedExample(item.example, item.form))
      )
    );
  }

  function render() {
    if (!words.length) {
      el.replaceChildren(h('p', { class: 'll-empty' }, reading ? 'Looking for harder words' : emptyText), status.text ? h('p', { class: `ll-status${status.problem ? ' problem' : ''}`, role: 'status' }, status.text) : null);
      return;
    }
    const count = ticked.size;
    const allTicked = count === words.length;
    el.replaceChildren(
      h('p', { class: 'll-intro' }, `${total > words.length ? `The ${words.length} words used most, of ${total}` : plural(words.length, 'word')} at ${from} or harder that you have not saved yet${reading ? ', so far' : ''}. Tick the ones you want to learn.`),
      h(
        'div',
        { class: 'll-tools' },
        h('button', { class: 'll-link', type: 'button', disabled: saving, onclick: () => (allTicked ? ticked.clear() : words.forEach((w) => ticked.add(w.word)), render()) }, allTicked ? 'Clear all' : 'Tick all'),
        h('span', { class: 'll-spacer' })
      ),
      h('ul', { class: 'll-list' }, words.map(row)),
      h(
        'div',
        { class: 'll-foot' },
        h('button', { class: 'll-save', type: 'button', disabled: saving || !count, onclick: save }, saving ? 'Saving' : count ? `Save ${plural(count, 'word')}` : 'Tick words to save them'),
        status.text ? h('p', { class: `ll-status${status.problem ? ' problem' : ''}`, role: 'status' }, status.text) : null
      )
    );
  }

  /** Saves the ticked words one by one, so the learner sees the progress. */
  async function save() {
    if (saving || !ticked.size) return;
    const chosen = words.filter((w) => ticked.has(w.word));
    saving = true;
    let saved = 0;
    let queued = 0;
    let failed = '';
    for (const [i, item] of chosen.entries()) {
      status = { text: `Saving ${i + 1} of ${chosen.length}: ${item.word}`, problem: false };
      render();
      try {
        const result = await send('SAVE_SUGGESTED', { word: item.word, example: item.example, source: sourceFor(item) });
        if (result?.status === 'queued') queued += 1;
        else saved += 1;
        ticked.delete(item.word);
      } catch (err) {
        failed = err.message || 'The word could not be saved.';
        break;
      }
    }
    saving = false;
    const done = saved + queued;
    if (failed) status = { text: `${done ? `Saved ${plural(done, 'word')}. ` : ''}${failed}`, problem: true };
    else if (queued) status = { text: `Saved ${plural(done, 'word')} on this computer. They will reach your sheet when Google can be reached.`, problem: false };
    else status = { text: `Saved ${plural(done, 'word')}. ${done === 1 ? 'It comes' : 'They come'} up in your review as new words.`, problem: false };
    render();
  }

  return { el, setWords };
}
