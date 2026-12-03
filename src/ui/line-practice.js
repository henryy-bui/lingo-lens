/*
 * The practice panel: dictation and shadowing with the subtitle lines of a video.
 *
 *   Dictation  the line plays with the subtitles hidden, the learner types what they heard and
 *              sees each word marked as right, close, wrong or missed.
 *   Shadowing  the line plays, the learner says it aloud, and the browser's speech recognition
 *              shows which words came through clearly.
 *
 * Shared by YouTube and Udemy, which load it on demand and put `el` in their own shadow root,
 * with PRACTICE_CSS. The panel plays each line itself and pauses the video at its end. The host
 * hides its subtitles while the panel is open, so the answer is not on screen.
 */
import { h, icon } from './dom.js';
import { VERDICT_TEXT, addToSession, bestAttempt, compareLine, firstLetters, hasWords, nextPracticeIndex, verdictFor } from '../shared/line-practice.js';

export const PRACTICE_CSS = `
.lp { width: 560px; max-width: calc(100vw - 24px); padding: 10px 14px 12px; border-radius: 12px; background: #ffffff; color: #111111; box-shadow: 0 12px 36px rgba(15, 23, 42, 0.28); font: 14px/1.45 Aptos, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; text-align: left; box-sizing: border-box; pointer-events: auto; }
.lp *, .lp *::before, .lp *::after { box-sizing: border-box; }
.lp [hidden] { display: none !important; }
.lp-head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.lp-tabs { display: flex; gap: 2px; padding: 2px; border-radius: 999px; background: #f3f4f6; }
.lp-tab { padding: 4px 12px; border: 0; border-radius: 999px; background: transparent; color: #374151; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.lp-tab[aria-pressed="true"] { background: #ffffff; color: #111111; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.15); }
.lp-tab:disabled { opacity: 0.45; cursor: default; }
.lp-where { flex: 1; color: #4b5563; font-size: 12.5px; text-align: right; }
.lp-icon { flex: none; display: grid; place-items: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: #374151; cursor: pointer; }
.lp-icon:hover:not(:disabled) { background: #f3f4f6; color: #111111; }
.lp-icon:disabled { opacity: 0.35; cursor: default; }
.lp-play { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; }
.lp-btn { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border: 1px solid #d1d5db; border-radius: 999px; background: #ffffff; color: #111111; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.lp-btn:hover:not(:disabled) { background: #f3f4f6; }
.lp-btn:disabled { opacity: 0.5; cursor: default; }
.lp-btn[aria-pressed="true"] { border-color: #4f46e5; background: #eef2ff; color: #312e81; }
.lp-btn.primary { border-color: #4f46e5; background: #4f46e5; color: #ffffff; }
.lp-btn.primary:hover:not(:disabled) { background: #4338ca; }
.lp-btn.listening { border-color: #b91c1c; background: #b91c1c; color: #ffffff; }
.lp-spacer { flex: 1; }
.lp-row { display: flex; align-items: center; gap: 8px; }
.lp-input { flex: 1; min-width: 0; padding: 8px 10px; border: 1px solid #d1d5db; border-radius: 10px; background: #ffffff; color: #111111; font: inherit; font-size: 15px; }
.lp-input:focus { outline: none; border-color: #4f46e5; box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.18); }
.lp-links { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 6px; }
.lp-link { padding: 0; border: 0; background: none; color: #4338ca; font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.lp-link:hover { text-decoration: underline; }
.lp-note { margin: 6px 0 0; color: #374151; font-size: 13px; }
.lp-hint { margin: 6px 0 0; color: #111111; font: 14px/1.6 ui-monospace, "Cascadia Mono", Consolas, monospace; overflow-wrap: anywhere; }
.lp-line { margin: 0 0 8px; color: #111111; font-size: 17px; line-height: 1.5; }
.lp-line.hidden-line { color: #6b7280; font-size: 13.5px; font-style: italic; }
.lp-result { margin-top: 10px; padding-top: 8px; border-top: 1px solid #eef0f3; }
.lp-verdict { display: flex; align-items: baseline; gap: 10px; margin: 0 0 6px; font-size: 13.5px; }
.lp-score { font-size: 18px; font-weight: 700; }
.lp-verdict.perfect .lp-score, .lp-verdict.great .lp-score { color: #166534; }
.lp-verdict.good .lp-score { color: #92400e; }
.lp-verdict.retry .lp-score { color: #991b1b; }
.lp-words { margin: 0; font-size: 17px; line-height: 2.1; }
.lp-w { padding: 1px 3px; border-radius: 5px; }
.lp-w.right { background: #dcfce7; color: #14532d; }
.lp-w.close { background: #fef3c7; color: #78350f; }
.lp-w.wrong { background: #fee2e2; color: #7f1d1d; }
.lp-w.missed { color: #991b1b; text-decoration: underline dotted 2px; text-underline-offset: 4px; }
.lp-w rt { color: #4b5563; font-size: 11.5px; text-decoration: line-through; }
.lp-extra, .lp-heard { margin: 4px 0 0; color: #374151; font-size: 13px; }
.lp-extra s { color: #7f1d1d; }
.lp-problem { margin: 6px 0 0; color: #991b1b; font-size: 13px; }
.lp-foot { display: flex; align-items: center; gap: 8px; margin-top: 10px; color: #4b5563; font-size: 12.5px; }
.lp-keys { flex: 1; }
`;

