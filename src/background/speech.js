/*
 * Online pronunciation, played by the offscreen page, for browsers without a voice with the chosen accent.
 */
import { speechUrls } from '../lib/speech.js';

const OFFSCREEN_PAGE = 'src/offscreen/offscreen.html';
let creatingOffscreen = null;

async function ensureOffscreen() {
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [chrome.runtime.getURL(OFFSCREEN_PAGE)],
  });
  if (contexts.length) return;
  creatingOffscreen ||= chrome.offscreen
    .createDocument({ url: OFFSCREEN_PAGE, reasons: ['AUDIO_PLAYBACK'], justification: 'Reads words aloud when the browser has no voice of its own.' })
    .finally(() => {
      creatingOffscreen = null;
    });
  await creatingOffscreen;
}

/**
 * Plays the text with online audio in the chosen accent, for browsers without a voice for it (see src/lib/speech.js).
 * Resolves when it starts, or with whole when it has been read to its end.
 */
export async function speakOnline(text, lang, { whole = false } = {}) {
  const urls = speechUrls(text, lang);
  if (!urls.length) return {};
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'OFFSCREEN_PLAY', urls, whole }).catch(() => null);
  if (!res?.ok) throw new Error('LingoLens could not play the pronunciation. Please check your internet connection and try again.');
  return {};
}
