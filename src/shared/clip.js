/*
 * Turns a saved YouTube source link into a short clip for the review card (pure functions).
 *
 * Links saved from YouTube look like https://www.youtube.com/watch?v=VIDEO&t=83s, where the time
 * is one second before the subtitle line with the word. The clip plays from there for a few
 * seconds in YouTube's privacy enhanced player (youtube-nocookie.com), with subtitles on.
 *
 * YouTube only plays an embedded video when the request says which app embeds it, in the HTTP
 * Referer header, and refuses it otherwise with "Error 153". Chrome sends no Referer from an
 * extension page, so a network rule (clipRefererRule) adds one to the player requests of
 * LingoLens's own pages: an https address made of the app name and its store ID, as YouTube asks
 * of apps (developers.google.com/youtube/terms/required-minimum-functionality).
 */

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
export const CLIP_SECONDS = 10;

/** Seconds from a YouTube time value: "83", "83s", "1m23s" or "1h2m3s". NaN when unreadable. */
export function parseYoutubeTime(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (/^\d+$/.test(text)) return Number(text);
  const match = text.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!match || !text) return NaN;
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
}

/** "1:23" or "1:02:03". */
export function formatClipTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/**
 * The clip in a YouTube link, or null when the link is not a YouTube video with a time.
 * With origin (the page that shows the player), the player also takes commands from that page,
 * so the clip can be played again without loading the player again (see src/ui/clip-player.js).
 * Returns { videoId, start, end, label, embedUrl, watchUrl, posterUrl }.
 */
export function youtubeClip(link, { seconds = CLIP_SECONDS, origin = '' } = {}) {
  let url;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m|music)\./, '');
  let videoId = '';
  if (host === 'youtu.be') videoId = url.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' && url.pathname === '/watch') videoId = url.searchParams.get('v') || '';
  else if (host === 'youtube.com') videoId = url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)/)?.[1] || '';
  if (!VIDEO_ID.test(videoId)) return null;

  const start = parseYoutubeTime(url.searchParams.get('t') ?? url.searchParams.get('start'));
  if (!Number.isFinite(start)) return null;
  const end = start + seconds;
  const embed = new URL(`https://www.youtube-nocookie.com/embed/${videoId}`);
  const params = { start: String(start), end: String(end), autoplay: '1', rel: '0', playsinline: '1', cc_load_policy: '1' };
  if (origin) Object.assign(params, { enablejsapi: '1', origin });
  embed.search = new URLSearchParams(params).toString();
  return {
    videoId,
    start,
    end,
    label: formatClipTime(start),
    embedUrl: embed.href,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}&t=${start}s`,
    posterUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

/* ---------- talking to the player (YouTube's embed messages, as its IFrame API sends them) ---------- */

export const PLAYER_STATES = Object.freeze({ unstarted: -1, ended: 0, playing: 1, paused: 2, buffering: 3, cued: 5 });

/** A command for the player, such as playVideo or seekTo, ready for postMessage. */
export const playerCommand = (func, args = []) => JSON.stringify({ event: 'command', func, args, id: 1, channel: 'widget' });

/** Asks the player to send its state and time. Sent until the player answers. */
export const listenMessage = () => JSON.stringify({ event: 'listening', id: 1, channel: 'widget' });

/** What a message from the player says: { ready, state, time }, each only when it says so, or null. */
export function readPlayerMessage(data) {
  let message;
  try {
    message = typeof data === 'string' ? JSON.parse(data) : data;
  } catch {
    return null;
  }
  if (!message || typeof message !== 'object' || typeof message.event !== 'string') return null;
  const out = {};
  if (message.event === 'onReady' || message.event === 'initialDelivery') out.ready = true;
  const info = message.info && typeof message.info === 'object' ? message.info : null;
  if (info && Number.isFinite(info.playerState)) out.state = info.playerState;
  if (info && Number.isFinite(info.currentTime)) out.time = info.currentTime;
  if (message.event === 'onStateChange' && Number.isFinite(message.info)) out.state = message.info;
  return out;
}

export const CLIP_RULE_ID = 2;
export const CLIP_HOST = 'www.youtube-nocookie.com';

/** The Referer that identifies LingoLens to YouTube. The extension ID is fixed by the manifest key, so it never changes. */
export const clipReferer = (extensionId) => `https://lingolens.${extensionId}/`;

/** The network rule that adds the Referer to the clip player, only when one of LingoLens's pages loads it. */
export function clipRefererRule(extensionId) {
  return {
    id: CLIP_RULE_ID,
    priority: 1,
    action: { type: 'modifyHeaders', requestHeaders: [{ header: 'referer', operation: 'set', value: clipReferer(extensionId) }] },
    condition: { requestDomains: [CLIP_HOST], resourceTypes: ['sub_frame'], initiatorDomains: [extensionId] },
  };
}

/** The clip from the most recent YouTube source of a word, or null. */
export function latestClip(sources, options) {
  for (const source of [...(sources || [])].reverse()) {
    const clip = youtubeClip(source, options);
    if (clip) return clip;
  }
  return null;
}
