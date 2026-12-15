/*
 * The links of the top bar, the same on every LingoLens page and in the same order, with the
 * page that is open marked (classic script, placed right after <nav class="lv-nav"> so the links
 * are there before the page is first drawn).
 */
(() => {
  const PAGES = [
    ['review', 'Review', 'Review the words that are due today'],
    ['words', 'My words', 'Search, filter and edit the words you saved'],
    ['sentences', 'Sentence practice', 'Translate the sentences you saved, both ways'],
    ['grammar', 'Grammar', 'Learn the grammar used in the sentences you saved'],
    ['stories', 'Stories', 'Read short bilingual stories written around your words'],
    ['text', 'Text reader', 'Paste any English text or open an EPUB book, with your saved words marked'],
    ['progress', 'My progress', 'Your streak, your reviews and the words you saved over time'],
    ['help', 'Help', 'Back up your words, restore them and report a problem'],
  ];

  const nav = document.currentScript?.previousElementSibling;
  if (!nav?.classList.contains('lv-nav')) return;
  const here = location.pathname.split('/').at(-2);
  for (const [page, label, title] of PAGES) {
    const link = document.createElement('a');
    link.href = `../${page}/${page}.html`;
    link.textContent = label;
    link.title = title;
    if (page === here) link.setAttribute('aria-current', 'page');
    nav.append(link);
  }
})();
