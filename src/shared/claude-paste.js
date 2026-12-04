/*
 * "Ask Claude in your own chat": the free way to use the AI features without an API key (pure
 * functions, no browser APIs).
 *
 * LingoLens builds the same instructions it would send to the Claude API, and the learner copies
 * them into their own Claude chat (claude.ai or the Claude app), which their Claude plan covers.
 * They then paste Claude's reply back, and LingoLens reads the JSON in it with the same checks as an
 * answer from the API. LingoLens sends nothing itself: the learner moves the text both ways.
 */

export const CLAUDE_CHAT_URL = 'https://claude.ai/new';
export const MAX_PASTE = 60_000; // a long story in two languages is well under this
export const OWN_CHAT = 'Claude in your own chat'; // the name shown for an answer from the learner's chat

const pasteError = (message) => Object.assign(new Error(message), { code: 'AI_PASTE' });

/** One message for a Claude chat: the instructions, the material and the shape of the reply. */
export function pastePrompt({ system, user, schema }) {
  return [
    system,
    user,
    'Reply with only one JSON object that follows the JSON Schema below. Write it straight in your reply, not in a file or an artifact, and add no other text.',
    JSON.stringify(schema),
  ].join('\n\n');
}

/**
 * The JSON object in a reply pasted from a Claude chat. Claude may wrap it in a code block or add a
 * line before it, so the object is looked for in a few places. Throws an error with code AI_PASTE.
 */
export function readPasted(text) {
  const raw = String(text ?? '').trim();
  if (!raw) throw pasteError('Please paste Claude\'s reply first.');
  if (raw.length > MAX_PASTE) throw pasteError('This is much longer than a reply to the request. Please copy only Claude\'s reply and paste it again.');
  const tries = [raw, ...[...raw.matchAll(/```[a-z]*\s*([\s\S]*?)```/gi)].map((match) => match[1])];
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) tries.push(raw.slice(start, end + 1));
  for (const candidate of tries) {
    try {
      const value = JSON.parse(candidate);
      if (value && typeof value === 'object' && !Array.isArray(value)) return value;
    } catch {
      // not this one
    }
  }
  throw pasteError('LingoLens could not find the answer in what you pasted. Please copy Claude\'s whole reply, using the copy button under it, and paste it again.');
}
