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

/** An American English voice if there is one, preferring a plain voice over a variant such as "English (America)+Adam". */
function pickVoice(voices) {
  const american = voices.filter((v) => /^en[-_]US/i.test(v.lang));
  const pool = american.length ? american : voices.filter((v) => /^en/i.test(v.lang));
  return pool.find((v) => !v.name.includes('+')) || pool[0];
}

let utterance = null; // kept so Chrome does not drop its events before it finishes

/** Resolves true once the browser starts speaking, or false when its voice fails. */
function speakWithBrowser(synth, text, voice) {
  return new Promise((resolve) => {
    synth.cancel();
    utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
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
