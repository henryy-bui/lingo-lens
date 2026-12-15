/*
 * The two ways to move through a part of a book: scrolling, and pages that are turned. Both answer the same
 * questions (what is on screen, where is the learner) and do the same things (show a place, an element or
 * some words), so the rest of the reader does not need to know which one is on.
 *
 * A place is { block, at, gap, ahead }: a paragraph and how far into it the screen begins (at, from 0 to 1).
 * gap is the space above it in pixels, and ahead the pages before it when only pictures are on screen. Without
 * a paragraph (block -1), at counts through the whole part. So a place stays right in another size and in
 * the other way to read.
 *
 * now(): the part on screen, as buildChapter returns it: { root, blocks }.
 */
const START = { block: -1, at: 0, gap: 0 };

/** The first block for which is(block) is true, when it is false for all before and true for all after. Or -1. */
function firstWhere(blocks, is) {
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (is(blocks[middle])) high = middle;
    else low = middle + 1;
  }
  return low < blocks.length ? low : -1;
}

/* ---------- scrolling ---------- */

const TOP = 60; // the line under the bar where reading starts

export function createScrolling({ now }) {
  const root = document.documentElement;
  const box = (i) => now().blocks[i].el.getBoundingClientRect();
  const first = () => firstWhere(now().blocks, ({ el }) => el.getBoundingClientRect().bottom > TOP);

  return {
    layout() {},
    leave() {},
    first,
    sees: (i) => box(i).top < innerHeight,
    place() {
      const block = scrollY < 4 ? -1 : first();
      if (block < 0) return { ...START, at: scrollY / Math.max(1, root.scrollHeight - innerHeight) };
      const { top, height } = box(block);
      return { block, at: top < TOP ? (TOP - top) / height : 0, gap: Math.max(0, Math.round(top - TOP)) };
    },
    show({ block = -1, at = 0, gap = 0 } = {}) {
      if (!now().blocks[block]) return window.scrollTo(0, at * (root.scrollHeight - innerHeight));
      const { top, height } = box(block);
      window.scrollTo(0, scrollY + top + at * height - gap - TOP);
    },
    showElement: (el) => window.scrollTo(0, scrollY + el.getBoundingClientRect().top - TOP - 8),
    showRange: (range) => window.scrollTo(0, scrollY + range.getBoundingClientRect().top - innerHeight / 2),
    /** The block that decides which section is on screen: a heading counts once it is in the upper third. */
    reading() {
      const block = first();
      if (block < 0) return scrollY < 4 ? 0 : Infinity;
      return box(block).top - TOP > innerHeight / 3 ? block - 1 : block;
    },
    isAtEnd: () => innerHeight + scrollY >= root.scrollHeight - 4,
    spot: () => scrollY,
    isFarFrom: (spot) => Math.abs(scrollY - spot) > innerHeight * 1.5,
  };
}

/* ---------- pages ---------- */

const GAP = 56; // between two columns
const EDGE = 18; // inside the text, where the line of a bookmark is drawn (see book.css)
const BUTTON = 52; // the buttons that turn the page, left and right of the text
const WIDTHS = { narrow: 580, normal: 720, wide: 940 };
const LEAST_EM = 24; // two pages stand side by side when each can be at least this wide

/**
 * Pages are columns of the browser in a box that shows one page, or two side by side, at a time. Turning a
 * page moves the columns, so the text itself stays the same. main: the area for the text. text: the box.
 */