const ICONS = {
  close: 'M6 6l12 12M18 6L6 18',
  prev: 'M15 6l-6 6 6 6',
  next: 'M9 6l6 6-6 6',
  play: 'M8 5v14l11-7z',
  mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3',
};

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;

const SPEAK_PROBLEMS = {
  'not-allowed': 'LingoLens needs your microphone to hear you. Please allow the microphone for this site and try again.',
  'service-not-allowed': 'LingoLens needs your microphone to hear you. Please allow the microphone for this site and try again.',
  'audio-capture': 'No microphone was found. Please connect one and try again.',
  'no-speech': 'I did not hear anything. Please try again and say the line clearly.',
  network: 'Speech recognition is not available right now. It needs an internet connection, and some browsers such as Brave do not offer it.',
  'language-not-supported': 'Speech recognition for English is not available in this browser.',
};

const SLOW_RATE = 0.75;
const LEAD_IN = 0.05; // start a moment early, so the first sound is not cut
const STORE_KEY = 'linePractice';

const percent = (score) => `${Math.round(score * 100)}%`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * getVideo(): the video element. onClose(): called after the panel closes.
 * Returns { el, open({ lines, index }), close(), isOpen(), goTo(index), step(direction), replay(),
 *           toggleListening(), handleKey(event) }.
 * lines are [{ start, end, text }] in seconds, one per sentence.
 */
