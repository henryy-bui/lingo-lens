/*
 * LingoLens add-on for the YouTube player.
 *
 * Subtitles come from two places:
 *  1. Timed lines: the full subtitle file the player downloads, handed over by yt-page-hook.js.
 *     This powers dual subtitles, the transcript panel, auto pause and A / S / D navigation.
 *  2. Fallback: the subtitle text YouTube draws on screen, when no timed lines are available.
 *
 * Clicking a word (or dragging across a phrase) in the bar or the transcript opens the shared
 * save form (src/ui/save-form.js), loaded as a module on first use. P opens the practice panel
 * (src/ui/line-practice.js) for dictation and shadowing with the timed lines.
 * YouTube enforces Trusted Types, so every element is built with DOM calls, never innerHTML.
 */
(() => {
  'use strict';

  if (globalThis.__vocabTubeLoaded) return;
  globalThis.__vocabTubeLoaded = true;

  const { cleanToken, DEFAULT_SETTINGS } = globalThis.LV;
  const Captions = globalThis.LVCaptions;

  const HISTORY_LIMIT = 150;
  const TICK_MS = 250;
  const TRANSLATE_CHUNK = 40;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SVG_TAGS = new Set(['svg', 'path', 'rect', 'circle', 'g']);
  const SETTING_LABELS = { autoPause: 'Auto pause', dualSubtitles: 'Translated subtitles', blurSubtitles: 'Blurred subtitles' };
  const TEXT_SIZES = [70, 80, 90, 100, 115, 130, 150, 175];

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    phraseIndex: new Map(),
    vocabByKey: new Map(),
    vocabVersion: 0,
    videoId: null,

    // Fallback lines read from the screen
    history: [],
    nextLineId: 1,
    lastCaption: '',

    // Timed lines from the subtitle file
    cues: [],
    cueById: new Map(),
    cueVideoId: null,
    cueTrackKey: '',
    cueBaseUrl: '',
    cueLang: '',
    cuePunctuated: false,
    cuesMerged: false,
    trackRequestFor: null,

    // Fallback sentence building from on-screen subtitles
    liveWords: [],
    lastWordAt: 0,
    livePunctuated: false,
    cueIndex: -1,
    translation: { lang: '', status: 'none' },
    translationVersion: 0,
    autoPausedCueId: null,

    captionLive: false,
    viewId: null,
    selection: null,
    dragging: false,
    form: null,
    hoverBar: false,
    hoverForm: false,
    pausedByUs: false,
    autoCaptionFor: null,
    renderedKey: '',
    toastTimer: null,
    lastScale: '',
    lastHeight: '',
    lastLift: '',
    lastShift: '',
    moving: null, // start point and limits while the bar is dragged
  };

  const ui = {};
  let shared = null; // { form, textTools, css } once the save form module is loaded
  let sharedLoading = null;
  let transcript = null;
  let practice = null; // the practice panel, once loaded
  let practiceLoading = null;
  const practising = () => !!practice?.isOpen();

  /* ---------- small helpers ---------- */

  function h(tag, attrs, ...children) {
    const el = SVG_TAGS.has(tag) ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue;
      if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : String(value));
    }
    for (const child of children.flat(Infinity)) {
      if (child == null || child === false || child === '') continue;
      el.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return el;
  }

  function strokeIcon(d, size = 18) {
    return h(
      'svg',
      { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
      h('path', { d })
    );
  }

  async function send(type, payload = {}) {
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type, ...payload });
    } catch {
      throw Object.assign(new Error('LingoLens was updated. Please reload this YouTube page.'), { code: 'CONTEXT' });
    }
    if (!res) throw new Error('No response from LingoLens. Please reload this page.');
    if (!res.ok) throw Object.assign(new Error(res.error || 'Something went wrong.'), { code: res.code });
    return res.data;
  }

  const getVideo = () => ui.player?.querySelector('video.html5-main-video') || ui.player?.querySelector('video') || null;
  const usingCues = () => state.cues.length > 0 && state.cueVideoId === state.videoId;
  const findLine = (id) => (usingCues() ? state.cueById.get(id) : state.history.find((line) => line.id === id)) || null;
  const cueIndexOf = (line) => (line && typeof line.id === 'string' ? Number(line.id.slice(1)) : -1);

  function currentVideoId() {
    const fromQuery = new URLSearchParams(location.search).get('v');
    if (fromQuery) return fromQuery;
    const embed = location.pathname.match(/^\/embed\/([\w-]{6,})/);
    return embed ? embed[1] : null;
  }

  const isSupportedPage = () => location.pathname === '/watch' || location.pathname.startsWith('/embed/');

  const tokenize = (text) =>
    text
      .split(' ')
      .filter(Boolean)
      .map((raw) => ({ raw, norm: cleanToken(raw).toLowerCase() }));

  const cleanExample = (text) => text.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();

  function sourceUrl(time) {
    if (!state.videoId) return location.href;
    return `https://www.youtube.com/watch?v=${state.videoId}&t=${Math.max(0, Math.floor(time || 0) - 1)}s`;
  }

  function isEditableTarget(target) {
    return !!target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
  }

  /* ---------- settings and vocabulary ---------- */

  function applySettings(settings) {
    const before = state.settings;
    state.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
    // Level marks are drawn with the words, so the bar and the transcript are drawn again.
    if (before.levelMarks !== state.settings.levelMarks) state.vocabVersion += 1;
    if (ui.button) syncButton();
    if (before.meaningLang !== state.settings.meaningLang || (!before.dualSubtitles && state.settings.dualSubtitles)) loadTranslations();
    state.renderedKey = '';
  }

  function applyVocab(vocab) {
    // Other forms are found too: "ran" in a subtitle is the saved word "run".
    const { byKey, phraseIndex } = globalThis.LV.buildTermIndex(vocab?.entries);
    state.vocabByKey = byKey;
    state.phraseIndex = phraseIndex;
    state.vocabVersion += 1;
  }

  chrome.storage.sync.get('settings').then(({ settings }) => applySettings(settings));
  chrome.storage.local.get('vocab').then(({ vocab }) => applyVocab(vocab));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.settings) applySettings(changes.settings.newValue);
    if (area === 'local' && changes.vocab) applyVocab(changes.vocab.newValue);
  });
  send('REFRESH_VOCAB', { maxAgeMs: 5 * 60 * 1000 }).catch(() => {});

  async function saveSettings(settings) {
    try {
      await chrome.storage.sync.set({ settings });
    } catch {
      /* extension context gone */
    }
  }

  const textSize = () => Number(state.settings.subtitleSize) || 100;

  /** Makes the subtitle text one step bigger (+1) or smaller (-1). */
  function stepTextSize(direction) {
    const current = textSize();
    const size = direction > 0 ? TEXT_SIZES.find((n) => n > current) : [...TEXT_SIZES].reverse().find((n) => n < current);
    if (!size) return toast(`Subtitle text is already at its ${direction > 0 ? 'largest' : 'smallest'} size`, 'info');
    const settings = { ...state.settings, subtitleSize: size };
    applySettings(settings);
    toast(`Subtitle text size ${size}%`, 'info');
    saveSettings(settings);
  }

  async function toggleSetting(key) {
    const settings = { ...state.settings, [key]: !state.settings[key] };
    applySettings(settings);
    if (key === 'enabled' && !settings.enabled) closeForm();
    if (SETTING_LABELS[key]) toast(`${SETTING_LABELS[key]} ${settings[key] ? 'on' : 'off'}`, 'info');
    if (key === 'dualSubtitles' && settings.dualSubtitles && (settings.meaningLang || 'en') === 'en') {
      toast('Choose your language in the LingoLens popup to see translated subtitles.', 'info');
    }
    await saveSettings(settings);
  }

  /* ---------- keyboard ----------
   * 1. While the learner types in our form, YouTube must not react to keys such as K, F or Space.
   * 2. A / S / D / Q / H / P are LingoLens's learning shortcuts (YouTube does not use them).
   *    While the practice panel is open, A / S / D move between its lines and play them.
   *    + and - change the size of our subtitle text, like they do for YouTube's own subtitles.
   * Both listeners are registered at document_start, before YouTube's own listeners. */

  function guardKeys(event) {
    if (!ui.host || !ui.host.isConnected || !event.composedPath().includes(ui.host)) return;
    event.stopImmediatePropagation();
    if (event.type === 'keydown') {
      shared?.form.handleKey(event);
      practice?.handleKey(event);
    }
  }
  for (const type of ['keydown', 'keyup', 'keypress']) window.addEventListener(type, guardKeys, true);

  const SHORTCUTS = {
    a: () => (practising() ? practice.step(-1) : stepLine(-1)),
    s: () => (practising() ? practice.replay() : stepLine(0)),
    d: () => (practising() ? practice.step(1) : stepLine(1)),
    p: () => togglePractice(),
    q: () => toggleSetting('autoPause'),
    h: () => toggleSetting('dualSubtitles'),
    '+': () => stepTextSize(1),
    '=': () => stepTextSize(1),
    '-': () => stepTextSize(-1),
    _: () => stepTextSize(-1),
  };

  function onShortcutKey(event) {
    if (!isAlive()) return teardown();
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || !state.settings.enabled || !isSupportedPage()) return;
    const key = String(event.key).toLowerCase();
    if (key === 'p' && event.shiftKey) return; // Shift+P is YouTube's previous video
    const action = SHORTCUTS[key];
    if (!action || isEditableTarget(event.composedPath()[0])) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    action();
  }

  function onDragEnd() {
    if (!state.dragging) return;
    state.dragging = false;
    openForm();
  }

  window.addEventListener('keydown', onShortcutKey, true);
  window.addEventListener('mouseup', onDragEnd, true);

  /* ---------- timed subtitles from the page hook ---------- */

  async function fetchText(url) {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }

  function onHookMessage(event) {
    if (event.source !== window || event.data?.source !== 'lingolens-hook') return;
    if (!isAlive()) return teardown();
    if (event.data.type === 'timedtext') handleTimedtext(String(event.data.url || ''), String(event.data.body || '')).catch(() => {});
    if (event.data.type === 'tracks') useTrackList(event.data).catch(() => {});
  }
  window.addEventListener('message', onHookMessage);

  /**
   * Second way to get the transcript: if the player's own subtitle download was not seen,
   * ask the page hook for the video's subtitle list and fetch the best English track directly.
   */
  function requestTrackList(player) {
    if (usingCues() || !state.videoId || state.trackRequestFor === state.videoId) return;
    const video = getVideo();
    if (!video || video.currentTime < 3 || captionsState(player) === 'none') return;
    state.trackRequestFor = state.videoId;
    window.postMessage({ source: 'lingolens-content', type: 'get-tracks' }, location.origin);
  }

  async function useTrackList({ videoId, tracks }) {
    if (usingCues() || videoId !== state.videoId || !Array.isArray(tracks) || !tracks.length) return;
    const pick =
      tracks.find((t) => /^en/i.test(t.lang) && t.kind !== 'asr') || tracks.find((t) => /^en/i.test(t.lang)) || tracks[0];
    let url;
    try {
      url = new URL(String(pick?.baseUrl || ''), location.origin);
    } catch {
      return;
    }
    // Only ever fetch YouTube's own subtitle address, whatever the page sends.
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/timedtext')) return;
    url.searchParams.set('fmt', 'json3');
    const body = await fetchText(url.href).catch(() => '');
    if (body && !usingCues()) await handleTimedtext(url.href, body);
  }

  async function handleTimedtext(url, body) {
    let parsed;
    try {
      parsed = new URL(url, location.href);
    } catch {
      return;
    }
    const videoId = parsed.searchParams.get('v');
    if (!videoId) return;
    if (parsed.searchParams.has('tlang')) {
      // The player is showing YouTube's own auto translation. Load the original track instead.
      parsed.searchParams.delete('tlang');
      body = await fetchText(parsed.href).catch(() => '');
    }
    // Join YouTube's short subtitle pieces into full sentences (auto generated tracks have word timings).
    const rawCues = Captions.parseCaptions(body);
    const sentences = Captions.buildSentences(Captions.parseChunks(body));
    if (!sentences.length) return;

    const trackKey = `${videoId}|${parsed.searchParams.get('lang') || ''}|${parsed.searchParams.get('kind') || ''}`;
    if (trackKey === state.cueTrackKey && state.cues.length) return;

    state.cueVideoId = videoId;
    state.cueTrackKey = trackKey;
    state.cueBaseUrl = parsed.href;
    state.cueLang = parsed.searchParams.get('lang') || '';
    state.cuesMerged = sentences.length !== rawCues.length;
    state.cues = sentences.map((cue, i) => ({ id: `c${i}`, start: cue.start, end: cue.end, time: cue.start, text: cue.text, tokens: tokenize(cue.text), translation: '', known: null, knownVersion: -1 }));
    state.cueById = new Map(state.cues.map((cue) => [cue.id, cue]));
    state.cuePunctuated = Captions.hasPunctuation(state.cues);
    state.cueIndex = -1;
    state.translation = { lang: '', status: 'none' };
    state.translationVersion += 1;
    state.renderedKey = '';
    if (state.selection && !findLine(state.selection.lineId)) closeForm();
    practice?.close(); // its lines belong to the previous subtitle track
    loadTranslations();
  }

  /** Fills cue.translation, first from YouTube's own translation track, then from Google Translate. */
  async function loadTranslations() {
    const lang = state.settings.meaningLang;
    if (!usingCues() || !state.settings.dualSubtitles || !lang || lang === 'en') return;
    if (state.cueLang && state.cueLang.split('-')[0] === lang.split('-')[0]) return;
    if (state.translation.lang === lang && state.translation.status !== 'failed') return;

    const trackKey = state.cueTrackKey;
    const cues = state.cues;
    state.translation = { lang, status: 'loading' };
    let texts = null;

    // YouTube's translation track follows its own short pieces, so it only fits when no sentences were joined.
    // Otherwise each full sentence is translated, which also reads far more naturally.
    if (!state.cuesMerged) {
      try {
        const url = new URL(state.cueBaseUrl);
        url.searchParams.set('tlang', lang);
        const translated = Captions.parseCaptions(await fetchText(url.href));
        const aligned = Captions.alignTranslations(cues, translated);
        if (aligned.filter(Boolean).length >= cues.length * 0.6) texts = aligned;
      } catch {
        texts = null;
      }
    }

    if (!texts) {
      try {
        texts = [];
        for (let i = 0; i < cues.length; i += TRANSLATE_CHUNK) {
          if (state.cueTrackKey !== trackKey) return;
          const chunk = cues.slice(i, i + TRANSLATE_CHUNK).map((cue) => cleanExample(cue.text) || cue.text);
          texts.push(...(await send('TRANSLATE', { texts: chunk, lang })));
        }
      } catch {
        texts = null;
      }
    }

    if (state.cueTrackKey !== trackKey || state.translation.lang !== lang) return;
    if (!texts) {
      state.translation.status = 'failed';
      return;
    }
    cues.forEach((cue, i) => (cue.translation = texts[i] || ''));
    state.translation.status = 'ready';
    state.translationVersion += 1;
    state.renderedKey = '';
  }

  function updateCueIndex(video) {
    const t = video.currentTime;
    const index = Captions.findCueIndex(state.cues, t);
    state.cueIndex = index;
    state.captionLive = index >= 0 && t < state.cues[index].end;
  }

  function seekToCue(index) {
    if (practising()) return practice.goTo(index);
    const cue = state.cues[index];
    const video = getVideo();
    if (!cue || !video) return;
    state.autoPausedCueId = null;
    state.viewId = null;
    state.pausedByUs = false;
    video.currentTime = cue.start + 0.001;
    video.play().catch(() => {});
  }

  /** A / D move to the previous or next line, S repeats the current one. */
  function stepLine(direction) {
    if (usingCues()) {
      const formLine = state.form && findLine(state.form.lineId);
      const base = formLine ? cueIndexOf(formLine) : state.cueIndex;
      closeForm({ resume: false });
      seekToCue(Math.min(state.cues.length - 1, Math.max(0, (base < 0 && direction > 0 ? -1 : base) + direction)));
      return;
    }
    // Fallback mode: browse the lines read from the screen.
    if (direction === 0) return;
    closeForm({ resume: false });
    const line = currentLine();
    if (!line) return;
    const target = state.history[state.history.indexOf(line) + direction];
    if (!target) return;
    state.viewId = target === state.history[state.history.length - 1] ? null : target.id;
    if (direction < 0) pauseForUs();
    render();
  }

  /* ---------- fallback: subtitles drawn on screen ---------- */

  function captionsState(player) {
    const button = player.querySelector('.ytp-subtitles-button');
    if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true' || button.style.display === 'none') return 'none';
    return button.getAttribute('aria-pressed') === 'true' ? 'on' : 'off';
  }

  function turnOnCaptions() {
    const button = ui.player?.querySelector('.ytp-subtitles-button');
    if (button && button.getAttribute('aria-pressed') !== 'true') button.click();
  }

  function maybeAutoCaptions(player) {
    if (!state.settings.autoCaptions || state.autoCaptionFor === state.videoId) return;
    const subs = captionsState(player);
    if (subs === 'none') return;
    state.autoCaptionFor = state.videoId;
    if (subs === 'off') turnOnCaptions();
  }

  /**
   * Fallback: rebuilds full sentences from the short pieces YouTube draws on screen.
   * New words are found by matching the start of the on-screen text with the words already seen
   * (auto generated subtitles scroll and repeat the previous line).
   */
  function readScreenCaption(player) {
    const segments = player.querySelectorAll('.ytp-caption-window-container .ytp-caption-segment');
    const text = Array.from(segments, (s) => s.textContent).join(' ').replace(/\s+/g, ' ').trim();
    const now = performance.now();
    state.captionLive = !!text;
    if (!text || text === state.lastCaption) {
      closeIdleLine(now);
      return;
    }
    state.lastCaption = text;

    const incoming = text.split(' ').filter(Boolean);
    const incomingNorm = incoming.map((w) => cleanToken(w).toLowerCase());
    const tail = state.liveWords;
    if (tail.length && ` ${tail.join(' ')} `.includes(` ${incomingNorm.join(' ')} `)) return; // nothing new on screen

    let overlap = 0;
    for (let k = Math.min(tail.length, incomingNorm.length); k > 0 && !overlap; k--) {
      let match = true;
      for (let j = 0; j < k && match; j++) match = tail[tail.length - k + j] === incomingNorm[j];
      if (match) overlap = k;
    }
    for (const word of incoming.slice(overlap)) appendLiveWord(word, now);
    state.liveWords = [...tail, ...incomingNorm.slice(overlap)].slice(-40);
  }

  function appendLiveWord(word, now) {
    let line = state.history[state.history.length - 1];
    const maxWords = state.livePunctuated ? 24 : 18;
    const paused = !state.livePunctuated && now - state.lastWordAt > 1600;
    if (!line || line.complete || paused || line.tokens.length >= maxWords) {
      if (line && !line.complete) completeLine(line);
      line = { id: state.nextLineId++, text: '', tokens: [], time: getVideo()?.currentTime || 0, translation: '', complete: false, known: null, knownVersion: -1 };
      state.history.push(line);
      if (state.history.length > HISTORY_LIMIT) state.history.splice(0, state.history.length - HISTORY_LIMIT);
    }
    line.tokens.push({ raw: word, norm: cleanToken(word).toLowerCase() });
    line.text = line.text ? `${line.text} ${word}` : word;
    line.knownVersion = -1;
    state.lastWordAt = now;
    if (Captions.endsSentence(word)) {
      state.livePunctuated = true;
      completeLine(line);
    } else if (state.livePunctuated && line.tokens.length >= 14 && Captions.endsClause(word)) {
      completeLine(line); // a long sentence continues on the next line
    }
  }

  /** A line with no new words for a while is finished (used when the subtitles have no punctuation). */
  function closeIdleLine(now) {
    const line = state.history[state.history.length - 1];
    if (line && !line.complete && now - state.lastWordAt > (state.livePunctuated ? 4000 : 1600)) completeLine(line);
  }

  function completeLine(line) {
    line.complete = true;
    const lang = state.settings.meaningLang;
    if (!state.settings.dualSubtitles || !lang || lang === 'en') return;
    send('TRANSLATE', { texts: [cleanExample(line.text) || line.text], lang })
      .then(([translated]) => {
        line.translation = translated || '';
        state.renderedKey = '';
      })
      .catch(() => {});
  }

  function currentLine() {
    const id = state.selection?.lineId ?? state.form?.lineId ?? state.viewId;
    if (id != null) {
      const line = findLine(id);
      if (line) return line;
      if (state.viewId === id) state.viewId = null;
    }
    if (usingCues()) return state.cues[state.cueIndex] || null;
    // Keep showing the previous full sentence until the new one has a few words.
    const last = state.history[state.history.length - 1];
    const previous = state.history[state.history.length - 2];
    if (last && !last.complete && last.tokens.length < 3 && previous) return previous;
    return last || null;
  }

  /* ---------- highlighting saved words ---------- */

  function knownMarks(line) {
    if (line.knownVersion === state.vocabVersion) return line.known;
    const tokens = line.tokens;
    const norms = tokens.map((t) => t.norm);
    const marks = new Array(tokens.length).fill(null);
    for (let i = 0; i < tokens.length; i++) {
      if (marks[i]) continue;
      const match = globalThis.LV.matchTermAt(norms, i, state.phraseIndex);
      if (!match) continue;
      for (let k = 0; k < match.length; k++) marks[i + k] = { key: match.key, first: k === 0, last: k === match.length - 1 };
      i += match.length - 1;
    }
    line.known = marks;
    line.knownVersion = state.vocabVersion;
    return marks;
  }

  /**
   * The CEFR level to mark on a word the learner has not saved, when "Mark harder words" is on.
   * A capitalised word in the middle of a line is most likely a name, so it is left alone.
   */
  function levelFor(line, i) {
    const from = state.settings.levelMarks;
    const levels = globalThis.LVLevels;
    if (!from || !levels) return '';
    const token = line.tokens[i];
    const raw = String(token.raw || '');
    if (raw.length < 3) return '';
    const startsSentence = i === 0 || /[.!?]["”’)]?$/.test(line.tokens[i - 1].raw);
    if (!startsSentence && /^\p{Lu}/u.test(raw)) return '';
    const level = levels.levelOf(token.norm);
    return level && levels.LEVELS.indexOf(level) >= levels.LEVELS.indexOf(from) ? level : '';
  }

  /** Clickable word spans for a line, shared by the subtitle bar and the transcript. */
  function renderTokens(line) {
    const marks = knownMarks(line);
    const fragment = document.createDocumentFragment();
    line.tokens.forEach((token, i) => {
      if (i) fragment.append(' ');
      const mark = marks[i];
      const classes = ['w'];
      if (mark) classes.push('known', mark.first ? 'k-first' : '', mark.last ? 'k-last' : '');
      if (mark && state.vocabByKey.get(mark.key)?.status === 'known') classes.push('mastered');
      const level = mark ? '' : levelFor(line, i);
      if (level) classes.push('lvl', `lvl-${level.toLowerCase()}`);
      const title = level ? globalThis.LVLevels.describeLevel(level) : null;
      fragment.append(h('span', { class: classes.filter(Boolean).join(' '), 'data-i': i, 'data-key': mark?.key, title }, token.raw));
    });
    return fragment;
  }

  /* ---------- mounting inside the player ---------- */

  function mount(player) {
    if (ui.host && ui.host.isConnected && ui.player === player) return;
    ui.host?.remove();
    ui.player = player;

    const host = h('div', { id: 'lv-host' });
    // Keep clicks inside our UI from toggling play or pause on the player underneath.
    for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'contextmenu', 'touchstart']) {
      host.addEventListener(type, (event) => event.stopPropagation());
    }
    const root = host.attachShadow({ mode: 'open' });
    root.append(h('style', null, globalThis.LV_OVERLAY_CSS || ''));
    if (shared) root.prepend(h('style', null, shared.css));

    ui.toast = h('div', { class: 'toast', role: 'status', hidden: true });
    ui.formSlot = h('div', { class: 'form-slot' });
    ui.prev = h('button', { class: 'nav', type: 'button', tabindex: '-1', title: 'Previous line (A)' }, strokeIcon('M15 6l-6 6 6 6'));
    ui.next = h('button', { class: 'nav', type: 'button', tabindex: '-1', title: 'Next line (D)' }, strokeIcon('M9 6l6 6-6 6'));
    ui.line = h('div', { class: 'line' });
    ui.trans = h('div', { class: 'trans', hidden: true });
    ui.grip = h('button', { class: 'grip', type: 'button', tabindex: '-1', title: 'Drag to move the subtitles up, down, left or right. Double click to put them back.', 'aria-label': 'Move the subtitles' },
      h('svg', { viewBox: '0 0 24 12', width: 24, height: 12, fill: 'currentColor', 'aria-hidden': 'true' },
        ...[5, 12, 19].flatMap((x) => [h('circle', { cx: x, cy: 3.5, r: 1.6 }), h('circle', { cx: x, cy: 8.5, r: 1.6 })])
      )
    );
    // Shown above the bar on hover: smaller text, move handle, bigger text.
    ui.smaller = h('button', { class: 'size-btn', type: 'button', tabindex: '-1', title: 'Smaller subtitle text (-)', 'aria-label': 'Smaller subtitle text' }, 'A-');
    ui.bigger = h('button', { class: 'size-btn big', type: 'button', tabindex: '-1', title: 'Bigger subtitle text (+)', 'aria-label': 'Bigger subtitle text' }, 'A+');
    ui.practiceBtn = h('button', { class: 'size-btn practise', type: 'button', tabindex: '-1', title: 'Practise: type or say the lines of this video (P)' }, 'Practise');
    ui.handle = h('div', { class: 'handle' }, ui.smaller, ui.grip, ui.bigger, ui.practiceBtn);
    ui.bar = h('div', { class: 'bar' }, ui.handle, ui.prev, h('div', { class: 'text-col' }, ui.line, ui.trans), ui.next);
    ui.tip = h('div', { class: 'tip', hidden: true });
    ui.wrap = h('div', { class: 'wrap' }, ui.toast, ui.formSlot, ui.bar, ui.tip);
    root.append(ui.wrap);
    if (shared) ui.formSlot.append(shared.form.el);
    if (practice) {
      root.prepend(h('style', null, practice.css));
      ui.formSlot.append(practice.el);
    }

    for (const button of [ui.prev, ui.next]) button.addEventListener('mousedown', (event) => event.preventDefault());
    for (const button of [ui.smaller, ui.bigger, ui.practiceBtn]) button.addEventListener('mousedown', (event) => event.preventDefault());
    ui.practiceBtn.addEventListener('click', () => togglePractice());
    ui.smaller.addEventListener('click', () => stepTextSize(-1));
    ui.bigger.addEventListener('click', () => stepTextSize(1));
    ui.grip.addEventListener('pointerdown', onGripDown);
    ui.grip.addEventListener('pointermove', onGripMove);
    ui.grip.addEventListener('pointerup', onGripUp);
    ui.grip.addEventListener('pointercancel', onGripUp);
    ui.grip.addEventListener('dblclick', resetPosition);
    ui.prev.addEventListener('click', () => stepLine(-1));
    ui.next.addEventListener('click', () => stepLine(1));
    ui.line.addEventListener('mousedown', onWordDown);
    ui.line.addEventListener('mouseover', onLineOver);
    ui.line.addEventListener('mouseleave', hideTip);
    ui.bar.addEventListener('mouseenter', () => {
      state.hoverBar = true;
      if (state.settings.pauseOnHover) pauseForUs();
    });
    ui.bar.addEventListener('mouseleave', () => {
      state.hoverBar = false;
      if (!state.dragging) maybeResume();
    });
    ui.formSlot.addEventListener('mouseenter', () => (state.hoverForm = true));
    ui.formSlot.addEventListener('mouseleave', () => {
      state.hoverForm = false;
      maybeResume();
    });

    player.append(host);
    ui.host = host;
    ui.root = root;
    state.renderedKey = '';
    state.lastScale = '';
    state.lastHeight = '';
    state.lastLift = '';
    state.lastShift = '';
  }

  /* ---------- moving the subtitle bar ----------
   * The bar can be moved up from its normal place (which already keeps clear of the player
   * controls) and to the left or right. Both are saved as a share of the player size, so the
   * position fits every player size, and are always kept small enough for the whole bar to stay on the video. */

  const MARGIN = 8;

  function setPosition(lift, shift) {
    const liftValue = `${Math.round(lift)}px`;
    const shiftValue = `${Math.round(shift)}px`;
    if (liftValue !== state.lastLift) ui.host.style.setProperty('--lv-lift', (state.lastLift = liftValue));
    if (shiftValue !== state.lastShift) ui.host.style.setProperty('--lv-shift', (state.lastShift = shiftValue));
  }

  /** Saved position in pixels: lift up from the usual place, and shift right (or left when negative) from the centre. */
  function savedPosition() {
    const liftShare = Number(state.settings.subtitleLift) || 0;
    const shiftShare = Number(state.settings.subtitleShift) || 0;
    if (!ui.player || !ui.bar || (liftShare <= 0 && !shiftShare)) return { lift: 0, shift: 0 };
    const { clientWidth: width, clientHeight: height } = ui.player;
    const maxShift = Math.max(0, (width - ui.bar.offsetWidth) / 2 - MARGIN);
    return {
      lift: Math.max(0, Math.min(liftShare * height, height - ui.bar.offsetHeight - 110)),
      shift: Math.max(-maxShift, Math.min(maxShift, shiftShare * width)),
    };
  }

  function onGripDown(event) {
    if (event.button !== 0 || state.form) return;
    event.preventDefault();
    const player = ui.player.getBoundingClientRect();
    const bar = ui.bar.getBoundingClientRect();
    const startLift = parseFloat(state.lastLift) || 0;
    const startShift = parseFloat(state.lastShift) || 0;
    state.moving = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startLift,
      startShift,
      maxLift: startLift + Math.max(0, bar.top - player.top - MARGIN),
      minShift: startShift - Math.max(0, bar.left - player.left - MARGIN),
      maxShift: startShift + Math.max(0, player.right - bar.right - MARGIN),
    };
    ui.grip.setPointerCapture(event.pointerId);
    ui.host.classList.add('lv-moving');
    hideTip();
  }

  function onGripMove(event) {
    const move = state.moving;
    if (!move || event.pointerId !== move.pointerId) return;
    setPosition(
      Math.max(0, Math.min(move.maxLift, move.startLift + move.startY - event.clientY)),
      Math.max(move.minShift, Math.min(move.maxShift, move.startShift + event.clientX - move.startX))
    );
  }

  function onGripUp(event) {
    const move = state.moving;
    if (!move || event.pointerId !== move.pointerId) return;
    state.moving = null;
    ui.host.classList.remove('lv-moving');
    const lift = parseFloat(state.lastLift) || 0;
    const shift = parseFloat(state.lastShift) || 0;
    if (Math.abs(lift - move.startLift) < 2 && Math.abs(shift - move.startShift) < 2) return;
    const settings = {
      ...state.settings,
      subtitleLift: Number((lift / (ui.player?.clientHeight || 1)).toFixed(4)),
      subtitleShift: Number((shift / (ui.player?.clientWidth || 1)).toFixed(4)),
    };
    applySettings(settings);
    saveSettings(settings);
  }

  function resetPosition() {
    if (!(Number(state.settings.subtitleLift) > 0) && !Number(state.settings.subtitleShift)) return;
    const settings = { ...state.settings, subtitleLift: 0, subtitleShift: 0 };
    applySettings(settings);
    setPosition(0, 0);
    toast('The subtitles are back in their usual place', 'info');
    saveSettings(settings);
  }

  function ensureButton(player) {
    const controls = player.querySelector('.ytp-right-controls');
    if (!controls) return;
    if (ui.button && ui.button.isConnected && controls.contains(ui.button)) return;
    ui.button?.remove();
    ui.button = h(
      'button',
      { class: 'ytp-button lv-toggle', type: 'button', title: 'LingoLens learning bar', 'aria-label': 'LingoLens learning bar' },
      h('svg', { viewBox: '0 0 36 36', width: '100%', height: '100%', 'aria-hidden': 'true' },
        h('rect', { x: 8, y: 10, width: 20, height: 16, rx: 3.5, fill: 'none', stroke: '#fff', 'stroke-width': 2 }),
        h('rect', { x: 12, y: 14.5, width: 12, height: 2.4, rx: 1.2, fill: '#fff', opacity: 0.85 }),
        h('rect', { x: 12, y: 19.5, width: 6.5, height: 2.6, rx: 1.3, fill: '#facc15' }),
        h('rect', { x: 20, y: 19.5, width: 4, height: 2.6, rx: 1.3, fill: '#fff' })
      )
    );
    ui.button.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleSetting('enabled');
    });
    controls.prepend(ui.button);
    syncButton();
  }

  function syncButton() {
    ui.button.classList.toggle('lv-on', !!state.settings.enabled);
    ui.button.setAttribute('aria-pressed', String(!!state.settings.enabled));
  }

  function setHostVisible(visible) {
    if (ui.host) ui.host.hidden = !visible;
    if (!visible) hideTip();
  }

  /* ---------- rendering the subtitle bar ---------- */

  function render() {
    if (!ui.host || !ui.player) return;
    const line = currentLine();
    const subs = line ? '' : captionsState(ui.player);
    const translation = line && state.settings.dualSubtitles ? line.translation || '' : '';
    const key = `${line ? `${line.id}:${line.text}` : ''}|${state.vocabVersion}|${subs}|${translation}`;

    if (key !== state.renderedKey) {
      state.renderedKey = key;
      if (line) ui.line.replaceChildren(renderTokens(line));
      else renderHint(subs);
      ui.trans.textContent = translation;
      ui.trans.hidden = !translation;
    }

    const index = line ? (usingCues() ? cueIndexOf(line) : state.history.indexOf(line)) : -1;
    const count = usingCues() ? state.cues.length : state.history.length;
    ui.prev.disabled = index <= 0;
    ui.next.disabled = usingCues() ? index >= count - 1 : index < 0 || index === count - 1;
    ui.bar.classList.toggle('stale', !!line && !state.captionLive && state.viewId == null && !state.form);
    ui.bar.classList.toggle('history', state.viewId != null);
    ui.bar.classList.toggle('long', !!line && line.tokens.length > 18);
    ui.bar.classList.toggle('blurred', !!state.settings.blurSubtitles && !state.form && !state.selection);
    // While practising, the panel takes the place of the bar, so the line is not on screen.
    ui.bar.hidden = practising();
    ui.host.classList.toggle('lv-form-open', !!state.form || practising());
    applySelection(line);
  }

  function renderHint(subs) {
    if (subs === 'off') {
      ui.line.replaceChildren(
        h('span', { class: 'hint-text' }, 'Turn on subtitles to pick words from this video.'),
        h('button', { class: 'pill', type: 'button', onclick: turnOnCaptions }, 'Turn on subtitles')
      );
    } else if (subs === 'none') {
      ui.line.replaceChildren(h('span', { class: 'hint-text' }, 'This video has no subtitles yet, so there are no words to pick.'));
    } else {
      ui.line.replaceChildren(h('span', { class: 'hint-text' }, 'Waiting for the next subtitle line'));
    }
  }

  function applySelection(line) {
    const sel = state.selection;
    const active = !!(sel && line && sel.lineId === line.id);
    for (const span of ui.line.querySelectorAll('.w')) {
      const i = Number(span.dataset.i);
      span.classList.toggle('sel', active && i >= sel.start && i <= sel.end);
    }
  }

  function tipMeta(entry) {
    const parts = [];
    if (entry.examples) parts.push(`${entry.examples} example${entry.examples === 1 ? '' : 's'} saved`);
    if (entry.status === 'known') parts.push('marked as known');
    return parts.join(', ');
  }

  function showTip(span) {
    const entry = state.vocabByKey.get(span.dataset.key);
    if (!entry) return hideTip();
    ui.tip.replaceChildren(
      h('div', { class: 'tip-head' }, h('strong', null, entry.word), entry.type ? h('span', { class: 'tip-type' }, entry.type) : null),
      h('div', null, entry.meaning || 'No meaning saved yet'),
      tipMeta(entry) ? h('div', { class: 'tip-meta' }, tipMeta(entry)) : null
    );
    ui.tip.hidden = false;
    const wrapRect = ui.wrap.getBoundingClientRect();
    const spanRect = span.getBoundingClientRect();
    ui.tip.style.left = `${spanRect.left + spanRect.width / 2 - wrapRect.left}px`;
    ui.tip.style.bottom = `${wrapRect.bottom - spanRect.top + 10}px`;
  }

  function hideTip() {
    if (ui.tip) ui.tip.hidden = true;
  }

  function toast(message, kind = 'ok') {
    if (!ui.toast) return;
    ui.toast.textContent = message;
    ui.toast.className = `toast ${kind}`;
    ui.toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => (ui.toast.hidden = true), 3500);
  }

  /* ---------- picking words ---------- */

  function onWordDown(event) {
    const span = event.target.closest('.w');
    if (!span || event.button !== 0) return;
    event.preventDefault();
    const line = currentLine();
    if (!line) return;
    const i = Number(span.dataset.i);
    const sel = state.selection;
    if (event.shiftKey && sel && sel.lineId === line.id) {
      sel.start = Math.min(sel.anchor, i);
      sel.end = Math.max(sel.anchor, i);
    } else {
      state.selection = { lineId: line.id, anchor: i, start: i, end: i };
    }
    state.dragging = true;
    hideTip();
    pauseForUs();
    render();
  }

  function onLineOver(event) {
    const span = event.target.closest('.w');
    if (state.dragging && span && state.selection) {
      const i = Number(span.dataset.i);
      state.selection.start = Math.min(state.selection.anchor, i);
      state.selection.end = Math.max(state.selection.anchor, i);
      applySelection(currentLine());
      return;
    }
    if (span && span.classList.contains('known') && !state.dragging) showTip(span);
    else hideTip();
  }

  function pickFromTranscript(index, start, end) {
    const cue = state.cues[index];
    if (!cue) return;
    state.selection = { lineId: cue.id, anchor: start, start, end };
    openForm();
  }

  /* ---------- play and pause ---------- */

  function pauseForUs() {
    const video = getVideo();
    if (video && !video.paused) {
      video.pause();
      state.pausedByUs = true;
    }
  }

  function maybeResume() {
    if (!state.pausedByUs || state.form || state.hoverBar || state.hoverForm || state.dragging) return;
    state.pausedByUs = false;
    const video = getVideo();
    if (video && video.paused) video.play().catch(() => {});
  }

  /* ---------- words to learn (shared module, loaded when first shown) ---------- */

  let learn = null; // { list, suggest, css } once loaded
  let learnLoading = null;

  /** True when the word, or the word it is a form of, is saved ("ran" when "run" is). */
  function isSavedWord(word) {
    const norm = globalThis.LV.normalizeTerm(word);
    return !!norm && (state.vocabByKey.has(norm) || !!globalThis.LV.matchTermAt(norm.split(' '), 0, state.phraseIndex));
  }

  function loadLearn() {
    if (learn) return Promise.resolve(learn);
    if (!isAlive()) return Promise.reject(new Error('LingoLens was updated. Please reload this YouTube page.'));
    const asset = (path) => chrome.runtime.getURL(path);
    learnLoading ||= Promise.all([import(asset('src/ui/learn-list.js')), import(asset('src/shared/suggest.js'))])
      .then(([listModule, suggest]) => {
        const list = listModule.createLearnList({
          formatAt: Captions.formatTime,
          jumpTitle: 'Play from here',
          onJump: (item) => {
            const index = state.cues.findIndex((cue) => cue.start === item.at);
            if (index >= 0) seekToCue(index);
          },
          sourceFor: (item) => sourceUrl(item.at),
        });
        learn = { list, suggest, css: listModule.LEARN_CSS };
        return learn;
      })
      .catch((err) => {
        learnLoading = null;
        throw err;
      });
    return learnLoading;
  }

  /** Fills the transcript panel's "Words to learn" view from the subtitles of this video. */
  async function showWordsToLearn(view) {
    try {
      const { list, suggest, css } = await loadLearn();
      if (list.el.parentNode !== view) view.replaceChildren(h('style', null, css), list.el);
      const from = suggest.suggestFrom(state.settings.levelMarks);
      const lines = usingCues() ? state.cues.map((cue) => ({ text: cue.text, at: cue.start })) : [];
      list.setWords(suggest.wordsToLearn(lines, { from, isSaved: isSavedWord }), {
        from,
        empty: lines.length ? `There are no words at ${from} or harder in this video that you have not saved yet.` : 'The words to learn appear here once the subtitles of this video have loaded.',
      });
    } catch (err) {
      view.replaceChildren(err.message);
    }
  }

  /* ---------- practice: dictation and shadowing (shared module, loaded when first opened) ---------- */

  function loadPractice() {
    if (practice) return Promise.resolve(practice);
    if (!isAlive()) return Promise.reject(new Error('LingoLens was updated. Please reload this YouTube page.'));
    practiceLoading ||= import(chrome.runtime.getURL('src/ui/line-practice.js'))
      .then((module) => {
        const panel = module.createLinePractice({ getVideo, onClose: onPracticeClosed });
        practice = { ...panel, css: module.PRACTICE_CSS };
        ui.root?.prepend(h('style', null, practice.css));
        ui.formSlot?.append(practice.el);
        return practice;
      })
      .catch((err) => {
        practiceLoading = null;
        throw err;
      });
    return practiceLoading;
  }

  /** Opens the practice panel at the line playing now (P), or closes it. */
  async function togglePractice() {
    if (practising()) return practice.close();
    if (!usingCues()) {
      toast('Practice needs the timed subtitles of this video. Turn on subtitles, play a few seconds and try again.', 'info');
      return;
    }
    closeForm({ resume: false });
    state.viewId = null;
    state.pausedByUs = false;
    state.hoverBar = false; // the bar is hidden while practising, so it gets no mouseleave
    try {
      await loadPractice();
    } catch {
      toast('Practice could not be loaded. Please reload this page.', 'error');
      return;
    }
    const video = getVideo();
    if (!usingCues() || !video) return;
    // Start with the line playing now, or the one that just ended.
    if (!practice.open({ lines: state.cues, index: Captions.findCueIndex(state.cues, video.currentTime) })) {
      toast('This video has no spoken lines to practise.', 'info');
    }
    state.renderedKey = '';
    render();
  }

  function onPracticeClosed() {
    state.renderedKey = '';
    render();
  }

  /* ---------- save form (shared module) ---------- */

  function loadShared() {
    if (shared) return Promise.resolve(shared);
    if (!isAlive()) {
      teardown();
      return Promise.reject(new Error('LingoLens was updated. Please reload this YouTube page.'));
    }
    if (!sharedLoading) {
      const asset = (path) => chrome.runtime.getURL(path);
      sharedLoading = Promise.all([
        import(asset('src/ui/save-form.js')),
        import(asset('src/ui/vocab-store.js')),
        import(asset('src/shared/text-tools.js')),
        fetch(asset('src/ui/save-form.css')).then((res) => res.text()),
      ])
        .then(async ([formModule, storeModule, textTools, css]) => {
          const store = storeModule.createVocabStore();
          await store.ready;
          const form = formModule.createSaveForm({
            store,
            exampleLabel: 'Example from the video',
            onClose: onFormClosed,
            onSaved: (_result, message, kind) => toast(message, kind),
          });
          shared = { form, textTools, css };
          ui.root?.prepend(h('style', null, css));
          ui.formSlot?.append(form.el);
          return shared;
        })
        .catch((err) => {
          sharedLoading = null;
          throw err;
        });
    }
    return sharedLoading;
  }

  /**
   * The example sentence: the line itself, or for punctuated subtitles the full sentence across
   * neighbouring lines (a long sentence is split over a few lines in the subtitle bar).
   */
  function exampleFor(line, sel, textTools) {
    if (!usingCues() || !state.cuePunctuated) return cleanExample(line.text);
    const index = cueIndexOf(line);
    const before = [state.cues[index - 2]?.text, state.cues[index - 1]?.text].filter(Boolean);
    const after = [state.cues[index + 1]?.text, state.cues[index + 2]?.text].filter(Boolean);
    const offsetBefore = before.reduce((n, text) => n + text.length + 1, 0);
    const startInLine = line.tokens.slice(0, sel.start).reduce((n, t) => n + t.raw.length + 1, 0);
    const endInLine = startInLine + line.tokens.slice(sel.start, sel.end + 1).map((t) => t.raw).join(' ').length;
    const joined = [...before, line.text, ...after].join(' ');
    return cleanExample(textTools.extractSentence(joined, offsetBefore + startInLine, offsetBefore + endInLine, 220)) || cleanExample(line.text);
  }

  async function openForm() {
    const sel = state.selection;
    const line = sel && findLine(sel.lineId);
    if (!line) {
      state.selection = null;
      return;
    }
    pauseForUs();
    state.form = { lineId: line.id, time: line.time };
    render();

    let api;
    try {
      api = await loadShared();
    } catch {
      toast('The save form could not be loaded. Please reload this page.', 'error');
      onFormClosed();
      return;
    }
    if (!state.form || state.form.lineId !== line.id || state.selection !== sel) return;

    const term = api.textTools.tidyTerm(line.tokens.slice(sel.start, sel.end + 1).map((t) => t.raw).join(' '));
    if (!term) {
      closeForm();
      return;
    }
    api.form.open({ term, example: exampleFor(line, sel, api.textTools), source: sourceUrl(line.time) });
  }

  let suppressResume = false;

  function onFormClosed() {
    state.form = null;
    state.selection = null;
    state.dragging = false;
    state.hoverForm = false;
    ui.root?.activeElement?.blur();
    render();
    if (suppressResume) state.pausedByUs = false;
    else maybeResume();
  }

  /** Closes the form. With { resume: false } the video is not resumed (used when seeking or changing video). */
  function closeForm({ resume = true } = {}) {
    suppressResume = !resume;
    try {
      // When the shared form is open it calls onClose (onFormClosed) itself.
      if (shared?.form.isOpen()) shared.form.close();
      else if (state.form || state.selection) onFormClosed();
    } finally {
      suppressResume = false;
    }
  }

  /* ---------- transcript panel and export ---------- */

  function safeFileName() {
    const title = document.title.replace(/\s*[-|]\s*YouTube\s*$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').trim();
    return (title || 'transcript').slice(0, 80);
  }

  function exportTranscript(kind) {
    if (!usingCues()) {
      toast('The transcript is not loaded yet. Turn on subtitles and try again.', 'info');
      return;
    }
    const withTranslation = !!state.settings.dualSubtitles && state.cues.some((c) => c.translation);
    const text = kind === 'srt' ? Captions.toSrt(state.cues, { withTranslation }) : Captions.toPlainText(state.cues, { withTranslation });
    if (kind === 'copy') {
      navigator.clipboard.writeText(text).then(
        () => toast('Transcript copied to the clipboard.', 'ok'),
        () => toast('Copying was blocked. Please use the .txt download instead.', 'error')
      );
      return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: kind === 'srt' ? 'application/x-subrip' : 'text/plain' }));
    link.download = `${safeFileName()}.${kind}`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  function transcriptStatus() {
    if (usingCues()) {
      const lang = state.settings.meaningLang || 'en';
      if (!state.settings.dualSubtitles) return null;
      if (lang === 'en') return { text: 'Choose your language in the LingoLens popup to see translations.' };
      if (state.translation.status === 'loading') return { text: 'Translating the transcript' };
      if (state.translation.status === 'failed') return { text: 'Translations are not available for this video right now.' };
      return null;
    }
    const subs = ui.player ? captionsState(ui.player) : 'none';
    if (subs === 'off') return { text: 'Turn on subtitles to load the transcript.', action: 'captions' };
    if (subs === 'none') return { text: 'This video has no subtitles, so there is no transcript.' };
    return { text: 'Loading the transcript. If it does not appear, the subtitle bar on the video still works.' };
  }

  function updateTranscript(player) {
    const wanted = state.settings.enabled && state.settings.transcriptPanel && location.pathname === '/watch';
    if (!wanted) {
      transcript?.setVisible(false);
      return;
    }
    const container = document.querySelector('#secondary-inner') || document.querySelector('#secondary');
    if (!container) return;
    if (!transcript) {
      transcript = globalThis.LVTranscript.create({
        h,
        renderTokens,
        formatTime: Captions.formatTime,
        onSeek: seekToCue,
        onPick: pickFromTranscript,
        onExport: exportTranscript,
        onToggle: toggleSetting,
        onTurnOnCaptions: turnOnCaptions,
        onLearn: showWordsToLearn,
        onPractice: togglePractice,
      });
    }
    transcript.mount(container);
    transcript.setVisible(true);
    transcript.setHeight(player.clientHeight);
    transcript.update({
      cues: usingCues() ? state.cues : [],
      active: usingCues() ? state.cueIndex : -1,
      tokensVersion: state.vocabVersion,
      translationVersion: state.translationVersion,
      showTranslation: !!state.settings.dualSubtitles,
      autoPause: !!state.settings.autoPause,
      practising: practising(),
      status: transcriptStatus(),
    });
  }

  /* ---------- main loops ---------- */

  function resetForVideo(videoId) {
    state.videoId = videoId;
    state.history = [];
    state.lastCaption = '';
    state.liveWords = [];
    state.lastWordAt = 0;
    state.livePunctuated = false;
    state.viewId = null;
    state.cueIndex = -1;
    state.autoPausedCueId = null;
    state.pausedByUs = false;
    state.renderedKey = '';
    closeForm({ resume: false });
    practice?.close();
  }

  function isAlive() {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  }

  /** After an extension reload this copy loses its connection to LingoLens. Remove everything it added. */
  let tornDown = false;
  function teardown() {
    if (tornDown) return;
    tornDown = true;
    clearInterval(timer);
    cancelAnimationFrame(frameId);
    for (const type of ['keydown', 'keyup', 'keypress']) window.removeEventListener(type, guardKeys, true);
    window.removeEventListener('keydown', onShortcutKey, true);
    window.removeEventListener('mouseup', onDragEnd, true);
    window.removeEventListener('message', onHookMessage);
    practice?.close();
    ui.host?.remove();
    ui.button?.remove();
    transcript?.host.remove();
    ui.player?.classList.remove('lv-hide-native');
    globalThis.__vocabTubeLoaded = false;
  }

  /** Every frame while timed lines are available: follow the video precisely and auto pause. */
  function frame() {
    frameId = requestAnimationFrame(frame);
    if (!state.settings.enabled || !usingCues() || !ui.player || ui.host?.hidden) return;
    const video = getVideo();
    if (!video) return;
    updateCueIndex(video);
    if (state.settings.autoPause && !video.paused && !state.form && !practising()) {
      const cue = state.cues[state.cueIndex];
      const t = video.currentTime;
      if (cue && t >= cue.end - 0.12 && t < cue.end + 0.3 && state.autoPausedCueId !== cue.id) {
        state.autoPausedCueId = cue.id;
        video.pause();
      }
    }
    render();
  }

  function tick() {
    if (!isAlive()) return teardown();

    const player = isSupportedPage() ? document.querySelector('#movie_player') : null;
    if (!player || !player.querySelector('video')) {
      setHostVisible(false);
      transcript?.setVisible(false);
      return;
    }

    const videoId = currentVideoId();
    if (videoId !== state.videoId) resetForVideo(videoId);

    mount(player);
    ensureButton(player);
    player.classList.toggle('lv-hide-native', !!(state.settings.enabled && (state.settings.hideNativeCaptions || practising())));

    if (!state.settings.enabled) {
      practice?.close();
      setHostVisible(false);
      transcript?.setVisible(false);
      return;
    }
    setHostVisible(true);

    const autoScale = Math.min(1.6, Math.max(0.75, player.clientWidth / 960));
    const scale = String(((autoScale * textSize()) / 100).toFixed(2));
    if (scale !== state.lastScale) ui.host.style.setProperty('--lv-scale', (state.lastScale = scale));
    const height = `${player.clientHeight}px`;
    if (height !== state.lastHeight) ui.host.style.setProperty('--lv-player-h', (state.lastHeight = height));
    if (!state.moving) {
      const { lift, shift } = savedPosition();
      setPosition(lift, shift);
    }

    maybeAutoCaptions(player);
    if (usingCues()) {
      const video = getVideo();
      if (video) updateCueIndex(video);
    } else {
      readScreenCaption(player);
      requestTrackList(player);
    }
    render();
    updateTranscript(player);
  }

  let frameId = requestAnimationFrame(frame);
  const timer = setInterval(tick, TICK_MS);
})();
