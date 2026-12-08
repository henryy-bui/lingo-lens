/*
 * Keeps the answers of word lookups for the browser session.
 *
 * The background worker stops after about half a minute without work, and what it holds in memory
 * is lost with it. chrome.storage.session stays until the browser closes and is never written to
 * disk, so a word looked up a minute ago does not need the dictionary services again. The newest
 * answers are kept, up to a limit. Where that storage is missing (the unit tests), memory alone is used.
 */

const PREFIX = 'lookupCache:';
const caches = new Map(); // storage key -> the answers held in memory

/** A short fingerprint of a text, so a sentence can be part of a key without being stored. */
export function fingerprint(text) {
  let a = 5381;
  let b = 52711;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = (a * 33) ^ code;
    b = (b * 33) ^ code;
  }
  return ((a >>> 0) * 4096 + (b >>> 0)).toString(36);
}

/**
 * A cache with get(key) and set(key, value), both safe to call from several lookups at once.
 * Values must be plain data. name tells the caches apart in the session storage.
 */
export function sessionCache(name, max = 200) {
  const memory = new Map(); // in the order the answers were stored or last read
  const storageKey = PREFIX + name;
  const area = () => globalThis.chrome?.storage?.session;
  let loaded = null;
  caches.set(storageKey, memory);

  function load() {
    loaded ||= (async () => {
      try {
        const { [storageKey]: saved } = (await area()?.get(storageKey)) || {};
        const fresh = [...memory];
        memory.clear();
        for (const [key, value] of [...(Array.isArray(saved) ? saved : []), ...fresh]) memory.set(key, value);
      } catch {
        // Without the saved answers, lookups simply ask the services again.
      }
    })();
    return loaded;
  }

  return {
    async get(key) {
      if (!memory.has(key)) await load();
      if (!memory.has(key)) return undefined;
      const value = memory.get(key);
      memory.delete(key);
      memory.set(key, value);
      return value;
    },
    async set(key, value) {
      await load();
      memory.delete(key);
      memory.set(key, value);
      while (memory.size > max) memory.delete(memory.keys().next().value);
      try {
        await area()?.set({ [storageKey]: [...memory] });
      } catch {
        // Storage that is full or unavailable only costs a repeated lookup later.
      }
    },
  };
}

/** Forgets every kept answer, for "Clear the data kept on this computer" on the Help page. */
export async function clearLookupCaches() {
  for (const memory of caches.values()) memory.clear();
  try {
    await globalThis.chrome?.storage?.session?.remove([...caches.keys()]);
  } catch {
    // Nothing was kept, or the storage is unavailable.
  }
}
