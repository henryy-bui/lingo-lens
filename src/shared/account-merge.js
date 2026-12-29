/*
 * Joining what several computers keep for one account (pure functions, no storage and no network).
 *
 * Everything that is synced is a record with a name, such as "book:b1x2" or "set:voice". The file in
 * the learner's Google Drive holds every record with the time it changed last:
 *
 *   { format, version, items: { [name]: { at, value } or { at, gone: true } } }
 *
 * A record that was removed stays as { at, gone: true }, so the other computers remove it too.
 * Each computer also remembers what it saw last for every record ("seen"): { at, sig } or { at, gone }.
 * sig is a short fingerprint of the value. Comparing it with what is stored now tells what changed on
 * this computer, so the pages that change the data need to know nothing about syncing.
 *
 * When two computers changed the same record, the change made last is kept.
 * A record this computer had before its first sync has no known time (at: 0). It gives way to the
 * record of the account, and it is added to the account when the account has no such record.
 */

export const STATE_FORMAT = 'lingolens-sync';
export const STATE_VERSION = 1;

/* A removed record is remembered this long. A computer that was away for longer could bring it back. */
export const GONE_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The value as text, with the names of every object in order, so the same value always gives the same text. */
export function stableString(value) {
  if (Array.isArray(value)) return `[${value.map((item) => stableString(item ?? null)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .filter((name) => value[name] !== undefined)
      .sort()
      .map((name) => `${JSON.stringify(name)}:${stableString(value[name])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** A short fingerprint of a value: two 32 bit hashes of its text and the length of that text. */
export function signature(value) {
  const text = stableString(value);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}.${text.length.toString(36)}`;
}

/** The records of the file in Drive, or none when the file is empty, damaged or from something else. */
export function readState(data) {
  const items = {};
  if (!data || data.format !== STATE_FORMAT || !(data.version >= 1) || !data.items || typeof data.items !== 'object') return items;
  for (const [name, item] of Object.entries(data.items)) {
    if (!item || !(item.at > 0)) continue;
    if (item.gone) items[name] = { at: item.at, gone: true };
    else if (item.value !== undefined && item.value !== null) items[name] = { at: item.at, value: item.value };
  }
  return items;
}

export const makeState = (items) => ({ format: STATE_FORMAT, version: STATE_VERSION, items });

/**
 * Notes what changed on this computer since the last time. local is a Map of the records stored now.
 * Returns { seen, changed }, where changed says that there is something to send or to fetch again.
 * With first: true nothing was synced here before, so the records get no time. A new record for which
 * untouched(name, value) is true gets no time either: the learner never chose it (a setting that a newer
 * LingoLens started to sync, still as it comes), so it gives way to what another computer has.
 */
export function noteChanges(seen, local, now, { first = false, untouched = () => false } = {}) {
  const next = {};
  let changed = false;
  const later = (old) => Math.max(now, (old?.at || 0) + 1);
  for (const [name, value] of local) {
    const old = seen?.[name];
    const sig = signature(value);
    if (old && !old.gone && old.sig === sig) {
      // Seen on this computer now, so when it is missing later the learner removed it (see "fresh" below).
      next[name] = old.fresh ? { at: old.at, sig } : old;
    } else {
      next[name] = { at: !old && (first || untouched(name, value)) ? 0 : later(old), sig };
      changed = true;
    }
  }
  for (const [name, old] of Object.entries(seen || {})) {
    if (local.has(name)) continue;
    if (old.gone) next[name] = old;
    else if (!old.fresh) {
      next[name] = { at: later(old), gone: true };
      changed = true;
    } else changed = true;
    // A record from another computer that was never seen here was lost while a page wrote the same list. It is
    // forgotten, not removed, so the next sync brings it back.
  }
  return { seen: next, changed };
}

const sameRecord = (mine, theirs, sig) => (mine.gone ? !!theirs.gone : !theirs.gone && mine.sig === sig);

/**
 * Joins this computer's records with those of the file in Drive.
 *   seen: what noteChanges returned. local: the Map of records stored now. remote: readState of the file.
 * Returns:
 *   items    the records for the file in Drive
 *   send     true when the file in Drive has to be written
 *   seen     what this computer remembers after "apply" was stored
 *   apply    the records to store on this computer: [{ name, value }] or [{ name, gone: true }]
 */
export function joinRecords(seen, local, remote, now) {
  const items = {};
  const nextSeen = {};
  const apply = [];
  let send = false;
  const oldest = now - GONE_DAYS * DAY_MS;

  for (const name of new Set([...Object.keys(seen), ...Object.keys(remote)])) {
    const mine = seen[name];
    const theirs = remote[name];
    const theirSig = theirs && !theirs.gone ? signature(theirs.value) : '';
    let keepMine;
    if (!theirs) keepMine = true;
    else if (!mine) keepMine = false;
    else if (sameRecord(mine, theirs, theirSig)) keepMine = mine.at >= theirs.at;
    else if (mine.at !== theirs.at) keepMine = mine.at > theirs.at;
    else keepMine = mine.gone || (!theirs.gone && mine.sig > theirSig); // the same moment: every computer chooses the same one

    if (keepMine) {
      const at = mine.at || now; // a record from before the first sync joins the account now
      if (mine.gone && at < oldest) {
        send ||= !!theirs;
        continue;
      }
      items[name] = mine.gone ? { at, gone: true } : { at, value: local.get(name) };
      nextSeen[name] = mine.gone ? { at, gone: true } : { at, sig: mine.sig };
      send ||= !theirs || theirs.at !== at || !sameRecord(mine, theirs, theirSig);
    } else {
      if (theirs.gone && theirs.at < oldest) {
        send = true;
        // Still stored here: it stays known, so that it is not taken for a new record and brought back.
        if (mine && !mine.gone) {
          nextSeen[name] = { at: theirs.at, gone: true };
          apply.push({ name, gone: true });
        }
        continue;
      }
      items[name] = theirs;
      if (theirs.gone) {
        nextSeen[name] = { at: theirs.at, gone: true };
        if (mine && !mine.gone) apply.push({ name, gone: true });
      } else {
        const same = mine && !mine.gone && mine.sig === theirSig;
        nextSeen[name] = same ? { at: theirs.at, sig: theirSig } : { at: theirs.at, sig: theirSig, fresh: true };
        if (!same) apply.push({ name, value: theirs.value });
      }
    }
  }
  return { items, send, seen: nextSeen, apply };
}
