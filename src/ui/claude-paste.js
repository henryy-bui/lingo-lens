/*
 * "Ask Claude in your own chat", shared by Sentence practice and Bilingual stories: two steps for
 * learners who use the AI features without an API key (see src/shared/claude-paste.js).
 *   1. Copy the request, and paste it into a new chat in Claude (claude.ai or the Claude app).
 *   2. Paste Claude's reply back here, and the page shows it like an answer from the API.
 * LingoLens itself sends nothing to Claude: the learner moves the text both ways.
 */
import { h } from './dom.js';
import { CLAUDE_CHAT_URL, MAX_PASTE } from '../shared/claude-paste.js';

/**
 * id: a prefix for the element ids. getPrompt(): the request to copy (may throw to explain why not).
 * onReply(text): reads and shows the pasted reply (may throw to explain a problem). readLabel: the
 * label of the button that reads the reply. Returns { el, reset() }.
 */
export function createPastePanel({ id, getPrompt, onReply, readLabel = 'Read the reply' }) {
  const status = h('p', { id: `${id}-status`, class: 'paste-status', role: 'status', hidden: true });
  const manual = h('textarea', { id: `${id}-request`, class: 'paste-box', rows: 4, readonly: true, hidden: true, 'aria-label': 'The request for Claude' });
  const copyButton = h('button', { id: `${id}-copy`, class: 'btn small', type: 'button' }, 'Copy the request');
  const reply = h('textarea', { id: `${id}-reply`, class: 'paste-box', rows: 4, maxlength: MAX_PASTE, spellcheck: 'false', placeholder: 'Paste Claude\'s reply here', 'aria-label': 'Claude\'s reply' });
  const readButton = h('button', { id: `${id}-read`, class: 'btn small primary', type: 'button' }, readLabel);

  function say(text, kind = '') {
    status.textContent = text;
    status.className = `paste-status${kind ? ` ${kind}` : ''}`;
    status.hidden = !text;
  }

  copyButton.addEventListener('click', async () => {
    let prompt;
    try {
      prompt = await getPrompt();
    } catch (err) {
      say(err.message, 'problem');
      return;
    }
    try {
      await navigator.clipboard.writeText(prompt);
      manual.hidden = true;
      say('Copied. Paste it into a new Claude chat, and wait for the reply.', 'done');
    } catch {
      // Some browsers refuse; the learner can still copy the request by hand.
      manual.value = prompt;
      manual.hidden = false;
      manual.focus();
      manual.select();
      say('Your browser did not let LingoLens copy the request. Please copy the text below yourself.', 'problem');
    }
  });

  readButton.addEventListener('click', async () => {
    readButton.disabled = true;
    say('');
    try {
      await onReply(reply.value);
      reply.value = '';
    } catch (err) {
      say(err.message, 'problem');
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
      h('span', null, 'Copy the request, then paste it into a new chat in ', h('a', { href: CLAUDE_CHAT_URL, target: '_blank', rel: 'noopener' }, 'Claude'), ' or the Claude app. Your Claude plan covers it, and no API key is needed.'),
      h('div', { class: 'paste-actions' }, copyButton),
      manual
    ),
    h('li', null, h('span', null, 'When Claude has answered, copy its whole reply (the copy button under the reply does this) and paste it here.'), reply, h('div', { class: 'paste-actions' }, readButton))
  );
  const el = h('div', { id, class: 'paste-panel' }, steps, status);

  function reset() {
    reply.value = '';
    manual.value = '';
    manual.hidden = true;
    readButton.disabled = false;
    say('');
  }

  return { el, reset };
}
