/*
 * The Grammar panel of one saved example, shared by My words, Review and Sentence practice.
 *
 * It shows at once, for free, the grammar points the rules in src/shared/grammar.js find in the
 * sentence, each with its pattern and a short explanation. Below them, a fuller explanation comes
 * from Claude with the learner's own key (Explain with AI), or from the learner's own AI chat by
 * copy and paste. That explanation is kept by the background worker (src/lib/ai-grammar.js), so
 * the panel shows it again the next time without asking.
 *
 * Pages that use it load ../ui/ai-settings.css (for the copy and paste steps) and grammar-panel.css.
 */
import { h, send } from './dom.js';
import { createPastePanel } from './claude-paste.js';
import { NOTES_KEY, explanationOf, findGrammar, markedGrammar, noteKey, pointOf } from '../shared/grammar.js';

const GRAMMAR_PAGE = '../grammar/grammar.html';
const FIXABLE = ['AI_AUTH', 'AI_FORBIDDEN', 'AI_MODEL', 'AI_MODEL_ACCESS', 'AI_PERMISSION', 'AI_OFF', 'AI_BILLING'];

/* The AI status (never the key) is asked for once per page, and again after the settings change. */
let status = null;
export const aiStatus = () => (status ||= send('AI_CHECK_STATUS').catch(() => ({ canUse: false })));
export const forgetAiStatus = () => {
  status = null;
};

let panels = 0;

/** The explanation kept for this sentence and language, or null. */
async function keptNote(sentence, lang) {
  try {
    const { [NOTES_KEY]: notes } = await chrome.storage.local.get(NOTES_KEY);
    return notes?.[noteKey(sentence, lang)] || null;
  } catch {
    return null;
  }
}

const langOf = (lang) => (lang && lang !== 'en' ? lang : 'en');

/** The free points of the rules, each opening to its pattern and explanation. */
function freePoints(found, lang) {
  if (!found.length) return h('p', { class: 'muted' }, 'LingoLens found no common grammar point here by itself. An AI explanation can look closer.');
  return h(
    'ul',
    { class: 'grammar-points' },
    ...found.map((m) => {
      const p = pointOf(m.id);
      return h(
        'li',
        null,
        h(
          'details',
          null,
          h('summary', null, h('span', { class: 'grammar-name' }, p.name), h('span', { class: 'grammar-level' }, p.level), h('span', { class: 'grammar-quote', lang: 'en' }, `"${m.text}"`)),
          h(
            'div',
            { class: 'grammar-body' },
            h('p', { class: 'grammar-form', lang: 'en' }, p.form),
            h('p', { lang: lang === 'vi' ? 'vi' : 'en' }, explanationOf(p, lang)),
            h('p', { class: 'grammar-example', lang: 'en' }, `For example: ${p.example}`),
            h('a', { class: 'link', href: `${GRAMMAR_PAGE}?point=${p.id}`, target: '_blank', rel: 'noopener' }, 'Practise this with your own sentences')
          )
        )
      );
    })
  );
}

/** An explanation from Claude or the learner's AI chat. */
function noteView(note, word) {
  const lang = langOf(note.lang);
  return h(
    'div',
    { class: 'grammar-note' },
    note.summary ? h('p', { lang }, note.summary) : null,
    h(
      'ul',
      { class: 'grammar-note-points' },
      ...note.points.map((p) =>
        h(
          'li',
          null,
          h('div', { class: 'grammar-note-head' }, h('span', { class: 'grammar-name', lang: 'en' }, p.name), p.level ? h('span', { class: 'grammar-level' }, p.level) : null, p.quote ? h('span', { class: 'grammar-quote', lang: 'en' }, `"${p.quote}"`) : null),
          p.form ? h('p', { class: 'grammar-form', lang: 'en' }, p.form) : null,
          h('p', { lang }, p.explanation),
          p.examples.length ? h('ul', { class: 'grammar-examples', lang: 'en' }, ...p.examples.map((e) => h('li', null, e))) : null
        )
      )
    ),
    note.wordNote ? h('p', { class: 'grammar-word-note', lang }, word?.word ? h('strong', { lang: 'en' }, `${word.word}: `) : null, note.wordNote) : null,
    h('p', { class: 'muted small' }, `Explained by ${note.model}. AI can make mistakes too, so compare it with what you know.`)
  );
}

/**
 * sentence: the English sentence. word: { word, type, meaning } of the saved word it belongs to.
 * lang: the learner's language, for the explanations. openSettings(): opens the AI settings window,
 * when the page has one. Returns { el }.
 */
export function createGrammarPanel({ sentence, word = null, lang = 'en', openSettings = null }) {
  const id = `grammar-${++panels}`;
  const found = findGrammar(sentence);
  const input = { sentence, lang, word };
  const ai = h('div', { class: 'grammar-ai', 'aria-live': 'polite' });
  const el = h(
    'section',
    { class: 'grammar-panel', 'aria-label': 'Grammar in this sentence' },
    h('span', { class: 'grammar-label' }, 'Grammar in this sentence'),
    h('p', { class: 'grammar-sentence', lang: 'en' }, ...markedGrammar(sentence, found).map((part) => (part.id ? h('mark', { class: 'grammar-mark', title: pointOf(part.id).name }, part.text) : part.text))),
    freePoints(found, lang),
    ai
  );

  const settingsLink = (label) =>
    openSettings ? h('button', { class: 'link', type: 'button', onclick: openSettings }, label) : h('a', { class: 'link', href: GRAMMAR_PAGE, target: '_blank', rel: 'noopener' }, `${label} on the Grammar page`);

  function showNote(note, canUse) {
    ai.replaceChildren(noteView(note, word), canUse ? h('div', { class: 'grammar-actions' }, h('button', { class: 'link', type: 'button', onclick: explain }, 'Explain again')) : '');
  }

  async function explain() {
    ai.replaceChildren(h('p', { class: 'grammar-status' }, h('span', { class: 'clip-spinner', 'aria-hidden': 'true' }), 'Claude is reading the sentence'));
    try {
      showNote(await send('AI_GRAMMAR', { input }), true);
    } catch (err) {
      ai.replaceChildren(
        h(
          'p',
          { class: 'grammar-status problem' },
          `${err.message} `,
          FIXABLE.includes(err.code) ? settingsLink('Open the AI settings') : h('button', { class: 'link', type: 'button', onclick: explain }, 'Try again')
        )
      );
    }
  }

  function offerPaste() {
    const paste = createPastePanel({
      id: `${id}-paste`,
      readLabel: 'Show the explanation',
      getPrompt: () => send('AI_GRAMMAR_PROMPT', { input }),
      onReply: async (reply) => showNote(await send('AI_GRAMMAR_PASTE', { input, reply }), false),
    });
    ai.replaceChildren(
      h(
        'details',
        { class: 'ai-paste' },
        h('summary', null, 'Get a full explanation from your own AI chat, such as Claude, ChatGPT or Gemini'),
        h('div', { class: 'ai-paste-body' }, h('p', { class: 'muted small' }, 'To skip these steps, ', settingsLink('add an API key'), ' and Claude explains a sentence with one click.'), paste.el)
      )
    );
  }

  (async () => {
    const [note, state] = await Promise.all([keptNote(sentence, lang), aiStatus()]);
    if (note) showNote(note, state.canUse);
    else if (state.canUse) ai.replaceChildren(h('div', { class: 'grammar-actions' }, h('button', { class: 'btn small primary', type: 'button', onclick: explain }, 'Explain with AI'), h('span', { class: 'muted small' }, 'Claude explains each point in your language, with new examples.')));
    else offerPaste();
  })();

  return { el };
}
