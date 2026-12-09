/*
 * Online pronunciation, used only when the browser has no voice with the accent the learner chose.
 *
 * Chrome ships Google's American and British voices, but no Australian one, and some browsers have
 * no voice at all. Brave on Linux, for example, has none unless it is started with
 * --enable-speech-dispatcher. In those cases the audio comes from Google's public translate speech
 * endpoint, which is unofficial and may change. It reads at most about 200 characters per request,
 * so longer examples are split and played in order.
 */

const SPEECH_URL = 'https://translate.googleapis.com/translate_tts';
export const MAX_CHUNK = 180;

const tidy = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

/** Splits a piece that is still too long at the given boundary, keeping the boundary on the left. */
function splitAt(piece, boundary) {
  return piece.length <= MAX_CHUNK ? [piece] : piece.split(boundary).filter(Boolean);
}

/** Packs small pieces back together, so each request carries as much as it can. */
function pack(pieces) {
  const chunks = [];
  for (const piece of pieces) {
    const last = chunks.length - 1;
    if (last >= 0 && chunks[last].length + 1 + piece.length <= MAX_CHUNK) chunks[last] += ` ${piece}`;
    else chunks.push(piece);
  }
  return chunks;
}

/** Splits text into pieces of at most MAX_CHUNK characters: at sentence ends, then at commas, then between words. */
export function splitForSpeech(text) {
  const clean = tidy(text);
  if (!clean) return [];
  if (clean.length <= MAX_CHUNK) return [clean];
  const pieces = splitAt(clean, /(?<=[.!?]["')\]]*)\s+/)
    .flatMap((piece) => splitAt(piece, /(?<=[,;:])\s+/))
    .flatMap((piece) => splitAt(piece, /\s+/))
    .flatMap((piece) => (piece.length <= MAX_CHUNK ? [piece] : piece.match(new RegExp(`.{1,${MAX_CHUNK}}`, 'g'))));
  return pack(pieces);
}

/* The accents the speech endpoint reads English in. Anything else gets its plain English voice. */
const ACCENTS = ['en-US', 'en-GB', 'en-AU'];

/** The English audio links for the text in the given accent, such as "en-GB", in the order they should play. */
export function speechUrls(text, lang) {
  const tl = ACCENTS.includes(lang) ? lang : 'en';
  return splitForSpeech(text).map((chunk) => {
    const url = new URL(SPEECH_URL);
    url.search = new URLSearchParams({ ie: 'UTF-8', client: 'gtx', tl, q: chunk }).toString();
    return url.toString();
  });
}
