/*
 * Page thumbnails for the reader's sidebar. Only the thumbnails that scroll into view are drawn,
 * one at a time, and each is kept as a small image, so a long PDF does not slow the page down.
 */
import { h } from '../ui/dom.js';

const THUMB_WIDTH = 128;

export function createThumbnails(root, { onSelect }) {
  let pdf = null;
  let items = [];
  let queue = [];
  let drawing = false;
  let current = 0;
  let generation = 0;
  let urls = [];

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const page = Number(entry.target.dataset.page);
        observer.unobserve(entry.target);
        queue.push(page);
      }
      drawNext();
    },
    { root, rootMargin: '300px 0px' }
  );

  async function drawNext() {
    if (drawing || !queue.length || !pdf) return;
    drawing = true;
    const mine = generation;
    const pageNumber = queue.shift();
    try {
      const page = await pdf.getPage(pageNumber);
      if (mine !== generation) return;
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (THUMB_WIDTH * Math.min(2, devicePixelRatio || 1)) / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
      // A small JPEG takes far less memory than a canvas, which matters for PDFs with hundreds of pages.
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
      canvas.width = canvas.height = 0;
      if (mine !== generation || !blob) return;
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const box = items[pageNumber - 1]?.querySelector('.thumb-image');
      if (box) {
        box.style.aspectRatio = `${base.width} / ${base.height}`;
        box.replaceChildren(h('img', { src: url, alt: '' }));
      }
    } catch {
      /* a page that cannot be drawn keeps its blank placeholder */
    } finally {
      if (mine === generation) {
        drawing = false;
        drawNext();
      }
    }
  }

  function clear() {
    generation += 1;
    drawing = false;
    observer.disconnect();
    queue = [];
    items = [];
    urls.forEach((url) => URL.revokeObjectURL(url));
    urls = [];
    pdf = null;
    current = 0;
    root.replaceChildren();
  }

  async function setDocument(doc) {
    clear();
    pdf = doc;
    const mine = generation;
    let ratio = '1 / 1.414';
    try {
      const first = (await doc.getPage(1)).getViewport({ scale: 1 });
      ratio = `${first.width} / ${first.height}`;
    } catch {
      /* use the A4 shape */
    }
    if (mine !== generation) return;
    items = Array.from({ length: doc.numPages }, (_, i) =>
      h(
        'button',
        { class: 'thumb', type: 'button', 'data-page': i + 1, title: `Page ${i + 1}`, onclick: () => onSelect(i + 1) },
        h('span', { class: 'thumb-image', style: `aspect-ratio: ${ratio}` }),
        h('span', { class: 'thumb-num' }, i + 1)
      )
    );
    root.replaceChildren(...items);
    items.forEach((item) => observer.observe(item));
    setCurrent(current || 1);
  }

  /** Marks the page being read, and keeps it in view in the sidebar. */
  function setCurrent(pageNumber, { reveal = false } = {}) {
    items[current - 1]?.classList.remove('current');
    items[current - 1]?.removeAttribute('aria-current');
    current = pageNumber;
    const item = items[pageNumber - 1];
    if (!item) return;
    item.classList.add('current');
    item.setAttribute('aria-current', 'page');
    if (reveal) item.scrollIntoView({ block: 'nearest' });
  }

  return { setDocument, setCurrent, clear };
}
