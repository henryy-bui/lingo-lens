# Chrome Web Store listing

Everything needed to fill in the Chrome Web Store developer dashboard for LingoLens. Text in square brackets is for you to fill in before you submit.

## Store listing tab

**Name:** LingoLens: Learn English from YouTube, Udemy, PDFs and the web

**Summary** (132 characters at most):

> Save English words from YouTube, Udemy, PDFs and any website to your own Google Sheet, with real example sentences and daily review.

**Category:** Education

**Language:** English

**Description:**

> LingoLens helps you learn the English words you meet every day, in the videos you watch and the things you read. Click a word and LingoLens saves it, with its meaning, its type, its pronunciation and the real sentence you found it in, to a Google Sheet that belongs to you. Then a few minutes of review a day brings each word back just before you would forget it.
>
> LEARN FROM WHAT YOU ENJOY
> • YouTube: a clickable subtitle bar inside the player, with a translation in your language, a transcript panel and keys to repeat each line.
> • Udemy: the same subtitle bar on Udemy lectures (optional).
> • PDFs: the LingoLens Reader. Double-click any word to save it with its whole sentence. Search, thumbnails, contents and light, sepia or dark pages.
> • Any website: select a word and press Alt+Shift+S, or use the right click menu.
>
> SEE YOUR WORDS EVERYWHERE
> • Words you have saved are highlighted in subtitles, in PDFs and, if you like, on any website. Point at one to see its meaning.
> • Every form counts: save "run" and LingoLens also finds "running" and "ran".
> • Optional level marks underline harder words (CEFR B1 to C2) that you have not saved yet, so you can spot the ones worth learning.
>
> REMEMBER THEM
> • Spaced repetition flashcards with your own example sentences.
> • Practise saying each word, and replay the moment in the video where you found it.
> • Dictation and shadowing: type or say each line of a video and see which words you got right.
> • Sentence practice: translate your saved sentences into your language and back into English with the saved word, with an optional AI check by Claude or an Amazon model using your own Anthropic or Amazon Bedrock key, or by copy and paste in your own AI chat, such as Claude, ChatGPT or Gemini.
> • Bilingual stories (optional, with your own Anthropic or Amazon Bedrock key, or by copy and paste in your own AI chat): short stories and conversations written around your saved words, in English and Vietnamese side by side.
> • A progress page with your streak, words per week, reviews per day and what is coming up.
>
> YOUR WORDS STAY YOURS
> • Everything is saved to your own Google Sheet. Edit it, share it or export it to Anki or CSV.
> • LingoLens can only open the files it creates or the sheets you choose, never the rest of your Google Drive.
> • Sign in on another computer and your library, reading places and settings are there too, kept in your own Google Drive.
> • No account with us, no servers of our own, no ads and no tracking.
> • Works offline: saves and reviews wait on your computer and reach your sheet later.
>
> Privacy policy: [link to the published privacy policy]

**Screenshots:** the five 1280 x 800 images in `store/`, made with `npm run screenshots`:

1. `store/1-reader.png`: the LingoLens Reader with saved words highlighted, level marks and the Words panel.
2. `store/2-website.png`: saved words highlighted on a web page, with the meaning shown on hover.
3. `store/3-review.png`: a review card with the IPA and saved examples.
4. `store/4-progress.png`: the progress page.
5. `store/5-welcome.png`: the welcome page that guides through set up.

A screenshot of the YouTube subtitle bar must be taken by hand, on a real video you have the right to show, because YouTube cannot be loaded in the automated browser. Udemy screenshots also need a real course.

**Small promo tile** (440 x 280, optional) and **marquee** (1400 x 560, optional): [to be designed].

**Official URL / homepage:** [your website or repository]

**Support URL:** [support page or email address]

## Privacy tab

**Single purpose:**

> LingoLens helps people learn English vocabulary: it lets them pick words from videos, PDFs and web pages, saves each word with its meaning and example sentence to their own Google Sheet, and helps them review those words.

**Permission justifications:**

