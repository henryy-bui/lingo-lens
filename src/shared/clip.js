/*
 * Turns a saved YouTube source link into a short clip for the review card (pure functions).
 *
 * Links saved from YouTube look like https://www.youtube.com/watch?v=VIDEO&t=83s, where the time
 * is one second before the subtitle line with the word. The clip plays from there for a few
 * seconds in YouTube's privacy enhanced player (youtube-nocookie.com), with subtitles on.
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
 * Returns { videoId, start, end, label, embedUrl, watchUrl }.
 */
export function youtubeClip(link, { seconds = CLIP_SECONDS } = {}) {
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
  embed.search = new URLSearchParams({ start: String(start), end: String(end), autoplay: '1', rel: '0', playsinline: '1', cc_load_policy: '1' }).toString();
  return {
    videoId,
    start,
    end,
    label: formatClipTime(start),
    embedUrl: embed.href,
    watchUrl: `https://www.youtube.com/watch?v=${videoId}&t=${start}s`,
  };
}

/** The clip from the most recent YouTube source of a word, or null. */
export function latestClip(sources) {
  for (const source of [...(sources || [])].reverse()) {
    const clip = youtubeClip(source);
    if (clip) return clip;
  }
  return null;
}
