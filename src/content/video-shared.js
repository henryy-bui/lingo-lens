/*
 * What the YouTube and Udemy subtitle bars have in common (classic script, sets globalThis.LVVideo).
 *
 * Both pages show a line of clickable words, mark the saved and the harder ones, and load the
 * save form, the practice panel and the "Words to learn" list as modules on first use. The parts
 * that are the same on both pages live here, so a fix reaches both. Everything that depends on
 * the player of one site stays in youtube.js and udemy.js.
 * Loaded after common.js and levels.js, and before the script of the page.
 */
(() => {
  'use strict';

  if (globalThis.LVVideo) return;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const SVG_TAGS = new Set(['svg', 'path', 'rect', 'circle', 'g']);

  /** False once the extension was updated or turned off, when this script can no longer reach it. */
  function isAlive() {
    try {
      return !!chrome.runtime?.id;
    } catch {
      return false;
    }
  }

  /** Builds an element with DOM calls only (YouTube enforces Trusted Types, so never innerHTML). */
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

  /** The words of a subtitle line: `raw` as shown, `norm` for matching. */
  const tokenize = (text) =>
    text
      .split(' ')
      .filter(Boolean)
      .map((raw) => ({ raw, norm: globalThis.LV.cleanToken(raw).toLowerCase() }));

  /** For each word of a line, the saved term it belongs to, or null. A phrase marks all its words. */
  function knownMarks(tokens, phraseIndex) {
    const norms = tokens.map((t) => t.norm);
    const marks = new Array(tokens.length).fill(null);
    for (let i = 0; i < tokens.length; i++) {
      const match = globalThis.LV.matchTermAt(norms, i, phraseIndex);
      if (!match) continue;
      for (let k = 0; k < match.length; k++) marks[i + k] = { key: match.key, first: k === 0, last: k === match.length - 1 };
      i += match.length - 1;
    }
    return marks;
  }

  /**
   * The CEFR level to mark on a word the learner has not saved, when "Mark harder words" is on
   * (`from` is the lowest level to mark). A capitalised word in the middle of a line is most
   * likely a name, so it is left alone.
   */
  function levelFor(tokens, i, from) {
    const levels = globalThis.LVLevels;
    if (!from || !levels) return ''; // until loadLevels() has brought the word list
    const raw = String(tokens[i].raw || '');
    if (raw.length < 3) return '';
    const startsSentence = i === 0 || /[.!?]["”’)]?$/.test(tokens[i - 1].raw);
    if (!startsSentence && /^\p{Lu}/u.test(raw)) return '';
    const level = levels.levelOf(tokens[i].norm);
    return level && levels.LEVELS.indexOf(level) >= levels.LEVELS.indexOf(from) ? level : '';
  }

  /** True when the word, or the word it is a form of, is saved ("ran" when "run" is). */
  function isSavedWord(word, byKey, phraseIndex) {
    const norm = globalThis.LV.normalizeTerm(word);
    return !!norm && (byKey.has(norm) || !!globalThis.LV.matchTermAt(norm.split(' '), 0, phraseIndex));
  }

  const cleanExample = (text) => text.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();

  /**
   * The example for the words `from` to `to` of the line at `index`: the full sentence across the
   * neighbouring lines, because a long sentence is split over a few lines in the subtitles.
   */
  function sentenceAround({ cues, index, line, from, to, textTools }) {
    const before = [cues[index - 2]?.text, cues[index - 1]?.text].filter(Boolean);
    const after = [cues[index + 1]?.text, cues[index + 2]?.text].filter(Boolean);
    const offset = before.reduce((n, text) => n + text.length + 1, 0);
    const startInLine = line.tokens.slice(0, from).reduce((n, t) => n + t.raw.length + 1, 0);
    const endInLine = startInLine + line.tokens.slice(from, to + 1).map((t) => t.raw).join(' ').length;
    const joined = [...before, line.text, ...after].join(' ');
    return cleanExample(textTools.extractSentence(joined, offset + startInLine, offset + endInLine, 220)) || cleanExample(line.text);
  }

  /** The subtitle lines before and after the line at `index`, so an AI translation can fit the context. */
  function contextAround(cues, index) {
    const text = (from, to) => cleanExample(cues.slice(Math.max(0, from), to).map((cue) => cue.text).join(' '));
    return index < 0 ? { title: document.title } : { title: document.title, before: text(index - 8, index).slice(-700), after: text(index + 1, index + 9).slice(0, 700) };
  }

  /**
   * Wraps a loader so it runs once: later calls get the same promise, and a failed load can be
   * tried again. `reloadHint` is the message when the extension is gone, and `onGone` runs then.
   */
  function once(load, { reloadHint, onGone } = {}) {
    let loading = null;
    return () => {
      if (loading) return loading;
      if (!isAlive()) {
        onGone?.();
        return Promise.reject(new Error(reloadHint || 'LingoLens was updated. Please reload this page.'));
      }
      loading = load().catch((err) => {
        loading = null;
        throw err;
      });
      return loading;
    };
  }

  const asset = (path) => chrome.runtime.getURL(path);

  /**
   * The CEFR word list (138 KB), loaded only when "Mark harder words" is on, so a video page
   * without the marks never pays for it. Resolves once globalThis.LVLevels is there.
   */
  const loadLevels = once(() => Promise.all([import(asset('src/shared/cefr-data.js')), import(asset('src/shared/levels.js'))]));

  /* ---------- the size and the place of the subtitle bar (the same settings on every site) ---------- */

  const TEXT_SIZES = [70, 80, 90, 100, 115, 130, 150, 175];
  const MARGIN = 8;
  /** With this much room above the bar, in pixels, the save form opens there. */
  const FORM_ROOM = 360;
  /** Room kept free under the save form for the player controls. */
  const CONTROLS = 56;

  /**
   * The text size of the bar, and its place on the video. The place is kept as a share of the
   * player (subtitleLift up from the usual place, subtitleShift right of the centre, or left when
   * negative), so it fits every player size, and the bar always stays on the video. The learner
   * moves the bar by dragging its grip (bindGrip), and a double click on the grip puts it back.
   *   target()                     the element that gets --lv-lift and --lv-shift
   *   area()                       the player around the video
   *   bar()                        the bar itself
   *   settings()                   the current settings; save(next) stores new ones
   *   liftRoom(height, barHeight)  the highest the bar may be lifted on this site's player
   *   topGap                       room kept free above the bar while it is dragged
   *   slot()                       the element around the save form, placed by placeForm
   *   canMove()                    false while the save form is open
   *   onMoving(moving)             the bar starts or stops moving
   *   toast(text, kind)            a short message on the video
   */
  function barLook({ target, area, bar, settings, save, liftRoom, topGap = MARGIN, slot, canMove = () => true, onMoving = () => {}, toast }) {
    let moving = null;
    const current = (name) => parseFloat(target()?.style.getPropertyValue(name)) || 0;

    function setPosition(lift, shift) {
      const el = target();
      if (!el) return;
      for (const [name, value] of [['--lv-lift', lift], ['--lv-shift', shift]]) {
        const px = `${Math.round(value)}px`;
        if (el.style.getPropertyValue(name) !== px) el.style.setProperty(name, px);
      }
    }

    /** The saved place in pixels: lifted from the usual place, and moved right (or left when negative) of the centre. */
    function savedPosition() {
      const liftShare = Number(settings().subtitleLift) || 0;
      const shiftShare = Number(settings().subtitleShift) || 0;
      const player = area();
      const box = bar();
      if (!player || !box || (liftShare <= 0 && !shiftShare)) return { lift: 0, shift: 0 };
      const { clientWidth: width, clientHeight: height } = player;
      const maxShift = Math.max(0, (width - box.offsetWidth) / 2 - MARGIN);
      return {
        lift: Math.max(0, Math.min(liftShare * height, liftRoom(height, box.offsetHeight))),
        shift: Math.max(-maxShift, Math.min(maxShift, shiftShare * width)),
      };
    }

    /** Puts the bar in its saved place, unless the learner is moving it. */
    function place() {
      if (moving) return;
      const { lift, shift } = savedPosition();
      setPosition(lift, shift);
    }

    /**
     * Fits the open save form on the video while the bar stays in its place: above the bar when
     * there is room, otherwise on the side with the most room.
     */
    function placeForm() {
      const el = slot();
      const player = area();
      const form = el?.querySelector(':scope > :not([hidden])');
      if (!form || !player) return;
      const around = player.getBoundingClientRect();
      const rect = bar().getBoundingClientRect();
      const above = rect.top - around.top - 2 * MARGIN;
      const below = around.bottom - rect.bottom - 2 * MARGIN - CONTROLS;
      const under = above < FORM_ROOM && below > above;
      const centre = (rect.left + rect.right) / 2;
      const half = form.offsetWidth / 2 + MARGIN;
      const inside = Math.max(around.left + half, Math.min(around.right - half, centre));
      el.classList.toggle('below', under);
      el.style.setProperty('--lv-form-h', `${under ? below : above}px`);
      el.style.setProperty('--lv-form-x', `${inside - centre}px`);
    }

    function onDown(event) {
      const player = area();
      const box = bar();
      if (event.button !== 0 || !canMove() || !player || !box) return;
      event.preventDefault();
      const around = player.getBoundingClientRect();
      const rect = box.getBoundingClientRect();
      const startLift = current('--lv-lift');
      const startShift = current('--lv-shift');
      moving = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startLift,
        startShift,
        maxLift: startLift + Math.max(0, rect.top - around.top - topGap),
        minShift: startShift - Math.max(0, rect.left - around.left - MARGIN),
        maxShift: startShift + Math.max(0, around.right - rect.right - MARGIN),
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      onMoving(true);
    }

    function onMove(event) {
      if (!moving || event.pointerId !== moving.pointerId) return;
      setPosition(
        Math.max(0, Math.min(moving.maxLift, moving.startLift + moving.startY - event.clientY)),
        Math.max(moving.minShift, Math.min(moving.maxShift, moving.startShift + event.clientX - moving.startX))
      );
    }

    function onUp(event) {
      const move = moving;
      if (!move || event.pointerId !== move.pointerId) return;
      moving = null;
      onMoving(false);
      const lift = current('--lv-lift');
      const shift = current('--lv-shift');
      if (Math.abs(lift - move.startLift) < 2 && Math.abs(shift - move.startShift) < 2) return;
      const player = area();
      save({
        ...settings(),
        subtitleLift: Number((lift / (player?.clientHeight || 1)).toFixed(4)),
        subtitleShift: Number((shift / (player?.clientWidth || 1)).toFixed(4)),
      });
    }

    function reset() {
      if (!(Number(settings().subtitleLift) > 0) && !Number(settings().subtitleShift)) return;
      setPosition(0, 0);
      toast('The subtitles are back in their usual place', 'info');
      save({ ...settings(), subtitleLift: 0, subtitleShift: 0 });
    }

    /** Makes the subtitle text one step bigger (+1) or smaller (-1). */
    function stepTextSize(direction) {
      const now = Number(settings().subtitleSize) || 100;
      const size = direction > 0 ? TEXT_SIZES.find((n) => n > now) : [...TEXT_SIZES].reverse().find((n) => n < now);
      if (!size) return toast(`Subtitle text is already at its ${direction > 0 ? 'largest' : 'smallest'} size`, 'info');
      toast(`Subtitle text size ${size}%`, 'info');
      save({ ...settings(), subtitleSize: size });
    }

    function bindGrip(grip) {
      grip.addEventListener('pointerdown', onDown);
      grip.addEventListener('pointermove', onMove);
      grip.addEventListener('pointerup', onUp);
      grip.addEventListener('pointercancel', onUp);
      grip.addEventListener('dblclick', reset);
    }

    return { place, placeForm, bindGrip, stepTextSize, isMoving: () => !!moving };
  }

  /* ---------- the LingoLens keys on a video page ---------- */

  const SETTING_LABELS = { autoPause: 'Auto pause', dualSubtitles: 'Translated subtitles', blurSubtitles: 'Blurred subtitles' };

  const isEditable = (target) => !!target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

  /**
   * The keydown listener for the LingoLens keys: A, S and D play the line before, the line again
   * and the next line (or move through the practice panel while it is open), P opens practice,
   * Q switches auto pause on or off, H the translation, and + and - change the text size.
   * A key stays with the site when it comes with Ctrl, Alt or Cmd, while the learner types, or
   * when the site uses it itself (`skip`, such as S for Skip intro on Netflix).
   *   enabled()          whether the keys work on this page now
   *   practice()         the practice panel, or null before it was first opened
   *   stepLine(dir), togglePractice(), toggleSetting(key), stepTextSize(dir)
   *   onGone()           LingoLens was updated or removed while the page was open
   */
  function keyListener({ enabled, skip = [], practice, stepLine, togglePractice, toggleSetting, stepTextSize, onGone }) {
    const practising = () => !!practice()?.isOpen();
    const actions = {
      a: () => (practising() ? practice().step(-1) : stepLine(-1)),
      s: () => (practising() ? practice().replay() : stepLine(0)),
      d: () => (practising() ? practice().step(1) : stepLine(1)),
      p: () => togglePractice(),
      q: () => toggleSetting('autoPause'),
      h: () => toggleSetting('dualSubtitles'),
      '+': () => stepTextSize(1),
      '=': () => stepTextSize(1),
      '-': () => stepTextSize(-1),
      _: () => stepTextSize(-1),
    };
    return (event) => {
      if (!isAlive()) return onGone?.();
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || !enabled()) return;
      const key = String(event.key).toLowerCase();
      if (key === 'p' && event.shiftKey) return; // Shift+P is the previous video on YouTube
      const action = actions[key];
      if (!action || skip.includes(key) || isEditable(event.composedPath()[0])) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      action();
    };
  }

  /** A message for a setting switched by its key ("Auto pause on"), and a hint when a translation needs a language. */
  function settingToast(key, settings, toast) {
    if (SETTING_LABELS[key]) toast(`${SETTING_LABELS[key]} ${settings[key] ? 'on' : 'off'}`, 'info');
    if (key === 'dualSubtitles' && settings.dualSubtitles && (settings.meaningLang || 'en') === 'en') {
      toast('Choose your language in the LingoLens popup to see translated subtitles.', 'info');
    }
  }

  /** The shared save form: `{ form, textTools, css }`. */
  async function loadSaveForm({ exampleLabel, onClose, onSaved }) {
    const [formModule, storeModule, textTools, css] = await Promise.all([
      import(asset('src/ui/save-form.js')),
      import(asset('src/ui/vocab-store.js')),
      import(asset('src/shared/text-tools.js')),
      fetch(asset('src/ui/save-form.css')).then((res) => res.text()),
    ]);
    const store = storeModule.createVocabStore();
    await store.ready;
    const form = formModule.createSaveForm({ store, exampleLabel, onClose, onSaved });
    return { form, textTools, css };
  }

  /** The "Words to learn" list: `{ list, suggest, css }`. */
  async function loadLearnList({ onJump, sourceFor }) {
    const [listModule, suggest] = await Promise.all([import(asset('src/ui/learn-list.js')), import(asset('src/shared/suggest.js'))]);
    const list = listModule.createLearnList({ formatAt: globalThis.LVCaptions.formatTime, jumpTitle: 'Play from here', onJump, sourceFor });
    return { list, suggest, css: listModule.LEARN_CSS };
  }

  /** The practice panel for dictation and shadowing, with its `css`. */
  async function loadPracticePanel({ getVideo, onClose, seek }) {
    const module = await import(asset('src/ui/line-practice.js'));
    return { ...module.createLinePractice({ getVideo, onClose, seek }), css: module.PRACTICE_CSS };
  }

  /**
   * Light or dark colours for the panels on a video page, from "Appearance" in the popup. With
   * "Match my computer" the panels follow the site when it has a theme of its own (siteDark() says
   * whether the site is dark, as on YouTube), and the computer's theme otherwise.
   * current() is 'light' or 'dark'; paint(...elements) writes it as data-lv-theme, which the
   * panel styles and the save form inside them follow. onChange runs when the answer changes,
   * and refresh() looks again (after the site changed its own theme).
   */
  function themeFollower({ siteDark, onChange } = {}) {
    const media = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
    let setting = 'auto';
    let last = '';
    const current = () => {
      if (setting === 'light' || setting === 'dark') return setting;
      const site = siteDark?.();
      return (typeof site === 'boolean' ? site : !!media?.matches) ? 'dark' : 'light';
    };
    const refresh = () => {
      const now = current();
      if (now === last) return;
      last = now;
      onChange?.(now);
    };
    const read = (settings) => {
      setting = settings?.theme || 'auto';
      refresh();
    };
    last = current();
    chrome.storage.sync.get('settings').then(({ settings }) => read(settings), () => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (isAlive() && area === 'sync' && changes.settings) read(changes.settings.newValue);
    });
    media?.addEventListener('change', refresh);
    const paint = (...elements) => {
      for (const el of elements) if (el) el.dataset.lvTheme = current();
    };
    return { current, paint, refresh };
  }

  /** A short message in the element `getEl()` returns, hidden again after `ms`. */
  function toaster(getEl, ms) {
    let timer = 0;
    return (message, kind = 'ok') => {
      const el = getEl();
      if (!el) return;
      el.textContent = message;
      el.className = `toast ${kind}`;
      el.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(() => (el.hidden = true), ms);
    };
  }

  /**
   * The next lines to translate, as [from, to): the lines not done yet that start at the line on
   * show, because the learner reads those next. When everything after it is done, the lines just
   * before it follow, nearest first. Returns null when every line is done.
   */
  function nextChunk(done, current, size) {
    const count = done.length;
    if (!count) return null;
    const here = Math.max(0, Math.min(Number.isFinite(current) ? current : 0, count - 1));
    for (let from = here; from < count; from++) {
      if (done[from]) continue;
      let to = from;
      while (to < count && !done[to] && to - from < size) to++;
      return [from, to];
    }
    for (let last = here - 1; last >= 0; last--) {
      if (done[last]) continue;
      let from = last + 1;
      while (from > 0 && !done[from - 1] && last + 1 - from < size) from--;
      return [from, last + 1];
    }
    return null;
  }

  /**
   * Translates the lines of a video a few dozen at a time, starting with the line on show instead
   * of the first line, and looks again where the learner is before each request, so a jump in the
   * video is followed. A small first request brings the line on show quickly.
   *   done: one true or false per line, changed here. current(): the index of the line on show.
   *   translate(from, to): resolves with the translations of those lines. apply(from, texts): shows them.
   *   alive(): false once these lines are no longer wanted (another video or language).
   * Resolves true when every line is done and false when it was stopped. Rejects when a request fails.
   */
  async function translateNearFirst({ done, current, translate, apply, alive, size = 40, firstSize = 12 }) {
    let limit = firstSize;
    for (;;) {
      if (!alive()) return false;
      const chunk = nextChunk(done, current(), limit);
      if (!chunk) return true;
      const [from, to] = chunk;
      const texts = await translate(from, to);
      if (!alive()) return false;
      apply(from, texts);
      for (let i = from; i < to; i++) done[i] = true;
      limit = size;
    }
  }

  globalThis.LVVideo = { isAlive, h, tokenize, knownMarks, levelFor, loadLevels, barLook, keyListener, settingToast, isEditable, isSavedWord, cleanExample, sentenceAround, contextAround, once, loadSaveForm, loadLearnList, loadPracticePanel, themeFollower, toaster, nextChunk, translateNearFirst };
})();
