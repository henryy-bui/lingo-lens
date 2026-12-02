/*
 * Runs in Udemy's own page context ("world": "MAIN") at document_start, only after the learner
 * turns on Udemy in the LingoLens popup and allows access to udemy.com.
 *
 * Udemy's player downloads each lecture's subtitles as a WebVTT file, and lists the available
 * subtitle languages in its lecture data. This hands a copy of both to the LingoLens content
 * script with window.postMessage, so LingoLens has the full timed transcript without making its
 * own requests. Nothing is changed: every request and response passes through untouched.
 */
(() => {
  if (window.__lingolensUdemyHook) return;
  window.__lingolensUdemyHook = true;

  const VTT_URL = /\.vtt(\?|#|$)/i;
  const MAX_JSON_CHARS = 3_000_000;

  // The LingoLens script loads after the page, so the last few files are kept and sent again when it asks.
  const kept = [];
  const send = (message) => {
    try {
      window.postMessage({ source: 'lingolens-udemy-hook', ...message }, location.origin);
    } catch {
      /* never break the page */
    }
  };
  const post = (message) => {
    kept.push(message);
    if (kept.length > 8) kept.shift();
    send(message);
  };
  window.addEventListener('message', (event) => {
    if (event.source === window && event.data?.source === 'lingolens-udemy' && event.data.type === 'replay') kept.forEach(send);
  });

  const absolute = (url) => {
    try {
      return new URL(url, location.href).href;
    } catch {
      return String(url);
    }
  };

  /** Finds subtitle lists ({ url, locale_id, label }) anywhere in a JSON response. */
  function findCaptionLists(value, out = [], depth = 0) {
    if (!value || typeof value !== 'object' || depth > 8) return out;
    if (Array.isArray(value)) {
      for (const item of value) findCaptionLists(item, out, depth + 1);
      return out;
    }
    for (const [key, item] of Object.entries(value)) {
      if (key === 'captions' && Array.isArray(item)) {
        for (const caption of item) {
          if (caption && typeof caption.url === 'string') {
            out.push({ url: absolute(caption.url), locale: String(caption.locale_id || caption.locale?.locale || caption.srclang || ''), label: String(caption.video_label || caption.title || caption.label || ''), auto: caption.source === 'auto' });
          }
        }
      } else if (item && typeof item === 'object') {
        findCaptionLists(item, out, depth + 1);
      }
    }
    return out;
  }

  function inspect(url, contentType, text) {
    if (typeof text !== 'string' || !text) return;
    if (VTT_URL.test(url) || /text\/vtt/i.test(contentType) || text.trimStart().replace(/^﻿/, '').startsWith('WEBVTT')) {
      post({ type: 'vtt', url: absolute(url), text });
      return;
    }
    if (/json/i.test(contentType) && text.length < MAX_JSON_CHARS && text.includes('"captions"')) {
      try {
        const captions = findCaptionLists(JSON.parse(text));
        if (captions.length) post({ type: 'caption-list', captions });
      } catch {
        /* not JSON after all */
      }
    }
  }

  const interesting = (url) => VTT_URL.test(url) || /\/api-2\.0\//.test(url);

  const originalFetch = window.fetch;
  window.fetch = function (...args) {
    const result = originalFetch.apply(this, args);
    try {
      const input = args[0];
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
      if (url) {
        result.then(
          (res) => {
            const type = res.headers.get('content-type') || '';
            if (res.ok && (interesting(url) || /text\/vtt/i.test(type))) res.clone().text().then((text) => inspect(url, type, text), () => {});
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
      this.addEventListener('load', () => {
        try {
          if (this.status < 200 || this.status >= 300) return;
          const type = this.getResponseHeader('content-type') || '';
          if (!interesting(href) && !/text\/vtt/i.test(type)) return;
          let text = null;
          if (this.responseType === '' || this.responseType === 'text') text = this.responseText;
          else if (this.responseType === 'json' && this.response) text = JSON.stringify(this.response);
          if (text) inspect(href, type || (this.responseType === 'json' ? 'application/json' : ''), text);
        } catch {
          /* never break the page */
        }
      });
    } catch {
      /* never break the page */
    }
    return originalOpen.call(this, method, url, ...rest);
  };
})();
