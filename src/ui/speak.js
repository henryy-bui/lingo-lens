/*
 * Reading a word or a sentence aloud, for the save form, the review card and the practice pages,
 * and explaining why the learner could not be heard.
 */
import { send } from './dom.js';
import { speechProblem } from '../shared/speaking.js';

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

/* A plain voice comes before a variant such as "English (America)+Adam". */
const plainFirst = (pool) => pool.find((v) => !v.name.includes('+')) || pool[0];

/** A voice with exactly the chosen accent, or undefined when the browser has none. */
export function accentVoice(voices, lang = accent) {
  const [, region] = lang.split('-');
  return plainFirst(voices.filter((v) => new RegExp(`^en[-_]${region}`, 'i').test(v.lang)));
}

/** A voice with the chosen accent if the browser has one, and any English voice otherwise. */
export function pickVoice(voices, lang = accent) {
  return accentVoice(voices, lang) || plainFirst(voices.filter((v) => /^en/i.test(v.lang)));
}

let utterance = null; // kept so Chrome does not drop its events before it finishes

/** Resolves true once the browser starts speaking (with whole, once it has finished), or false when its voice fails. */
function speakWithBrowser(synth, text, voice, whole) {
  return new Promise((resolve) => {
    synth.cancel();
    utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = accent;
    utterance.rate = 0.92;
    utterance.voice = voice;
    let timer = setTimeout(() => {
      synth.cancel();
      resolve(false);
    }, 5000);
    const finish = () => {
      clearTimeout(timer);
      resolve(true);
    };
    utterance.addEventListener('start', () => {
      if (!whole) return finish();
      // Some voices never say that they finished, so the wait has an end of its own.
      clearTimeout(timer);
      timer = setTimeout(finish, 3000 + text.length * 150);
    });
    utterance.addEventListener('end', finish);
    utterance.addEventListener('error', (event) => {
      clearTimeout(timer);
      // Interrupted or canceled means a newer request took over, which is not a failure.
      resolve(event.error === 'interrupted' || event.error === 'canceled');
    });
    synth.speak(utterance);
  });
}

/**
 * Reads text aloud in the chosen accent. The browser's own voice comes first (free, works offline).
 * When the browser has no voice with that accent, such as Chrome for Australian English or Brave on
 * Linux for any accent, online audio in that accent is used instead. If that fails too, for example
 * offline, another English voice of the browser is better than silence. Resolves when the text
 * starts, or with whole: true when it has been read to its end. Rejects with a message to show when
 * nothing works.
 */
export async function speak(text, { whole = false } = {}) {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!value) return;
  const synth = globalThis.speechSynthesis;
  const voices = synth ? await loadVoices(synth) : [];
  const exact = accentVoice(voices);
  if (exact && (await speakWithBrowser(synth, value, exact, whole))) return;
  try {
    await send('SPEAK', { text: value, lang: accent, whole });
  } catch (err) {
    const other = exact ? null : pickVoice(voices);
    if (!other || !(await speakWithBrowser(synth, value, other, whole))) throw err;
  }
}

/**
 * The message for a failed speech recognition, after a look at the microphone and the browser. what is
 * "word" or "line". recording: only the microphone was needed, which every browser has.
 */
export async function explainSpeechError(error, what, { recording = false } = {}) {
  const [permission, microphones] = await Promise.all([
    Promise.resolve(navigator.permissions?.query({ name: 'microphone' })).then((status) => status?.state, () => ''),
    Promise.resolve(navigator.mediaDevices?.enumerateDevices()).then((devices) => devices?.filter((device) => device.kind === 'audioinput').length, () => null),
  ]);
  const brave = !recording && (!!navigator.brave || !!navigator.userAgentData?.brands?.some(({ brand }) => brand === 'Brave'));
  return speechProblem(error, { what, permission, microphones, brave });
}
