/*
 * How the learner likes to read a book: the colours, the size of the text, the space between the lines,
 * the width of the page, the font, and scrolling or turning pages (classic script, loaded in the head so a dark page never
 * flashes white). book.js changes the choices through LVBookView.
 *
 * Until the learner picks colours here, a book follows Appearance in the popup, or else the computer.
 */
(() => {
  const KEY = 'lingolens-book-view';
  const CHOICES = { theme: ['light', 'sepia', 'dark'], line: ['tight', 'normal', 'wide'], width: ['narrow', 'normal', 'wide'], font: ['sans', 'serif'], flow: ['scroll', 'pages'] };
  const SIZES = [14, 15, 16, 17, 18, 20, 22, 24, 27, 30];
  const DEFAULTS = { theme: '', size: 18, line: 'normal', width: 'normal', font: 'sans', flow: 'scroll' };
  const root = document.documentElement;

  const stored = (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null; // storage not available
    }
  };

  function read() {
    let saved = {};
    try {
      saved = JSON.parse(stored(KEY)) || {};
    } catch {
      /* not readable: the defaults */
    }
    const view = { ...DEFAULTS };
    if (SIZES.includes(saved.size)) view.size = saved.size;
    for (const [name, values] of Object.entries(CHOICES)) if (values.includes(saved[name])) view[name] = saved[name];
    return view;
  }

  function apply(view) {
    const theme = view.theme || stored('lingolens-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    root.dataset.theme = theme;
    root.dataset.lvTheme = theme === 'dark' ? 'dark' : 'light'; // the save form follows the page colours
    for (const name of ['line', 'width', 'font', 'flow']) root.dataset[name] = view[name];
    root.style.setProperty('--book-size', `${view.size}px`);
    return { ...view, theme };
  }

  globalThis.LVBookView = {
    SIZES,
    read: () => apply(read()),
    /** Changes one choice, applies it and keeps it. Returns the view as it is now. */
    set(name, value) {
      const view = { ...read(), [name]: value };
      try {
        localStorage.setItem(KEY, JSON.stringify(view));
      } catch {
        /* the choice lasts until the page is closed */
      }
      return apply(view);
    },
  };
  apply(read());
})();
