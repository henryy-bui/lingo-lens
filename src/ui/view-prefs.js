/*
 * How the learner likes the readers and the library to look: the colours, the size of the text, the
 * zoom, the sidebar and the order of the shelf.
 *
 * Each choice is one text under a key of localStorage, which a page can read before it draws anything.
 * A copy of all of them is kept under "viewPrefs" in chrome.storage.local, which the background syncs
 * between the learner's computers (src/lib/account-sync.js). A page calls pullPrefs once, before it
 * reads its choices, and keepPref when the learner changes one.
 */
const STORE_KEY = 'viewPrefs'; // { [key of localStorage]: text }

let stored = {}; // the copy in chrome.storage.local, as far as this page knows
let saving = Promise.resolve();
const written = new Set(); // what this page wrote, as text, until chrome.storage tells about it

const isText = (value) => typeof value === 'string';

function readHere(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage not available
  }
}

function keepHere(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* the choice lasts until the page is closed */
  }
}

/* One write after the other, so two choices made in the same moment are both kept. */
function save(patch) {
  stored = { ...stored, ...patch };
  saving = saving
    .then(async () => {
      const { [STORE_KEY]: now } = await chrome.storage.local.get(STORE_KEY);
      const next = { ...(now || {}), ...patch };
      if (JSON.stringify(next) === JSON.stringify(now)) return;
      written.add(JSON.stringify(next));
      await chrome.storage.local.set({ [STORE_KEY]: next });
    })
    .catch(() => {}); // the choice still holds in this browser
  return saving;
}

/**
 * Brings the choices another computer made into this browser, and shares the ones only this browser
 * has. Returns the keys that changed here. Later changes from another computer or another tab are kept
 * too, and onChange(key, value) is called for each, so the page can show them at once.
 */
export async function pullPrefs(keys, onChange = () => {}) {
  const take = (prefs, before = {}) => keys.filter((key) => isText(prefs[key]) && prefs[key] !== before[key] && prefs[key] !== readHere(key) && (keepHere(key, prefs[key]), true));
  try {
    stored = (await chrome.storage.local.get(STORE_KEY))[STORE_KEY] || {};
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[STORE_KEY]) return;
      const { newValue = {}, oldValue = {} } = changes[STORE_KEY];
      // What this page wrote itself is older than a choice the learner made since, so it is not taken back.
      if (written.delete(JSON.stringify(newValue))) return;
      stored = newValue;
      for (const key of take(newValue, oldValue)) onChange(key, newValue[key]);
    });
    const changed = take(stored);
    const mine = Object.fromEntries(keys.filter((key) => !isText(stored[key]) && isText(readHere(key))).map((key) => [key, readHere(key)]));
    if (Object.keys(mine).length) save(mine);
    return changed;
  } catch {
    return []; // without the copy every choice still works in this browser
  }
}

/** Keeps a choice in this browser at once, and for the learner's other computers a moment later. */
export function keepPref(key, value) {
  keepHere(key, String(value));
  return stored[key] === String(value) ? saving : save({ [key]: String(value) });
}
