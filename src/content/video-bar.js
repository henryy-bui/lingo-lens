/*
 * The LingoLens subtitle bar for lecture videos: a line of clickable words on the video, shared by
 * every site that has one (classic script, sets globalThis.LVVideoBar). Udemy, Coursera and Netflix
 * each start it with a short description of their own player, see udemy.js, coursera.js and netflix.js.
 *
 * The subtitles come from, in this order:
 *  1. A whole subtitle file the site's script passes on (WebVTT or TTML), when it can see the player
 *     download one. This gives the whole timed transcript, so a saved example can be a full sentence.
 *  2. The video's <track> elements and text tracks, when the player uses them.
 *  3. The subtitle text the site shows on the video.
 * Click a word to save it, or drag across several words for a phrase. Saved words and, when level
 * marks are on, harder words are marked the same way as on YouTube. With "Show a translation under
 * each subtitle" on, a translation in the learner's language sits under the line: from the site's
 * own subtitles in that language when the lecture has them, or else from Google Translate.
 * Practise opens the shared practice panel (src/ui/line-practice.js) for dictation and shadowing
 * with the lecture's sentences.
 *
 * start(site) takes:
 *   id               short name, for the element (lingolens-udemy) and for messages
 *   name             the site's name as the learner reads it
 *   setting          the setting that turns the bar on for this site
 *   player           selector of the element around the video (the bar is put inside it)
 *   nativeCaptions   selector of the site's own subtitles, hidden while LingoLens shows its line
 *   nativeLine(el)   the subtitle text the site shows now, or '' (optional)
 *   sourceUrl(sec)   the link saved with a word, to this moment of the lecture
 *   connect(bar)     optional: lets the site hand over subtitle files, with bar.addTrack(url, text, locale)
 *                    and bar.setCaptionList([{ url, locale, label }])
 *   seek(video, sec) optional: moves the video, for players that must not have currentTime set by a script
 *   fetchText(url)   optional: downloads a subtitle file the site listed, when a plain fetch cannot reach it
 *   keepKeys         optional: keys the site uses itself, which the LingoLens keys leave alone
 */
