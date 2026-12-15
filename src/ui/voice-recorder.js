/*
 * Records the learner's own voice, to hear it right after the original. Used by the review card and
 * by shadowing on video pages.
 *
 * Only the last recording is kept, in memory. It is never saved or sent anywhere, and it is gone
 * when the learner moves on. It needs a microphone but no speech recognition, so it also works in
 * browsers without one, such as Brave. The recording is played with Web Audio rather than an audio
 * element, so a website's own security rules cannot block it.
 */
import { explainSpeechError } from './speak.js';

/** False in a browser that cannot record, and on pages that may not ask for the microphone. */
export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && globalThis.MediaRecorder && globalThis.AudioContext);

/** A loudest sample below this is silence or noise: the microphone is muted, or not the right one. */
const QUIET = 0.02;

/** The speech recognition codes for the same problems, so both have the same messages. */
const PROBLEMS = { NotAllowedError: 'not-allowed', SecurityError: 'not-allowed', NotReadableError: 'not-allowed', NotFoundError: 'audio-capture' };

/**
 * maxSeconds: when a recording stops by itself. onChange(): the state changed. onTake(): a recording
 * is ready. onProblem(text): nothing could be recorded, with a message for the learner.
 * state is 'idle', 'asking' (for the microphone), 'recording' or 'playing'.
 */
export function createVoiceRecorder({ maxSeconds, onChange = () => {}, onTake, onProblem }) {
  let state = 'idle';
  let run = 0; // a new recording, or clear(), makes the answers of an older one late
  let recorder = null;
  let take = null;
  let source = null;
  let context = null;

  const set = (next) => {
    if (state === next) return;
    state = next;
    onChange();
  };
  const audio = () => (context ||= new AudioContext());

  async function start() {
    clear();
    const mine = run;
    set('asking');
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const text = await explainSpeechError(PROBLEMS[err?.name] || 'not-allowed', 'word', { recording: true });
      if (mine !== run) return;
      set('idle');
      onProblem(text);
      return;
    }
    const release = () => stream.getTracks().forEach((track) => track.stop());
    if (mine !== run) return release();

    const chunks = [];
    const rec = new MediaRecorder(stream);
    const timer = setTimeout(() => rec.state !== 'inactive' && rec.stop(), maxSeconds * 1000);
    rec.ondataavailable = (event) => chunks.push(event.data);
    rec.onstop = async () => {
      clearTimeout(timer);
      release();
      if (mine !== run) return;
      recorder = null;
      const sound = await new Blob(chunks).arrayBuffer().then((data) => audio().decodeAudioData(data)).catch(() => null);
      if (mine !== run) return;
      set('idle');
      if (!sound || sound.getChannelData(0).every((sample) => Math.abs(sample) < QUIET)) {
        onProblem('I could not hear anything in the recording. Please check that your microphone is on, and try again.');
        return;
      }
      take = sound;
      onTake();
    };
    recorder = rec;
    rec.start();
    set('recording');
  }

  function stopPlaying() {
    const playing = source;
    source = null;
    playing?.stop();
    if (state === 'playing') set('idle');
  }

  /** Plays the recording. Resolves when it ends, or when it is stopped. */
  function play() {
    stopPlaying();
    if (!take || state !== 'idle') return Promise.resolve();
    return new Promise((resolve) => {
      const playing = audio().createBufferSource();
      playing.buffer = take;
      playing.connect(audio().destination);
      playing.onended = () => {
        if (source === playing) stopPlaying();
        resolve();
      };
      source = playing;
      audio().resume();
      playing.start();
      set('playing');
    });
  }

  /** Stops everything and forgets the recording. */
  function clear() {
    run += 1;
    stopPlaying();
    const old = recorder;
    recorder = null;
    if (old && old.state !== 'inactive') old.stop();
    take = null;
    set('idle');
  }

  /** Starts a recording, or finishes the one that runs. */
  function toggle() {
    if (state === 'asking') return clear();
    if (state === 'recording') return recorder?.state === 'recording' && recorder.stop();
    return start();
  }

  return { toggle, play, stopPlaying, clear, hasTake: () => !!take, state: () => state };
}
