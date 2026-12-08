/*
 * Reading a word or a sentence aloud, for the save form, the review card and the practice pages.
 */
import { send } from './dom.js';

/* The browser's voices load a moment after the page. Some browsers have none at all, so wait only briefly, once. */
let voicesLoaded = null;
function loadVoices(synth) {
  voicesLoaded ||= new Promise((resolve) => {
    if (synth.getVoices().length) return resolve();
    synth.addEventListener('voiceschanged', () => resolve(), { once: true });
    setTimeout(resolve, 800);
  });
  return voicesLoaded.then(() => synth.getVoices());
}

/*
 * The accent the learner chose under "Voice" in the popup: American, British or Australian English.
 * It is read once and kept up to date, so speaking never waits for the settings.
 */
const ACCENTS = ['en-US', 'en-GB', 'en-AU'];
let accent = 'en-US';
const readAccent = (settings) => {
  accent = ACCENTS.includes(settings?.voice) ? settings.voice : 'en-US';
};
if (globalThis.chrome?.storage?.sync) {
  chrome.storage.sync.get('settings').then(({ settings }) => readAccent(settings), () => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && changes.settings) readAccent(changes.settings.newValue);
  });
}

/** The language tag for speaking and for speech recognition, such as "en-GB". */
export const speechLang = () => accent;

/**
 * A voice with the chosen accent if the browser has one, and any English voice otherwise,
 * preferring a plain voice over a variant such as "English (America)+Adam".
 */
export function pickVoice(voices, lang = accent) {
  const [, region] = lang.split('-');
  const wanted = voices.filter((v) => new RegExp(`^en[-_]${region}`, 'i').test(v.lang));
  const pool = wanted.length ? wanted : voices.filter((v) => /^en/i.test(v.lang));
  return pool.find((v) => !v.name.includes('+')) || pool[0];
}

let utterance = null; // kept so Chrome does not drop its events before it finishes

/** Resolves true once the browser starts speaking, or false when its voice fails. */
function speakWithBrowser(synth, text, voice) {
  return new Promise((resolve) => {
    synth.cancel();
    utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = accent;
    utterance.rate = 0.92;
    utterance.voice = voice;
    const timer = setTimeout(() => {
      synth.cancel();
      resolve(false);
    }, 5000);
    utterance.addEventListener('start', () => {
      clearTimeout(timer);
      resolve(true);
    });
    utterance.addEventListener('error', (event) => {
      clearTimeout(timer);
      // Interrupted or canceled means a newer request took over, which is not a failure.
      resolve(event.error === 'interrupted' || event.error === 'canceled');
    });
    synth.speak(utterance);
  });
}

/**
 * Reads text aloud with the browser's own English voice (free, works offline). Browsers without
 * a voice, such as Brave on Linux, get online audio instead. Rejects with a message to show when
 * neither works.
 */
export async function speak(text) {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!value) return;
  const synth = globalThis.speechSynthesis;
  if (synth) {
    const voice = pickVoice(await loadVoices(synth));
    if (voice && (await speakWithBrowser(synth, value, voice))) return;
  }
  await send('SPEAK', { text: value });
}
