/* Applies the saved page colours before the reader draws anything, so a dark reader never flashes white. */
try {
  const theme = localStorage.getItem('lingolens-reader-theme');
  if (theme === 'sepia' || theme === 'dark') document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.lvTheme = theme === 'dark' ? 'dark' : 'light'; // the save form follows the page colours
} catch {
  /* storage not available: light colours */
}

/* PDF links can open the reader from any website, so the reader is web accessible. It only runs as a whole tab, never inside another site's frame. */
if (window.top !== window) {
  document.documentElement.hidden = true;
  throw new Error('LingoLens Reader does not run inside a frame.');
}
