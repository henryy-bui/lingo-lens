/*
 * The marks in a book: saved words, and harder words when "Mark harder words" is on. They are drawn
 * with the CSS Custom Highlight API, so the text itself never changes. A word saved while reading
 * gets its mark without drawing the chapter again, and the page does not move.
 *
 * A long chapter holds thousands of words, so the work is done in short steps, the part on screen first.
 */
import { findAll } from '../shared/find-text.js';
import { rangeIn } from './chapter.js';

const LEVELS = ['B1', 'B2', 'C1', 'C2'];
const NAMES = ['lv-known', 'lv-mastered', ...LEVELS.map((level) => `lv-level-${level.toLowerCase()}`)];
const FLASH_MS = 2200;
const STEP_MS = 8;
const FIRST_STEP_MS = 3; // a new chapter is shown first, and the rest of its marks follow

const nextTask = () => new Promise((resolve) => setTimeout(resolve));
const afterPaint = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));

export function createMarks({ store }) {
  let blocks = [];
  let found = []; // for each block: { saved: [{ start, end, key }], levels: [{ start, end, level }] }
  let blockOf = new Map(); // text node -> [number of its block, where the node starts in it]
  let run = 0;
  let flashTimer = 0;

  function findIn(block) {
    if (block.el.closest('pre')) return { saved: [], levels: [] }; // program code is not for learning words
    const from = store.settings.levelMarks;
    const saved = globalThis.LV.findKnownTerms(block.text, store.phraseIndex);
    const levels = from ? globalThis.LVLevels.levelMarks(block.text, from).filter((mark) => !saved.some((s) => mark.start < s.end && mark.end > s.start)) : [];
    return { saved, levels };
  }

  function nameOf(mark) {
    if (mark.level) return `lv-level-${mark.level.toLowerCase()}`;
    return store.byKey.get(mark.key)?.status === 'known' ? 'lv-mastered' : 'lv-known';
  }

  /** Finds and draws every mark. first: the block to begin with. live: show each step at once, for a new chapter. */
  async function draw(first, live) {
    const mine = ++run;
    const sets = Object.fromEntries(NAMES.map((name) => [name, new Highlight()]));
    const publish = () => NAMES.forEach((name) => CSS.highlights.set(name, sets[name]));
    if (live) publish();
    const next = live ? (found = []) : [];
    let started = performance.now();
    let painted = !live;
    for (let n = 0; n < blocks.length; n++) {
      if (performance.now() - started > (painted ? STEP_MS : FIRST_STEP_MS)) {
        await (painted ? nextTask() : afterPaint());
        painted = true;
        if (mine !== run) return;
        started = performance.now();
      }
      const i = (first + n) % blocks.length;
      next[i] = findIn(blocks[i]);
      for (const mark of [...next[i].saved, ...next[i].levels]) sets[nameOf(mark)]?.add(new StaticRange(rangeIn(blocks[i], mark.start, mark.end)));
    }
    if (live) return;
    found = next;
    publish();
  }

  /** The mark of one kind at a place in the text, as { range, key } or { range, level }, or null. */
  function markAt(kind, node, offset) {
    const [i, start] = blockOf.get(node) || [];
    const at = start + offset;
    const mark = found[i]?.[kind].find((m) => at >= m.start && at <= m.end);
    return mark ? { ...mark, range: rangeIn(blocks[i], mark.start, mark.end) } : null;
  }

  return {
    /** Marks a chapter that was just put on the page. */
    show(list, first = 0) {
      blocks = list;
      blockOf = new Map(blocks.flatMap((block, i) => block.nodes.map((node, k) => [node, [i, block.starts[k]]])));
      return draw(Math.max(0, first), true);
    },
    /** Marks the chapter again, after a word was saved or a setting changed. */
    refresh: () => draw(0, false),
    /** Marks what the learner searches for, or nothing without a pattern. */
    find(pattern) {
      const mark = new Highlight();
      if (pattern) for (const block of blocks) for (const { start, end } of findAll(block.text, pattern)) mark.add(new StaticRange(rangeIn(block, start, end)));
      CSS.highlights.set('lv-find', mark);
    },
    /** Makes a word stand out for a moment. Its place is counted in the text of the block. */
    flash(block, start, end) {
      const range = rangeIn(block, start, end);
      const mark = new Highlight(range);
      mark.priority = 1; // over the mark of a saved word
      CSS.highlights.set('lv-flash', mark);
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => CSS.highlights.delete('lv-flash'), FLASH_MS);
    },
    savedAt: (node, offset) => markAt('saved', node, offset),
    levelAt: (node, offset) => markAt('levels', node, offset),
  };
}
