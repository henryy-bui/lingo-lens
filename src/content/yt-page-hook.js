/*
 * Runs in YouTube's own page context (manifest "world": "MAIN") at document_start.
 *
 * When the YouTube player downloads a subtitle file (/api/timedtext), this hands a copy of the
 * response to the VocabTube content script with window.postMessage. Reusing the player's own
 * request means VocabTube gets the full timed transcript without building its own signed request.
 * Nothing is changed: every request and response passes through untouched.
 */
(() => {
  if (window.__vocabTubePageHook) return;
  window.__vocabTubePageHook = true;

  const TIMEDTEXT = /\/api\/timedtext/;

  const post = (url, body) => {
    try {
      window.postMessage({ source: 'vocabtube-hook', type: 'timedtext', url: new URL(url, location.href).href, body }, location.origin);
    } catch {
      /* never break the page */
    }
  };

  // On request from VocabTube, share the list of subtitle tracks the player knows about.
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== 'vocabtube-content' || event.data.type !== 'get-tracks') return;
    let videoId = null;
    let tracks = [];
    try {
      const response = document.getElementById('movie_player')?.getPlayerResponse?.();
      videoId = response?.videoDetails?.videoId || null;
      tracks = (response?.captions?.playerCaptionsTracklistRenderer?.captionTracks || []).map((t) => ({
        baseUrl: String(t.baseUrl || ''),
        lang: String(t.languageCode || ''),
        kind: String(t.kind || ''),
      }));
    } catch {
      /* never break the page */
    }
    window.postMessage({ source: 'vocabtube-hook', type: 'tracks', videoId, tracks }, location.origin);
  });

  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const result = originalFetch.apply(this, args);
    try {
      const input = args[0];
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
      if (url && TIMEDTEXT.test(url)) {
        result.then(
          (res) => {
            if (res.ok) res.clone().text().then((text) => post(url, text), () => {});
          },
          () => {}
        );
      }
    } catch {
      /* never break the page */
    }
    return result;
  };

  const originalOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    try {
      const href = String(url);
      if (TIMEDTEXT.test(href)) {
        this.addEventListener('load', () => {
          if (this.status !== 200) return;
          let text = null;
          if (this.responseType === '' || this.responseType === 'text') text = this.responseText;
          else if (this.responseType === 'json' && this.response) text = JSON.stringify(this.response);
          if (text) post(href, text);
        });
      }
    } catch {
      /* never break the page */
    }
    return originalOpen.call(this, method, url, ...rest);
  };
})();
