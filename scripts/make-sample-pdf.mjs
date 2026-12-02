/*
 * Prints scripts/sample-article.html to src/welcome/sample.pdf with headless Chrome. The welcome page
 * offers this PDF for trying the reader, and the browser tests open it.
 *
 *   node scripts/make-sample-pdf.mjs
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from '../tests/e2e/chrome.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const browser = await launch();
try {
  const page = await browser.open(pathToFileURL(join(root, 'scripts', 'sample-article.html')).href);
  await page.waitFor('document.readyState === "complete"');
  const { data } = await page.call('Page.printToPDF', { preferCSSPageSize: true, printBackground: true, generateDocumentOutline: true, generateTaggedPDF: true });
  const target = join(root, 'src', 'welcome', 'sample.pdf');
  writeFileSync(target, Buffer.from(data, 'base64'));
  console.log(`Wrote ${target}`);
} finally {
  await browser.close();
}