export function createLinePractice({ getVideo, onClose }) {
  const s = {
    open: false,
    lines: [],
    index: -1,
    mode: 'dictation',
    slow: false,
    rate: 1, // the learner's own speed, put back when the panel closes
    hint: false,
    shown: false, // dictation: the learner chose to see the line
    hideLine: false, // shadowing: say the line without reading it
    result: null, // { result, attempt }
    checkedValue: null,
    problem: '',
    listening: null, // the speech recognition while it listens
    watch: 0, // animation frame that pauses the video at the end of the line
    session: null,
  };

  chrome.storage.local.get(STORE_KEY).then(
    (saved) => {
      const value = saved?.[STORE_KEY] || {};
      if (value.mode === 'shadowing' && Recognition) s.mode = 'shadowing';
      s.slow = !!value.slow;
      s.hideLine = !!value.hideLine;
      if (s.open) render();
    },
    () => {}
  );
  const remember = () => chrome.storage.local.set({ [STORE_KEY]: { mode: s.mode, slow: s.slow, hideLine: s.hideLine } }).catch(() => {});

  /* ---------- the panel ---------- */

  const tab = (mode, label, title) => h('button', { class: 'lp-tab', type: 'button', 'data-mode': mode, title, onclick: () => setMode(mode) }, label);
  const tabs = {
    dictation: tab('dictation', 'Dictation', 'Type what you hear'),
    shadowing: tab('shadowing', 'Shadowing', Recognition ? 'Say the line after the video' : 'Your browser has no speech recognition, so shadowing is not available here.'),
  };
  if (!Recognition) tabs.shadowing.disabled = true;
  const where = h('span', { class: 'lp-where' });
  const prevBtn = h('button', { class: 'lp-icon', type: 'button', title: 'Previous line (A)', 'aria-label': 'Previous line', onclick: () => step(-1) }, icon(ICONS.prev));
  const nextBtn = h('button', { class: 'lp-icon', type: 'button', title: 'Next line (D)', 'aria-label': 'Next line', onclick: () => step(1) }, icon(ICONS.next));
  const closeBtn = h('button', { class: 'lp-icon', type: 'button', title: 'Close practice (Esc)', 'aria-label': 'Close practice', onclick: () => close() }, icon(ICONS.close));

  const replayBtn = h('button', { class: 'lp-btn', type: 'button', title: 'Play the line again (S, or the up arrow while typing)', onclick: () => replay() }, icon(ICONS.play, 14), 'Play the line');
  const slowBtn = h('button', { class: 'lp-btn', type: 'button', title: 'Play the line at three quarters of the speed', onclick: toggleSlow }, 'Slower');
  const playing = h('span', { class: 'lp-note', style: 'margin: 0' });

  // Dictation
  const input = h('input', { class: 'lp-input', type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: 'Type what you hear, then press Enter', 'aria-label': 'What you hear' });
  const checkBtn = h('button', { class: 'lp-btn primary', type: 'button', onclick: () => submit() }, 'Check');
  const hintBtn = h('button', { class: 'lp-link', type: 'button', onclick: () => ((s.hint = !s.hint), render(), input.focus()) });
  const showBtn = h('button', { class: 'lp-link', type: 'button', onclick: () => ((s.shown = !s.shown), render()) });
  const hintText = h('p', { class: 'lp-hint' });
  const shownText = h('p', { class: 'lp-hint', style: 'font-family: inherit; font-size: 15px' });
  const dictation = h('div', null, h('div', { class: 'lp-row' }, input, checkBtn), h('div', { class: 'lp-links' }, hintBtn, showBtn), hintText, shownText);

  // Shadowing
  const lineText = h('p', { class: 'lp-line' });
  const micBtn = h('button', { class: 'lp-btn primary', type: 'button', title: 'Say the line (M)', onclick: () => toggleListening() }, icon(ICONS.mic, 14), h('span', null, 'Say the line'));
  const hideBtn = h('button', { class: 'lp-link', type: 'button', onclick: () => ((s.hideLine = !s.hideLine), remember(), render()) });
  const shadowNote = h('p', { class: 'lp-note' }, 'Listen to the line, then press Say the line and repeat it in the same rhythm. The first time, your browser asks to use the microphone on this site.');
  const shadowing = h('div', null, lineText, h('div', { class: 'lp-row' }, micBtn, h('span', { class: 'lp-spacer' }), hideBtn), shadowNote);

  // Result
  const verdict = h('p', { class: 'lp-verdict' });
  const words = h('p', { class: 'lp-words' });
  const extra = h('p', { class: 'lp-extra' });
  const heard = h('p', { class: 'lp-heard' });
  const againBtn = h('button', { class: 'lp-btn', type: 'button', onclick: () => tryAgain() }, 'Try again');
  const goNextBtn = h('button', { class: 'lp-btn primary', type: 'button', onclick: () => step(1) }, 'Next line');
  const resultBox = h('div', { class: 'lp-result', 'aria-live': 'polite' }, verdict, words, extra, heard, h('div', { class: 'lp-row', style: 'margin-top: 8px' }, againBtn, goNextBtn));
  const problem = h('p', { class: 'lp-problem', role: 'alert' });

  const keys = h('span', { class: 'lp-keys' });
  const sessionText = h('span');

  const el = h(
    'section',
    { class: 'lp', role: 'dialog', 'aria-label': 'Practise with the subtitles', hidden: true },
    h('div', { class: 'lp-head' }, h('div', { class: 'lp-tabs' }, tabs.dictation, tabs.shadowing), where, prevBtn, nextBtn, closeBtn),
    h('div', { class: 'lp-play' }, replayBtn, slowBtn, playing),
    dictation,
    shadowing,
    problem,
    resultBox,
    h('div', { class: 'lp-foot' }, keys, sessionText)
  );
  // Keep the page's own shortcuts (play, seek, captions) away from the learner's typing.
  for (const type of ['keydown', 'keyup', 'keypress']) el.addEventListener(type, (event) => event.stopPropagation());
  el.addEventListener('keydown', handleKey);
  input.addEventListener('input', () => {
    if (s.problem) {
      s.problem = '';
      render();
    }
  });

  const line = () => s.lines[s.index] || null;

  function render() {
    if (!s.open) return;
    const current = line();
    const dict = s.mode === 'dictation';
    for (const [mode, button] of Object.entries(tabs)) button.setAttribute('aria-pressed', String(mode === s.mode));
    where.textContent = current ? `Line ${s.index + 1} of ${s.lines.length}` : '';
    prevBtn.disabled = nextPracticeIndex(s.lines, s.index, -1) < 0;
    nextBtn.disabled = goNextBtn.disabled = nextPracticeIndex(s.lines, s.index, 1) < 0;
    slowBtn.setAttribute('aria-pressed', String(s.slow));
    playing.textContent = s.watch ? 'Playing' : '';

    dictation.hidden = !dict;
    hintBtn.textContent = s.hint ? 'Hide the hint' : 'Show a hint';
    hintText.textContent = s.hint && current ? firstLetters(current.text) : '';
    hintText.hidden = !hintText.textContent;
    showBtn.textContent = s.shown ? 'Hide the line' : 'Show the line';
    shownText.textContent = s.shown && current ? current.text : '';
    shownText.hidden = !shownText.textContent;

    shadowing.hidden = dict;
    lineText.className = s.hideLine ? 'lp-line hidden-line' : 'lp-line';
    lineText.textContent = s.hideLine ? 'The line is hidden. Listen and repeat what you hear.' : current?.text || '';
    hideBtn.textContent = s.hideLine ? 'Show the line' : 'Hide the line';
    micBtn.classList.toggle('listening', !!s.listening);
    micBtn.lastChild.textContent = s.listening ? 'Listening, press to stop' : 'Say the line';
    shadowNote.hidden = !!s.result;

    problem.textContent = s.problem;
    problem.hidden = !s.problem;
    renderResult();

    keys.textContent = dict ? 'Enter checks, the up arrow plays the line again, Esc closes.' : 'M speaks, S plays the line again, A and D move between lines, Esc closes.';
    sessionText.textContent = s.session?.lines ? `This session: ${plural(s.session.lines, 'line')}, ${percent(s.session.average)} on average` : '';
  }

  function renderResult() {
    const shown = s.result;
    resultBox.hidden = !shown;
    if (!shown) return;
    const { result, attempt } = shown;
    const kind = verdictFor(result);
    verdict.className = `lp-verdict ${kind}`;
    verdict.replaceChildren(
      h('span', { class: 'lp-score' }, percent(result.score)),
      h('span', null, `${result.right} of ${plural(result.total, 'word')} right. ${VERDICT_TEXT[kind]}`)
    );
    words.replaceChildren(
      ...result.words.flatMap((word) => {
        const title = { right: null, close: `Nearly: you wrote "${word.got}"`, wrong: `In its place: "${word.got}"`, missed: 'Missed' }[word.status];
        const body = word.got ? h('ruby', null, word.text, h('rt', null, word.got)) : word.text;
        return [h('span', { class: `lp-w ${word.status}`, title }, body), word.sep];
      })
    );
    extra.replaceChildren();
    if (result.extra.length) extra.append('Not in the line: ', ...result.extra.flatMap((word, i) => [i ? ', ' : '', h('s', null, word)]));
    extra.hidden = !result.extra.length;
    heard.textContent = s.mode === 'shadowing' ? `I heard: "${attempt}"` : '';
    heard.hidden = !heard.textContent;
  }

  /* ---------- playing a line ---------- */

  function stopWatch() {
    cancelAnimationFrame(s.watch);
    s.watch = 0;
  }

  /** Plays the current line from its start and pauses the video at its end. */
  function replay() {
    const video = getVideo();
    const current = line();
    if (!video || !current) return;
    stopListening();
    stopWatch();
    video.playbackRate = s.slow ? Math.min(s.rate, SLOW_RATE) : s.rate;
    video.currentTime = Math.max(0, current.start - LEAD_IN);
    video.play().catch(() => {});
    const { start, end } = current;
    const follow = () => {
      if (!s.open) return stopWatch();
      const t = video.currentTime;
      // The learner moved the video somewhere else: stop following, but leave it playing.
      if (t < start - 1.5 || t > end + 1.5) {
        stopWatch();
        render();
        return;
      }
      if (t >= end || video.ended) {
        video.pause();
        stopWatch();
        render();
        return;
      }
      s.watch = requestAnimationFrame(follow);
    };
    s.watch = requestAnimationFrame(follow);
    render();
  }

  function toggleSlow() {
    s.slow = !s.slow;
    remember();
    replay();
  }

  /* ---------- moving between lines ---------- */

  function resetLine() {
    stopListening();
    s.result = null;
    s.checkedValue = null;
    s.hint = false;
    s.shown = false;
    s.problem = '';
    input.value = '';
  }

  /** Goes to a line (the next one with words, when that line has none) and plays it. */
  function goTo(index) {
    if (!s.open || !s.lines.length) return;
    let target = Math.min(s.lines.length - 1, Math.max(0, index));
    if (!hasWords(s.lines[target]?.text)) target = nextPracticeIndex(s.lines, target, 1);
    if (target < 0) target = nextPracticeIndex(s.lines, index, -1);
    if (target < 0) return;
    s.index = target;
    resetLine();
    replay();
    focusMain();
  }

  function step(direction) {
    const target = nextPracticeIndex(s.lines, s.index, direction);
    if (target >= 0) goTo(target);
  }

  function setMode(mode) {
    if (mode === s.mode || (mode === 'shadowing' && !Recognition)) return;
    s.mode = mode;
    remember();
    resetLine();
    render();
    focusMain();
  }

  function focusMain() {
    // Focus moves after the click that changed the line has finished.
    setTimeout(() => {
      if (!s.open) return;
      if (s.mode === 'dictation') input.focus({ preventScroll: true });
      else micBtn.focus({ preventScroll: true });
    }, 0);
  }

  function tryAgain() {
    resetLine();
    replay();
    focusMain();
  }

  /* ---------- checking an attempt ---------- */

  function showResult(attempt, result) {
    s.result = { attempt, result };
    s.session = addToSession(s.session, `${s.mode}|${s.index}`, result.score);
    render();
  }

  function submit() {
    const current = line();
    if (!current) return;
    const typed = input.value.trim();
    if (!typed) {
      s.problem = 'Type what you hear first. Press the up arrow to play the line again.';
      render();
      input.focus();
      return;
    }
    // Enter on an answer that was already checked moves on, so the learner can keep their hands on the keys.
    if (s.result && s.checkedValue === typed) {
      if (nextPracticeIndex(s.lines, s.index, 1) >= 0) step(1);
      return;
    }
    s.checkedValue = typed;
    s.problem = '';
    showResult(typed, compareLine(current.text, typed));
  }

  function stopListening() {
    if (!s.listening) return;
    const current = s.listening;
    s.listening = null;
    current.abort();
  }

  /** Listens once and lines up what was heard with the line. Pressing again stops listening. */
  function toggleListening() {
    const current = line();
    if (!Recognition || !current || s.mode !== 'shadowing') return;
    if (s.listening) {
      stopListening();
      render();
      return;
    }
    const video = getVideo();
    if (video && !video.paused) video.pause();
    stopWatch();
    const rec = new Recognition();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 5;
    s.listening = rec;
    s.result = null;
    s.problem = '';
    const index = s.index;
    let answered = false;

    rec.onresult = (event) => {
      if (s.listening !== rec || s.index !== index) return;
      answered = true;
      const alternatives = [...(event.results[0] || [])].map((alt) => alt.transcript);
      const best = bestAttempt(current.text, alternatives);
      if (best) showResult(best.text, best.result);
    };
    rec.onerror = (event) => {
      if (s.listening !== rec || event.error === 'aborted') return;
      answered = true;
      s.problem = SPEAK_PROBLEMS[event.error] || 'Speech recognition stopped unexpectedly. Please try again.';
    };
    rec.onend = () => {
      if (s.listening !== rec) return;
      s.listening = null;
      if (!answered) s.problem = SPEAK_PROBLEMS['no-speech'];
      render();
    };
    try {
      rec.start();
    } catch {
      s.listening = null;
      s.problem = 'Speech recognition could not start. Please try again.';
    }
    render();
  }

  /* ---------- keys ---------- */

  function handleKey(event) {
    if (!s.open || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const target = event.composedPath?.()[0] || event.target;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (target === input) {
      if (event.key === 'Enter') {
        event.preventDefault();
        submit();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        replay();
      }
      return;
    }
    if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
    const action = { a: () => step(-1), s: replay, d: () => step(1), m: toggleListening, p: close }[String(event.key).toLowerCase()];
    if (!action) return;
    event.preventDefault();
    action();
  }

  /* ---------- open and close ---------- */

  function open({ lines, index }) {
    const video = getVideo();
    if (!video || !Array.isArray(lines) || !lines.some((item) => hasWords(item.text))) return false;
    if (lines !== s.lines) s.session = null; // a new video starts a new session
    if (!s.open) s.rate = video.playbackRate || 1;
    s.lines = lines;
    s.open = true;
    el.hidden = false;
    goTo(index < 0 ? 0 : index);
    return true;
  }

  function close() {
    if (!s.open) return;
    stopListening();
    stopWatch();
    const video = getVideo();
    if (video) {
      video.playbackRate = s.rate;
      if (!video.paused) video.pause();
    }
    s.open = false;
    el.hidden = true;
    onClose?.();
  }

  return { el, open, close, isOpen: () => s.open, goTo, step, replay, toggleListening, handleKey };
}
