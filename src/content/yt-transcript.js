/*
 * Transcript panel shown next to the YouTube video (in the right hand column).
 * Lists every subtitle line with its time and translation, follows the video, lets the learner
 * jump to a line, pick words to save, and export the transcript. "Words to learn" swaps the lines
 * for the harder words of the video that the learner has not saved yet (filled in by youtube.js).
 * Built with DOM calls only (YouTube enforces Trusted Types). Sets globalThis.LVTranscript.
 */
(() => {
  "use strict";

  if (globalThis.LVTranscript) return;

  const FONT = 'Aptos, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  const CSS = `
:host { display: block; margin: 0 0 12px; }
* { box-sizing: border-box; }
[hidden] { display: none !important; }
.panel {
  --tp-bg: #ffffff; --tp-text: #111111; --tp-text-2: #374151; --tp-muted: #4b5563; --tp-line: #e5e7eb; --tp-line-2: #d1d5db; --tp-line-soft: #eef0f3;
  --tp-hover: #f3f4f6; --tp-hover-2: #f9fafb; --tp-accent: #4f46e5; --tp-soft: #eef2ff; --tp-soft-text: #312e81; --tp-word-hover: #e0e7ff;
}
/* Dark colours: data-lv-theme is set by youtube.js (see themeFollower in video-shared.js). The --ll colours are for the Words to learn list. */
.panel[data-lv-theme="dark"] {
  color-scheme: dark;
  --tp-bg: #1e2230; --tp-text: #f1f3f7; --tp-text-2: #d1d5db; --tp-muted: #a9b1bf; --tp-line: #343a4d; --tp-line-2: #4a5166; --tp-line-soft: #2c3245;
  --tp-hover: #2c3245; --tp-hover-2: #262b3b; --tp-accent: #a5b4fc; --tp-soft: #2a2d5a; --tp-soft-text: #dfe3ff; --tp-word-hover: #3a3f7a;
  --ll-text: #f1f3f7; --ll-muted: #a9b1bf; --ll-line: #343a4d; --ll-bg: #1e2230; --ll-hover: #2c3245; --ll-accent: #a5b4fc; --ll-soft: #2a2d5a; --ll-soft-text: #dfe3ff; --ll-mark: #6b5d00; --ll-problem: #fca5a5;
}
.panel {
  display: flex;
  flex-direction: column;
  height: var(--lv-height, 460px);
  border: 1px solid var(--tp-line);
  border-radius: 12px;
  background: var(--tp-bg);
  color: var(--tp-text);
  font: 14px/1.45 ${FONT};
  overflow: hidden;
  margin-bottom: 20px;
}
.panel.collapsed { height: auto; }
.panel.collapsed .status, .panel.collapsed .list, .panel.collapsed .foot, .panel.collapsed .learn { display: none; }
.learn { flex: 1; overflow-y: auto; padding: 10px 12px; overscroll-behavior: contain; }
.head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 10px 12px; border-bottom: 1px solid var(--tp-line-soft); }
.title { flex: 1; font-size: 15px; font-weight: 700; }
.chip {
  padding: 3px 10px;
  border: 1px solid var(--tp-line-2);
  border-radius: 999px;
  background: var(--tp-bg);
  color: var(--tp-text-2);
  font: 600 12px/1.5 ${FONT};
  cursor: pointer;
}
.chip[aria-pressed="true"] { border-color: var(--tp-accent); background: var(--tp-soft); color: var(--tp-soft-text); }
.icon-btn { width: 28px; height: 28px; border: 0; border-radius: 50%; background: transparent; color: var(--tp-text-2); font: 700 16px/1 ${FONT}; cursor: pointer; }
.icon-btn:hover, .chip:hover { background: var(--tp-hover); }
/* While the learner practises dictation, the lines are blurred so the answer is not on screen. */
.panel.masked .list .row { filter: blur(6px); user-select: none; }
.status { padding: 10px 14px; color: var(--tp-text-2); font-size: 13px; }
.status:empty { display: none; }
.status button { margin-left: 8px; padding: 4px 12px; border: 0; border-radius: 999px; background: #4f46e5; color: #ffffff; font: 600 12px/1.4 ${FONT}; cursor: pointer; }
.list { position: relative; flex: 1; overflow-y: auto; padding: 4px 0; overscroll-behavior: contain; }
.row { display: flex; align-items: flex-start; gap: 10px; padding: 6px 12px; border-left: 3px solid transparent; cursor: pointer; }
.row:hover { background: var(--tp-hover-2); }
.row.active { border-left-color: var(--tp-accent); background: var(--tp-soft); }
.time { flex: none; width: 48px; padding: 1px 0 0; border: 0; background: none; color: var(--tp-accent); font: 600 12px/1.6 ${FONT}; text-align: left; cursor: pointer; }
.time:hover { text-decoration: underline; }
.body { flex: 1; min-width: 0; }
.text { color: var(--tp-text); }
.tr { margin-top: 2px; color: var(--tp-muted); font-size: 13px; }
.w { border-radius: 4px; padding: 0 1px; cursor: pointer; }
.w:hover { background: var(--tp-word-hover); }
.w.known { box-shadow: inset 0 -2px 0 #facc15; background: rgba(250, 204, 21, 0.18); }
.w.known.mastered { box-shadow: inset 0 -1px 0 rgba(202, 138, 4, 0.6); background: none; }
.w.lvl { text-decoration: underline 2px; text-underline-offset: 0.2em; }
.w.lvl-b1 { text-decoration-color: #16a34a; }
.w.lvl-b2 { text-decoration-color: #2563eb; }
.w.lvl-c1 { text-decoration-color: #ea580c; }
.w.lvl-c2 { text-decoration-color: #dc2626; }
.foot { display: flex; align-items: center; gap: 6px; padding: 8px 12px; border-top: 1px solid var(--tp-line-soft); }
.keys { flex: 1; color: var(--tp-muted); font-size: 11.5px; }
.keys b { color: var(--tp-text); }
.small-btn { padding: 3px 8px; border: 1px solid var(--tp-line-2); border-radius: 6px; background: var(--tp-bg); color: var(--tp-text); font: 600 12px/1.4 ${FONT}; cursor: pointer; }
.small-btn:hover { background: var(--tp-hover); }
`;

  function create({
    h,
    renderTokens,
    formatTime,
    onSeek,
    onPick,
    onExport,
    onToggle,
    onTurnOnCaptions,
    onLearn,
    onPractice,
  }) {
    const host = h("div", { id: "lv-transcript" });
    const root = host.attachShadow({ mode: "open" });

    const transChip = h(
      "button",
      {
        class: "chip",
        type: "button",
        title: "Show translations (H)",
        "aria-pressed": "false",
      },
      "Translation",
    );
    const pauseChip = h(
      "button",
      {
        class: "chip",
        type: "button",
        title: "Pause after each line (Q)",
        "aria-pressed": "false",
      },
      "Auto pause",
    );
    const learnChip = h(
      "button",
      {
        class: "chip",
        type: "button",
        title: "Harder words in this video that you have not saved yet",
        "aria-pressed": "false",
      },
      "Words to learn",
    );
    const practiceChip = h(
      "button",
      {
        class: "chip",
        type: "button",
        title: "Dictation and shadowing with the lines of this video (P)",
        "aria-pressed": "false",
        onclick: () => onPractice?.(),
      },
      "Practise",
    );
    const learn = h("div", { class: "learn", hidden: true });
    const collapseBtn = h(
      "button",
      {
        class: "icon-btn",
        type: "button",
        title: "Collapse",
        "aria-expanded": "true",
      },
      "−",
    );
    const status = h("div", { class: "status" });
    const list = h("div", { class: "list" });
    const panel = h(
      "section",
      { class: "panel", "aria-label": "LingoLens transcript" },
      h(
        "header",
        { class: "head" },
        h("span", { class: "title" }, "Transcript"),
        learnChip,
        practiceChip,
        transChip,
        pauseChip,
        collapseBtn,
      ),
      status,
      list,
      learn,
      h(
        "footer",
        { class: "foot" },
        h(
          "span",
          { class: "keys" },
          h("b", null, "A"),
          " previous  ",
          h("b", null, "S"),
          " repeat  ",
          h("b", null, "D"),
          " next  ",
          h("b", null, "Q"),
          " auto pause  ",
          h("b", null, "P"),
          " practise",
        ),
        h(
          "button",
          {
            class: "small-btn",
            type: "button",
            title: "Copy the transcript",
            onclick: () => onExport("copy"),
          },
          "Copy",
        ),
        h(
          "button",
          {
            class: "small-btn",
            type: "button",
            title: "Download as text",
            onclick: () => onExport("txt"),
          },
          ".txt",
        ),
        h(
          "button",
          {
            class: "small-btn",
            type: "button",
            title: "Download as subtitles",
            onclick: () => onExport("srt"),
          },
          ".srt",
        ),
      ),
    );
    root.append(h("style", null, CSS), panel);

    let cues = [];
    let rows = [];
    let active = -1;
    let showTranslation = false;
    let translationVersion = -1;
    let tokensVersion = -1;
    let statusKey = "";
    let userScrollUntil = 0;
    let anchor = null;
    let learning = false;
    const foot = () => panel.querySelector(".foot");

    /** Shows the words to learn instead of the lines, or the lines again. */
    function setLearning(on) {
      learning = on;
      learnChip.setAttribute("aria-pressed", String(on));
      learn.hidden = !on;
      list.hidden = on;
      status.hidden = on;
      foot().hidden = on;
      if (on) onLearn?.(learn);
    }
    learnChip.addEventListener("click", () => setLearning(!learning));

    transChip.addEventListener("click", () => onToggle("dualSubtitles"));
    pauseChip.addEventListener("click", () => onToggle("autoPause"));
    collapseBtn.addEventListener("click", () => {
      const collapsed = panel.classList.toggle("collapsed");
      collapseBtn.textContent = collapsed ? "+" : "−";
      collapseBtn.setAttribute("aria-expanded", String(!collapsed));
      collapseBtn.title = collapsed ? "Expand" : "Collapse";
    });

    const pauseAutoScroll = () => (userScrollUntil = Date.now() + 4000);
    list.addEventListener("wheel", pauseAutoScroll, { passive: true });
    list.addEventListener("touchmove", pauseAutoScroll, { passive: true });

    list.addEventListener("mousedown", (event) => {
      const word = event.target.closest(".w");
      if (!word || event.button !== 0) return;
      event.preventDefault();
      const rowIndex = Number(word.closest(".row").dataset.i);
      const wordIndex = Number(word.dataset.i);
      if (event.shiftKey && anchor?.row === rowIndex) {
        onPick(
          rowIndex,
          Math.min(anchor.word, wordIndex),
          Math.max(anchor.word, wordIndex),
        );
      } else {
        anchor = { row: rowIndex, word: wordIndex };
        onPick(rowIndex, wordIndex, wordIndex);
      }
    });
    list.addEventListener("click", (event) => {
      if (event.target.closest(".w")) return;
      const row = event.target.closest(".row");
      if (row) onSeek(Number(row.dataset.i));
    });

    function buildRow(cue, i) {
      return h(
        "div",
        { class: "row", "data-i": i },
        h(
          "button",
          { class: "time", type: "button", title: "Play from here" },
          formatTime(cue.start),
        ),
        h(
          "div",
          { class: "body" },
          h("div", { class: "text" }, renderTokens(cue)),
          h("div", { class: "tr", hidden: true }),
        ),
      );
    }

    function applyTranslations() {
      rows.forEach((row, i) => {
        const tr = row.lastChild.lastChild;
        const text = showTranslation ? cues[i].translation || "" : "";
        tr.textContent = text;
        tr.hidden = !text;
      });
    }

    function setActive(index) {
      if (index === active) return;
      rows[active]?.classList.remove("active");
      active = index;
      const row = rows[active];
      if (!row) return;
      row.classList.add("active");
      if (
        Date.now() > userScrollUntil &&
        !panel.classList.contains("collapsed")
      ) {
        list.scrollTo({
          top: Math.max(0, row.offsetTop - list.clientHeight / 3),
          behavior: "smooth",
        });
      }
    }

    return {
      host,
      themeEl: panel,
      mount(container) {
        if (host.parentElement !== container) container.prepend(host);
      },
      setVisible(visible) {
        host.hidden = !visible;
      },
      setHeight(px) {
        // A custom property, not an inline height, so the collapsed panel can still shrink to its header.
        if (px > 0)
          panel.style.setProperty(
            "--lv-height",
            `${Math.min(720, Math.max(320, Math.round(px)))}px`,
          );
      },
      /** Called often. Only touches the DOM when something actually changed. */
      update(view) {
        if (view.cues !== cues) {
          cues = view.cues;
          rows = cues.map(buildRow);
          list.replaceChildren(...rows);
          active = -1;
          translationVersion = -1;
          tokensVersion = view.tokensVersion;
          anchor = null;
          if (learning) onLearn?.(learn);
        }
        if (view.tokensVersion !== tokensVersion) {
          tokensVersion = view.tokensVersion;
          rows.forEach((row, i) =>
            row.lastChild.firstChild.replaceChildren(renderTokens(cues[i])),
          );
          // Saved words leave the list of words to learn.
          if (learning) onLearn?.(learn);
        }
        const wantTranslation = !!view.showTranslation;
        if (
          wantTranslation !== showTranslation ||
          view.translationVersion !== translationVersion
        ) {
          showTranslation = wantTranslation;
          translationVersion = view.translationVersion;
          applyTranslations();
        }
        transChip.setAttribute("aria-pressed", String(wantTranslation));
        practiceChip.setAttribute("aria-pressed", String(!!view.practising));
        panel.classList.toggle("masked", !!view.practising);
        pauseChip.setAttribute("aria-pressed", String(!!view.autoPause));

        const key = `${view.status?.text || ""}|${view.status?.action || ""}`;
        if (key !== statusKey) {
          statusKey = key;
          status.replaceChildren();
          if (view.status?.text) {
            status.append(view.status.text);
            if (view.status.action === "captions")
              status.append(
                h(
                  "button",
                  { type: "button", onclick: onTurnOnCaptions },
                  "Turn on subtitles",
                ),
              );
          }
        }
        setActive(view.active);
      },
    };
  }

  globalThis.LVTranscript = Object.freeze({ create });
})();
