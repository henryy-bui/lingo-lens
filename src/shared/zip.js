/*
 * A small reader for ZIP files, which is what an EPUB book is. It reads the list of files at the
 * end of the archive, and then only the files that are asked for, so a large book opens as quickly
 * as a small one and never sits in memory as a whole. Files are unpacked with the browser's own
 * DecompressionStream, so no library is needed. Files that are stored or deflated are read.
 * Encrypted files and the very large ZIP64 format are not.
 *
 * Works in extension pages and in Node tests.
 */

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const MAX_FILE_BYTES = 30 * 1024 * 1024; // one unpacked file, so a damaged archive cannot fill the memory
const MAX_END_BYTES = 22 + 0xffff; // the end record, with the longest comment it may have

export class ZipError extends Error {}

async function inflate(packed, limit) {
  const reader = packed.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let length = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    length += part.value.length;
    // The size written in the archive can be wrong on purpose, so what really comes out is counted.
    if (length > limit) {
      await reader.cancel().catch(() => {});
      throw new ZipError('A file in this archive is too large to open.');
    }
    chunks.push(part.value);
  }
  const out = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/**
 * Opens a ZIP archive from a Blob, a File or an ArrayBuffer. Resolves with { names, has(name),
 * size(name), bytes(name), text(name) }. size is that of the unpacked file. bytes and text resolve
 * with the unpacked file, and reject with a ZipError when it cannot be read.
 */
export async function readZip(source) {
  const blob = source instanceof Blob ? source : new Blob([source]);
  const viewOf = async (from, to) => new DataView(await blob.slice(Math.max(0, from), to).arrayBuffer());

  const tail = await viewOf(blob.size - MAX_END_BYTES, blob.size);
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0 && end < 0; i--) if (tail.getUint32(i, true) === END_OF_DIRECTORY) end = i;
  if (end < 0) throw new ZipError('This file is not a ZIP archive.');
  const count = tail.getUint16(end + 10, true);
  const length = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  if (count === 0xffff || start === 0xffffffff) throw new ZipError('This archive is too large to open.');

  const directory = await viewOf(start, start + length);
  const decoder = new TextDecoder();
  const entries = new Map();
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (at + 46 > directory.byteLength || directory.getUint32(at, true) !== DIRECTORY_ENTRY) throw new ZipError('This ZIP archive is damaged.');
    const nameLength = directory.getUint16(at + 28, true);
    if (at + 46 + nameLength > directory.byteLength) throw new ZipError('This ZIP archive is damaged.');
    entries.set(decoder.decode(new Uint8Array(directory.buffer, at + 46, nameLength)), {
      encrypted: (directory.getUint16(at + 8, true) & 1) === 1,
      method: directory.getUint16(at + 10, true),
      packed: directory.getUint32(at + 20, true),
      size: directory.getUint32(at + 24, true),
      header: directory.getUint32(at + 42, true),
    });
    at += 46 + nameLength + directory.getUint16(at + 30, true) + directory.getUint16(at + 32, true);
  }

  async function bytes(name) {
    const entry = entries.get(name);
    if (!entry) throw new ZipError(`"${name}" is not in this archive.`);
    if (entry.encrypted) throw new ZipError(`"${name}" is encrypted.`);
    if (entry.size > MAX_FILE_BYTES) throw new ZipError(`"${name}" is too large to open.`);
    const header = await viewOf(entry.header, entry.header + 30);
    if (header.byteLength < 30 || header.getUint32(0, true) !== LOCAL_HEADER) throw new ZipError('This ZIP archive is damaged.');
    const from = entry.header + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    const packed = blob.slice(from, from + entry.packed);
    if (entry.method === 0) return new Uint8Array(await packed.arrayBuffer());
    if (entry.method !== 8) throw new ZipError(`"${name}" is packed in a way LingoLens cannot read.`);
    try {
      return await inflate(packed, MAX_FILE_BYTES);
    } catch (err) {
      throw err instanceof ZipError ? err : new ZipError(`"${name}" could not be unpacked. The archive may be damaged.`);
    }
  }

  return {
    names: [...entries.keys()],
    has: (name) => entries.has(name),
    size: (name) => entries.get(name)?.size || 0,
    bytes,
    text: async (name) => new TextDecoder().decode(await bytes(name)),
  };
}
