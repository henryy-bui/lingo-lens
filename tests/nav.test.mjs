import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

/* The top bar: every LingoLens page shows the same links (src/ui/nav.js), and every link opens a page. */
const src = new URL('../src/', import.meta.url);
const read = (path) => readFileSync(new URL(path, src), 'utf8');
const linked = [...read('ui/nav.js').matchAll(/\['(\w+)', '/g)].map((m) => m[1]);

test('the top bar links to pages that exist', () => {
  assert.deepEqual(linked, ['review', 'words', 'sentences', 'grammar', 'stories', 'text', 'progress', 'help']);
  for (const page of linked) assert.ok(existsSync(new URL(`${page}/${page}.html`, src)), page);
});

test('every page in the top bar shows the shared links and the shared styles', () => {
  for (const page of linked) {
    const html = read(`${page}/${page}.html`);
    assert.match(html, /<nav class="lv-nav" aria-label="LingoLens pages"><\/nav>\s*<script src="\.\.\/ui\/nav\.js"><\/script>/, page);
    const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
    assert.equal(sheets[0], '../ui/base.css', `${page} links the shared styles first`);
    assert.doesNotMatch(html, /class="top-link" href="\.\.\/(review|words|sentences|grammar|stories|text|progress|help)\//, `${page} has no links of its own to the pages of the bar`);
  }
});

test('the PDF reader and the book reader lead back to the same library', () => {
  for (const page of ['reader/reader.html', 'book/book.html']) assert.match(read(page), /<a class="library" href="\.\.\/text\/text\.html" title="All texts and books">Library<\/a>/, page);
});
