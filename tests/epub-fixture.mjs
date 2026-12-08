/* A tiny ZIP writer and a two chapter EPUB book for the tests. */
import { deflateRawSync, crc32 } from 'node:zlib';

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
