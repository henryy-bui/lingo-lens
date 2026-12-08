/*
 * The copy of the learner's words that LingoLens keeps in chrome.storage.local, for highlighting,
 * the save form and reviews. The Google Sheet stays the source of truth: this copy can always be
 * read from it again.
 *
 * The words are spread over 64 buckets, each under its own storage key, with one small key that
 * names the sheet and when it was read. A word always lands in the same bucket (chosen from the
 * word itself), so a review answer or a new word rewrites one bucket, about 1/64 of the words,
 * and Chrome tells every open tab about that bucket only. Before this, every answer rewrote all
 * the words and sent all of them to every tab.
 *
 * A plain script that sets globalThis.LVVocab, so content scripts can load it after common.js and
 * modules can import it. Every page reads the words through read() or watch(). Only the background
 * worker writes them, and it does so inside withStorageLock (src/lib/outbox.js).
 */
(function (root) {
  'use strict';

  if (root.LVVocab) return;

  const BUCKETS = 64;
  const META_KEY = 'vocabMeta';
  const LEGACY_KEY = 'vocab'; // all the words under one key, as LingoLens stored them before the buckets
  const bucketKey = (n) => `vocabBucket${String(n).padStart(2, '0')}`;
  const BUCKET_KEYS = Array.from({ length: BUCKETS }, (_, n) => bucketKey(n));
  const ALL_KEYS = [META_KEY, ...BUCKET_KEYS, LEGACY_KEY];
  const BUCKET_INDEX = new Map(BUCKET_KEYS.map((key, n) => [key, n]));

  const area = () => root.chrome.storage.local;

  /** The bucket of a word, from its normalised form. It never changes, wherever the word's row moves in the sheet. */
  function bucketOf(key) {
    let hash = 2166136261;
    const text = String(key ?? '');
    for (let i = 0; i < text.length; i++) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0) % BUCKETS;
  }

  /** Words in the order of their rows in the sheet, as one list. Words still waiting to be sent come last. */
  function inSheetOrder(buckets) {
    const entries = [];
    for (const bucket of buckets) if (bucket) for (const entry of bucket) entries.push(entry);
    const rowOf = (entry) => (entry.row > 0 ? entry.row : Infinity);
    return entries.sort((a, b) => rowOf(a) - rowOf(b));
  }

  function split(entries) {
    const buckets = Array.from({ length: BUCKETS }, () => []);
    for (const entry of entries || []) buckets[bucketOf(entry.key)].push(entry);
    return buckets;
  }

  const bucketsFrom = (stored) => BUCKET_KEYS.map((key) => stored[key] || null);
  const assemble = (meta, buckets) => ({ sheetKey: meta.sheetKey, loadedAt: meta.loadedAt, entries: inSheetOrder(buckets) });

  /** The cached words: { sheetKey, loadedAt, entries }, or null when no sheet has been read yet. */
  async function read() {
    const stored = await area().get(ALL_KEYS);
    if (stored[META_KEY]) return assemble(stored[META_KEY], bucketsFrom(stored));
    return stored[LEGACY_KEY] || null; // not moved to buckets yet: the background does that when it starts
  }

  /** The sheet and the time of the last read, without the words: { sheetKey, loadedAt, count }, or null. */
  async function readMeta() {
    const { [META_KEY]: meta } = await area().get(META_KEY);
    if (meta) return meta;
    const { [LEGACY_KEY]: legacy } = await area().get(LEGACY_KEY);
    return legacy ? { sheetKey: legacy.sheetKey, loadedAt: legacy.loadedAt, count: legacy.entries?.length || 0 } : null;
  }

  /** One cached word by its key, or null. Reads only the bucket it is in. */
  async function find(key) {
    const name = BUCKET_KEYS[bucketOf(key)];
    const stored = await area().get([META_KEY, name]);
    if (stored[META_KEY]) return (stored[name] || []).find((entry) => entry.key === key) || null;
    const { [LEGACY_KEY]: legacy } = await area().get(LEGACY_KEY);
    return legacy?.entries?.find((entry) => entry.key === key) || null;
  }

  /** True when a chrome.storage change touches the cached words. */
  function touches(changes, areaName) {
    if (areaName !== 'local') return false;
    for (const key in changes) if (key === META_KEY || key === LEGACY_KEY || BUCKET_INDEX.has(key)) return true;
    return false;
  }

  /** True when a change is a new read of the sheet (or the first one), not only a word that changed. */
  function reloaded(changes, areaName) {
    if (areaName !== 'local') return false;
    const change = changes[META_KEY] || changes[LEGACY_KEY];
    return !!change && change.newValue?.loadedAt !== change.oldValue?.loadedAt;
  }

  /**
   * Keeps a page's copy of the words up to date. onChange(vocab) is called once with the cached
   * words (or null), and again after every change, with only the changed buckets read anew: words
   * in the other buckets stay the same objects. Returns a function that stops watching.
   */
  function watch(onChange) {
    let meta = null;
    let legacy = null;
    let buckets = BUCKET_KEYS.map(() => null);
    let loaded = false;
    const waiting = []; // changes that arrived while the first read was on its way
    const current = () => (meta ? assemble(meta, buckets) : legacy);

    function apply(changes) {
      for (const key in changes) {
        if (key === META_KEY) meta = changes[key].newValue || null;
        else if (key === LEGACY_KEY) legacy = changes[key].newValue || null;
        else if (BUCKET_INDEX.has(key)) buckets[BUCKET_INDEX.get(key)] = changes[key].newValue || null;
      }
    }

    const listener = (changes, areaName) => {
      if (!touches(changes, areaName)) return;
      if (!loaded) return void waiting.push(changes);
      apply(changes);
      onChange(current());
    };
    root.chrome.storage.onChanged.addListener(listener);

    area()
      .get(ALL_KEYS)
      .then((stored) => {
        meta = stored[META_KEY] || null;
        legacy = stored[LEGACY_KEY] || null;
        buckets = bucketsFrom(stored);
        for (const changes of waiting) apply(changes);
        loaded = true;
        onChange(current());
      })
      .catch(() => {
        loaded = true;
        onChange(null);
      });
    return () => root.chrome.storage.onChanged.removeListener(listener);
  }

  /* ---------- writing: the background worker only ---------- */

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /** The storage items that differ from what is stored, for one chrome.storage write. */
  function changedItems(stored, meta, buckets) {
    const items = { [META_KEY]: meta };
    buckets.forEach((bucket, n) => {
      const before = stored[BUCKET_KEYS[n]];
      // An empty bucket that was never stored stays unstored. One that had words is stored empty.
      if (!bucket.length && !before?.length) return;
      if (!before || !same(before, bucket)) items[BUCKET_KEYS[n]] = bucket;
    });
    return items;
  }

  /**
   * Stores the words read from the sheet: { sheetKey, loadedAt, entries }. Only the buckets whose
   * words changed are written, all in one write, so a page never sees half of a new list.
   */
  async function replace(vocab) {
    const stored = await area().get(ALL_KEYS);
    const buckets = split(vocab.entries);
    const meta = { sheetKey: vocab.sheetKey, loadedAt: vocab.loadedAt, count: (vocab.entries || []).length, buckets: BUCKETS };
    await area().set(changedItems(stored, meta, buckets));
    if (stored[LEGACY_KEY]) await area().remove(LEGACY_KEY);
  }

  /**
   * Moves words that an earlier version stored under one key into the buckets. Does nothing when
   * that was already done, or when there are no words yet. Returns true when words were moved.
   */
  async function migrate() {
    const { [META_KEY]: meta, [LEGACY_KEY]: legacy } = await area().get([META_KEY, LEGACY_KEY]);
    if (!legacy) return false;
    if (!meta && Array.isArray(legacy.entries)) await replace({ sheetKey: legacy.sheetKey, loadedAt: legacy.loadedAt || 0, entries: legacy.entries });
    else await area().remove(LEGACY_KEY);
    return !meta;
  }

  /**
   * Changes some cached words in place. fieldsByKey: Map of word key -> fields to set. Only the
   * buckets of those words are read and written. Returns the changed entries, in the Map's order.
   */
  async function patch(fieldsByKey) {
    await migrate();
    const wanted = new Map(); // bucket key -> word keys in it
    for (const key of fieldsByKey.keys()) {
      const name = BUCKET_KEYS[bucketOf(key)];
      wanted.set(name, [...(wanted.get(name) || []), key]);
    }
    const stored = await area().get([META_KEY, ...wanted.keys()]);
    if (!stored[META_KEY]) return [];
    const items = {};
    const changed = new Map();
    for (const [name, keys] of wanted) {
      for (const entry of stored[name] || []) {
        if (!keys.includes(entry.key)) continue;
        Object.assign(entry, fieldsByKey.get(entry.key));
        changed.set(entry.key, entry);
        items[name] = stored[name];
      }
    }
    if (changed.size) await area().set(items);
    return [...fieldsByKey.keys()].map((key) => changed.get(key)).filter(Boolean);
  }

  /**
   * Changes the cached words with change(entries), which returns the new list (it may change the
   * entries it is given). The time of the last read of the sheet stays as it was. Only the buckets
   * that end up different are written. Does nothing when there are no cached words for sheetKey.
   */
  async function update(sheetKey, change) {
    await migrate();
    const stored = await area().get(ALL_KEYS);
    const meta = stored[META_KEY];
    if (!meta || meta.sheetKey !== sheetKey) return false;
    // The stored buckets are kept for comparing, so the function works on a copy of the words.
    const entries = change(inSheetOrder(bucketsFrom(structuredClone(stored))));
    await area().set(changedItems(stored, { ...meta, count: entries.length }, split(entries)));
    return true;
  }

  /** Forgets the cached words (the sheet was disconnected, or another account signed in). */
  const clear = () => area().remove(ALL_KEYS);

  root.LVVocab = Object.freeze({ BUCKETS, ALL_KEYS, META_KEY, bucketOf, read, readMeta, find, touches, reloaded, watch, replace, migrate, patch, update, clear });
})(globalThis);
