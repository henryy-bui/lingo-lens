/*
 * What a page asks the background about syncing with the learner's Google account (src/lib/account-sync.js).
 * Every call answers quietly when nobody is signed in, syncing is off or Google cannot be reached.
 */
const ask = (type, payload) => chrome.runtime.sendMessage({ type, ...payload }).then((res) => (res?.ok ? res.data : null), () => null);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Asks for what the other computers changed, such as the page the learner stopped on. Waits for it no
 * longer than maxMs, so a slow connection never keeps a book closed. Returns { syncedAt, error } or null.
 */
export const syncAccountNow = (maxMs = 1200) => Promise.race([ask('SYNC_ACCOUNT', { force: true }), wait(maxMs).then(() => null)]);

/** Fetches the file of a book or PDF that another computer added. True once it is kept on this computer. */
export const fetchLibraryFile = (id) => ask('FETCH_LIBRARY_FILE', { id }).then(Boolean);

/** One line about syncing for the library, or '' when there is nothing to say. */
export function syncLine({ signedIn, on, status }) {
  if (!on) return '';
  if (!signedIn) return 'Sign in with Google in the LingoLens popup to have your library on all your computers.';
  if (status?.error || status?.fileError) return (status.error || status.fileError).message;
  if (!status?.syncedAt) return '';
  const at = new Date(status.syncedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `Your library is the same on every computer where you sign in. Last synced at ${at}.`;
}
