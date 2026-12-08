/*
 * LingoLens on Udemy: starts the shared subtitle bar (video-bar.js) with what is special about
 * Udemy's player.
 *
 * Runs only after the learner turns on Udemy in the popup and allows access to udemy.com (the
 * background registers this script then). Udemy's player downloads the lecture's WebVTT file with
 * a request that udemy-hook.js sees and passes on, together with the list of the lecture's
 * subtitle files, which says which language each one is in.
 */
(() => {
  'use strict';

  if (globalThis.__lingolensUdemy) return;
  globalThis.__lingolensUdemy = true;

  const NATIVE_LINE = '[data-purpose="captions-cue-text"]';

  globalThis.LVVideoBar.start({
    id: 'udemy',
    name: 'Udemy',
    setting: 'udemy',
    player: '[data-purpose="video-player"], [class*="video-player--container"], [class*="video-player--video-player"]',
    nativeCaptions: `${NATIVE_LINE}, [class*="captions-display--captions-container"]`,
    nativeLine: (container) => (container?.querySelector(NATIVE_LINE) || document.querySelector(NATIVE_LINE))?.textContent || '',
    sourceUrl(seconds) {
      const url = new URL(location.href);
      url.hash = '';
      url.searchParams.set('start', String(seconds));
      return url.href;
    },
    connect(bar) {
      window.addEventListener('message', (event) => {
        if (event.source !== window || event.data?.source !== 'lingolens-udemy-hook') return;
        if (!globalThis.LVVideo.isAlive()) return;
        const data = event.data;
        if (data.type === 'vtt' && typeof data.text === 'string') bar.addTrack(String(data.url || ''), data.text);
        if (data.type === 'caption-list' && Array.isArray(data.captions)) bar.setCaptionList(data.captions);
      });
      window.postMessage({ source: 'lingolens-udemy', type: 'replay' }, location.origin);
    },
  });
})();
