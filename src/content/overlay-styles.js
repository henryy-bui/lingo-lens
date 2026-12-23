/*
 * Styles for the LingoLens overlay inside the YouTube player. They live inside a shadow root
 * so YouTube's CSS cannot affect them. The save form's own styles (src/ui/save-form.css) are
 * added to the same shadow root when the form is first opened.
 */
globalThis.LV_OVERLAY_CSS = `
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }

.wrap {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 0 16px;
  pointer-events: none;
  font-family: Aptos, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  color: #111111;
}

/* Subtitle bar */
.bar {
  position: relative;
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: min(94%, 1100px);
  padding: 6px 8px;
  border-radius: 12px;
  background: rgba(10, 10, 14, 0.8);
  color: #ffffff;
  box-shadow: 0 6px 22px rgba(0, 0, 0, 0.35);
  font-size: calc(21px * var(--lv-scale, 1));
  line-height: 1.45;
}
.bar.long { font-size: calc(18px * var(--lv-scale, 1)); max-width: min(96%, 1180px); }
.bar.stale .text-col { opacity: 0.6; }
.bar.history { box-shadow: 0 0 0 2px rgba(250, 204, 21, 0.75), 0 6px 22px rgba(0, 0, 0, 0.35); }
.bar.blurred .text-col { filter: blur(7px); transition: filter 0.15s ease; }
.bar.blurred:hover .text-col { filter: none; }

/* Tab above the bar, shown while the mouse is on the bar: smaller text, move handle, bigger text */
.handle {
  position: absolute;
  bottom: 100%;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 2px 4px 0;
  border-radius: 10px 10px 0 0;
  background: rgba(10, 10, 14, 0.8);
  font-size: 13px;
  line-height: 1;
  opacity: 0;
  transition: opacity 0.15s ease;
}
.bar:hover .handle { opacity: 1; }
:host(.lv-form-open) .handle { display: none; }

.grip, .size-btn {
  display: grid;
  place-items: center;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #ffffff;
  cursor: pointer;
  opacity: 0.8;
}
.grip:hover, .size-btn:hover { background: rgba(255, 255, 255, 0.16); opacity: 1; }
.grip { width: 34px; cursor: grab; touch-action: none; }
.grip:active { cursor: grabbing; }
.size-btn { width: 30px; font: inherit; font-weight: 700; font-size: 12px; }
.size-btn.big { font-size: 15px; }
.size-btn.practise { width: auto; padding: 0 8px; font-size: 12px; }

.text-col { min-width: 0; padding: 2px 6px; text-align: center; }
.line { user-select: none; -webkit-user-select: none; }
.trans { margin-top: 2px; color: #fde68a; font-size: 0.82em; line-height: 1.35; }

.w { cursor: pointer; border-radius: 5px; padding: 0 2px; transition: background-color 0.12s ease; }
.w:hover { background: rgba(255, 255, 255, 0.2); }
.w.known { color: #fde68a; box-shadow: inset 0 -2px 0 #facc15; }
.w.known.mastered { color: inherit; box-shadow: inset 0 -1px 0 rgba(250, 204, 21, 0.55); }
/* Harder words not saved yet (CEFR level marks): green B1, blue B2, orange C1, red C2. */
.w.lvl { text-decoration: underline 2px; text-underline-offset: 0.22em; }
.w.lvl-b1 { text-decoration-color: #4ade80; }
.w.lvl-b2 { text-decoration-color: #60a5fa; }
.w.lvl-c1 { text-decoration-color: #fb923c; }
.w.lvl-c2 { text-decoration-color: #f87171; }
.w.sel, .w.sel:hover { background: #4f46e5; color: #ffffff; box-shadow: none; transition: none; }

.nav {
  flex: none;
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: #ffffff;
  cursor: pointer;
  opacity: 0.8;
}
.nav:hover:not(:disabled) { background: rgba(255, 255, 255, 0.16); opacity: 1; }
.nav:disabled { opacity: 0.25; cursor: default; }

.hint-text { font-size: 0.78em; opacity: 0.92; }
.pill {
  margin-left: 10px;
  padding: 4px 12px;
  border: 0;
  border-radius: 999px;
  background: #4f46e5;
  color: #ffffff;
  font: inherit;
  font-size: 0.72em;
  font-weight: 600;
  cursor: pointer;
}

/* Tooltip for words already in the sheet */
.tip {
  position: absolute;
  transform: translateX(-50%);
  max-width: 300px;
  padding: 8px 12px;
  border-radius: 10px;
  background: #ffffff;
  color: #111111;
  font-size: 13.5px;
  line-height: 1.4;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
  pointer-events: none;
}
.tip-head { display: flex; align-items: baseline; gap: 8px; margin-bottom: 2px; }
.tip-type { font-size: 12px; color: #4b5563; font-style: italic; }
.tip-meta { margin-top: 4px; font-size: 12px; color: #4b5563; }
/* Dark colours (data-lv-theme is set on .wrap, see themeFollower in video-shared.js) */
[data-lv-theme="dark"] .tip { background: #1e2230; color: #f1f3f7; box-shadow: 0 0 0 1px #343a4d, 0 8px 24px rgba(0, 0, 0, 0.5); }
[data-lv-theme="dark"] .tip-type, [data-lv-theme="dark"] .tip-meta { color: #a9b1bf; }

/* Slot for the shared save form: above the bar, or under it when there is more room there (placeForm in video-shared.js) */
.form-slot { pointer-events: none; display: flex; justify-content: center; width: 100%; }
.form-slot > * { pointer-events: auto; }
:host(:not(.lv-practising)) .form-slot.below { position: absolute; top: calc(100% + 8px); left: 0; }
.form-slot .sf-card { position: relative; left: var(--lv-form-x, 0px); max-height: var(--lv-form-h, calc(var(--lv-player-h, 480px) - 150px)); overflow: auto; text-align: left; }
/* The practice panel (src/ui/line-practice.js) takes the place of the bar while it is open. */
.form-slot .lp { max-height: calc(var(--lv-player-h, 480px) - 110px); overflow: auto; }

/* Toast */
.toast {
  pointer-events: auto;
  max-width: min(94%, 520px);
  padding: 8px 14px;
  border-radius: 10px;
  background: #111827;
  color: #ffffff;
  font-size: 14px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
}
.toast.ok { background: #14532d; }
.toast.info { background: #1f2937; }
.toast.error { background: #991b1b; }
`;
