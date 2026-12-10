/*
 * Runs in Netflix's own page context ("world": "MAIN") at document_start, only after the learner
 * turns on Netflix in the LingoLens popup and allows access to netflix.com.
 *
 * 1. The list of subtitles. Netflix's player reads a "manifest" for each title, which lists every
 *    subtitle language with the address of its file. This looks at the data the player reads (with
 *    JSON.parse and Response.json) and passes a copy of that list to the LingoLens content script
 *    with window.postMessage. Nothing is changed: every value is returned to the player untouched.
 * 2. Moving the video. Netflix stops playback with an error when a script sets the video's
 *    currentTime, so the content script asks this hook to seek with the player's own API.
 */
(() => {
  if (window.__lingolensNetflixHook) return;
  window.__lingolensNetflixHook = true;

  // Text subtitle formats, the best first. Image subtitles (nflx-cmisc) cannot be read as text.
  const PROFILES = ['webvtt-lssdh-ios8', 'dfxp-ls-sdh', 'simplesdh', 'imsc1.1'];

  // The LingoLens script loads after the page, so the last few lists are kept and sent again when it asks.
  const kept = [];
  const send = (message) => {
    try {
      window.postMessage({ source: 'lingolens-netflix-hook', ...message }, location.origin);
    } catch {
      /* never break the page */
    }
  };
  const post = (message) => {
    kept.push(message);
    if (kept.length > 6) kept.shift();
    send(message);
  };

  /** The address of a subtitle track's file, in the best text format it has. */
  function fileOf(track) {
    const downloads = track?.ttDownloadables || {};
    for (const profile of PROFILES) {
      const offer = downloads[profile];
      if (!offer) continue;
      const urls = Array.isArray(offer.urls) ? offer.urls.map((u) => u?.url || u) : Object.values(offer.downloadUrls || {});
      const url = urls.find((u) => typeof u === 'string' && /^https?:\/\//.test(u));
      if (url) return url;
    }
    return '';
  }

  function inspect(value) {
    try {
      const manifest = value?.result?.timedtexttracks ? value.result : value?.timedtexttracks ? value : null;
      if (!manifest || !Array.isArray(manifest.timedtexttracks)) return;
      const captions = [];
      for (const track of manifest.timedtexttracks) {
        if (!track || track.isNoneTrack || track.isForcedNarrative) continue;
        const url = fileOf(track);
        if (!url) continue;
        const label = String(track.languageDescription || '');
        captions.push({ url, locale: String(track.language || track.bcp47 || ''), label, cc: track.rawTrackType === 'closedcaptions' || /\[CC\]/i.test(label) });
      }
      if (captions.length) post({ type: 'caption-list', movieId: String(manifest.movieId ?? manifest.viewableId ?? ''), captions });
    } catch {
      /* never break the page */
    }
  }

  const parse = JSON.parse;
  JSON.parse = function (text) {
    const value = parse.apply(this, arguments);
    if (typeof text === 'string' && text.length > 200 && text.includes('"timedtexttracks"')) inspect(value);
    return value;
  };
  const json = Response.prototype.json;
  Response.prototype.json = function () {
    return json.apply(this, arguments).then((value) => {
      inspect(value);
      return value;
    });
  };

  /** Moves the video with Netflix's own player, which is the only safe way. */
  function seek(seconds) {
    try {
      const videoPlayer = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
      const sessions = videoPlayer.getAllPlayerSessionIds();
      const session = sessions.find((id) => String(id).startsWith('watch')) || sessions[sessions.length - 1];
      videoPlayer.getVideoPlayerBySessionId(session).seek(Math.max(0, Math.round(seconds * 1000)));
    } catch {
      send({ type: 'seek-failed' });
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== 'lingolens-netflix') return;
    if (event.data.type === 'replay') kept.forEach(send);
    if (event.data.type === 'seek' && Number.isFinite(event.data.seconds)) seek(event.data.seconds);
  });
})();