| Permission | Justification |
| --- | --- |
| identity | Signs the user in with Google so LingoLens can read and write the Google Sheet the user chooses as their vocabulary list. |
| storage | Keeps the user's settings, a local copy of their words for highlighting and offline review, changes waiting for the sheet, and review history. |
| contextMenus | Adds "Save to LingoLens" for selected text and "Open PDF in LingoLens Reader" for PDF links. |
| sidePanel | Opens the save form in Chrome's side panel when a word is saved from Chrome's own PDF viewer, where no form can be shown on the page. |
| activeTab | Opens the save form on the current page when the user presses the keyboard shortcut or uses the right click menu, without asking for access to every website. |
| scripting | Shows the save form on the current page after a shortcut or right click, and registers the optional website and Udemy scripts only after the user turns those features on. |
| alarms | Retries saves that could not reach Google Sheets, keeps the number of words to review on the toolbar icon up to date and rings the optional daily reminder. |
| notifications | Shows the optional daily reminder to review, which is off until the user chooses a time for it. |
| offscreen | Plays a word's pronunciation from a hidden page in browsers that have no voice with the accent you chose. |
| declarativeNetRequestWithHostAccess | When the user turns on "Open PDF links in the LingoLens Reader", sends links that end in .pdf to the extension's own reader. Nothing else is redirected or blocked. |
| Host: sheets.googleapis.com, www.googleapis.com, oauth2.googleapis.com | Google sign in and the Google Sheets API, to save words to the user's own sheet. |
| Host: api.dictionaryapi.dev, translate.googleapis.com | Definitions, pronunciation and translations of the word the user picked, translations of a longer passage the user selects, and translations of YouTube and Udemy subtitle lines when the user turns on translations and the video has none in their language. |
| Host: www.thesaurus.com | Popular synonyms and antonyms of the word the user picked, shown in the save form. Only the word is sent. |
| Optional host: all websites | Asked for only when the user turns on the Save button on websites, highlighting of saved words on websites, or opening PDF links in the reader. Also used by the reader to download a PDF from the website it is on. |
| Optional host: api.anthropic.com | Asked for only when the user adds their own Anthropic API key for the optional AI features. Used to send the answers the user checks in Sentence practice to Claude for feedback, the saved words the user chooses for a bilingual story so Claude can write it, and a passage the user asks to have translated, with the text around it, so the translation fits the context. |
| Optional host: *.amazonaws.com | Asked for only when the user chooses Amazon Bedrock with one of Amazon's own models (Ergo or Nova) and adds their own Amazon Bedrock API key for the optional AI features. Chrome is asked for one address only, bedrock-runtime in the AWS region the user chose. Used for the same purposes as api.anthropic.com, with Amazon's models on the user's AWS account. |
| Optional host: *.api.aws | Asked for only when the user chooses Amazon Bedrock with a Claude model and adds their own Amazon Bedrock API key for the optional AI features. Chrome is asked for one address only, bedrock-mantle in the AWS region the user chose. Used for the same requests as api.anthropic.com, so Claude runs on the user's AWS account. |
| Optional host: udemy.com | Asked for only when the user turns on the subtitle bar for Udemy lectures. Used to read the lecture's subtitles, including the ones in the user's language for the translation under each line. |
| Optional host: coursera.org | Asked for only when the user turns on the subtitle bar for Coursera lectures. Used to read the lecture's subtitles, including the ones in the user's language for the translation under each line. |

**Remote code:** No, LingoLens does not use remote code. All code is included in the package. The content security policy allows WebAssembly (`wasm-unsafe-eval`) for the bundled PDF.js image decoders only.

**Data usage** (what to tick in the dashboard):

* Personally identifiable information: **yes** (the Google account email address and name, to show who is signed in).
* Authentication information: **yes** (the Google access token, kept in session storage, and the user's own Anthropic or Amazon Bedrock API key if they turn on an AI feature, kept in local storage and sent only to the service they chose).
* Website content: **yes** (the words and sentences the user chooses to save, and the link of the page or video they came from, saved to the user's own sheet).
* Health, financial and payment information, personal communications, location, web history, user activity: **no**.

Certify all three statements: the data is not sold to third parties, not used or transferred for purposes unrelated to the single purpose, and not used or transferred to determine creditworthiness or for lending.

**Privacy policy URL:** publish `docs/privacy-policy.html` (for example with GitHub Pages) and paste its address here. Fill in the publisher name and support email in the policy first.

## Google OAuth consent screen

* Scopes: `openid`, `email`, `profile` and `https://www.googleapis.com/auth/drive.file`. None of them is a sensitive or restricted scope, so no Google security review is needed.
* Add the same privacy policy link and the homepage to the consent screen, and publish the app (move it from Testing to In production) so any Google account can sign in.

## Before you submit

1. Fill in every item in square brackets here and in `docs/privacy-policy.md`, then run `npm run privacy-page` to rebuild `docs/privacy-policy.html`.
2. Run `npm run check`, `npm test` and `npm run e2e`.
3. Run `npm run screenshots` and look through the images in `store/`.
4. Run `npm run package` and upload `lingolens.zip`.