export function createPaging({ now, main, text }) {
  let width = 0; // from one turn to the next
  let count = 1;
  let page = 0;
  let held = START; // the place to come back to when the size changes. It stays until the learner turns a page
  let aimed = -1; // the block the learner went to, which can stand anywhere on the page

  const checked = new WeakSet(); // the parts markHeadings has looked at
  /** Some books write their headings as paragraphs in large letters. They must not end a page either. */
  function markHeadings(size) {
    const { root, blocks } = now();
    if (checked.has(root)) return;
    checked.add(root);
    const short = blocks.filter(({ el, text: words }) => el.localName === 'p' && words.length < 120);
    const large = short.filter(({ el }) => Number.parseFloat(getComputedStyle(el).fontSize) > size * 1.15);
    for (const { el } of large) el.classList.add('like-heading');
  }

  const pageOf = (x) => Math.floor((x - now().root.getBoundingClientRect().left + 1) / width);
  const boxes = (i) => [...now().blocks[i].el.getClientRects()]; // one for each column the block is in
  const sees = (i) => boxes(i).some((box) => pageOf(box.left) === page);
  const first = () => firstWhere(now().blocks, ({ el }) => pageOf(el.getBoundingClientRect().right - 2) >= page);

  function moveTo(to) {
    page = Math.max(0, Math.min(count - 1, to));
    text.style.setProperty('--turned', `${-page * width}px`);
  }

  function placeOfPage() {
    if (!page) return START;
    const block = first();
    if (block < 0) return { ...START, at: page / Math.max(1, count - 1) };
    const all = boxes(block);
    if (!sees(block)) return { block, at: 0, gap: 0, ahead: pageOf(all[0].left) - page };
    const height = (list) => list.reduce((n, box) => n + box.height, 0);
    return { block, at: height(all.filter((box) => pageOf(box.left) < page)) / (height(all) || 1), gap: 0 };
  }

  function layout() {
    window.scrollTo(0, 0);
    const size = Number.parseFloat(getComputedStyle(text).fontSize);
    markHeadings(size);
    const room = main.clientWidth - 2 * ((main.clientWidth > 640 ? BUTTON : 0) + EDGE);
    const columns = room >= 2 * LEAST_EM * size + GAP ? 2 : 1;
    const column = Math.floor(Math.min(WIDTHS[document.documentElement.dataset.width] || WIDTHS.normal, (room - (columns - 1) * GAP) / columns));
    width = columns * (column + GAP);
    text.style.setProperty('--column', `${column}px`);
    text.style.setProperty('--columns', `${width - GAP}px`);
    text.style.setProperty('--column-gap', `${GAP}px`);
    text.style.setProperty('--column-height', `${text.clientHeight}px`);
    count = Math.max(1, Math.ceil(Math.round((now().root.scrollWidth + GAP) / (column + GAP)) / columns));
  }

  return {
    layout,
    leave: () => ['--turned', '--column', '--columns', '--column-gap', '--column-height'].forEach((name) => text.style.removeProperty(name)),
    first,
    sees,
    place: () => held,
    show(place = START) {
      const { block = -1, at = 0, ahead = 0 } = place;
      layout();
      aimed = -1;
      if (!now().blocks[block]) {
        moveTo(Math.round(at * (count - 1)));
        held = placeOfPage();
        return;
      }
      const all = boxes(block);
      let left = at * all.reduce((n, box) => n + box.height, 0) + 0.5;
      const box = all.find(({ height }) => (left -= height) < 0) || all.at(-1);
      moveTo((box ? pageOf(box.left) : 0) - ahead);
      held = place;
      aimed = at ? -1 : block;
    },
    showElement(el) {
      const box = el.getClientRects()[0] || el.getBoundingClientRect();
      moveTo(pageOf(box.left));
      const { blocks } = now();
      const block = blocks.findIndex((one) => one.el === el || el.contains(one.el) || one.el.contains(el) || !!(el.compareDocumentPosition(one.el) & Node.DOCUMENT_POSITION_FOLLOWING));
      aimed = block >= 0 && sees(block) ? block : -1;
      held = aimed >= 0 && pageOf(boxes(aimed)[0].left) === page ? { block, at: 0, gap: 0 } : placeOfPage();
    },
    showRange(range, block) {
      moveTo(pageOf(range.getBoundingClientRect().left));
      held = placeOfPage();
      aimed = block;
    },
    reading() {
      const block = first();
      const onTop = block < 0 ? (page ? Infinity : 0) : sees(block) ? block : Math.max(0, block - 1);
      return Math.max(onTop, aimed);
    },
    isAtEnd: () => page === count - 1,
    spot: () => page,
    isFarFrom: (spot) => Math.abs(page - spot) > 1,

    /** Turns some pages. False when the part has no page there. */
    turn(by) {
      if (page + by < 0 || page + by >= count) return false;
      moveTo(page + by);
      aimed = -1;
      held = placeOfPage();
      return true;
    },
    pages: () => ({ page, count }),
    isOnPage: (el) => pageOf((el.getClientRects()[0] || el.getBoundingClientRect()).left) === page,
    isNear: (el) => Math.abs(pageOf(el.getBoundingClientRect().left) - page) <= 3,
  };
}

/**
 * Calls turn(1) or turn(-1) when the learner rolls the wheel over an area. One movement on a touchpad sends
 * many small steps that slowly fade, and it turns one page only. isOn(): false while the learner scrolls.
 */
export function listenToWheel(area, turn, isOn) {
  let last = 0;
  let sum = 0;
  let strongest = 0;
  let turned = false;
  area.addEventListener('wheel', (event) => {
    if (event.ctrlKey || !isOn()) return; // with Ctrl, the wheel zooms the page
    event.preventDefault();
    const step = Math.abs(event.deltaY) > Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
    const size = Math.abs(step) * (event.deltaMode ? 30 : 1);
    if (event.timeStamp - last > 120 || (turned && size > strongest * 1.5)) {
      sum = strongest = 0;
      turned = false;
    }
    last = event.timeStamp;
    strongest = turned ? Math.min(strongest, size) : Math.max(strongest, size);
    sum += Math.sign(step) * size;
    if (turned || Math.abs(sum) < 40) return;
    turned = true;
    turn(Math.sign(sum));
  }, { passive: false });
}
