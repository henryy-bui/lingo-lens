/*
 * A small reader for ZIP files, which is what an EPUB book is. It reads the list of files at the
 * end of the archive and unpacks one file at a time with the browser's own DecompressionStream,
 * so no library is needed. Files that are stored or deflated are read. Encrypted files and the
 * very large ZIP64 format are not.
 *
 * Works in extension pages and in Node tests.
 */

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const MAX_FILE_BYTES = 30 * 1024 * 1024; // one unpacked file, so a damaged archive cannot fill the memory

export class ZipError extends Error {}

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Opens a ZIP archive from an ArrayBuffer. Returns { names, has(name), bytes(name), text(name) }.
 * bytes and text resolve with the unpacked file, and reject with a ZipError when it cannot be read.
 */
export function readZip(buffer) {
  const data = new Uint8Array(buffer);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let end = -1;
  for (let i = data.length - 22; i >= Math.max(0, data.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === END_OF_DIRECTORY) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ZipError('This file is not a ZIP archive.');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0xffff || at === 0xffffffff) throw new ZipError('This archive is too large to open.');

  const decoder = new TextDecoder();
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (at + 46 > data.length || view.getUint32(at, true) !== DIRECTORY_ENTRY) throw new ZipError('This ZIP archive is damaged.');
    const nameLength = view.getUint16(at + 28, true);
    const name = decoder.decode(data.subarray(at + 46, at + 46 + nameLength));
    entries.set(name, {
      encrypted: (view.getUint16(at + 8, true) & 1) === 1,
      method: view.getUint16(at + 10, true),
      packed: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      header: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }

  async function bytes(name) {
    const entry = entries.get(name);
    if (!entry) throw new ZipError(`"${name}" is not in this archive.`);
    if (entry.encrypted) throw new ZipError(`"${name}" is encrypted.`);
    if (entry.size > MAX_FILE_BYTES) throw new ZipError(`"${name}" is too large to open.`);
    const header = entry.header;
    if (header + 30 > data.length || view.getUint32(header, true) !== LOCAL_HEADER) throw new ZipError('This ZIP archive is damaged.');
    const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
    const packed = data.subarray(start, start + entry.packed);
    if (entry.method === 0) return packed;
    if (entry.method !== 8) throw new ZipError(`"${name}" is packed in a way LingoLens cannot read.`);
    try {
      return await inflate(packed);
    } catch {
      throw new ZipError(`"${name}" could not be unpacked. The archive may be damaged.`);
    }
  }

  return {
    names: [...entries.keys()],
    has: (name) => entries.has(name),
    bytes,
    text: async (name) => new TextDecoder().decode(await bytes(name)),
  };
}
