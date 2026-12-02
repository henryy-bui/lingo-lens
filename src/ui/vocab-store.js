/*
 * Read only view of the cached vocabulary and settings for extension pages.
 * The background worker keeps chrome.storage up to date. This store mirrors it live.
 */
import '../shared/common.js';
import { buildVocabIndex } from '../shared/text-tools.js';

const { normalizeTerm, DEFAULT_SETTINGS } = globalThis.LV;

export function createVocabStore() {
  const listeners = new Set();
  const store = {
    byKey: new Map(),
    forms: new Map(),
    phraseIndex: new Map(),
    settings: { ...DEFAULT_SETTINGS },
    configured: false,
    version: 0,
    find(term) {
      const key = normalizeTerm(term);
      return (key && store.byKey.get(key)) || null;
    },
    /** The saved entry this term is another form of ("running" when "run" is saved), or null. */
    baseOf(term) {
      const key = normalizeTerm(term);
      const hit = key && !store.byKey.has(key) ? store.forms.get(key) : null;
      return (hit && store.byKey.get(hit.key)) || null;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };

  const emit = () => listeners.forEach((fn) => fn(store));

  function applyVocab(vocab) {
    const { byKey, forms, phraseIndex } = buildVocabIndex(vocab?.entries);
    store.byKey = byKey;
    store.forms = forms;
    store.phraseIndex = phraseIndex;
    store.version += 1;
  }

  store.ready = Promise.all([chrome.storage.local.get('vocab'), chrome.storage.sync.get(['settings', 'sheetConfig'])]).then(
    ([{ vocab }, { settings, sheetConfig }]) => {
      applyVocab(vocab);
      store.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
      store.configured = !!sheetConfig;
      emit();
      return store;
    }
  );

  chrome.storage.onChanged.addListener((changes, area) => {
    let changed = false;
    if (area === 'local' && changes.vocab) {
      applyVocab(changes.vocab.newValue);
      changed = true;
    }
    if (area === 'sync' && changes.settings) {
      store.settings = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue || {}) };
      changed = true;
    }
    if (area === 'sync' && changes.sheetConfig) {
      store.configured = !!changes.sheetConfig.newValue;
      changed = true;
    }
    if (changed) emit();
  });

  return store;
}
