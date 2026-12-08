/*
 * ESLint for LingoLens: the recommended rules, which catch real mistakes (a name that does not
 * exist, a variable nobody reads, an unreachable line). Formatting is left alone.
 */
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['vendor/**', 'node_modules/**', 'dist/**', 'src/shared/cefr-data.js'] },
  js.configs.recommended,
  {
    // The extension itself: pages, content scripts and the service worker.
    files: ['src/**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.serviceworker, ...globals.webextensions, Highlight: 'readonly' },
    },
  },
  {
    // Tools and tests run in Node. The browser tests also hold code that runs inside the page.
    files: ['scripts/**/*.mjs', 'tests/**/*.mjs', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node, ...globals.browser, chrome: 'readonly' } },
  },
  {
    rules: {
      'no-unused-vars': ['error', { args: 'after-used', argsIgnorePattern: '^_', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      // The byte order mark, no-break spaces and IPA tie marks are matched on purpose.
      'no-irregular-whitespace': ['error', { skipRegExps: true, skipTemplates: true, skipStrings: true, skipComments: true }],
      'no-misleading-character-class': ['error', { allowEscape: true }],
      // An extra backslash in a pattern does no harm, and removing one by hand risks changing the pattern.
      'no-useless-escape': 'off',
    },
  },
];
