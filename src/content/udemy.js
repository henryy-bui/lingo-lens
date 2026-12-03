/*
 * LingoLens on Udemy: a subtitle bar under each lecture video with clickable words.
 *
 * Runs only after the learner turns on Udemy in the popup and allows access to udemy.com (the
 * background registers this script then). The subtitles come from, in this order:
 *  1. The lecture's WebVTT file, passed on by udemy-hook.js when Udemy's player downloads it.
 *     This gives the whole timed transcript, so a saved example can be a full sentence.
 *  2. The video's text tracks, when the player uses them.
 *  3. The subtitle text Udemy shows on the video.
 * Click a word to save it, or drag across several words for a phrase. Saved words and, when level
 * marks are on, harder words are marked the same way as on YouTube. With "Show a translation under
 * each subtitle" on, a translation in the learner's language sits under the line: from Udemy's own
 * subtitles in that language when the lecture has them, or else from Google Translate.
 * Practise opens the shared practice panel (src/ui/line-practice.js) for dictation and shadowing
 * with the lecture's sentences.
 */
(() => {
  'use strict';

  if (globalThis.__lingolensUdemy) return;
  globalThis.__lingolensUdemy = true;

  const LV = globalThis.LV;
  const Captions = globalThis.LVCaptions;
  const { DEFAULT_SETTINGS, cleanToken } = LV;
  const FONT = 'Aptos, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const NATIVE_CAPTIONS = '[data-purpose="captions-cue-text"], [class*="captions-display--captions-container"]';
  const TRANSLATE_CHUNK = 40;
  const PLAYER = '[data-purpose="video-player"], [class*="video-player--container"], [class*="video-player--video-player"]';

  const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.wrap { position: absolute; left: 0; right: 0; bottom: 12%; display: flex; flex-direction: column; align-items: center; gap: 8px; pointer-events: none; font-family: ${FONT}; }
.bar { max-width: min(92%, 980px); padding: 8px 16px; border-radius: 10px; background: rgba(17, 24, 39, 0.86); color: #ffffff; font-size: 22px; line-height: 1.45; text-align: center; pointer-events: auto; user-select: none; }
.bar.empty { display: none; }
.trans { margin-top: 2px; color: #fde68a; font-size: 0.78em; line-height: 1.4; }
.trans.problem { color: #d1d5db; font-size: 0.6em; font-style: italic; }
.w { display: inline; padding: 0 1px; border-radius: 4px; cursor: pointer; }
.w:hover { background: rgba(255, 255, 255, 0.18); }
.w.sel { background: #4f46e5; color: #ffffff; }
.w.known { background: rgba(250, 204, 21, 0.3); box-shadow: inset 0 -2px 0 #facc15; }
.w.known.mastered { background: transparent; box-shadow: inset 0 -2px 0 rgba(250, 204, 21, 0.55); }
.w.lvl { text-decoration: underline 2px; text-underline-offset: 4px; }
.w.lvl-b1 { text-decoration-color: #4ade80; }
.w.lvl-b2 { text-decoration-color: #60a5fa; }
.w.lvl-c1 { text-decoration-color: #fb923c; }
.w.lvl-c2 { text-decoration-color: #f87171; }
.form-slot { pointer-events: auto; }
.form-slot .sf-card { position: relative; max-height: 60vh; overflow: auto; text-align: left; }
.toast { padding: 8px 14px; border-radius: 10px; background: #14532d; color: #ffffff; font-size: 14px; pointer-events: none; }
.toast.info { background: #1f2937; }
.toast.error { background: #991b1b; }
.top-btns { position: absolute; top: 12px; right: 12px; display: flex; gap: 6px; pointer-events: none; }
.learn-btn { padding: 5px 12px; border: 0; border-radius: 999px; background: rgba(17, 24, 39, 0.82); color: #ffffff; font: 600 13px/1.4 ${FONT}; cursor: pointer; pointer-events: auto; }
.learn-btn:hover, .learn-btn[aria-pressed="true"] { background: #4f46e5; }
.learn-panel { position: absolute; top: 50px; right: 12px; bottom: 12px; width: min(380px, calc(100% - 24px)); display: flex; flex-direction: column; border-radius: 12px; background: #ffffff; color: #111111; box-shadow: 0 8px 30px rgba(0, 0, 0, 0.35); font-family: ${FONT}; pointer-events: auto; overflow: hidden; }
.learn-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid #eef0f3; font-size: 15px; font-weight: 700; }
.learn-head span { flex: 1; }
.learn-close { width: 28px; height: 28px; border: 0; border-radius: 50%; background: transparent; color: #374151; font: 700 18px/1 ${FONT}; cursor: pointer; }
.learn-close:hover { background: #f3f4f6; }
.wrap .lp { max-height: 70vh; overflow: auto; }
.learn-body { flex: 1; overflow-y: auto; padding: 10px 12px; overscroll-behavior: contain; }
`;

  let settings = { ...DEFAULT_SETTINGS };
  const state = {
    video: null,
    container: null,
    tracks: [], // [{ url, text, cues, path, at }]
    captionList: [], // [{ url, locale, label }]
    track: null,
    cues: [],
    cueIndex: -1,
    line: null, // { text, tokens, start }
    lineKey: '',
    selection: null, // { start, end }
    dragging: false,
    pausedByUs: false,
    pausedByHover: false,
    vocab: [],
    byKey: new Map(),
    phraseIndex: new Map(),
    formOpen: false,
    translationKey: '', // track url and language of the translations on the cues
    translationProblem: '', // shown under the line when translations could not be loaded
    lineTranslations: new Map(), // line text -> translation, for lines without a subtitle file
  };
  const ui = { host: null, root: null, bar: null, formSlot: null, toast: null, form: null, nativeStyle: null, learnButton: null, learnPanel: null, learnBody: null, practiceButton: null, practiceSlot: null };
  let shared = null;
  let practice = null; // the practice panel, once loaded
  let practiceLoading = null;
  const practising = () => !!practice?.isOpen();
  let toastTimer = 0;

  const isAlive = () => {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  };

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue;
      if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : String(value));
    }
    el.append(...children.filter((c) => c != null));
    return el;
  }

  const tokenize = (text) =>
    text
      .split(' ')
      .filter(Boolean)
      .map((raw) => ({ raw, norm: cleanToken(raw).toLowerCase() }));

  /* ---------- settings and saved words ---------- */

  chrome.storage.sync.get('settings').then(({ settings: saved }) => {
    settings = { ...DEFAULT_SETTINGS, ...(saved || {}) };
    applySettings();
  });
  chrome.storage.local.get('vocab').then(({ vocab }) => setVocab(vocab));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (!isAlive()) return;
    if (area === 'sync' && changes.settings) {
      settings = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue || {}) };
      applySettings();
    }
    if (area === 'local' && changes.vocab) setVocab(changes.vocab.newValue);
  });

  function setVocab(vocab) {
    state.vocab = vocab?.entries || [];
    const { byKey, phraseIndex } = LV.buildTermIndex(state.vocab);
    state.byKey = byKey;
    state.phraseIndex = phraseIndex;
    state.lineKey = '';
    renderLine();
    refreshLearn();
  }

  function applySettings() {
    if (!settings.udemy) {
      practice?.close();
      ui.host?.remove();
      setNativeHidden(false);
      return;
    }
    state.lineKey = '';
    updateLine();
    loadTranslations();
  }

  /* ---------- translations ---------- */

  const translationLang = () => (settings.dualSubtitles && settings.meaningLang && settings.meaningLang !== 'en' ? settings.meaningLang : '');
  const sameLanguage = (locale, lang) => String(locale || '').split(/[-_]/)[0].toLowerCase() === String(lang || '').split(/[-_]/)[0].toLowerCase();

  async function translate(texts, lang) {
    const res = await chrome.runtime.sendMessage({ type: 'TRANSLATE', texts, lang });
    if (!res?.ok) throw new Error(res?.error || 'Translation is not available right now.');
    return res.data;
  }

  /** Puts a translation on every line of the subtitle file. */
  async function loadTranslations() {
    const lang = translationLang();
    const track = state.track;
    if (!lang || !track || !state.cues.length) return;
    // Subtitles that are already in the learner's language need no translation.
    if (sameLanguage(localeOf(track.url), lang)) return;
    const key = `${track.url}|${lang}`;
    if (state.translationKey === key) return;
    state.translationKey = key;
    const cues = state.cues;
    let texts = null;

    // 1. Udemy's own subtitles in the learner's language, when the lecture has them.
    const own = state.captionList.find((c) => sameLanguage(c.locale, lang));
    if (own) {
      try {
        const cached = state.tracks.find((t) => t.url === own.url)?.cues;
        const translated = cached || Captions.parseCaptions(await (await fetch(own.url, { credentials: 'omit' })).text());
        const aligned = Captions.alignTranslations(cues, translated);
        if (aligned.filter(Boolean).length >= cues.length * 0.6) texts = aligned;
      } catch {
        texts = null;
      }
    }

    // 2. Google Translate, a few dozen lines per request.
    if (!texts) {
      try {
        texts = [];
        for (let i = 0; i < cues.length; i += TRANSLATE_CHUNK) {
          if (state.translationKey !== key) return;
          texts.push(...(await translate(cues.slice(i, i + TRANSLATE_CHUNK).map((cue) => cue.text), lang)));
        }
      } catch (err) {
        if (state.translationKey !== key) return;
        noteTranslationProblem(err);
        // Try again in a minute, for example when the connection comes back.
        setTimeout(() => {
          if (state.translationKey === key) {
            state.translationKey = '';
            loadTranslations();
          }
        }, 60_000);
        return;
      }
    }

    if (state.translationKey !== key || state.cues !== cues) return;
    cues.forEach((cue, i) => (cue.translation = { lang, text: texts[i] || '' }));
    state.translationProblem = '';
    renderLine();
  }

  /** Says under the line that translations failed, and notes it for "Copy diagnostics" on the Help page. */
  function noteTranslationProblem(err) {
    const first = !state.translationProblem;
    state.translationProblem = 'The translation could not be loaded right now. LingoLens will try again.';
    renderLine();
    if (first) chrome.runtime.sendMessage({ type: 'LOG_ERROR', where: 'Udemy translation', message: err?.message || String(err) }).catch(() => {});
  }

  /** The translation of the line on show, or '' while it is not ready. */
  function translationFor(line) {
    const lang = translationLang();
    if (!lang || !line) return '';
    if (line.index >= 0) {
      const found = state.cues[line.index]?.translation;
      return found?.lang === lang ? found.text : '';
    }
    // Lines read from the video or the page, without a subtitle file, are translated one at a time.
    const key = `${lang}|${line.text}`;
    if (state.lineTranslations.has(key)) return state.lineTranslations.get(key);
    state.lineTranslations.set(key, '');
    translate([line.text], lang)
      .then(([text]) => {
        state.lineTranslations.set(key, text || '');
        if (state.line?.text === line.text) renderLine();
      })
      .catch((err) => {
        state.lineTranslations.delete(key);
        noteTranslationProblem(err);
      });
    if (state.lineTranslations.size > 300) state.lineTranslations.delete(state.lineTranslations.keys().next().value);
    return '';
  }

  /* ---------- subtitles from Udemy's player ---------- */

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== 'lingolens-udemy-hook') return;
    if (!isAlive()) return;
    const data = event.data;
    if (data.type === 'vtt' && typeof data.text === 'string') addTrack(String(data.url || ''), data.text);
    if (data.type === 'caption-list' && Array.isArray(data.captions)) {
      state.captionList = data.captions.filter((c) => c && typeof c.url === 'string').slice(0, 60);
      preferEnglish();
      // The list says which language each file is in, which can change the choice of translation.
      state.translationKey = '';
      loadTranslations();
    }
  });

  window.postMessage({ source: 'lingolens-udemy', type: 'replay' }, location.origin);

  function addTrack(url, text, locale = '') {
    addCues(url, Captions.parseCaptions(text), locale);
  }

  function addCues(url, cues, locale = '') {
    if (!cues.length) return;
    state.tracks = [...state.tracks.filter((t) => t.url !== url), { url, cues, locale, path: location.pathname, at: Date.now() }].slice(-12);
    chooseTrack();
    preferEnglish();
  }

  /**
   * Subtitles the player gives the video itself, as <track> elements or text tracks, instead of
   * downloading them with a request that udemy-hook.js sees. The whole file is read, so the bar has
   * every line for full sentences and translations.
   */
  const seenTrackSources = new Set();
  function readVideoTracks(video) {
    // Subtitles that came through udemy-hook.js are whole files, so they are the better source.
    if (state.tracks.some((t) => t.path === location.pathname && !t.url.startsWith('texttrack:'))) return;
    for (const el of video.querySelectorAll('track[src]')) {
      const src = el.src;
      if (!src || seenTrackSources.has(src)) continue;
      seenTrackSources.add(src);
      fetch(src, { credentials: 'omit' })
        .then((res) => (res.ok ? res.text() : ''))
        .then((text) => text && addTrack(src, text, el.srclang || ''))
        .catch(() => {});
    }
    for (const track of video.textTracks || []) {
      if (!['subtitles', 'captions'].includes(track.kind) || track.mode === 'disabled' || !track.cues?.length) continue;
      // Streamed subtitles arrive in pieces, so the cues are read again when more have arrived.
      const id = `texttrack:${location.pathname}:${track.language || track.label || 'subtitles'}`;
      if (state.tracks.find((t) => t.url === id)?.size >= track.cues.length) continue;
      const cues = [...track.cues]
        .map((cue) => ({ start: cue.startTime, end: cue.endTime, text: String(cue.text || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() }))
        .filter((cue) => cue.text);
      addCues(id, cues, track.language || '');
      const added = state.tracks.find((t) => t.url === id);
      if (added) added.size = track.cues.length;
    }
  }

  const localeOf = (url) => state.tracks.find((t) => t.url === url)?.locale || state.captionList.find((c) => c.url === url)?.locale || '';
  const isEnglish = (url) => /^en/i.test(localeOf(url));

  /** Uses the English subtitles of this lecture when there are some, or else the ones the player loaded last. */
  function chooseTrack() {
    const here = state.tracks.filter((t) => t.path === location.pathname);
    const pick = here.filter((t) => isEnglish(t.url)).pop() || here.pop() || null;
    if (pick !== state.track) {
      state.track = pick;
      state.cues = (pick?.cues || []).map((cue) => ({ ...cue, tokens: tokenize(cue.text) }));
      state.cueIndex = -1;
      state.lineKey = '';
      state.translationKey = '';
      practice?.close();
      updateLine();
      loadTranslations();
      refreshLearn();
    }
  }

  /** When the player shows another language, load this lecture's English subtitles as well. */
  async function preferEnglish() {
    const here = state.tracks.filter((t) => t.path === location.pathname);
    if (!here.length || here.some((t) => isEnglish(t.url))) return;
    const english = state.captionList.find((c) => /^en/i.test(c.locale) && !c.auto) || state.captionList.find((c) => /^en/i.test(c.locale));
    if (!english || state.tracks.some((t) => t.url === english.url)) return;
    try {
      const res = await fetch(english.url, { credentials: 'omit' });
      if (res.ok) addTrack(english.url, await res.text());
    } catch {
      /* keep the subtitles the player loaded */
    }
  }

  /** The line to show now: from the subtitle file, the video's text tracks, or Udemy's own subtitle text. */
  function currentLine() {
    const video = state.video;
    if (!video) return null;
    if (state.cues.length) {
      const i = Captions.findCueIndex(state.cues, video.currentTime);
      const cue = state.cues[i];
      state.cueIndex = i;
      if (!cue || video.currentTime > cue.end + 0.4) return null;
      return { text: cue.text, tokens: cue.tokens, start: cue.start, index: i };
    }
    for (const track of video.textTracks || []) {
      if (track.mode === 'disabled' || !track.activeCues?.length) continue;
      const text = [...track.activeCues].map((cue) => cue.text || '').join(' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (text) return { text, tokens: tokenize(text), start: track.activeCues[0].startTime, index: -1 };
    }
    const native = state.container?.querySelector('[data-purpose="captions-cue-text"]') || document.querySelector('[data-purpose="captions-cue-text"]');
    const text = native?.textContent.replace(/\s+/g, ' ').trim();
    if (text) return { text, tokens: tokenize(text), start: video.currentTime, index: -1 };
    return null;
  }

  /* ---------- the bar ---------- */

  function findVideo() {
    const videos = [...document.querySelectorAll('video')].filter((v) => v.offsetWidth > 120);
    return videos.find((v) => v.closest(PLAYER)) || videos.sort((a, b) => b.offsetWidth - a.offsetWidth)[0] || null;
  }

  function mount() {
    if (!settings.udemy) return;
    const video = findVideo();
    if (!video) return;
    const container = video.closest(PLAYER) || video.parentElement;
    if (video === state.video && ui.host?.isConnected && ui.host.parentElement === container) return;
    if (video !== state.video) {
      state.video?.removeEventListener('timeupdate', updateLine);
      state.video = video;
      for (const type of ['timeupdate', 'seeked', 'play', 'pause']) video.addEventListener(type, updateLine);
    }
    state.container = container;
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';

    if (!ui.host) build();
    container.append(ui.host);
    state.lineKey = '';
    updateLine();
    refreshLearn();
  }

  function build() {
    const host = h('lingolens-udemy', { style: 'all: initial; position: absolute; inset: 0; z-index: 40; pointer-events: none; display: block;' });
    // Keep clicks inside our UI away from the player (play, pause, seek).
    for (const type of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'contextmenu', 'touchstart']) {
      host.addEventListener(type, (event) => event.stopPropagation());
    }
    const root = host.attachShadow({ mode: 'open' });
    ui.bar = h('div', { class: 'bar empty', role: 'region', 'aria-label': 'LingoLens subtitles' });
    ui.formSlot = h('div', { class: 'form-slot' });
    ui.toast = h('div', { class: 'toast', role: 'status', hidden: true });
    ui.learnButton = h('button', { class: 'learn-btn', type: 'button', title: 'Harder words in this lecture that you have not saved yet', 'aria-pressed': 'false', hidden: true, onclick: () => toggleLearn() }, 'Words to learn');
    ui.practiceButton = h('button', { class: 'learn-btn', type: 'button', title: 'Dictation and shadowing: type or say the sentences of this lecture', 'aria-pressed': 'false', hidden: true, onclick: () => togglePractice() }, 'Practise');
    ui.practiceSlot = h('div', { class: 'form-slot' });
    ui.learnBody = h('div', { class: 'learn-body' });
    ui.learnPanel = h(
      'section',
      { class: 'learn-panel', 'aria-label': 'Words to learn', hidden: true },
      h('div', { class: 'learn-head' }, h('span', null, 'Words to learn'), h('button', { class: 'learn-close', type: 'button', title: 'Close', 'aria-label': 'Close', onclick: () => toggleLearn(false) }, '×')),
      ui.learnBody
    );
    root.append(h('style', null, CSS), h('div', { class: 'wrap' }, ui.toast, ui.formSlot, ui.practiceSlot, ui.bar), h('div', { class: 'top-btns' }, ui.learnButton, ui.practiceButton), ui.learnPanel);
    if (shared) {
      root.prepend(h('style', null, shared.css));
      ui.formSlot.append(shared.form.el);
    }
    if (practice) {
      root.prepend(h('style', null, practice.css));
      ui.practiceSlot.append(practice.el);
    }
    Object.assign(ui, { host, root });

    ui.bar.addEventListener('pointerdown', onWordDown);
    ui.bar.addEventListener('pointerover', onWordOver);
    window.addEventListener('pointerup', onWordUp, true);
    ui.bar.addEventListener('pointerenter', () => {
      if (settings.pauseOnHover && state.video && !state.video.paused) {
        state.video.pause();
        state.pausedByHover = true;
      }
    });
    ui.bar.addEventListener('pointerleave', () => {
      if (state.pausedByHover && !state.formOpen && !state.dragging) {
        state.pausedByHover = false;
        state.video?.play().catch(() => {});
      }
    });
  }

  /* ---------- words to learn (shared module, loaded when first opened) ---------- */

  let learn = null; // { list, suggest } once loaded
  let learnLoading = null;

  /** True when the word, or the word it is a form of, is saved ("ran" when "run" is). */
  function isSavedWord(word) {
    const norm = LV.normalizeTerm(word);
    return !!norm && (state.byKey.has(norm) || !!LV.matchTermAt(norm.split(' '), 0, state.phraseIndex));
  }

  function loadLearn() {
    if (learn) return Promise.resolve(learn);
    if (!isAlive()) return Promise.reject(new Error('LingoLens was updated. Please reload this page.'));
    const asset = (path) => chrome.runtime.getURL(path);
    learnLoading ||= Promise.all([import(asset('src/ui/learn-list.js')), import(asset('src/shared/suggest.js'))])
      .then(([listModule, suggest]) => {
        const list = listModule.createLearnList({
          formatAt: Captions.formatTime,
          jumpTitle: 'Play from here',
          onJump: (item) => {
            if (!state.video) return;
            state.video.currentTime = item.at + 0.001;
            state.video.play().catch(() => {});
          },
          sourceFor: (item) => sourceUrl(item.at),
        });
        ui.root?.prepend(h('style', null, listModule.LEARN_CSS));
        learn = { list, suggest };
        return learn;
      })
      .catch((err) => {
        learnLoading = null;
        throw err;
      });
    return learnLoading;
  }

  /** Opens or closes the list. The video pauses while it is open, so the learner can read. */
  function toggleLearn(open = !!ui.learnPanel?.hidden) {
    if (!ui.learnPanel) return;
    ui.learnPanel.hidden = !open;
    ui.learnButton.setAttribute('aria-pressed', String(open));
    if (!open) return;
    if (state.video && !state.video.paused) state.video.pause();
    refreshLearn();
  }

  /** Fills the list from this lecture's subtitles, joined into full sentences for the examples. */
  async function refreshLearn() {
    if (ui.learnButton) ui.learnButton.hidden = !state.cues.length;
    if (ui.practiceButton) ui.practiceButton.hidden = !state.cues.length;
    if (!ui.learnPanel || ui.learnPanel.hidden) return;
    try {
      const { list, suggest } = await loadLearn();
      if (list.el.parentNode !== ui.learnBody) ui.learnBody.replaceChildren(list.el);
      const from = suggest.suggestFrom(settings.levelMarks);
      const sentences = state.cues.length ? Captions.buildSentences(state.cues.map(({ start, end, text }) => ({ start, end, text }))) : [];
      list.setWords(suggest.wordsToLearn(sentences.map((sentence) => ({ text: sentence.text, at: sentence.start })), { from, isSaved: isSavedWord }), {
        from,
        empty: `There are no words at ${from} or harder in this lecture that you have not saved yet.`,
      });
    } catch (err) {
      ui.learnBody.replaceChildren(err.message);
    }
  }

  /* ---------- practice: dictation and shadowing (shared module, loaded when first opened) ---------- */

  let practiceLines = { cues: null, lines: [] };

  /** The lecture's subtitles joined into full sentences, the same list for as long as the lecture is open. */
  function sentencesForPractice() {
    if (practiceLines.cues !== state.cues) {
      practiceLines = { cues: state.cues, lines: Captions.buildSentences(state.cues.map(({ start, end, text }) => ({ start, end, text }))) };
    }
    return practiceLines.lines;
  }

  function loadPractice() {
    if (practice) return Promise.resolve(practice);
    if (!isAlive()) return Promise.reject(new Error('LingoLens was updated. Please reload this page.'));
    practiceLoading ||= import(chrome.runtime.getURL('src/ui/line-practice.js'))
      .then((module) => {
        const panel = module.createLinePractice({ getVideo: () => state.video, onClose: onPracticeClosed });
        practice = { ...panel, css: module.PRACTICE_CSS };
        ui.root?.prepend(h('style', null, practice.css));
        ui.practiceSlot?.append(practice.el);
        return practice;
      })
      .catch((err) => {
        practiceLoading = null;
        throw err;
      });
    return practiceLoading;
  }

  /** Opens the practice panel at the sentence playing now, or closes it. */
  async function togglePractice() {
    if (practising()) return practice.close();
    if (!state.cues.length || !state.video) {
      toast('Practice needs the subtitles of this lecture. Turn on English subtitles in the player and try again.', 'info');
      return;
    }
    if (state.formOpen) closeForm();
    toggleLearn(false);
    try {
      await loadPractice();
    } catch {
      toast('Practice could not be loaded. Please reload this page.', 'error');
      return;
    }
    const lines = sentencesForPractice();
    if (!practice.open({ lines, index: Captions.findCueIndex(lines, state.video?.currentTime || 0) })) {
      toast('This lecture has no spoken lines to practise.', 'info');
      return;
    }
    ui.practiceButton?.setAttribute('aria-pressed', 'true');
    ui.bar?.classList.add('empty');
    setNativeHidden(true);
  }

  function onPracticeClosed() {
    ui.practiceButton?.setAttribute('aria-pressed', 'false');
    setNativeHidden(!!settings.hideNativeCaptions && state.cues.length > 0);
    state.lineKey = '';
    updateLine();
    renderLine();
  }

  function setNativeHidden(hidden) {
    if (hidden && !ui.nativeStyle) {
      ui.nativeStyle = h('style', null, `${NATIVE_CAPTIONS} { visibility: hidden !important; }`);
      (document.head || document.documentElement).append(ui.nativeStyle);
    } else if (!hidden && ui.nativeStyle) {
      ui.nativeStyle.remove();
      ui.nativeStyle = null;
    }
  }

  function updateLine() {
    if (!ui.host || !settings.udemy) return;
    // Keep the line (and the selection) still while the learner is saving a word. While practising,
    // the practice panel takes the place of the bar and the subtitles stay hidden.
    if (state.formOpen || state.dragging || practising()) return;
    const line = currentLine();
    const key = line ? `${line.index}|${line.text}` : '';
    if (key === state.lineKey) return;
    state.lineKey = key;
    state.line = line;
    state.selection = null;
    renderLine();
    // Udemy's own subtitles are hidden only while LingoLens has its own line to show.
    setNativeHidden(!!settings.hideNativeCaptions && state.cues.length > 0);
  }

  function knownMarks(tokens) {
    const norms = tokens.map((t) => t.norm);
    const marks = new Array(tokens.length).fill(null);
    for (let i = 0; i < tokens.length; i++) {
      const match = LV.matchTermAt(norms, i, state.phraseIndex);
      if (!match) continue;
      for (let k = 0; k < match.length; k++) marks[i + k] = { key: match.key };
      i += match.length - 1;
    }
    return marks;
  }

  function levelFor(tokens, i) {
    const from = settings.levelMarks;
    const levels = globalThis.LVLevels;
    if (!from || !levels) return '';
    const raw = tokens[i].raw;
    if (raw.length < 3) return '';
    const startsSentence = i === 0 || /[.!?]["”’)]?$/.test(tokens[i - 1].raw);
    if (!startsSentence && /^\p{Lu}/u.test(raw)) return '';
    const level = levels.levelOf(tokens[i].norm);
    return level && levels.LEVELS.indexOf(level) >= levels.LEVELS.indexOf(from) ? level : '';
  }

  function renderLine() {
    if (!ui.bar) return;
    if (practising()) return ui.bar.classList.add('empty');
    const line = state.line;
    ui.bar.classList.toggle('empty', !line);
    if (!line) return ui.bar.replaceChildren();
    const marks = knownMarks(line.tokens);
    const sel = state.selection;
    const fragment = document.createDocumentFragment();
    line.tokens.forEach((token, i) => {
      if (i) fragment.append(' ');
      const mark = marks[i];
      const classes = ['w'];
      if (mark) classes.push('known');
      if (mark && state.byKey.get(mark.key)?.status === 'known') classes.push('mastered');
      const level = mark ? '' : levelFor(line.tokens, i);
      if (level) classes.push('lvl', `lvl-${level.toLowerCase()}`);
      if (sel && i >= Math.min(sel.start, sel.end) && i <= Math.max(sel.start, sel.end)) classes.push('sel');
      const entry = mark && state.byKey.get(mark.key);
      const title = entry ? `${entry.word}: ${entry.meaning || 'saved'}` : level ? globalThis.LVLevels.describeLevel(level) : null;
      fragment.append(h('span', { class: classes.join(' '), 'data-i': i, title }, token.raw));
    });
    const translation = translationFor(line);
    const problem = !translation && translationLang() && state.translationProblem;
    ui.bar.replaceChildren(
      h('div', { class: 'line' }, fragment),
      translation ? h('div', { class: 'trans', lang: settings.meaningLang }, translation) : problem ? h('div', { class: 'trans problem' }, problem) : null
    );
  }

  /* ---------- choosing words and saving ---------- */

  const wordIndex = (event) => {
    const el = event.composedPath().find((node) => node instanceof Element && node.classList?.contains('w'));
    return el ? Number(el.dataset.i) : -1;
  };

  function onWordDown(event) {
    if (event.button !== 0 || !state.line) return;
    const i = wordIndex(event);
    if (i < 0) return;
    event.preventDefault();
    if (state.formOpen) closeForm();
    state.dragging = true;
    state.selection = { start: i, end: i };
    renderLine();
  }

  function onWordOver(event) {
    if (!state.dragging) return;
    const i = wordIndex(event);
    if (i < 0 || i === state.selection.end) return;
    state.selection.end = i;
    renderLine();
  }

  function onWordUp() {
    if (!state.dragging) return;
    state.dragging = false;
    openForm().catch((err) => toast(err.message, 'error'));
  }

  function loadShared() {
    if (shared) return Promise.resolve(shared);
    if (!isAlive()) return Promise.reject(new Error('LingoLens was updated. Please reload this page.'));
    const asset = (path) => chrome.runtime.getURL(path);
    return Promise.all([
      import(asset('src/ui/save-form.js')),
      import(asset('src/ui/vocab-store.js')),
      import(asset('src/shared/text-tools.js')),
      fetch(asset('src/ui/save-form.css')).then((res) => res.text()),
    ]).then(async ([formModule, storeModule, textTools, css]) => {
      if (shared) return shared;
      const store = storeModule.createVocabStore();
      await store.ready;
      const form = formModule.createSaveForm({ store, exampleLabel: 'Example from the lecture', onClose: onFormClosed, onSaved: (_result, message, kind) => toast(message, kind) });
      shared = { form, textTools, css };
      ui.root?.prepend(h('style', null, css));
      ui.formSlot?.append(form.el);
      return shared;
    });
  }

  /** The example: the line itself, or the full sentence across neighbouring lines of the subtitle file. */
  function exampleFor(line, sel, textTools) {
    const clean = (text) => text.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
    if (line.index < 0) return clean(line.text);
    const before = [state.cues[line.index - 2]?.text, state.cues[line.index - 1]?.text].filter(Boolean);
    const after = [state.cues[line.index + 1]?.text, state.cues[line.index + 2]?.text].filter(Boolean);
    const offset = before.reduce((n, text) => n + text.length + 1, 0);
    const from = Math.min(sel.start, sel.end);
    const to = Math.max(sel.start, sel.end);
    const startInLine = line.tokens.slice(0, from).reduce((n, t) => n + t.raw.length + 1, 0);
    const endInLine = startInLine + line.tokens.slice(from, to + 1).map((t) => t.raw).join(' ').length;
    const joined = [...before, line.text, ...after].join(' ');
    return clean(textTools.extractSentence(joined, offset + startInLine, offset + endInLine, 220)) || clean(line.text);
  }

  function sourceUrl(seconds) {
    const url = new URL(location.href);
    url.hash = '';
    url.searchParams.set('start', String(Math.max(0, Math.floor(seconds))));
    return url.href;
  }

  async function openForm() {
    const line = state.line;
    const sel = state.selection;
    if (!line || !sel) return;
    state.formOpen = true;
    if (state.video && !state.video.paused) {
      state.video.pause();
      state.pausedByUs = true;
    } else if (state.pausedByHover) {
      state.pausedByUs = true;
      state.pausedByHover = false;
    }
    const api = await loadShared();
    if (!state.formOpen || state.selection !== sel) return;
    const from = Math.min(sel.start, sel.end);
    const to = Math.max(sel.start, sel.end);
    const term = api.textTools.tidyTerm(line.tokens.slice(from, to + 1).map((t) => t.raw).join(' '));
    if (!term) return closeForm();
    api.form.open({ term, example: exampleFor(line, sel, api.textTools), source: sourceUrl(line.start) });
  }

  function closeForm() {
    if (shared?.form.isOpen()) shared.form.close();
    else onFormClosed();
  }

  function onFormClosed() {
    state.formOpen = false;
    state.selection = null;
    renderLine();
    if (state.pausedByUs) {
      state.pausedByUs = false;
      state.video?.play().catch(() => {});
    }
    state.lineKey = '';
    updateLine();
  }

  function toast(message, kind = 'ok') {
    if (!ui.toast) return;
    ui.toast.textContent = message;
    ui.toast.className = `toast ${kind}`;
    ui.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (ui.toast.hidden = true), 4000);
  }

  /* While the learner types in the form, Udemy's own keys (space to play, arrows to seek) must not react. */
  function guardKeys(event) {
    if (!ui.host || !event.composedPath().includes(ui.host)) {
      if (event.type === 'keydown' && event.key === 'Escape' && state.formOpen) closeForm();
      return;
    }
    event.stopImmediatePropagation();
    if (event.type === 'keydown') {
      shared?.form.handleKey(event);
      practice?.handleKey(event);
    }
  }
  for (const type of ['keydown', 'keyup', 'keypress']) window.addEventListener(type, guardKeys, true);

  /* ---------- follow Udemy's page changes (each lecture is loaded without a page reload) ---------- */

  let lastPath = location.pathname;
  const timer = setInterval(() => {
    if (!isAlive()) {
      clearInterval(timer);
      practice?.close();
      ui.host?.remove();
      setNativeHidden(false);
      return;
    }
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      chooseTrack();
    }
    mount();
    if (state.video) readVideoTracks(state.video);
    if (state.video && !state.video.paused) updateLine();
  }, 250);
})();
