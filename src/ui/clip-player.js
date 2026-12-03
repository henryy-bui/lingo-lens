/*
 * The video clip on a review card, played smoothly.
 *
 *  1. The space for the video opens with a short slide instead of jumping into the page.
 *  2. While YouTube's player loads, the video's picture is shown, dimmed, with "Loading the clip".
 *     The player fades in only once the video really plays, so the learner never sees a black box.
 *  3. Playing the clip again moves the same player back to the start (YouTube's embed messages),
 *     instead of loading a new player each time.
 *  4. The video pauses at the end of the clip on its last picture, before YouTube's end screen.
 *
 * If the player never says it is playing (for example when YouTube shows an error or a consent
 * page), it is shown anyway after a few seconds, so the learner sees what YouTube says.
 */
import { h } from './dom.js';
import { PLAYER_STATES, listenMessage, playerCommand, readPlayerMessage } from '../shared/clip.js';

const PLAYER_ORIGIN = 'https://www.youtube-nocookie.com';
const SHOW_ANYWAY_MS = 6000;
const LISTEN_EVERY_MS = 250;
const STOP_EARLY = 0.25; // seconds before the end: the player reports its time about four times a second

/**
 * stage: the element that opens and closes (it holds frame). frame: where the player goes.
 * Returns { play(clip), reset(), isOpen() }.
 */
export function createClipPlayer({ stage, frame }) {
  let iframe = null;
  let clip = null;
  let ready = false;
  let wantPlay = false; // play from the start once the player is ready
  let listenTimer = 0;
  let showTimer = 0;
  let stopped = false; // paused at the end of the clip by us
  // The end is watched only after the player reported a time before it: right after "play again"
  // it may still report the old time at the end, which must not pause the clip at once.
  let armed = false;

  const poster = h('div', { class: 'clip-poster', 'aria-hidden': 'true' });
  const loading = h('div', { class: 'clip-loading', role: 'status' }, h('span', { class: 'clip-spinner', 'aria-hidden': 'true' }), 'Loading the clip');

  const send = (func, args) => iframe?.contentWindow?.postMessage(playerCommand(func, args), PLAYER_ORIGIN);

  function showPlayer() {
    clearTimeout(showTimer);
    frame.classList.add('playing');
  }

  function fromStart() {
    stopped = false;
    armed = false;
    send('seekTo', [clip.start, true]);
    send('playVideo');
  }

  function onMessage(event) {
    if (!iframe || event.source !== iframe.contentWindow || event.origin !== PLAYER_ORIGIN) return;
    const message = readPlayerMessage(event.data);
    if (!message) return;
    if (message.ready && !ready) {
      ready = true;
      clearInterval(listenTimer);
      if (wantPlay) {
        wantPlay = false;
        fromStart();
      }
    }
    if (message.state === PLAYER_STATES.playing) showPlayer();
    if (message.time != null && message.time < clip.end - STOP_EARLY - 0.1) armed = true;
    if (message.time != null && armed && !stopped && message.time >= clip.end - STOP_EARLY) {
      stopped = true;
      send('pauseVideo');
    }
  }
  window.addEventListener('message', onMessage);

  function load(next) {
    clearInterval(listenTimer);
    clearTimeout(showTimer);
    ready = false;
    wantPlay = false;
    stopped = false;
    armed = false;
    frame.classList.remove('playing');
    poster.style.backgroundImage = `url("${next.posterUrl}")`;
    iframe = h('iframe', {
      src: next.embedUrl,
      title: `Video clip at ${next.label}`,
      allow: 'autoplay; encrypted-media; picture-in-picture',
      referrerpolicy: 'strict-origin-when-cross-origin',
      allowfullscreen: '',
    });
    // The player only reports its state after it is asked to. Ask until it answers.
    iframe.addEventListener('load', () => {
      clearInterval(listenTimer);
      const target = iframe;
      listenTimer = setInterval(() => target.contentWindow?.postMessage(listenMessage(), PLAYER_ORIGIN), LISTEN_EVERY_MS);
    });
    showTimer = setTimeout(showPlayer, SHOW_ANYWAY_MS);
    frame.replaceChildren(poster, loading, iframe);
  }

  /** Plays the clip from its start: in the player already open for this clip, or in a new one. */
  function play(next) {
    if (!next) return;
    const same = iframe && clip && clip.embedUrl === next.embedUrl;
    clip = next;
    stage.classList.add('open');
    if (!same) load(next); // the player starts at the clip by itself (autoplay)
    else if (ready) fromStart();
    else wantPlay = true;
    // Bring the video into view once it has opened, without jumping.
    setTimeout(() => stage.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 300);
  }

  /** Closes the space and removes the player (a new card, or no clip). */
  function reset() {
    clearInterval(listenTimer);
    clearTimeout(showTimer);
    iframe = null;
    clip = null;
    ready = false;
    wantPlay = false;
    stage.classList.remove('open');
    frame.classList.remove('playing');
    frame.replaceChildren();
  }

  return { play, reset, isOpen: () => stage.classList.contains('open') };
}
