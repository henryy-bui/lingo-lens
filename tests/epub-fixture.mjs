/* A tiny ZIP writer and two EPUB books for the tests: a plain one, and one with everything a real book can hold. */
import { crc32, deflateRawSync, deflateSync } from 'node:zlib';

/** A ZIP archive with the given files ({ name: text }), deflated unless `store` names them. Enough of the format for these tests. */
export function makeZip(files, { store = [] } = {}) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content);
    const stored = store.includes(name);
    const packed = stored ? raw : deflateRawSync(raw);
    const nameBytes = Buffer.from(name);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2);
    common.writeUInt16LE(stored ? 0 : 8, 4);
    common.writeUInt32LE(crc32(raw), 10);
    common.writeUInt32LE(packed.length, 14);
    common.writeUInt32LE(raw.length, 18);
    common.writeUInt16LE(nameBytes.length, 22);
    const header = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), common, nameBytes, packed]);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    common.copy(entry, 6);
    entry.writeUInt32LE(offset, 42);
    local.push(header);
    central.push(Buffer.concat([entry, nameBytes]));
    offset += header.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  const all = Buffer.concat([...local, directory, end]);
  return all.buffer.slice(all.byteOffset, all.byteOffset + all.length);
}

export const page = (body, title = '') => `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title><style>p { color: red; }</style></head><body>${body}</body></html>`;
export const BOOK = {
  mimetype: 'application/epub+zip',
  'META-INF/container.xml': '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  'OEBPS/content.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title id="t">The Quiet &amp; Curious Garden</dc:title><dc:creator>Ada Reader</dc:creator></metadata>
    <manifest><item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="text/ch%201.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/><item id="css" href="style.css" media-type="text/css"/></manifest>
    <spine><itemref idref="cover"/><itemref idref="nav"/><itemref idref="c1"/><itemref idref="c2"/></spine></package>`,
  'OEBPS/cover.xhtml': page('<div><img src="cover.jpg" alt=""/></div><p>Cover</p>'),
  'OEBPS/nav.xhtml': page('<nav epub:type="landmarks"><ol><li><a href="cover.xhtml">Cover</a></li></ol></nav><nav epub:type="toc"><h2>Contents</h2><ol><li><a href="text/ch%201.xhtml">Chapter One: <span>Seeds</span></a></li><li><a href="text/ch2.xhtml#top">Chapter Two: Habits</a><ol><li><a href="text/ch2.xhtml#list">The list</a></li></ol></li></ol></nav>'),
  'OEBPS/text/ch 1.xhtml': page('<h1>Chapter One: <em>Seeds</em></h1><p>Good learners remember new vocabulary by reading a lot.<sup><a href="#n1">1</a></sup></p><p>They scrutinize every sentence<br/>and take the context into account.</p><!-- a note --><script>bad()</script>'),
  'OEBPS/text/ch2.xhtml': page('<p class="first">This habit is profound, although it looks simple. It&#8217;s &ldquo;slow&rdquo; work&hellip;</p><ul><li>First point of the list here.</li><li>Second point of the list here.</li></ul>', 'Two'),
};

/* A grey picture of 40 by 20 points. */
const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  size.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([size, body, sum]);
};
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', Buffer.from([0, 0, 0, 40, 0, 0, 0, 20, 8, 0, 0, 0, 0])),
  chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: 20 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(40, 0x99)]))))),
  chunk('IEND', Buffer.alloc(0)),
]);
const lines = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => `<p id="p${from + i}">Paragraph ${from + i} tells a calm story about the garden, the weather and the people who walk through it every day, so that the page is long enough to scroll.</p>`).join('');

/** A book with pictures, a table, code, notes, styles and links, and with markup that must never reach the reader. */
export const RICH_BOOK = {
  ...BOOK,
  'OEBPS/content.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>The Rich Garden</dc:title><dc:creator>Ada Reader</dc:creator><meta name="cover" content="pic"/></metadata>
    <manifest><item id="pic" href="img/one.png" media-type="image/png"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/two.xhtml" media-type="application/xhtml+xml"/><item id="c3" href="text/bad.xhtml" media-type="application/xhtml+xml"/><item id="c4" href="text/four.xhtml" media-type="application/xhtml+xml"/><item id="c5" href="text/five.xhtml" media-type="application/xhtml+xml"/><item id="n" href="text/notes.xhtml" media-type="application/xhtml+xml"/></manifest>
    <spine><itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/><itemref idref="c4"/><itemref idref="c5"/><itemref idref="n"/></spine></package>`,
  'OEBPS/nav.xhtml': page('<nav epub:type="toc"><ol><li><a href="text/one.xhtml">1. Everything</a><ol><li><a href="text/one.xhtml#figures">Figures</a></li><li><a href="text/one.xhtml#tables">Tables</a></li></ol></li><li><a href="text/two.xhtml">2. A long walk</a></li><li><a href="text/bad.xhtml">3. Trouble</a></li><li><a href="text/four.xhtml">4. Two files</a><ol><li><a href="text/five.xhtml">The second file</a></li></ol></li><li><a href="text/notes.xhtml">Notes</a></li></ol></nav>'),
  'OEBPS/img/one.png': PNG,
  'OEBPS/style.css': '.headline { font-weight: bold; font-size: 24px; color: #ff0000; position: fixed; background: url(https://example.invalid/track.png); } body { display: none; } .bar { display: none; } .quiet { font-style: italic; }',
  'OEBPS/text/one.xhtml': `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>One</title><link rel="stylesheet" type="text/css" href="../style.css"/></head><body class="bar">
    <h1>Everything in one chapter</h1>
    <p class="headline">A heading made by a class</p>
    <p>Good learners <em>remember</em> new voca<b>bulary</b> by reading a lot.<a epub:type="noteref" href="notes.xhtml#n1"><sup>1</sup></a> They scrutinize every sentence and take the context into account.</p>
    <p>The second paragraph goes on with the same thought, and <a href="two.xhtml#p30">the long walk</a> follows, as <a href="https://example.org/more">a website</a> says.</p>
    <h2 id="figures">Figures</h2>
    <figure><img src="../img/one.png" alt="A small picture"/><figcaption>Figure 1. A small picture.</figcaption></figure>
    <p><img src="../img/lost.png" alt="A picture that is missing"/></p>
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#336699"/><script>window.hacked = 'svg'</script></svg>
    <h2 id="tables">Tables</h2>
    <table><thead><tr><th>Tool</th><th>Use</th></tr></thead><tbody><tr><td>Spade</td><td>Digging</td></tr></tbody></table>
    <pre><code>const context = 'code';
  remember(context);</code></pre>
    <blockquote><p>A quiet quote.</p></blockquote>
    <ol start="3"><li>Third point.</li><li>Fourth point.</li></ol>
    ${lines(1, 12)}</body></html>`,
  'OEBPS/text/two.xhtml': page(`<h1>A long walk</h1>${lines(13, 80)}`),
  'OEBPS/text/bad.xhtml': `<html><head><title>Trouble</title><base href="https://example.invalid/"><script>window.hacked = 'script'</script></head><body onload="window.hacked = 'onload'">
    <h1 onclick="window.hacked = 'onclick'">Trouble &nbsp;ahead</h1><p style="position: fixed">This page is not correct XHTML<br>and wants to run code.
    <img src="x" onerror="window.hacked = 'onerror'"><img src="https://example.invalid/track.png"><iframe src="javascript:window.parent.hacked = 'frame'"></iframe>
    <a href="javascript:window.hacked = 'link'">A bad link</a><form action="https://example.invalid/"><input name="password"></form><object data="https://example.invalid/a.swf"></object>
    <svg onload="window.hacked = 'svgload'"><a xlink:href="javascript:window.hacked = 1"><text>x</text></a></svg><custom-tag>The text of an unknown tag stays.</custom-tag></body></html>`,
  'OEBPS/text/four.xhtml': page('<h1>Two files</h1><p>A meticulous gardener writes everything down.</p><p>Her garden is resilient in dry years [<a href="notes.xhtml#n1">1</a>, <a href="notes.xhtml#n2">2</a>].</p>'),
  'OEBPS/text/five.xhtml': page(`<h2>The second file</h2>${lines(81, 100)}<p>Her notes are meticulous, and so are her tools.</p>`),
  'OEBPS/text/notes.xhtml': page(`<h1>Notes</h1><ol><li id="n1">The first note explains <em>remembering</em>.</li><li id="n2">The second note.</li></ol>`),
};
