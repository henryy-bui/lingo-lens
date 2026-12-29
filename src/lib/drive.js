/*
 * The Google Drive REST calls LingoLens needs to keep an account the same on every computer.
 *
 * With the drive.file scope LingoLens reaches only the files it made itself. Each of them carries a
 * mark (appProperties.lingolens), which is how another computer of the same account finds them:
 *   folder   the "LingoLens" folder everything is kept in
 *   state    the file with the records of the account (see src/shared/account-merge.js)
 *   book     an EPUB book or a PDF from the learner's library
 *
 * Books are sent and fetched in pieces, so no request takes long and a piece that failed is the only
 * one sent again.
 */
import { ApiError, googleFetch, googleRequest } from './auth.js';

const FILES = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const MARK = 'lingolens';

/* Google asks for pieces in multiples of 256 KB. */
export const PIECE_BYTES = 8 * 1024 * 1024;

/** The files LingoLens made with this mark, the oldest first: [{ id, name, size }]. */
export async function findMarked(mark) {
  const params = new URLSearchParams({
    q: `appProperties has { key='${MARK}' and value='${mark}' } and trashed = false`,
    fields: 'files(id,name,size,createdTime)',
    orderBy: 'createdTime',
    pageSize: '100',
    spaces: 'drive',
  });
  const data = await googleFetch(`${FILES}?${params}`);
  return data?.files || [];
}

const about = (name, mark, folderId, more = {}) => ({ name, appProperties: { [MARK]: mark }, ...(folderId ? { parents: [folderId] } : {}), ...more });

export async function createFolder(name) {
  const made = await googleFetch(`${FILES}?fields=id`, { method: 'POST', body: about(name, 'folder', '', { mimeType: FOLDER_MIME }) });
  return made.id;
}

/** Makes an empty JSON file. Returns its id. */
export async function createJsonFile(name, mark, folderId) {
  const made = await googleFetch(`${FILES}?fields=id`, { method: 'POST', body: about(name, mark, folderId, { mimeType: 'application/json' }) });
  return made.id;
}

/** What a JSON file holds, or null when it is empty or cannot be read as JSON. */
export async function readJsonFile(fileId) {
  const res = await googleRequest(`${FILES}/${encodeURIComponent(fileId)}?alt=media`);
  try {
    return JSON.parse(await res.text());
  } catch {
    return null;
  }
}

/** Writes a JSON file. Returns the fingerprint Drive keeps of what it holds now, or '' when Drive names none. */
export async function writeJsonFile(fileId, data) {
  const res = await googleRequest(`${UPLOAD}/${encodeURIComponent(fileId)}?uploadType=media&fields=id,md5Checksum`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  return (await res.json().catch(() => null))?.md5Checksum || '';
}

/** The fingerprint Drive keeps of what a file holds. A small question, which tells whether the file changed without fetching it. */
export async function fileChecksum(fileId) {
  return (await googleFetch(`${FILES}/${encodeURIComponent(fileId)}?fields=md5Checksum`))?.md5Checksum || '';
}

/** True when Drive has the whole file and it is not in the bin, so the copy on this computer can go. */
export async function holdsFile(fileId, size) {
  try {
    const about = await googleFetch(`${FILES}/${encodeURIComponent(fileId)}?fields=size,trashed`);
    return !!about && !about.trashed && Number(about.size) === size;
  } catch (err) {
    if (err?.status !== 404) throw err;
    return false;
  }
}

/** Moves a file to the bin of the learner's Drive, where Google keeps it for 30 days. A file that is gone already is fine. */
export async function binFile(fileId) {
  try {
    await googleFetch(`${FILES}/${encodeURIComponent(fileId)}?fields=id`, { method: 'PATCH', body: { trashed: true } });
  } catch (err) {
    if (err?.status !== 404) throw err;
  }
}

/** How many bytes of an upload Google has, from the Range header of its answer ("bytes=0-8388607"). */
const received = (res) => {
  const match = /(\d+)\s*$/.exec(res.headers.get('Range') || '');
  return match ? Number(match[1]) + 1 : 0;
};

/**
 * Sends a file to Drive in pieces. Returns the id of the new file.
 *   session: the address of an upload that was started before, to go on with it.
 *   onSession(address): called once the upload has an address, so it can be gone on with later.
 *   onPiece(sent, total): called after every piece.
 */
export async function uploadFile(file, { name, mark = 'book', folderId = '', session = '', onSession = () => {}, onPiece = () => {} } = {}) {
  const total = file.size;
  const type = file.type || 'application/octet-stream';
  let address = session;
  let sent = 0;

  if (address) {
    // Asks how far the earlier upload came. Anything but "go on" starts a new one.
    const res = await googleRequest(address, { method: 'PUT', headers: { 'Content-Range': `bytes */${total}` }, allow: [308, 400, 404, 410] });
    if (res.ok) return (await res.json()).id;
    if (res.status === 308) sent = received(res);
    else address = '';
  }
  if (!address) {
    const res = await googleRequest(`${UPLOAD}?uploadType=resumable&fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(total) },
      body: JSON.stringify(about(name, mark, folderId)),
    });
    address = res.headers.get('Location') || '';
    if (!address) throw new ApiError(500, 'Google Drive did not start the upload.');
    await onSession(address);
  }

  for (;;) {
    const end = Math.min(total, sent + PIECE_BYTES);
    const res = await googleRequest(address, {
      method: 'PUT',
      headers: { 'Content-Type': type, 'Content-Range': total ? `bytes ${sent}-${end - 1}/${total}` : 'bytes */0' },
      body: file.slice(sent, end),
      allow: [308],
    });
    if (res.status !== 308) return (await res.json()).id;
    const now = received(res);
    if (now <= sent) throw new ApiError(500, 'Google Drive did not take the next part of the file.');
    sent = now;
    await onPiece(sent, total);
  }
}

/** Fetches a file from Drive in pieces. Returns a Blob. size is the size of the file in bytes. */
export async function downloadFile(fileId, size, { type = '', onPiece = () => {} } = {}) {
  const url = `${FILES}/${encodeURIComponent(fileId)}?alt=media`;
  const pieces = [];
  let got = 0;
  while (got < size) {
    const end = Math.min(size, got + PIECE_BYTES);
    const res = await googleRequest(url, { headers: { Range: `bytes=${got}-${end - 1}` } });
    const piece = await res.blob();
    if (!piece.size) throw new ApiError(500, 'Google Drive sent an empty part of the file.');
    pieces.push(piece);
    got += piece.size;
    await onPiece(Math.min(got, size), size);
  }
  return new Blob(pieces, { type });
}
