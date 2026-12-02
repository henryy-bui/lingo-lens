/* Applies the saved page colours before the reader draws anything, so a dark reader never flashes white. */
try {
  const theme = localStorage.getItem('lingolens-reader-theme');
  if (theme === 'sepia' || theme === 'dark') document.documentElement.dataset.theme = theme;
} catch {
  /* storage not available: light colours */
}
