/*
 * Notes unexpected errors on LingoLens's own pages (popup, reader, review and others) in the
 * background's short error log, which the Help page shows under "Copy diagnostics". The background
 * removes personal details before anything is stored.
 */
let sent = 0;

function report(error) {
  // A page that keeps failing should not fill the log on its own.
  if (sent >= 10) return;
  sent += 1;
  const message = error?.message || String(error ?? 'Unknown error');
  try {
    chrome.runtime.sendMessage({ type: 'LOG_ERROR', where: location.pathname.split('/').pop(), message }).catch(() => {});
  } catch {
    /* the extension was updated or removed */
  }
}

window.addEventListener('error', (event) => report(event.error || event.message));
window.addEventListener('unhandledrejection', (event) => report(event.reason));
