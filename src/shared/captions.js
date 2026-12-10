/*
 * Timed subtitle helpers: parse YouTube caption files, WebVTT (Udemy) and TTML (Netflix), find the line for a moment in the video,
 * line up a translated track with the original, and export to .srt or plain text.
 * Works as a classic content script (sets globalThis.LVCaptions) and as an ES module import.
 */
(function (root) {
  'use strict';

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  const decodeEntities = (text) =>
    text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
      if (code[0] === '#') {
        const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : match;
      }
      return ENTITIES[code.toLowerCase()] ?? match;
    });

  const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

  /** Sorts lines and trims overlaps so that at most one line is active at a time. */
  function finalize(cues) {
    const sorted = cues.filter((c) => c.text && Number.isFinite(c.start)).sort((a, b) => a.start - b.start);
    for (let i = 0; i < sorted.length; i++) {
      const cue = sorted[i];
      if (!(cue.end > cue.start)) cue.end = cue.start + 2;
      const next = sorted[i + 1];
      if (next && cue.end > next.start) cue.end = Math.max(cue.start + 0.2, next.start);
    }
    return sorted;
  }

  /** YouTube's JSON caption format (fmt=json3), used by the web player. */
  function parseJson3(text) {
    let data;
    try {
      data = typeof text === 'string' ? JSON.parse(text) : text;
    } catch {
      return [];
    }
    const cues = [];
    for (const event of Array.isArray(data?.events) ? data.events : []) {
      if (!Array.isArray(event.segs)) continue;
      const body = clean(event.segs.map((seg) => seg?.utf8 || '').join(''));
      if (!body) continue;
      const start = (Number(event.tStartMs) || 0) / 1000;
      cues.push({ start, end: start + (Number(event.dDurationMs) || 0) / 1000, text: body });
    }
    return finalize(cues);
  }

  /** YouTube's XML caption formats: <text start="1.2" dur="3"> and srv3 <p t="1200" d="3000">. */
  function parseXml(text) {
    const cues = [];
    const re = /<(text|p)\b([^>]*)>([\s\S]*?)<\/\1>/g;
    let match;
    while ((match = re.exec(String(text)))) {
      const attrs = match[2];
      const attr = (name) => (attrs.match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1];
      const isText = match[1] === 'text';
      const start = isText ? parseFloat(attr('start')) : parseInt(attr('t'), 10) / 1000;
      const dur = isText ? parseFloat(attr('dur') || '0') : parseInt(attr('d') || '0', 10) / 1000;
      const body = clean(decodeEntities(match[3].replace(/<[^>]+>/g, ' ')));
      if (body && Number.isFinite(start)) cues.push({ start, end: start + (Number.isFinite(dur) ? dur : 0), text: body });
    }
    return finalize(cues);
  }

  const vttTime = (text) => {
    const parts = String(text).trim().replace(',', '.').split(':').map(Number);
    if (parts.some((n) => !Number.isFinite(n))) return NaN;
    return parts.reduce((total, n) => total * 60 + n, 0);
  };

  /** WebVTT, used by Udemy and many other video sites. Tags such as <c> and <v Speaker> are removed. */
  function parseVtt(text) {
    const cues = [];
    const blocks = String(text ?? '').replace(/\r\n?/g, '\n').split(/\n{2,}/);
    for (const block of blocks) {
      const lines = block.split('\n');
      const at = lines.findIndex((line) => line.includes('-->'));
      if (at < 0) continue;
      const [from, rest = ''] = lines[at].split('-->');
      const start = vttTime(from);
      const end = vttTime(rest.trim().split(/\s+/)[0]);
      const body = clean(decodeEntities(lines.slice(at + 1).join(' ').replace(/<[^>]+>/g, '')));
      if (body && Number.isFinite(start)) cues.push({ start, end: Number.isFinite(end) ? end : start, text: body });
    }
    return finalize(cues);
  }

  /** A TTML time: ticks ("12345t"), an offset ("1.5s", "200ms") or a clock time ("00:01:02.500" or with frames). */
  function ttmlTime(value, { tickRate, frameRate }) {
    const v = String(value ?? '').trim();
    let m = /^(\d+(?:\.\d+)?)t$/.exec(v);
    if (m) return Number(m[1]) / tickRate;
    m = /^(\d+(?:\.\d+)?)(h|ms|m|s|f)$/.exec(v);
    if (m) return Number(m[1]) * { h: 3600, m: 60, s: 1, ms: 0.001, f: 1 / frameRate }[m[2]];
    m = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?$/.exec(v);
    if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + (m[4] ? Number(m[4]) / frameRate : 0);
    return NaN;
  }

  /**
   * TTML (DFXP and IMSC), used by Netflix. A line may be split into several <p> elements with the same
   * times (for two speakers or two places on screen), which are joined into one line.
   */
  function parseTtml(text) {
    const body = String(text ?? '');
    const head = body.match(/<tt\b[^>]*>/)?.[0] || '';
    const number = (name, fallback) => Number(head.match(new RegExp(`\\b(?:ttp:)?${name}="([\\d.]+)"`))?.[1]) || fallback;
    const rates = { tickRate: number('tickRate', 10_000_000), frameRate: number('frameRate', 30) };
    const cues = [];
    const re = /<p\b([^>]*)>([\s\S]*?)<\/p>/g;
    let match;
    while ((match = re.exec(body))) {
      const attr = (name) => (match[1].match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1];
      const start = ttmlTime(attr('begin'), rates);
      const end = attr('end') != null ? ttmlTime(attr('end'), rates) : start + ttmlTime(attr('dur'), rates);
      const line = clean(decodeEntities(match[2].replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')));
      if (!line || !Number.isFinite(start)) continue;
      const last = cues[cues.length - 1];
      if (last && last.start === start && last.end === end) last.text = `${last.text} ${line}`;
      else cues.push({ start, end: Number.isFinite(end) ? end : start, text: line });
    }
    return finalize(cues);
  }

  function parseCaptions(text) {
    const body = String(text ?? '').replace(/^\uFEFF/, '').trimStart();
    if (!body) return [];
    if (body.startsWith('WEBVTT')) return parseVtt(body);
    if (body.startsWith('{')) return parseJson3(body);
    return /<tt\b/.test(body.slice(0, 2000)) ? parseTtml(body) : parseXml(body);
  }

  /** Index of the last line that started at or before time t, or -1 before the first line. */
  function findCueIndex(cues, t) {
    let lo = 0;
    let hi = cues.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].start <= t + 0.001) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return found;
  }

  /** Matches each original line with the translated line that starts at the same time. */
  function alignTranslations(cues, translated) {
    if (translated.length === cues.length) return translated.map((c) => c.text);
    const out = new Array(cues.length).fill('');
    let j = 0;
    for (let i = 0; i < cues.length; i++) {
      while (j < translated.length && translated[j].start < cues[i].start - 0.05) j++;
      if (j < translated.length && Math.abs(translated[j].start - cues[i].start) <= 0.05) out[i] = translated[j].text;
    }
    return out;
  }

  /** True when the track uses sentence punctuation (at least 2 sentence endings per 100 words). */
  function hasPunctuation(items) {
    let words = 0;
    let endings = 0;
    for (const item of items) {
      words += item.text.split(/\s+/).filter(Boolean).length;
      endings += (item.text.match(/[.!?…](?=["'”’)\]]*(\s|$))/g) || []).length;
    }
    return words > 0 && endings / words >= 0.02;
  }

  /* ---------- building full sentences ---------- */

  const ABBREVIATIONS = new Set(['mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e', 'u.s', 'u.k', 'no', 'vol', 'fig', 'approx', 'inc', 'ltd', 'co']);
  const TRAILING_CLOSERS = /["'”’)\]]+$/;

  /** Does this word end a sentence? "it." yes, "Mr." no, "3.5" no. */
  function endsSentence(word) {
    const w = String(word).replace(TRAILING_CLOSERS, '');
    if (!/[.!?…]$/.test(w)) return false;
    if (/[!?…]$/.test(w)) return true;
    const base = w.slice(0, -1).toLowerCase().replace(/^["'“‘(\[]+/, '');
    return !ABBREVIATIONS.has(base) && !/^[a-z]$/.test(base); // single letters like "A." in "U.S.A." or initials
  }

  /**
   * Small timed pieces of text. Auto generated tracks carry a time for every word, which lets a
   * sentence end in the middle of a subtitle event. Human tracks give one piece per event.
   */
  function parseChunks(text) {
    const body = String(text ?? '').trimStart();
    if (!body.startsWith('{')) return parseXml(body).map((c) => ({ start: c.start, end: c.end, text: c.text }));
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      return [];
    }
    const chunks = [];
    for (const event of Array.isArray(data?.events) ? data.events : []) {
      if (!Array.isArray(event.segs)) continue;
      const start = (Number(event.tStartMs) || 0) / 1000;
      const end = start + (Number(event.dDurationMs) || 0) / 1000;
      const timed = event.segs.length > 1 && event.segs.some((s) => s && s.tOffsetMs != null);
      if (!timed) {
        const whole = clean(event.segs.map((s) => s?.utf8 || '').join(''));
        if (whole) chunks.push({ start, end, text: whole });
        continue;
      }
      const words = event.segs
        .map((s) => ({ start: start + (Number(s?.tOffsetMs) || 0) / 1000, text: clean(s?.utf8 || '') }))
        .filter((w) => w.text);
      words.forEach((w, i) => chunks.push({ start: w.start, end: words[i + 1]?.start ?? Math.max(end, w.start + 0.3), text: w.text }));
    }
    chunks.sort((a, b) => a.start - b.start);
    for (let i = 0; i < chunks.length - 1; i++) if (chunks[i].end > chunks[i + 1].start) chunks[i].end = Math.max(chunks[i].start, chunks[i + 1].start);
    return chunks;
  }

  /** Splits a timed piece where a sentence ends inside it, sharing out the time by length. */
  function splitPiece(chunk) {
    const words = chunk.text.split(' ');
    const pieces = [];
    let current = [];
    words.forEach((word, i) => {
      current.push(word);
      const next = words[i + 1];
      if (next && endsSentence(word) && /^["'“‘(\[]?[\p{Lu}\d]/u.test(next)) {
        pieces.push(current.join(' '));
        current = [];
      }
    });
    if (current.length) pieces.push(current.join(' '));
    if (pieces.length === 1) return [chunk];
    const total = chunk.text.length || 1;
    let offset = 0;
    return pieces.map((piece) => {
      const start = chunk.start + ((chunk.end - chunk.start) * offset) / total;
      offset += piece.length + 1;
      return { start, end: chunk.start + ((chunk.end - chunk.start) * Math.min(offset, total)) / total, text: piece };
    });
  }

  /** Does this word end a clause ("however," "first:")? A good place to break a long sentence. */
  const endsClause = (word) => /[,;:]$/.test(String(word).replace(TRAILING_CLOSERS, ''));

  /**
   * Joins timed pieces into full sentences. Without punctuation (some auto generated tracks)
   * lines are cut at pauses in speech instead, and kept to a readable length.
   * A very long sentence is split into a few lines, preferably after a comma, so that one line
   * never covers a large part of the video.
   */
  function buildSentences(chunks, options = {}) {
    const punctuated = options.punctuated ?? hasPunctuation(chunks);
    const maxWords = options.maxWords ?? (punctuated ? 24 : 16);
    const softWords = options.softWords ?? (punctuated ? 14 : Infinity);
    const maxGap = options.maxGap ?? (punctuated ? 2.5 : 0.75);
    const maxDuration = options.maxDuration ?? (punctuated ? 12 : 7);
    const sentences = [];
    let cur = null;
    const flush = () => {
      if (cur?.words.length) sentences.push({ start: cur.start, end: cur.end, text: cur.words.join(' ') });
      cur = null;
    };
    for (const chunk of chunks) {
      for (const piece of splitPiece(chunk)) {
        const words = piece.text.split(' ').filter(Boolean);
        if (!words.length) continue;
        const noise = /^\[[^\]]*\]$/.test(piece.text); // [Music], [Applause]
        if (cur && (noise || piece.start - cur.end > maxGap || piece.start - cur.start > maxDuration || (cur.words.length >= 4 && cur.words.length + words.length > maxWords))) flush();
        if (!cur) cur = { start: piece.start, end: piece.end, words: [] };
        cur.words.push(...words);
        cur.end = Math.max(cur.end, piece.end);
        const last = words[words.length - 1];
        if (noise || (punctuated && endsSentence(last)) || (cur.words.length >= softWords && endsClause(last))) flush();
      }
    }
    flush();
    return finalize(sentences);
  }

  function formatTime(seconds) {
    const total = Math.max(0, Math.floor(seconds));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  }

  function srtTime(seconds) {
    const ms = Math.max(0, Math.round(seconds * 1000));
    const pad = (n, w = 2) => String(n).padStart(w, '0');
    return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
  }

  function toSrt(cues, { withTranslation = false } = {}) {
    return cues
      .map((cue, i) => {
        const lines = [cue.text];
        if (withTranslation && cue.translation) lines.push(cue.translation);
        return `${i + 1}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${lines.join('\n')}\n`;
      })
      .join('\n');
  }

  function toPlainText(cues, { withTranslation = false, withTimes = true } = {}) {
    return cues
      .map((cue) => {
        const head = withTimes ? `[${formatTime(cue.start)}] ` : '';
        return withTranslation && cue.translation ? `${head}${cue.text}\n${' '.repeat(head.length)}${cue.translation}` : `${head}${cue.text}`;
      })
      .join('\n');
  }

  root.LVCaptions = Object.freeze({
    parseCaptions,
    parseJson3,
    parseXml,
    parseVtt,
    parseTtml,
    parseChunks,
    buildSentences,
    endsSentence,
    endsClause,
    findCueIndex,
    alignTranslations,
    hasPunctuation,
    formatTime,
    toSrt,
    toPlainText,
  });
})(globalThis);
