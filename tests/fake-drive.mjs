/*
 * An in memory stand in for the Google Drive REST API, as far as src/lib/drive.js uses it: marked
 * files, JSON files, uploads in pieces and downloads in pieces. Use it with installChromeMock of
 * fake-google.mjs, which signs the learner in.
 */
import { createHash } from 'node:crypto';

export function createFakeDrive() {
  const files = new Map(); // id -> { id, name, mark, parents, mimeType, bytes, trashed, created }
  const uploads = new Map(); // upload id -> { about, type, total, bytes }
  const calls = [];
  let count = 0;
  let offline = false;

  const json = (status, data, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  const md5 = (bytes) => createHash('md5').update(bytes).digest('hex');
  const missing = () => json(404, { error: { message: 'File not found' } });
  const bytesOf = async (body) => new Uint8Array(body == null ? 0 : await new Response(body).arrayBuffer());
  const join = (a, b) => {
    const out = new Uint8Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  };
  const make = (about, bytes = new Uint8Array(0)) => {
    const id = `drive${(count += 1)}`;
    files.set(id, { id, name: about.name, mark: about.appProperties?.lingolens || '', parents: about.parents || [], mimeType: about.mimeType || '', bytes, trashed: false, created: count });
    return id;
  };

  async function fetchImpl(address, options = {}) {
    if (offline) throw new TypeError('fetch failed');
    const url = new URL(address);
    const method = options.method || 'GET';
    const headers = new Headers(options.headers || {});
    calls.push({ method, path: url.pathname, query: url.search });
    const id = decodeURIComponent(url.pathname.split('/files/')[1] || '');
    const upload = url.pathname.startsWith('/upload/');

    if (!upload && !id && method === 'GET') {
      const mark = /value='([^']+)'/.exec(url.searchParams.get('q') || '')?.[1];
      const found = [...files.values()].filter((file) => !file.trashed && file.mark === mark).sort((a, b) => a.created - b.created);
      return json(200, { files: found.map((file) => ({ id: file.id, name: file.name, size: String(file.bytes.length) })) });
    }
    if (!upload && !id && method === 'POST') {
      const about = JSON.parse(options.body);
      if ((about.parents || []).some((parent) => !files.has(parent) || files.get(parent).trashed)) return missing();
      return json(200, { id: make(about) });
    }
    if (!upload && id && method === 'GET') {
      const file = files.get(id);
      if (!file || file.trashed) return missing();
      if (url.searchParams.get('alt') !== 'media') return json(200, { id, md5Checksum: md5(file.bytes), size: String(file.bytes.length), trashed: false });
      const range = /bytes=(\d+)-(\d+)/.exec(headers.get('Range') || '');
      return new Response(range ? file.bytes.slice(Number(range[1]), Number(range[2]) + 1) : file.bytes, { status: range ? 206 : 200 });
    }
    if (!upload && id && method === 'PATCH') {
      const file = files.get(id);
      if (!file) return missing();
      Object.assign(file, JSON.parse(options.body));
      return json(200, { id });
    }
    if (upload && id && method === 'PATCH') {
      const file = files.get(id);
      if (!file || file.trashed) return missing();
      file.bytes = await bytesOf(options.body);
      return json(200, { id, md5Checksum: md5(file.bytes) });
    }
    if (upload && method === 'POST' && url.searchParams.get('uploadType') === 'resumable') {
      const about = JSON.parse(options.body);
      if ((about.parents || []).some((parent) => !files.has(parent) || files.get(parent).trashed)) return missing();
      const uploadId = `up${(count += 1)}`;
      uploads.set(uploadId, { about, total: Number(headers.get('X-Upload-Content-Length')), bytes: new Uint8Array(0) });
      return json(200, {}, { Location: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=${uploadId}` });
    }
    if (upload && method === 'PUT') {
      const session = uploads.get(url.searchParams.get('upload_id'));
      if (!session) return missing();
      if (session.fileId) return json(200, { id: session.fileId });
      const range = /bytes (\d+)-(\d+)\//.exec(headers.get('Content-Range') || '');
      if (range) {
        if (Number(range[1]) !== session.bytes.length) return json(400, { error: { message: 'Wrong offset' } });
        session.bytes = join(session.bytes, await bytesOf(options.body));
      }
      if (session.bytes.length < session.total) return new Response(null, { status: 308, headers: session.bytes.length ? { Range: `bytes=0-${session.bytes.length - 1}` } : {} });
      session.fileId = make(session.about, session.bytes);
      return json(200, { id: session.fileId });
    }
    return json(404, { error: { message: `No fake route for ${method} ${url.pathname}` } });
  }

  const marked = (mark) => [...files.values()].filter((file) => file.mark === mark && !file.trashed);
  return {
    files,
    calls,
    fetch: fetchImpl,
    marked,
    /** The records of the account, as the file in Drive holds them. */
    state: () => JSON.parse(new TextDecoder().decode(marked('state')[0].bytes)).items,
    setOffline: (value) => (offline = value),
  };
}

/** The files of the library on one computer, for useLibraryFiles. */
export function createFakeLibraryFiles() {
  const kept = new Map();
  const name = (kind, id) => `${kind}/${id}`;
  return {
    kept,
    get: async (kind, id) => kept.get(name(kind, id)) || null,
    put: async (kind, id, file) => void kept.set(name(kind, id), file),
    remove: async (kind, id) => void (kept.delete(name(kind, id)), kept.delete(name(kind, `cover-${id}`))),
    drop: async (kind, id) => void kept.delete(name(kind, id)),
    cover: async (kind, id) => kept.get(name(kind, `cover-${id}`)),
    keepCover: async (kind, id, cover) => void kept.set(name(kind, `cover-${id}`), cover),
    ids: async (kind) => [...kept.keys()].filter((key) => key.startsWith(`${kind}/`) && !key.startsWith(`${kind}/cover-`)).map((key) => key.slice(kind.length + 1)),
  };
}
