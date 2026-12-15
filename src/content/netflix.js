/*
 * LingoLens on Netflix: starts the shared subtitle bar (video-bar.js) with what is special about
 * Netflix's player.
 *
 * Runs only after the learner turns on Netflix in the popup and allows access to netflix.com (the
 * background registers this script then). netflix-hook.js passes on the list of subtitle files of
 * each title, and this script downloads the English file (TTML) for the bar, so the bar has every
 * line of the episode even when the subtitles in the player are off. Until then, or when there is
 * no list, the bar reads the subtitles Netflix shows on the video.
 *
 * Netflix does not allow a script to set the video's time, so every jump (the line arrows, the
 * transcript and practice) goes through the hook, which uses Netflix's own player.
 */
(() => {
  'use strict';

  if (globalThis.__lingolensNetflix) return;
  globalThis.__lingolensNetflix = true;

  const NATIVE_TEXT = '.player-timedtext-text-container';
  const titleId = () => location.pathname.match(/^\/watch\/(\d+)/)?.[1] || '';

  const lists = new Map(); // title id: [{ url, locale, label, cc }]
  let latest = null; // { movieId, captions } of the last list, for a page whose address has no title id
  let bar = null;
  let applied = ''; // the title whose subtitles the bar has

  /** The list for the title on screen: the one with its id, or the last one when the address has none. */
  function listForPage() {
    const id = titleId();
    if (lists.has(id)) return { id, captions: lists.get(id) };
    if (latest && (!id || !latest.movieId)) return { id: id || latest.movieId, captions: latest.captions };
    return null;
  }

  async function apply() {
    const found = listForPage();
    if (!bar || !found || applied === `${location.pathname}|${found.id}`) return;
    applied = `${location.pathname}|${found.id}`;
    const path = location.pathname;
    bar.setCaptionList(found.captions);
    // English without the descriptions of sounds when there is one, so the lines read like speech.
    const english = found.captions.find((c) => /^en/i.test(c.locale) && !c.cc) || found.captions.find((c) => /^en/i.test(c.locale));
    if (!english) return;
    try {
      const res = await fetch(english.url, { credentials: 'omit' });
      const text = res.ok ? await res.text() : '';
      if (text && location.pathname === path) bar.addTrack(english.url, text, english.locale);
    } catch {
      /* the bar keeps reading the subtitles on the video */
    }
  }

  globalThis.LVVideoBar.start({
    id: 'netflix',
    name: 'Netflix',
    setting: 'netflix',
    keepKeys: ['s'], // Skip intro
    player: '.watch-video--player-view, [data-uia="player"], .watch-video',
    nativeCaptions: '.player-timedtext',
    nativeLine: () => [...document.querySelectorAll(NATIVE_TEXT)].map((el) => el.textContent).join(' '),
    sourceUrl(seconds) {
      const id = titleId();
      return id ? `https://www.netflix.com/watch/${id}?t=${Math.floor(seconds)}` : location.href;
    },
    seek(video, seconds) {
      window.postMessage({ source: 'lingolens-netflix', type: 'seek', seconds }, location.origin);
    },
    connect(connected) {
      bar = connected;
      window.addEventListener('message', (event) => {
        if (event.source !== window || event.data?.source !== 'lingolens-netflix-hook') return;
        if (!globalThis.LVVideo.isAlive()) return;
        const data = event.data;
        if (data.type === 'caption-list' && Array.isArray(data.captions)) {
          const captions = data.captions.filter((c) => c && typeof c.url === 'string').map((c) => ({ url: c.url, locale: String(c.locale || ''), label: String(c.label || ''), cc: !!c.cc }));
          const movieId = String(data.movieId || '');
          lists.set(movieId, captions);
          latest = { movieId, captions };
          apply();
        }
      });
      window.postMessage({ source: 'lingolens-netflix', type: 'replay' }, location.origin);
      // Netflix moves to the next episode without a page load.
      const timer = setInterval(() => (globalThis.LVVideo.isAlive() ? apply() : clearInterval(timer)), 1000);
    },
  });
})();
