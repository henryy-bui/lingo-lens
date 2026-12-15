/*
 * Hidden page that plays online pronunciation for the background worker (see src/lib/speech.js).
 * Audio plays here rather than on the website, so a site's own security rules cannot block it.
 */

const START_TIMEOUT_MS = 8000;

let current = null; // the pieces now playing: { audio, stopped, finish }

function stop() {
  if (!current) return;
  current.stopped = true;
  current.audio.pause();
  current.finish?.(); // a newer request took over, which is not a failure
  current = null;
}

/** Plays the links in order. Resolves once the first piece starts (with whole, once the last one ended), rejects if it cannot. */
function play(urls, whole) {
  stop();
  const run = { audio: new Audio(), stopped: false };
  current = run;
  let index = 0;
  let started = false;

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (started) return;
      stop();
      reject(new Error('The pronunciation took too long to start.'));
    }, START_TIMEOUT_MS);

    const next = () => {
      if (run.stopped) return;
      if (index >= urls.length) {
        if (current === run) current = null;
        resolve();
        return;
      }
      run.audio.src = urls[index++];
      // A broken file also fires 'error' on the element, so only a refused play is handled here.
      run.audio.play().catch((err) => {
        if (err.name === 'NotAllowedError') failed();
      });
    };
    const failed = () => {
      if (run.stopped) return;
      if (started) return next(); // a later piece failed: skip it and keep going
      clearTimeout(timer);
      stop();
      reject(new Error('The pronunciation could not be played.'));
    };

    run.audio.addEventListener('playing', () => {
      if (started) return;
      started = true;
      clearTimeout(timer);
      if (whole) run.finish = resolve;
      else resolve();
    });
    run.audio.addEventListener('ended', next);
    run.audio.addEventListener('error', failed);
    next();
  });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== 'offscreen' || message.type !== 'OFFSCREEN_PLAY') return false;
  play(message.urls || [], !!message.whole).then(
    () => sendResponse({ ok: true }),
    (err) => sendResponse({ ok: false, error: err.message })
  );
  return true;
});
