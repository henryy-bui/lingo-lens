/*
 * Builds docs/privacy-policy.html from docs/privacy-policy.md, so the policy can be published as a
 * plain web page (for example with GitHub Pages) and linked from the Chrome Web Store listing.
 * Understands the few Markdown features the policy uses: headings, paragraphs, bullet lists,
 * tables, bold text, inline code and links.
 *
 *   node scripts/make-privacy-page.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'docs', 'privacy-policy.md'), 'utf8');

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const inline = (text) =>
  escape(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>');
const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((cell) => cell.trim());

const lines = source.split('\n');
const html = [];
let title = 'Privacy Policy';
for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  if (!line.trim()) continue;
  const heading = line.match(/^(#{1,3}) (.*)$/);
  if (heading) {
    if (heading[1] === '#') title = heading[2];
    html.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
  } else if (line.startsWith('* ')) {
    const items = [];
    while (i < lines.length && lines[i].startsWith('* ')) items.push(`<li>${inline(lines[i++].slice(2))}</li>`);
    i--;
    html.push(`<ul>\n${items.join('\n')}\n</ul>`);
  } else if (line.startsWith('|')) {
    const rows = [];
    while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]);
    i--;
    const [head, , ...body] = rows;
    html.push(
      `<table>\n<thead><tr>${cells(head).map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead>\n<tbody>\n${body
        .map((row) => `<tr>${cells(row).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
        .join('\n')}\n</tbody>\n</table>`
    );
  } else {
    const para = [line];
    while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#|\* |\|)/.test(lines[i + 1])) para.push(lines[++i]);
    html.push(`<p>${inline(para.join(' '))}</p>`);
  }
}

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>
  body { margin: 0; background: #ffffff; color: #111111; font: 16px/1.6 Aptos, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 32px 16px 64px; }
  h1 { font-size: 30px; line-height: 1.25; }
  h2 { margin-top: 32px; font-size: 21px; }
  a { color: #4338ca; }
  code { padding: 1px 5px; border-radius: 4px; background: #f3f4f6; font-size: 14px; }
  table { width: 100%; border-collapse: collapse; font-size: 14.5px; }
  th, td { padding: 8px 10px; border: 1px solid #e5e7eb; text-align: left; vertical-align: top; }
  th { background: #f9fafb; }
  @media (max-width: 600px) { table, thead, tbody, tr, th, td { display: block; } thead { display: none; } td { border-width: 0 0 1px; } tr { border: 1px solid #e5e7eb; margin-bottom: 10px; } }
</style>
</head>
<body>
<main>
${html.join('\n')}
</main>
</body>
</html>
`;

writeFileSync(join(root, 'docs', 'privacy-policy.html'), page);
console.log('Wrote docs/privacy-policy.html');
