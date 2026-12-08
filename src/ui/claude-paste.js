/*
 * "Ask your own AI chat", shared by Sentence practice and Bilingual stories: two steps for
 * learners who use the AI features without an API key (see src/shared/claude-paste.js).
 *   1. Copy the request, and paste it into a new chat in Claude, ChatGPT, Gemini or another AI chat.
 *   2. Paste the reply back here, and the page shows it like an answer from the API.
 * When the reply cannot be read, a follow up request for the same chat asks for it in the right form.
 * LingoLens itself sends nothing to any chat: the learner moves the text both ways.
 */
import { h } from './dom.js';
import { CHAT_APPS, FIX_PROMPT, MAX_PASTE } from '../shared/claude-paste.js';

/** "Claude, ChatGPT or Gemini", each a link that opens the chat in a new tab. */
function chatLinks() {
  return CHAT_APPS.flatMap((app, i) => [i === 0 ? '' : i === CHAT_APPS.length - 1 ? ' or ' : ', ', h('a', { href: app.url, target: '_blank', rel: 'noopener' }, app.name)]);
}

/**
 * id: a prefix for the element ids. getPrompt(): the request to copy (may throw to explain why not).
 * onReply(text): reads and shows the pasted reply (may throw to explain a problem). readLabel: the
 * label of the button that reads the reply. Returns { el, reset() }.
 */
export function createPastePanel({ id, getPrompt, onReply, readLabel = 'Read the reply' }) {
  const status = h('p', { id: `${id}-status`, class: 'paste-status', role: 'status', hidden: true });
  const manual = h('textarea', { id: `${id}-request`, class: 'paste-box', rows: 4, readonly: true, hidden: true, 'aria-label': 'The request for the AI chat' });
  const copyButton = h('button', { id: `${id}-copy`, class: 'btn small', type: 'button' }, 'Copy the request');
  const reply = h('textarea', { id: `${id}-reply`, class: 'paste-box', rows: 4, maxlength: MAX_PASTE, spellcheck: 'false', placeholder: 'Paste the reply here', 'aria-label': 'The reply from the AI chat' });
  const readButton = h('button', { id: `${id}-read`, class: 'btn small primary', type: 'button' }, readLabel);

  const fixButton = h('button', { id: `${id}-fix`, class: 'btn small', type: 'button', hidden: true }, 'Copy a fix request');

  function say(text, kind = '') {
    status.textContent = text;
    status.className = `paste-status${kind ? ` ${kind}` : ''}`;
    status.hidden = !text;
  }

  /** Puts a request on the clipboard, or shows it to copy by hand when the browser refuses. */
  async function copy(prompt, copied) {
    try {
      await navigator.clipboard.writeText(prompt);
      manual.hidden = true;
      say(copied, 'done');
    } catch {
      manual.value = prompt;
      manual.hidden = false;
      manual.focus();
      manual.select();
      say('Your browser did not let LingoLens copy the request. Please copy the text below yourself.', 'problem');
    }
  }

  copyButton.addEventListener('click', async () => {
    let prompt;
    try {
      prompt = await getPrompt();
    } catch (err) {
      say(err.message, 'problem');
      return;
    }
    fixButton.hidden = true;
    await copy(prompt, 'Copied. Paste it into a new chat, and wait for the reply.');
  });

  fixButton.addEventListener('click', () => copy(FIX_PROMPT, 'Copied. Paste it into the same chat, then paste the new reply here.'));

  readButton.addEventListener('click', async () => {
    readButton.disabled = true;
    say('');
    try {
      await onReply(reply.value);
      reply.value = '';
      fixButton.hidden = true;
    } catch (err) {
      // A reply in the wrong form can be asked for again in the same chat.
      const pasted = !!reply.value.trim();
      say(pasted ? `${err.message} You can also copy a fix request, and paste it into the same chat.` : err.message, 'problem');
      fixButton.hidden = !pasted;
    } finally {
      readButton.disabled = false;
    }
  });

  const steps = h(
    'ol',
    { class: 'paste-steps' },
    h(
      'li',
      null,
      h('span', null, 'Copy the request, then paste it into a new chat in the AI chat you use, such as ', ...chatLinks(), '. Your own plan covers it, and no API key is needed.'),
      h('div', { class: 'paste-actions' }, copyButton),
      manual
    ),
    h('li', null, h('span', null, 'When the chat has answered, copy its whole reply (the copy button under the reply does this) and paste it here.'), reply, h('div', { class: 'paste-actions' }, readButton, fixButton))
  );
  const el = h('div', { id, class: 'paste-panel' }, steps, status);

  function reset() {
    reply.value = '';
    manual.value = '';
    manual.hidden = true;
    readButton.disabled = false;
    fixButton.hidden = true;
    say('');
  }

  return { el, reset };
}
