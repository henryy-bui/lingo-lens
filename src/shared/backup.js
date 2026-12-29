/*
 * The LingoLens backup file: every word with its examples, sources and review progress, the
 * settings and the review history, as one JSON file the learner keeps.
 *
 * Pure functions only, so the Help page, the background and Node tests share them.
 */
import { EXTRA_COUNTS } from './progress.js';

export const BACKUP_FORMAT = 'lingolens-backup';
export const BACKUP_VERSION = 1;

const MAX_WORDS = 50_000;

/* Settings that only work after Chrome grants a permission. They are not restored, because the
 * permission is not part of the backup. The learner turns them on again in the popup. Between the
 * computers of one account they are synced, and the popup of each computer asks for the permission. */
export const PERMISSION_SETTINGS = ['webButton', 'webHighlight', 'openPdfInReader', 'udemy', 'coursera', 'netflix'];

const text = (value) => String(value ?? '').trim();
const list = (value) => (Array.isArray(value) ? value : text(value).split('\n')).map(text).filter(Boolean);

/** One word as it is kept in a backup. */
export function backupWord(entry) {
  return {
    word: text(entry.word),
    ipa: text(entry.ipa),
    meaning: text(entry.meaning),
    type: text(entry.type),
    examples: list(entry.examplesText ?? entry.examples),
    sources: list(entry.sources),
    added: text(entry.added),
    status: text(entry.status),
    due: text(entry.due),
    interval: Number.isFinite(entry.interval) ? entry.interval : null,
    ease: Number.isFinite(entry.ease) ? entry.ease : null,
    ...(entry.lapses > 0 ? { lapses: Math.round(entry.lapses) } : {}), // only for words that were forgotten
  };
}

export function buildBackup({ entries = [], settings = {}, reviewHistory = {}, sheetTitle = '', appVersion = '', createdAt = new Date().toISOString() } = {}) {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt,
    appVersion,
    sheetTitle,
    words: entries.map(backupWord).filter((w) => w.word),
    settings,
    reviewHistory,
  };
}

/** The file name, with the date, for example lingolens-backup-2026-12-02.json. */
export function backupFileName(createdAt) {
  return `lingolens-backup-${String(createdAt).slice(0, 10)}.json`;
}

/** Reads a backup file. Returns { backup } or { error } with a message for the learner. */
export function parseBackup(raw) {
  let data;
  try {
    data = JSON.parse(String(raw ?? '').replace(/^﻿/, ''));
  } catch {
    return { error: 'This file could not be read. Please choose a LingoLens backup file, which ends in .json.' };
  }
  if (!data || data.format !== BACKUP_FORMAT) return { error: 'This file is not a LingoLens backup.' };
  if (!(data.version >= 1)) return { error: 'This backup file is damaged.' };
  if (data.version > BACKUP_VERSION) return { error: 'This backup was made by a newer version of LingoLens. Please update LingoLens first.' };
  if (!Array.isArray(data.words) || data.words.length > MAX_WORDS) return { error: 'This backup file is damaged.' };
  const words = data.words.filter((w) => w && typeof w === 'object' && text(w.word)).map(backupWord);
  const settings = data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings) ? data.settings : {};
  const reviewHistory = {};
  for (const [day, counts] of Object.entries(data.reviewHistory && typeof data.reviewHistory === 'object' ? data.reviewHistory : {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !counts) continue;
    reviewHistory[day] = { reviewed: Math.max(0, Number(counts.reviewed) || 0), fresh: Math.max(0, Number(counts.fresh) || 0) };
    for (const name of EXTRA_COUNTS) {
      const count = Math.max(0, Number(counts[name]) || 0);
      if (count) reviewHistory[day][name] = count;
    }
  }
  return { backup: { ...data, words, settings, reviewHistory } };
}

/** What a restore would do, for the preview: how many words are new and how many are already saved. */
export function describeBackup(backup, existingKeys, normalizeTerm) {
  const seen = new Set(existingKeys);
  let fresh = 0;
  let existing = 0;
  for (const word of backup.words) {
    const key = normalizeTerm(word.word);
    if (!key) continue;
    if (seen.has(key)) existing += 1;
    else {
      fresh += 1;
      seen.add(key);
    }
  }
  return {
    words: backup.words.length,
    fresh,
    existing,
    historyDays: Object.keys(backup.reviewHistory).length,
    hasSettings: Object.keys(backup.settings).length > 0,
    createdAt: backup.createdAt || '',
    sheetTitle: text(backup.sheetTitle),
  };
}

/**
 * The settings to restore: known settings only, without the ones that need a permission. withPermission
 * keeps those too, for syncing between computers, where each computer asks for the permission itself.
 */
export function restorableSettings(saved, defaults, { withPermission = false } = {}) {
  const out = {};
  for (const [key, value] of Object.entries(saved || {})) {
    if (!(key in defaults) || (!withPermission && PERMISSION_SETTINGS.includes(key))) continue;
    const fallback = defaults[key];
    // The popup keeps numbers from its drop-downs as text, such as "30".
    const numeric = typeof fallback === 'number' && typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value));
    if (Array.isArray(fallback) ? !Array.isArray(value) : typeof value !== typeof fallback && !numeric) continue;
    out[key] = value;
  }
  return out;
}

/** Joins two review histories. A day in both keeps the larger counts, so restoring twice changes nothing. */
export function mergeHistory(current, incoming) {
  const out = { ...(current || {}) };
  for (const [day, counts] of Object.entries(incoming || {})) {
    const mine = out[day] || { reviewed: 0, fresh: 0 };
    out[day] = { reviewed: Math.max(mine.reviewed || 0, counts.reviewed || 0), fresh: Math.max(mine.fresh || 0, counts.fresh || 0) };
    for (const name of EXTRA_COUNTS) {
      const count = Math.max(mine[name] || 0, counts[name] || 0);
      if (count) out[day][name] = count;
    }
  }
  return out;
}
