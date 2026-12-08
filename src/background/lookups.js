/*
 * Lookups that can be stopped: a save form that closes, or looks up another word, ends the
 * requests it no longer waits for.
 */
const runningLookups = new Map(); // `${formId}|${kind}` -> AbortController

/** Stops the lookups a save form started and no longer waits for, so they do not use the network to the end. */
export function stopLookups(formId) {
  if (!formId) return;
  for (const kind of ['meaning', 'related']) {
    runningLookups.get(`${formId}|${kind}`)?.abort();
    runningLookups.delete(`${formId}|${kind}`);
  }
}

/** Runs one lookup for a form. A newer lookup of the same kind from that form, or stopLookups, ends it early. */
export async function cancellable(formId, kind, run) {
  if (!formId) return run(undefined);
  const key = `${formId}|${kind}`;
  runningLookups.get(key)?.abort();
  const controller = new AbortController();
  runningLookups.set(key, controller);
  try {
    return await run(controller.signal);
  } catch (err) {
    if (controller.signal.aborted) throw Object.assign(new Error('This lookup was stopped because it is no longer needed.'), { code: 'CANCELLED' });
    throw err;
  } finally {
    if (runningLookups.get(key) === controller) runningLookups.delete(key);
  }
}