(() => {
  'use strict';

  if (globalThis.LVVideoBar) return;
  let started = false;

  function start(site) {
    if (started) return;
    started = true;

    const LV = globalThis.LV;
    const Captions = globalThis.LVCaptions;
    const Video = globalThis.LVVideo; // what these pages share with YouTube (video-shared.js)
    const { h, isAlive, tokenize } = Video;
    const { DEFAULT_SETTINGS } = LV;
    const FONT = 'Aptos, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
    const NATIVE_CAPTIONS = site.nativeCaptions;
    const TRANSLATE_CHUNK = 40;
    const PLAYER = site.player;
    const seekTo = (video, seconds) => (site.seek ? site.seek(video, seconds) : (video.currentTime = seconds));
    const fetchText =
      site.fetchText ||
      (async (url) => {
        const res = await fetch(url, { credentials: 'omit' });
        return res.ok ? res.text() : '';
      });

    const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.wrap { position: absolute; left: 0; right: 0; bottom: calc(12% + var(--lv-lift, 0px)); transform: translateX(var(--lv-shift, 0px)); display: flex; flex-direction: column; align-items: center; gap: 8px; pointer-events: none; font-family: ${FONT}; }
.box { position: relative; display: flex; justify-content: center; max-width: min(92%, 980px); pointer-events: auto; }
.box.empty { display: none; }
.handle { position: absolute; left: 50%; bottom: 100%; display: flex; align-items: center; gap: 2px; padding: 2px 4px; border-radius: 8px 8px 0 0; background: rgba(17, 24, 39, 0.86); transform: translateX(-50%); opacity: 0; transition: opacity 0.15s ease; }
.box:hover .handle, .wrap.moving .handle, .handle:focus-within { opacity: 1; }
.grip, .tool { display: grid; place-items: center; height: 24px; min-width: 28px; padding: 0 4px; border: 0; border-radius: 6px; background: transparent; color: #ffffff; font: 700 12px/1 ${FONT}; cursor: pointer; opacity: 0.85; }
.grip:hover, .tool:hover { background: rgba(255, 255, 255, 0.16); opacity: 1; }
.tool:disabled { opacity: 0.35; cursor: default; }
.tool.big { font-size: 15px; }
.grip { width: 34px; letter-spacing: 2px; cursor: grab; touch-action: none; }
.grip:active { cursor: grabbing; }
.bar { padding: 8px 16px; border-radius: 10px; background: rgba(17, 24, 39, 0.86); color: #ffffff; font-size: calc(22px * var(--lv-scale, 1)); line-height: 1.45; text-align: center; pointer-events: auto; user-select: none; }
.bar.empty { display: none; }
.bar.blurred .line, .bar.blurred .trans { filter: blur(7px); transition: filter 0.15s ease; }
.box:hover .bar.blurred .line, .box:hover .bar.blurred .trans { filter: none; }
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
.form-slot { display: flex; justify-content: center; min-height: 0; max-width: 100%; pointer-events: none; }
.form-slot > * { pointer-events: auto; }
/* The save form opens above the bar, or under it when there is more room there (placeForm in video-shared.js). */
.form-slot.below { position: absolute; top: calc(100% + 8px); left: 0; right: 0; }
.form-slot .sf-card { position: relative; left: var(--lv-form-x, 0px); max-height: var(--lv-form-h, 60vh); overflow: auto; text-align: left; }
.form-slot:has(.sf-card:not([hidden])) ~ .box .handle { display: none; }
/* The practice panel takes the place of the bar in its usual place, and stays on the video. */
.wrap:has(.lp:not([hidden])) { --lv-lift: 0px !important; --lv-shift: 0px !important; top: 8px; justify-content: flex-end; }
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
.script { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
.script button { display: flex; gap: 10px; width: 100%; padding: 6px 8px; border: 0; border-radius: 8px; background: transparent; color: inherit; font: 14.5px/1.45 ${FONT}; text-align: left; cursor: pointer; }
.script button:hover { background: #f3f4f6; }
.script button.now { background: #eef2ff; font-weight: 600; }
.script time { flex: none; min-width: 42px; color: #4b5563; font-variant-numeric: tabular-nums; }
[data-lv-theme="dark"] .script button:hover { background: #2c3245; }
[data-lv-theme="dark"] .script button.now { background: #2a2d5a; }
[data-lv-theme="dark"] .script time { color: #a9b1bf; }
/* The words of the transcript can be saved: the marks of the bar, in the colours of a light panel. */
.script .w:hover { background: #e0e7ff; }
.script .w.sel { background: #4f46e5; color: #ffffff; }
.script .w.lvl-b1 { text-decoration-color: #16a34a; }
.script .w.lvl-b2 { text-decoration-color: #2563eb; }
.script .w.lvl-c1 { text-decoration-color: #ea580c; }
.script .w.lvl-c2 { text-decoration-color: #dc2626; }
[data-lv-theme="dark"] .script .w:hover { background: #3a3f7a; }
[data-lv-theme="dark"] .script .w.lvl-b1 { text-decoration-color: #4ade80; }
[data-lv-theme="dark"] .script .w.lvl-b2 { text-decoration-color: #60a5fa; }
[data-lv-theme="dark"] .script .w.lvl-c1 { text-decoration-color: #fb923c; }
[data-lv-theme="dark"] .script .w.lvl-c2 { text-decoration-color: #f87171; }
/* Dark colours (data-lv-theme, see themeFollower in video-shared.js). The --ll colours are for the Words to learn list. */
.learn-panel[data-lv-theme="dark"] { color-scheme: dark; background: #1e2230; color: #f1f3f7; box-shadow: 0 0 0 1px #343a4d, 0 8px 30px rgba(0, 0, 0, 0.6); --ll-text: #f1f3f7; --ll-muted: #a9b1bf; --ll-line: #343a4d; --ll-bg: #1e2230; --ll-hover: #2c3245; --ll-accent: #a5b4fc; --ll-soft: #2a2d5a; --ll-soft-text: #dfe3ff; --ll-mark: #6b5d00; --ll-problem: #fca5a5; }
[data-lv-theme="dark"] .learn-head { border-bottom-color: #343a4d; }
[data-lv-theme="dark"] .learn-close { color: #d1d5db; }
[data-lv-theme="dark"] .learn-close:hover { background: #2c3245; }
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
      captionsFromSite: false, // the site's script listed the lecture's subtitle files itself
      trackListKey: '', // the <track> elements the list was last read from
      translationProblem: '', // shown under the line when translations could not be loaded
      lineTranslations: new Map(), // line text -> translation, for lines without a subtitle file
      autoPausedCue: -1, // the line the video was last paused after, so it is not paused twice
    };
    const ui = { host: null, root: null, bar: null, formSlot: null, toast: null, form: null, nativeStyle: null, wrap: null, learnButton: null, learnPanel: null, learnBody: null, practiceButton: null, practiceSlot: null, box: null, grip: null, prev: null, next: null, scriptButton: null, scriptPanel: null, scriptBody: null };
    let shared = null;
    let practice = null; // the practice panel, once loaded
    const practising = () => !!practice?.isOpen();
    const toast = Video.toaster(() => ui.toast, 4000);
    const theme = Video.themeFollower({ onChange: () => paintTheme() });
    const paintTheme = () => theme.paint(ui.wrap, ui.learnPanel, ui.scriptPanel);
    let pauseTimer = 0;

    /* ---------- settings and saved words ---------- */

    chrome.storage.sync.get('settings').then(({ settings: saved }) => {
      settings = { ...DEFAULT_SETTINGS, ...(saved || {}) };
      applySettings();
    });
    globalThis.LVVocab.watch((vocab) => isAlive() && setVocab(vocab)); // now, and again whenever some words change
    chrome.storage.onChanged.addListener((changes, area) => {
      if (!isAlive()) return;
      if (area === 'sync' && changes.settings) {
        settings = { ...DEFAULT_SETTINGS, ...(changes.settings.newValue || {}) };
        applySettings();
      }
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
      if (!settings[site.setting]) {
        practice?.close();
        ui.host?.remove();
        setNativeHidden(false);
        return;
      }
      state.lineKey = '';
      applyLook();
      updateLine();
      renderLine();
      armAutoPause();
      loadTranslations();
      // The word list comes the first time the marks are on, and the line is drawn again with them.
      if (settings.levelMarks && !globalThis.LVLevels) {
        Video.loadLevels().then(() => {
          if (!isAlive()) return;
          state.lineKey = '';
          renderLine();
          refreshLearn();
        }, () => {});
      }
    }

    async function saveSettings(next) {
      settings = next;
      applySettings();
      try {
        await chrome.storage.sync.set({ settings: next });
      } catch {
        /* the extension was updated: the change holds until the page is reloaded */
      }
    }

    /* ---------- the size and the place of the subtitles (the same settings as on YouTube, see barLook) ---------- */

    const look = Video.barLook({
      target: () => ui.wrap,
      area: () => state.container,
      bar: () => ui.box,
      settings: () => settings,
      save: saveSettings,
      liftRoom: (height, barHeight) => height * 0.88 - barHeight - 40,
      topGap: 38,
      slot: () => ui.formSlot,
      canMove: () => !state.formOpen,
      onMoving: (moving) => ui.wrap.classList.toggle('moving', moving),
      toast: (text, kind) => toast(text, kind),
    });
    const stepTextSize = (direction) => look.stepTextSize(direction);

    /** The text size and the place from the settings. */
    function applyLook() {
      if (!ui.wrap) return;
      ui.wrap.style.setProperty('--lv-scale', String((Number(settings.subtitleSize) || 100) / 100));
      look.place();
    }

    /* ---------- moving through the lines, and pausing after each one ---------- */

    /** Plays the line before (-1) or after (+1) the one on show, or the same one again (0). */
    function stepLine(direction) {
      const video = state.video;
      if (!video || !state.cues.length) return;
      const now = Captions.findCueIndex(state.cues, video.currentTime);
      const target = state.cues[Math.max(0, Math.min(state.cues.length - 1, now + direction))];
      if (!target) return;
      state.autoPausedCue = -1;
      seekTo(video, target.start + 0.001);
      video.play().catch(() => {});
    }

    /**
     * With "Pause automatically after each subtitle line" on, the video stops at the end of the line
     * on show. The moment is timed from the line itself, because the video only reports its time a
     * few times a second, which would cut words off or run into the next line.
     */
    function armAutoPause() {
      clearTimeout(pauseTimer);
      const video = state.video;
      if (!settings[site.setting] || !settings.autoPause || !video || video.paused || state.formOpen || practising() || !state.cues.length) return;
      const index = Captions.findCueIndex(state.cues, video.currentTime);
      const cue = state.cues[index];
      if (!cue || index === state.autoPausedCue || video.currentTime > cue.end) return;
      const wait = ((cue.end - video.currentTime) / (video.playbackRate || 1)) * 1000 - 60;
      pauseTimer = setTimeout(() => {
        if (!settings.autoPause || video.paused || state.formOpen || practising() || state.cues[index] !== cue) return;
        if (Math.abs(video.currentTime - cue.end) > 0.6) return armAutoPause(); // the learner jumped meanwhile
        state.autoPausedCue = index;
        video.pause();
      }, Math.max(0, wait));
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

      // 1. The site's own subtitles in the learner's language, when the lecture has them.
      const own = state.captionList.find((c) => sameLanguage(c.locale, lang));
      if (own) {
        try {
          const cached = state.tracks.find((t) => t.url === own.url)?.cues;
          const translated = cached || Captions.parseCaptions(await fetchText(own.url));
          const aligned = Captions.alignTranslations(cues, translated);
          if (aligned.filter(Boolean).length >= cues.length * 0.6) texts = aligned;
        } catch {
          texts = null;
        }
      }

      // 2. Google Translate, a few dozen lines per request.
      //    The lines around the one on show come first, and each group is shown as soon as it arrives.
      if (!texts) {
        try {
          await Video.translateNearFirst({
            done: cues.map((cue) => cue.translation?.lang === lang),
            current: () => state.cueIndex,
            size: TRANSLATE_CHUNK,
            alive: () => state.translationKey === key && state.cues === cues,
            translate: (from, to) => translate(cues.slice(from, to).map((cue) => cue.text), lang),
            apply: (from, translated) => {
              translated.forEach((text, k) => (cues[from + k].translation = { lang, text: text || '' }));
              state.translationProblem = '';
              renderLine();
            },
          });
          return;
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
      if (first) chrome.runtime.sendMessage({ type: 'LOG_ERROR', where: `${site.name} translation`, message: err?.message || String(err) }).catch(() => {});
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

    /* ---------- subtitles from the site's player ---------- */

    function addTrack(url, text, locale = '') {
      addCues(url, Captions.parseCaptions(text), locale);
    }

    function addCues(url, cues, locale = '') {
      if (!cues.length) return;
      state.tracks = [...state.tracks.filter((t) => t.url !== url), { url, cues, locale, path: location.pathname, at: Date.now() }].slice(-12);
      chooseTrack();
      preferEnglish();
    }

    /** The subtitle files this lecture has, as the site lists them: [{ url, locale, label }]. */
    function setCaptionList(captions) {
      state.captionList = captions.filter((c) => c && typeof c.url === 'string').slice(0, 60);
      preferEnglish();
      // The list says which language each file is in, which can change the choice of translation.
      state.translationKey = '';
      loadTranslations();
    }

    /**
     * Subtitles the player gives the video itself, as <track> elements or text tracks, instead of
     * downloading them with a request that the site's script sees. The whole file is read, so the bar has
     * every line for full sentences and translations.
     */
    const seenTrackSources = new Set();
    function readVideoTracks(video) {
      // Subtitles the site's script passed on are whole files, so they are the better source.
      if (state.tracks.some((t) => t.path === location.pathname && !t.url.startsWith('texttrack:'))) return;
      // A player may offer dozens of languages. Only the English files are read, and the list of the
      // others is kept, so the translation under the line can come from the lecture's own subtitles.
      const offered = [...video.querySelectorAll('track[src]')].filter((el) => el.src && (!el.kind || ['subtitles', 'captions'].includes(el.kind)));
      const english = offered.filter((el) => /^en/i.test(el.srclang || ''));
      const listKey = offered.map((el) => el.src).join('\n');
      if (offered.length && !state.captionsFromSite && listKey !== state.trackListKey) {
        state.trackListKey = listKey;
        setCaptionList(offered.map((el) => ({ url: el.src, locale: el.srclang || '', label: el.label || '' })));
      }
      for (const el of english.length ? english : offered.slice(0, 4)) {
        const src = el.src;
        if (!src || seenTrackSources.has(src)) continue;
        seenTrackSources.add(src);
        fetchText(src)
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
        const text = await fetchText(english.url);
        if (text) addTrack(english.url, text);
      } catch {
        /* keep the subtitles the player loaded */
      }
    }

    /** The line to show now: from the subtitle file, the video's text tracks, or the site's own subtitle text. */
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
      const text = String(site.nativeLine?.(state.container) || '').replace(/\s+/g, ' ').trim();
      if (text) return { text, tokens: tokenize(text), start: video.currentTime, index: -1 };
      return null;
    }

    /* ---------- the bar ---------- */

    function findVideo() {
      const videos = [...document.querySelectorAll('video')].filter((v) => v.offsetWidth > 120);
      return videos.find((v) => v.closest(PLAYER)) || videos.sort((a, b) => b.offsetWidth - a.offsetWidth)[0] || null;
    }

    function mount() {
      if (!settings[site.setting]) return;
      const video = findVideo();
      if (!video) return;
      const container = video.closest(PLAYER) || video.parentElement;
      if (video === state.video && ui.host?.isConnected && ui.host.parentElement === container) return;
      if (video !== state.video) {
        state.video?.removeEventListener('timeupdate', updateLine);
        state.video = video;
        for (const type of ['timeupdate', 'seeked', 'play', 'pause']) video.addEventListener(type, updateLine);
        // After a jump the line may be paused after again, even when it was the last one paused after.
        video.addEventListener('seeked', () => (state.autoPausedCue = -1));
        for (const type of ['seeked', 'play', 'pause', 'ratechange']) video.addEventListener(type, armAutoPause);
      }
      state.container = container;
      if (getComputedStyle(container).position === 'static') container.style.position = 'relative';

      if (!ui.host) build();
      container.append(ui.host);
      state.lineKey = '';
      applyLook();
      updateLine();
      refreshLearn();
    }

    function build() {
      const host = h(`lingolens-${site.id}`, { style: 'all: initial; position: absolute; inset: 0; z-index: 40; pointer-events: none; display: block;' });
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
      ui.scriptButton = h('button', { class: 'learn-btn script-btn', type: 'button', title: 'Every line of this lecture. Click a line to play from there, or a word to save it.', 'aria-pressed': 'false', hidden: true, onclick: () => toggleScript() }, 'Transcript');
      ui.scriptBody = h('div', { class: 'learn-body' });
      ui.scriptBody.addEventListener('mousedown', onScriptDown);
      ui.scriptBody.addEventListener('mouseover', onScriptOver);
      ui.scriptPanel = h(
        'section',
        { class: 'learn-panel', 'aria-label': 'Transcript', hidden: true },
        h('div', { class: 'learn-head' }, h('span', null, 'Transcript'), h('button', { class: 'learn-close', type: 'button', title: 'Close', 'aria-label': 'Close', onclick: () => toggleScript(false) }, '×')),
        ui.scriptBody
      );
      ui.prev = h('button', { class: 'tool', type: 'button', title: 'Play the line before', 'aria-label': 'Play the line before', onclick: () => stepLine(-1) }, '‹');
      ui.next = h('button', { class: 'tool', type: 'button', title: 'Play the next line', 'aria-label': 'Play the next line', onclick: () => stepLine(1) }, '›');
      ui.grip = h('div', { class: 'grip', title: 'Drag to move the subtitles. Double click to put them back.', 'aria-hidden': 'true' }, '⋯');
      const handle = h(
        'div',
        { class: 'handle' },
        ui.prev,
        h('button', { class: 'tool', type: 'button', title: 'Smaller subtitle text', 'aria-label': 'Smaller subtitle text', onclick: () => stepTextSize(-1) }, 'A-'),
        ui.grip,
        h('button', { class: 'tool big', type: 'button', title: 'Bigger subtitle text', 'aria-label': 'Bigger subtitle text', onclick: () => stepTextSize(1) }, 'A+'),
        ui.next
      );
      ui.practiceSlot = h('div', { class: 'form-slot' });
      ui.learnBody = h('div', { class: 'learn-body' });
      ui.learnPanel = h(
        'section',
        { class: 'learn-panel', 'aria-label': 'Words to learn', hidden: true },
        h('div', { class: 'learn-head' }, h('span', null, 'Words to learn'), h('button', { class: 'learn-close', type: 'button', title: 'Close', 'aria-label': 'Close', onclick: () => toggleLearn(false) }, '×')),
        ui.learnBody
      );
      ui.box = h('div', { class: 'box empty' }, handle, ui.bar);
      ui.wrap = h('div', { class: 'wrap' }, ui.toast, ui.formSlot, ui.practiceSlot, ui.box);
      paintTheme();
      root.append(h('style', null, CSS), ui.wrap, h('div', { class: 'top-btns' }, ui.learnButton, ui.practiceButton, ui.scriptButton), ui.learnPanel, ui.scriptPanel);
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
      look.bindGrip(ui.grip);
      ui.box.addEventListener('pointerenter', () => {
        if (settings.pauseOnHover && state.video && !state.video.paused) {
          state.video.pause();
          state.pausedByHover = true;
        }
      });
      ui.box.addEventListener('pointerleave', () => {
        if (state.pausedByHover && !state.formOpen && !state.dragging && !look.isMoving()) {
          state.pausedByHover = false;
          state.video?.play().catch(() => {});
        }
      });
    }

    /* ---------- words to learn (shared module, loaded when first opened) ---------- */

    let learn = null; // { list, suggest } once loaded

    const isSavedWord = (word) => Video.isSavedWord(word, state.byKey, state.phraseIndex);

    const loadLearn = Video.once(async () => {
      const { list, suggest, css } = await Video.loadLearnList({
        onJump: (item) => {
          if (!state.video) return;
          seekTo(state.video, item.at + 0.001);
          state.video.play().catch(() => {});
        },
        sourceFor: (item) => sourceUrl(item.at),
      });
      ui.root?.prepend(h('style', null, css));
      learn = { list, suggest };
      return learn;
    });

    /** Opens or closes the list. The video pauses while it is open, so the learner can read. */
    function toggleLearn(open = !!ui.learnPanel?.hidden) {
      if (!ui.learnPanel) return;
      ui.learnPanel.hidden = !open;
      ui.learnButton.setAttribute('aria-pressed', String(open));
      if (!open) return;
      toggleScript(false);
      if (state.video && !state.video.paused) state.video.pause();
      refreshLearn();
    }

    /** Fills the list from this lecture's subtitles, joined into full sentences for the examples. */
    async function refreshLearn() {
      if (ui.learnButton) ui.learnButton.hidden = !state.cues.length;
      if (ui.practiceButton) ui.practiceButton.hidden = !state.cues.length;
      if (ui.scriptButton) ui.scriptButton.hidden = !state.cues.length;
      // Between two lectures there are no lines for a moment: the transcript is hidden, and it opens
      // again with the new lines if the learner had it open.
      if (!state.cues.length) showScript(false);
      else if (scriptWanted) showScript(true);
      renderScript();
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

    /* ---------- the transcript: every line of the lecture, to read, to jump from and to save words from ---------- */

    let scriptDrawn = null; // what the list was drawn from: the lines, the saved words and the level marks
    let scriptPick = null; // words being picked in the transcript: { row, i, start, end }
    let scriptPicked = false; // the click that ends a pick does not also play the line
    let scriptWanted = false; // the learner opened the transcript and has not closed it

    function toggleScript(open = !!ui.scriptPanel?.hidden) {
      scriptWanted = open;
      showScript(open);
    }

    function showScript(open) {
      if (!ui.scriptPanel || ui.scriptPanel.hidden === !open) return;
      ui.scriptPanel.hidden = !open;
      ui.scriptButton.setAttribute('aria-pressed', String(open));
      if (!open) return;
      toggleLearn(false);
      scriptDrawn = null;
      renderScript();
    }

    function jumpTo(cue) {
      if (!state.video) return;
      state.autoPausedCue = -1;
      seekTo(state.video, cue.start + 0.001);
      state.video.play().catch(() => {});
    }

    function renderScript() {
      if (!ui.scriptPanel || ui.scriptPanel.hidden) return;
      const drawn = [state.cues, state.byKey, settings.levelMarks, !!globalThis.LVLevels];
      if (!scriptDrawn || drawn.some((part, k) => part !== scriptDrawn[k])) {
        scriptDrawn = drawn;
        const row = (cue, i) =>
          h(
            'li',
            null,
            h(
              'button',
              { type: 'button', 'data-i': i, title: 'Play from here, or click a word to save it', onclick: () => (scriptPicked ? (scriptPicked = false) : jumpTo(cue)) },
              h('time', null, Captions.formatTime(cue.start)),
              h('span', { class: 'words' }, wordSpans(cue.tokens))
            )
          );
        ui.scriptBody.replaceChildren(h('ol', { class: 'script' }, state.cues.map(row)));
      }
      markScriptLine(true);
    }

    /* A click on a word of the transcript saves it with its line, and a drag across the words of one line saves a phrase. */
    function scriptWord(event) {
      const word = event.target.closest?.('.script .w');
      const row = word?.closest('button[data-i]');
      return word && row ? { row, i: Number(row.dataset.i), w: Number(word.dataset.i) } : null;
    }

    function markScriptPick() {
      const { row, start, end } = scriptPick;
      for (const word of row.querySelectorAll('.w')) {
        const w = Number(word.dataset.i);
        word.classList.toggle('sel', w >= Math.min(start, end) && w <= Math.max(start, end));
      }
    }

    function onScriptDown(event) {
      const hit = event.button === 0 && scriptWord(event);
      if (!hit) return;
      event.preventDefault();
      scriptPick = { row: hit.row, i: hit.i, start: hit.w, end: hit.w };
      markScriptPick();
    }

    function onScriptOver(event) {
      const hit = scriptPick && scriptWord(event);
      if (!hit || hit.row !== scriptPick.row || hit.w === scriptPick.end) return;
      scriptPick.end = hit.w;
      markScriptPick();
    }

    function onScriptUp() {
      if (!scriptPick) return;
      const { row, i, start, end } = scriptPick;
      scriptPick = null;
      scriptPicked = true;
      setTimeout(() => (scriptPicked = false), 0); // after the click that follows, if any
      for (const word of row.querySelectorAll('.w.sel')) word.classList.remove('sel');
      const cue = state.cues[i];
      if (!cue) return;
      if (state.formOpen) closeForm();
      // The bar shows the line the words come from while the form is open.
      state.line = { text: cue.text, tokens: cue.tokens, start: cue.start, index: i };
      state.lineKey = `${i}|${cue.text}`;
      state.selection = { start, end };
      renderLine();
      openForm().catch((err) => toast(err.message, 'error'));
    }

    /** Marks the line that is playing, and keeps it in view unless the learner is reading elsewhere in the list. */
    function markScriptLine(jumpTo = false) {
      if (!ui.scriptPanel || ui.scriptPanel.hidden) return;
      const now = ui.scriptBody.querySelector(`button[data-i="${state.cueIndex}"]`);
      const before = ui.scriptBody.querySelector('button.now');
      if (now === before && !jumpTo) return;
      before?.classList.remove('now');
      now?.classList.add('now');
      if (now && (jumpTo || !ui.scriptPanel.matches(':hover'))) now.scrollIntoView({ block: 'center' });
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

    const loadPractice = Video.once(async () => {
      practice = await Video.loadPracticePanel({ getVideo: () => state.video, onClose: onPracticeClosed, seek: seekTo });
      ui.root?.prepend(h('style', null, practice.css));
      ui.practiceSlot?.append(practice.el);
      return practice;
    });

    /** Opens the practice panel at the sentence playing now, or closes it. */
    async function togglePractice() {
      if (practising()) return practice.close();
      if (!state.cues.length || !state.video) {
        toast('Practice needs the subtitles of this lecture. Turn on English subtitles in the player and try again.', 'info');
        return;
      }
      if (state.formOpen) closeForm();
      toggleLearn(false);
      toggleScript(false);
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
      ui.box?.classList.add('empty');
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
      if (!ui.host || !settings[site.setting]) return;
      // Keep the line (and the selection) still while the learner is saving a word. While practising,
      // the practice panel takes the place of the bar and the subtitles stay hidden.
      if (state.formOpen || state.dragging || practising()) return;
      const line = currentLine();
      if (line) state.linePath = location.pathname; // the self check below has nothing to report here
      const key = line ? `${line.index}|${line.text}` : '';
      markScriptLine();
      if (state.video && !state.video.paused) armAutoPause();
      if (key === state.lineKey) return;
      state.lineKey = key;
      state.line = line;
      state.selection = null;
      renderLine();
      // The site's own subtitles are hidden only while LingoLens has its own line to show.
      setNativeHidden(!!settings.hideNativeCaptions && state.cues.length > 0);
    }

    const knownMarks = (tokens) => Video.knownMarks(tokens, state.phraseIndex);
    const levelFor = (tokens, i) => Video.levelFor(tokens, i, settings.levelMarks);

    /** The words of a line as spans, with saved words, harder words and the words being picked marked. */
    function wordSpans(tokens, sel = null) {
      const marks = knownMarks(tokens);
      const fragment = document.createDocumentFragment();
      tokens.forEach((token, i) => {
        if (i) fragment.append(' ');
        const mark = marks[i];
        const classes = ['w'];
        if (mark) classes.push('known');
        if (mark && state.byKey.get(mark.key)?.status === 'known') classes.push('mastered');
        const level = mark ? '' : levelFor(tokens, i);
        if (level) classes.push('lvl', `lvl-${level.toLowerCase()}`);
        if (sel && i >= Math.min(sel.start, sel.end) && i <= Math.max(sel.start, sel.end)) classes.push('sel');
        const entry = mark && state.byKey.get(mark.key);
        const title = entry ? `${entry.word}: ${entry.meaning || 'saved'}` : level ? globalThis.LVLevels.describeLevel(level) : null;
        fragment.append(h('span', { class: classes.join(' '), 'data-i': i, title }, token.raw));
      });
      return fragment;
    }

    function renderLine() {
      if (!ui.bar) return;
      const line = practising() ? null : state.line;
      ui.bar.classList.toggle('empty', !line);
      ui.box.classList.toggle('empty', !line);
      // Blurred for listening practice, until the mouse is on the bar or a word is being saved.
      ui.bar.classList.toggle('blurred', !!settings.blurSubtitles && !state.formOpen && !state.selection);
      for (const button of [ui.prev, ui.next]) button.disabled = !state.cues.length;
      if (!line) return ui.bar.replaceChildren();
      const fragment = wordSpans(line.tokens, state.selection);
      const translation = translationFor(line);
      const problem = !translation && translationLang() && state.translationProblem;
      const under = translation ? h('div', { class: 'trans', lang: settings.meaningLang }, translation) : problem ? h('div', { class: 'trans problem' }, problem) : null;
      // Without a translation only the line is shown: replaceChildren(null) would write the word "null".
      ui.bar.replaceChildren(...[h('div', { class: 'line' }, fragment), under].filter(Boolean));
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

    const loadShared = Video.once(async () => {
      shared = await Video.loadSaveForm({ exampleLabel: 'Example from the lecture', onClose: onFormClosed, onSaved: (_result, message, kind) => toast(message, kind) });
      ui.root?.prepend(h('style', null, shared.css));
      ui.formSlot?.append(shared.form.el);
      return shared;
    });

    /** The example: the line itself, or the full sentence across neighbouring lines of the subtitle file. */
    function exampleFor(line, sel, textTools) {
      if (line.index < 0) return Video.cleanExample(line.text);
      return Video.sentenceAround({ cues: state.cues, index: line.index, line, from: Math.min(sel.start, sel.end), to: Math.max(sel.start, sel.end), textTools });
    }

    const sourceUrl = (seconds) => site.sourceUrl(Math.max(0, Math.floor(seconds)));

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
      api.form.open({ term, example: exampleFor(line, sel, api.textTools), context: Video.contextAround(state.cues, line.index), source: sourceUrl(line.start) });
      look.placeForm();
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

    /*
     * The LingoLens keys, as on YouTube (keyListener in video-shared.js), when "lectureKeys" is on.
     * It is off at first, so the site's own keys stay as they are until the learner chooses otherwise.
     */
    async function toggleSetting(key) {
      const next = { ...settings, [key]: !settings[key] };
      Video.settingToast(key, next, toast);
      await saveSettings(next);
    }
    window.addEventListener(
      'keydown',
      Video.keyListener({
        enabled: () => !!settings.lectureKeys && !!settings[site.setting] && !!state.video && !!ui.host?.isConnected,
        skip: site.keepKeys || [],
        practice: () => practice,
        stepLine,
        togglePractice,
        toggleSetting,
        stepTextSize,
      }),
      true
    );

    /* While the learner types in the form, the site's own keys (space to play, arrows to seek) must not react. */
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
    window.addEventListener('mouseup', onScriptUp, true);

    /*
     * A self check for problem reports. When a lecture has played for half a minute and no subtitle
     * line was ever found, the bar notes what it saw, once per lecture, for "Copy diagnostics" on the
     * Help page: only counts and yes or no answers, never a link or any text of the lecture.
     */
    const SELF_CHECK_SECONDS = 30;
    const selfCheck = { path: '', played: 0, last: 0, done: new Set() };
    function checkForSubtitles() {
      const video = state.video;
      const path = location.pathname;
      if (!video || video.paused || selfCheck.done.has(path) || state.linePath === path) return;
      if (selfCheck.path !== path) Object.assign(selfCheck, { path, played: 0, last: video.currentTime });
      const step = video.currentTime - selfCheck.last;
      selfCheck.last = video.currentTime;
      if (step > 0 && step < 2) selfCheck.played += step; // a jump does not count as playing
      if (selfCheck.played < SELF_CHECK_SECONDS) return;
      selfCheck.done.add(path);
      const here = state.tracks.filter((t) => t.path === path);
      const seen = [
        `player matched: ${video.closest(PLAYER) ? 'yes' : 'no'}`,
        `subtitle files read: ${here.length}`,
        `subtitle files offered: ${state.captionList.length}`,
        `track elements: ${video.querySelectorAll('track').length}`,
        `text tracks: ${(video.textTracks || []).length}`,
        `site subtitles on screen: ${document.querySelector(site.nativeCaptions) ? 'yes' : 'no'}`,
        `subtitles from the site script: ${state.captionsFromSite ? 'yes' : 'no'}`,
      ];
      chrome.runtime.sendMessage({ type: 'LOG_ERROR', where: `${site.name} subtitles`, message: `No subtitle line after ${SELF_CHECK_SECONDS} seconds of playing (${seen.join(', ')})` }).catch(() => {});
    }

    /* ---------- follow the site's page changes (each lecture is loaded without a page reload) ---------- */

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
      if (state.formOpen) look.placeForm(); // the player may have changed size
      if (state.video) readVideoTracks(state.video);
      if (state.video && !state.video.paused) updateLine();
      checkForSubtitles();
    }, 250);

    site.connect?.({
      addTrack,
      setCaptionList(captions) {
        state.captionsFromSite = true;
        setCaptionList(captions);
      },
    });
  }

  globalThis.LVVideoBar = { start };
})();
