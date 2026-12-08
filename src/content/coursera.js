/*
 * LingoLens on Coursera: starts the shared subtitle bar (video-bar.js) with what is special about
 * Coursera's player.
 *
 * Runs only after the learner turns on Coursera in the popup and allows access to coursera.org
 * (the background registers this script then). Coursera's player is built on video.js and gives
 * the video one <track> element for each subtitle language, so the bar reads the English file
 * from there, and the file in the learner's language for the translation under the line. No
 * script has to run inside Coursera's own page for that.
 */
(() => {
  'use strict';

  if (globalThis.__lingolensCoursera) return;
  globalThis.__lingolensCoursera = true;

  const NATIVE = '.vjs-text-track-display';

  globalThis.LVVideoBar.start({
    id: 'coursera',
    name: 'Coursera',
    setting: 'coursera',
    player: '.video-js, [data-testid="video-player"], [class*="rc-VideoMiniPlayer"]',
    nativeCaptions: `${NATIVE}, .vjs-text-track-cue`,
    nativeLine: (container) => (container?.querySelector(NATIVE) || document.querySelector(NATIVE))?.textContent || '',
    sourceUrl(seconds) {
      const url = new URL(location.href);
      url.hash = '';
      url.searchParams.set('t', String(seconds));
      return url.href;
    },
  });
})();
