/*
 * Messages from the save form and the word lists: looking a word up, saving it and reading it aloud.
 */
import '../../shared/common.js';
import '../../shared/vocab-cache.js';
import { VocabError, deleteEntry, queueIpaUpdate, readExamples, saveEntry, setExamples } from '../../lib/vocabulary.js';
import { looksBritish, lookupIpa, repairIpa, translateTexts } from '../../lib/dictionary.js';
import { lookupInContext } from '../../lib/context-meaning.js';
import { relatedWords } from '../../lib/thesaurus.js';
import { entryFromLookup } from '../../shared/suggest.js';
import { cancellable, stopLookups } from '../lookups.js';
import { speakOnline } from '../speech.js';
import { syncSoon, updateBadgeSoon } from '../sync.js';

const IPA_WAIT_MS = 2500;

/** The promise's value, or the fallback when it fails or takes longer than ms. */
function withTimeout(promise, ms, fallback) {
  let timer;
  const late = new Promise((resolve) => (timer = setTimeout(() => resolve(fallback), ms)));
  return Promise.race([Promise.resolve(promise).catch(() => fallback), late]).finally(() => clearTimeout(timer));
}

export async function findCachedEntry(key) {
  const entry = await globalThis.LVVocab.find(key);
  if (!entry) throw new VocabError('NOT_IN_SHEET', 'This word is no longer in your sheet. Please refresh your vocabulary in the popup.');
  return entry;
}
export const wordHandlers = {
  async SAVE_ENTRY({ entry }) {
    // The form sends the IPA it showed. When its lookup had not finished, look it up here.
    const ipa = entry?.ipa ? repairIpa(entry.ipa) : await withTimeout(lookupIpa(entry?.word, { pos: entry?.type }), IPA_WAIT_MS, '');
    return saveEntry({ ...entry, ipa });
  },
  /* Suggestions chosen for the sentence the word came from. The sentence is used here only, never sent out. */
  LOOKUP({ term, lang, sentence, formId }) {
    stopLookups(formId); // a new word in the same form: its earlier lookups have no reader any more
    return cancellable(formId, 'meaning', async (signal) => {
      const found = await lookupInContext({ term, lang, sentence, signal });
      // Datamuse knows the American pronunciation of many words the dictionary has none for, or only in British English.
      if ((!found.phonetic || looksBritish(found.phonetic)) && found.term) {
        const phonetic = await lookupIpa(found.term, { pos: found.pos, signal });
        return { ...found, phonetic: phonetic || found.phonetic };
      }
      return found;
    });
  },
  /* Popular synonyms and antonyms of the word, for the sense the lookup chose. Only the word is sent out. */
  RELATED_WORDS: ({ term, pos, definition, formId }) => cancellable(formId, 'related', (signal) => relatedWords({ term, pos, definition, signal })),
  /* The form was closed, or its word box was emptied: nobody waits for its lookups now. */
  CANCEL_LOOKUPS: ({ formId }) => stopLookups(formId),

  /**
   * Saves a word from the "Words worth learning" list with the meaning the save form would have
   * chosen first for its sentence, in the learner's language when one is set.
   */
  async SAVE_SUGGESTED({ word, example, source }) {
    const { settings } = await chrome.storage.sync.get('settings');
    const lang = settings?.meaningLang || 'en';
    const data = await lookupInContext({ term: word, sentence: example, lang }).catch(() => null);
    const entry = entryFromLookup({ word: String(word || ''), example, source }, data);
    const phonetic = data?.phonetic && !looksBritish(data.phonetic) ? data.phonetic : (await withTimeout(lookupIpa(entry.word, { pos: entry.type }), IPA_WAIT_MS, '')) || data?.phonetic;
    entry.ipa = globalThis.LV.formatIpa(phonetic || '');
    return saveEntry(entry);
  },

  /** Looks up and saves the IPA of a word saved without one, so the review card can show it. */
  async FILL_IPA({ key }) {
    const entry = await findCachedEntry(key);
    if (entry.ipa) return { ipa: entry.ipa };
    const ipa = await lookupIpa(entry.word, { pos: entry.type });
    if (!ipa) return { ipa: '' };
    const updated = await queueIpaUpdate(key, ipa);
    syncSoon();
    return { ipa: updated?.ipa || '' };
  },
  /** The My words page: a new meaning or type for a saved word. Its examples and review progress stay. */
  async EDIT_ENTRY({ key, changes }) {
    // The new values travel in `changes`, because a field named "type" would replace the type of the message.
    const entry = await findCachedEntry(key);
    return saveEntry({ word: entry.word, ipa: entry.ipa, meaning: changes?.meaning, type: changes?.type, overwrite: true });
  },

  /** The My words page: every example of a word, from the sheet, to edit them. */
  READ_EXAMPLES: ({ key }) => readExamples(key),

  /** The My words page: the edited examples of a word. Only LingoLens's own pages may ask for this. */
  async SET_EXAMPLES({ key, examples, expected }, sender) {
    if (!sender?.url?.startsWith(chrome.runtime.getURL(''))) throw new VocabError('FORBIDDEN', 'Examples can only be edited on the My words page.');
    return setExamples(key, examples, expected);
  },

  /** The My words page: deletes a word and its row in the sheet. Only LingoLens's own pages may ask for this. */
  async DELETE_ENTRY({ key }, sender) {
    if (!sender?.url?.startsWith(chrome.runtime.getURL(''))) throw new VocabError('FORBIDDEN', 'Words can only be deleted from the My words page.');
    const result = await deleteEntry(key);
    updateBadgeSoon();
    return result;
  },
  SPEAK: ({ text, lang, whole }) => speakOnline(text, lang, { whole: !!whole }),

  TRANSLATE: ({ texts, lang }) => translateTexts(texts, lang),
};
