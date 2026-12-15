/*
 * Messages for the AI features: the AI check in Sentence practice, Bilingual stories, the
 * grammar of a saved example and the translation of a passage that fits its context.
 */
import { AiError, checkPrompt, checkTranslation, getAiStatus, readPastedCheck, removeAiConfig, saveAiConfig } from '../../lib/ai-check.js';
import { savePastedStory, storyPrompt, writeStory } from '../../lib/ai-story.js';
import { translateInContext } from '../../lib/ai-translate.js';
import { checkWriting, explainGrammar, grammarPrompt, readPastedWriting, savePastedGrammar, writingPrompt } from '../../lib/ai-grammar.js';

/** Runs task only for a message from one of LingoLens's own pages (not a content script in a website). */
function ownPage(sender, task) {
  if (!String(sender?.url || '').startsWith(chrome.runtime.getURL(''))) throw new AiError('AI_PAGE', 'The AI features work only in LingoLens\'s own pages.');
  return task();
}

export const aiHandlers = {
  /* The AI features (the AI check in Sentence practice and Bilingual stories). The API key stays in
     this worker, and only LingoLens's own pages may use it, never a script running on a website. */
  AI_CHECK_STATUS: (message, sender) => ownPage(sender, () => getAiStatus()),
  AI_CHECK_SAVE: ({ provider, apiKey, model, region, enabled, access }, sender) => ownPage(sender, () => saveAiConfig({ provider, apiKey, model, region, enabled, access })),
  AI_CHECK_REMOVE: (message, sender) => ownPage(sender, () => removeAiConfig()),
  AI_CHECK: ({ input }, sender) => ownPage(sender, () => checkTranslation(input)),
  AI_STORY: ({ input }, sender) => ownPage(sender, () => writeStory(input)),
  AI_TRANSLATE: ({ input }, sender) => ownPage(sender, () => translateInContext(input)),
  // Without a key: the request to copy into the learner's own AI chat, and the reply pasted back.
  AI_CHECK_PROMPT: ({ input }, sender) => ownPage(sender, () => checkPrompt(input)),
  AI_CHECK_PASTE: ({ input, reply }, sender) => ownPage(sender, () => readPastedCheck(input, reply)),
  AI_STORY_PROMPT: ({ input }, sender) => ownPage(sender, () => storyPrompt(input)),
  AI_STORY_PASTE: ({ input, reply }, sender) => ownPage(sender, () => savePastedStory(input, reply)),
  AI_GRAMMAR: ({ input }, sender) => ownPage(sender, () => explainGrammar(input)),
  AI_GRAMMAR_PROMPT: ({ input }, sender) => ownPage(sender, () => grammarPrompt(input)),
  AI_GRAMMAR_PASTE: ({ input, reply }, sender) => ownPage(sender, () => savePastedGrammar(input, reply)),
  AI_GRAMMAR_WRITE: ({ input }, sender) => ownPage(sender, () => checkWriting(input)),
  AI_GRAMMAR_WRITE_PROMPT: ({ input }, sender) => ownPage(sender, () => writingPrompt(input)),
  AI_GRAMMAR_WRITE_PASTE: ({ input, reply }, sender) => ownPage(sender, () => readPastedWriting(input, reply)),
};
