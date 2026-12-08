/*
 * Light or dark colours for a LingoLens page, from "Appearance" in the popup (classic script,
 * loaded in the head so a dark page never flashes white).
 *
 * "Match my computer" needs nothing here: the styles follow the computer's theme by themselves.
 * "Light" and "Dark" put data-lv-theme on the page. The choice is also kept in localStorage,
 * because the settings arrive a moment after the page starts to draw.
 */
(() => {
  const KEY = 'lingolens-theme';
  const root = document.documentElement;

  function apply(theme) {
    if (theme === 'light' || theme === 'dark') root.dataset.lvTheme = theme;
    else delete root.dataset.lvTheme;
  }

  function fromSettings(settings) {
    const theme = settings?.theme === 'light' || settings?.theme === 'dark' ? settings.theme : '';
    apply(theme);
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* storage not available: the page still follows the settings once they arrive */
    }
  }

  try {
    apply(localStorage.getItem(KEY));
  } catch {
    /* storage not available */
  }
  chrome.storage.sync.get('settings').then(({ settings }) => fromSettings(settings), () => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.settings) fromSettings(changes.settings.newValue);
  });
})();
