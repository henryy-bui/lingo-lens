/*
 * Online pronunciation, played by the offscreen page, for browsers without a voice of their own.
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

/** Plays the text with online audio, for browsers without a voice of their own (see src/lib/speech.js). */
export async function speakOnline(text) {
  const urls = speechUrls(text);
  if (!urls.length) return {};
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'OFFSCREEN_PLAY', urls }).catch(() => null);
  if (!res?.ok) throw new Error('LingoLens could not play the pronunciation. Please check your internet connection and try again.');
  return {};
}
