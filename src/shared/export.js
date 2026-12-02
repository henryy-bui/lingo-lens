/*
 * Turns vocabulary entries into files for other tools (pure functions, no browser APIs).
 *
 * Entries look like { key, word, ipa, meaning, type, examplesText: [], sources: [], added, status, due }.
 *
 * Anki: a tab separated text file with Anki's import headers (Anki 2.1.55 or newer), one Basic note
 * per word. Each note has a stable GUID, so importing a newer export updates the same notes.
 * CSV: RFC 4180, UTF-8 with a byte order mark so Excel shows accents and Asian scripts correctly.
 */
import { buildVocabIndex, findKnownTerms } from './text-tools.js';

/* ---------- CSV ---------- */

export const CSV_HEADERS = ['Word', 'IPA', 'Meaning', 'Type', 'Examples', 'Sources', 'Date Added', 'Status', 'Next Review'];

/* A cell starting with one of these could run as a formula when the file is opened in a spreadsheet app. */
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value) {
  let text = String(value ?? '');
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const STATUS_TEXT = { learning: 'Learning', known: 'Known' };

export function toCsv(entries) {
  const lines = [CSV_HEADERS.map(csvCell).join(',')];
  for (const e of entries) {
    lines.push(
      [e.word, e.ipa, e.meaning, e.type, (e.examplesText || []).join('\n'), (e.sources || []).join('\n'), e.added, STATUS_TEXT[e.status] || '', e.due]
        .map(csvCell)
        .join(',')
    );
  }
  return `﻿${lines.join('\r\n')}\r\n`;
}

/* ---------- Anki ---------- */

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Anki reads one note per line and splits fields on tabs, so neither may appear inside a field. */
const ankiField = (html) => html.replace(/[\t\r\n]+/g, ' ');

/** Short, stable id for a word, so a later import updates the same note (64 bit FNV-1a, as hex). */
export function stableGuid(key) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(String(key))) {
    hash ^= BigInt(byte);
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return `vt${hash.toString(16).padStart(16, '0')}`;
}

/** The example with the saved word in bold, in any of its forms ("ran" for "run"). */
function boldTerm(sentence, entry) {
  const { phraseIndex } = buildVocabIndex([{ key: entry.key, type: entry.type }]);
  let out = '';
  let last = 0;
  for (const match of findKnownTerms(sentence, phraseIndex)) {
    out += `${escapeHtml(sentence.slice(last, match.start))}<b>${escapeHtml(sentence.slice(match.start, match.end))}</b>`;
    last = match.end;
  }
  return out + escapeHtml(sentence.slice(last));
}

const isWebLink = (url) => /^https?:\/\//i.test(url || '');

function linkLabel(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return host === 'youtube.com' || host === 'youtu.be' ? 'Watch on YouTube' : host;
  } catch {
    return 'Source';
  }
}

export function ankiFront(entry) {
  let html = escapeHtml(entry.word);
  if (entry.ipa) html += `<br>${escapeHtml(entry.ipa)}`;
  if (entry.type) html += `<br><small><i>${escapeHtml(entry.type)}</i></small>`;
  return html;
}

export function ankiBack(entry) {
  const parts = [entry.meaning ? `<b>${escapeHtml(entry.meaning)}</b>` : '<i>No meaning saved yet</i>'];
  const examples = entry.examplesText || [];
  if (examples.length) parts.push(`<ul>${examples.map((text) => `<li>${boldTerm(text, entry)}</li>`).join('')}</ul>`);
  const links = (entry.sources || []).filter(isWebLink);
  if (links.length) {
    parts.push(`<small>${links.map((url) => `<a href="${escapeHtml(url)}">${escapeHtml(linkLabel(url))}</a>`).join(' | ')}</small>`);
  }
  return parts.join('<br>');
}

export function ankiTags(entry) {
  const tags = ['lingolens'];
  if (entry.type) tags.push(entry.type.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_'));
  if (entry.status === 'known') tags.push('known');
  return tags.join(' ');
}

export function toAnki(entries, { deck = 'LingoLens' } = {}) {
  const header = ['#separator:tab', '#html:true', '#notetype:Basic', `#deck:${deck.replace(/[\r\n]/g, ' ')}`, '#guid column:1', '#tags column:4'];
  const lines = entries.map((e) => [stableGuid(e.key), ankiFront(e), ankiBack(e), ankiTags(e)].map(ankiField).join('\t'));
  return `${[...header, ...lines].join('\n')}\n`;
}

/* ---------- choosing words and naming the file ---------- */

export function selectForExport(entries, { skipKnown = false } = {}) {
  return (entries || []).filter((e) => e.word && !(skipKnown && e.status === 'known')).sort((a, b) => a.row - b.row);
}

export function exportFileName(format, date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return format === 'anki' ? `lingolens-anki-${day}.txt` : `lingolens-${day}.csv`;
}
