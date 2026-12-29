/*
 * What the learner opened on this computer: { [id of a book, PDF or text]: when }. The library shows
 * these under "Reading" and everything of the account under "Library". It is kept for this computer
 * only, so a book another computer added waits under "Library" until it is opened here.
 */
export const OPENED_KEY = 'openedHere';
export const OPENED_READY_KEY = 'openedHereReady'; // true once the library noted what was here before there were two lists

export const readOpened = async () => (await chrome.storage.local.get(OPENED_KEY))[OPENED_KEY] || {};

let line = Promise.resolve();
/** Notes that this was opened here. One at a time, so two pages never lose each other's note. */
export function markOpened(...ids) {
  line = line
    .then(async () => {
      const opened = await readOpened();
      const fresh = ids.map(String).filter((id) => id && !opened[id]);
      if (fresh.length) await chrome.storage.local.set({ [OPENED_KEY]: { ...opened, ...Object.fromEntries(fresh.map((id) => [id, Date.now()])) } });
    })
    .catch(() => {});
  return line;
}
