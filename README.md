# VocabTube

VocabTube is a Chrome extension that helps you learn English while you watch YouTube and read PDFs. It adds a clickable subtitle bar inside the YouTube player and comes with its own PDF reader. When you click a word, or pick a collocation, a small form opens so you can save the word, its meaning, its type and the example sentence straight into your own Google Sheet.

Your Google Sheet is the vocabulary database. If you save a word that is already in the sheet, VocabTube does not create a second row. It simply adds the new example to the existing row, so each word keeps a growing list of real examples.

## Features

* **Sign in with Google** using the Google account in Chrome.
* **Paste any Google Sheets link** to use it as your vocabulary list, or let VocabTube create a new sheet for you.
* **Subtitle bar inside the YouTube player** with words you can click, plus arrows to move between lines.
* **Dual subtitles:** a translation in your language under each line, from YouTube's own auto translation (or Google Translate as a backup).
* **Transcript panel** next to the video with every line, its time and translation. It follows the video, lets you jump to any line, pick words to save, and copy or download the transcript as .txt or .srt.
* **Learning playback:** press **A** for the previous line, **S** to repeat the line, **D** for the next line, and **Q** to pause automatically after every line. **H** shows or hides the translations.
* **Listening practice:** blur the subtitles until you hover over them.
* **Pronunciation and sentence translation** in the save form, using your browser's built in voice.
* **Pick single words or collocations.** Click one word, drag across several words, or Shift+click to extend the selection.
* **Smart save form** that fills in the example sentence from the video, suggests meanings and the word type, and shows the pronunciation.
* **Meanings from context with Claude.** Optionally, Claude explains what a word or collocation means in the exact sentence where you found it, in your language, and suggests its dictionary form ("gave up" becomes "give up"). It runs on Claude in Amazon Bedrock with your own API key.
* **Your own meanings, always.** Type any meaning you like. For a word that is already saved, choose **Edit** to change its meaning or type in the sheet.
* **No duplicate rows.** Matching ignores letter case and punctuation, so "Give up", "give up" and "give up!" are the same entry. Saving an existing word only adds the example (and the video link) to that row. An example that is already saved is not added twice, and an existing meaning is never overwritten.
* **Words you already saved are highlighted** in the subtitles. Hover over one to see its meaning.
* **Comfortable learning:** the video pauses while you pick a word and resumes when you finish. Optional settings let you pause on hover, turn on subtitles automatically and hide YouTube's own subtitles.
* **VocabTube Reader for PDFs.** Double-click any word, or select a phrase, and the save form opens with the whole sentence already filled in, even when the sentence runs across several lines. Saved words are highlighted on the page, and the source is saved as the PDF link with its page number.
* **Save from any website.** Select a word and press **Alt+Shift+S**, or right click and choose **Save to VocabTube**. The save form opens right on the page with the sentence filled in. You can also turn on a small **Save to VocabTube** button that appears whenever you select a few words.
* **Links back to the sentence.** For web pages, the Source column holds a link that opens the page and scrolls to the exact sentence, using Chrome's text fragment links.
* **Review with spaced repetition.** A flashcard page shows the words that are due today, each with the real sentences you saved. Answer Again, Hard, Good or Easy, and each word comes back just before you would forget it. The number of words to review is shown on the toolbar icon.
* **Mark words as known.** Words you already know leave your reviews and get a softer highlight, so the subtitles point you to the words you are still learning.
* **Export to Anki or CSV.** Download your words with their meanings, examples and source links as Anki cards or as a spreadsheet file.
* **Nothing is lost when you are offline.** If Google cannot be reached, or your sign in has expired, saves and review answers are kept on your computer and added to your sheet automatically later.

## Learning with YouTube

Open any video with subtitles (VocabTube turns them on for you). You get three things:

1. **The subtitle bar** on the video shows the current **full sentence** and, under it, the translation in your language. YouTube's auto generated subtitles arrive in short pieces, so VocabTube joins them into complete sentences using the timing of each word (when a track has no punctuation at all, lines are cut at natural pauses instead). Click a word to save it, drag across several words (or Shift+click) for a collocation.
2. **The transcript panel** on the right lists every line. Click a time or a line to jump there, click a word to save it, and use **Copy**, **.txt** or **.srt** to export.
3. **Keyboard shortcuts** for focused practice:

| Key | Action |
|---|---|
| A | Go to the previous line |
| S | Repeat the current line |
| D | Go to the next line |
| Q | Pause automatically at the end of every line (on or off) |
| H | Show or hide translated subtitles |

Choose **My language** in the popup to see translations. Pick **English only** if you prefer not to see them. Settings in the popup also let you hide the transcript panel and blur the subtitles until you hover (good for listening practice).

**How it works:** when the YouTube player downloads its subtitle file, a tiny script in the page passes a copy to VocabTube. That gives the full timed transcript without any extra requests to YouTube. Translations come from YouTube's own auto translation of that track, and from Google's public translate service if that is not available. If the player's download is not seen, VocabTube asks the player for its list of subtitle tracks and loads the English one directly. If that also fails, the subtitle bar falls back to the subtitles shown on screen, still joining the pieces into full sentences, and the keys A and D move through the sentences you have already seen.

All of this is free. VocabTube does not use paid translation services.

## Saving from any website

You can save words from news sites, blogs, documentation, Wikipedia or any other page.

* **Keyboard shortcut:** select a word or phrase and press **Alt+Shift+S**. You can change the shortcut at `chrome://extensions/shortcuts`.
* **Right click menu:** select text, right click and choose **Save to VocabTube**.
* **Save button (optional):** in the popup, switch on **Also show a Save button whenever I select a few words on a website**. A small button then appears above any selection of up to eight words. Use **Hide here** in the popup to turn it off on sites where you do not want it.

The form opens on the page, next to your selection. VocabTube finds the full sentence around the word within the same paragraph, so headings, menus and neighbouring paragraphs are never mixed into the example. If you select a whole sentence or more, it becomes the example and you click the word you want inside the form.

The shortcut and the right click menu need no extra permission, because Chrome gives the extension access to the current tab only at the moment you use them. The optional Save button needs access to all websites, so Chrome asks for that permission only when you switch the button on. VocabTube never reads pages in the background. It only looks at the text around your selection when you choose to save a word.

The extension cannot run on Chrome's own pages (such as `chrome://` pages and the Chrome Web Store). There the right click menu falls back to the side panel.

## Meanings from context

Dictionaries list every sense of a word, and they rarely know collocations such as "run into" or "make up for". VocabTube can ask Claude instead, with the sentence where you found the word, so you get the one meaning that fits.

**Set it up once (about five minutes):**

1. In the AWS console, open Amazon Bedrock and check that your account has access to the Claude model you want (Claude Opus 5.5 by default; Claude Sonnet 5.5 and Claude Haiku 5.5 are cheaper and faster).
2. Create an Amazon Bedrock API key. A short term key lasts up to 12 hours; a long term key lasts until it expires. The IAM identity behind it needs the `bedrock-mantle:CallWithBearerToken` and `bedrock-mantle:CreateInference` permissions.
3. In the VocabTube popup, under **Meanings from context**, paste the key, choose your AWS region and model, and press **Save and test**. Chrome asks once for permission to reach Amazon Bedrock in that region.

   Not every model is offered in every region. If Amazon Bedrock says the model does not exist (for example Claude Sonnet 5.5 in Singapore, `ap-southeast-1`), choose **Claude Sonnet 5.5, global routing**. Global routing sends the request on to a region that serves the model, at no extra price. To use another model, choose **Other model ID** and type the ID exactly as Amazon Bedrock lists it, for example `anthropic.claude-opus-4-8`.

   If Amazon Bedrock says the model "is not available for this account", the key works but your AWS account cannot use that model yet. Choose **Other model ID** and try an earlier model, such as `global.anthropic.claude-sonnet-5` or `global.anthropic.claude-opus-4-8`, or ask AWS to open the newer model to your account. Models older than Claude 4.7, such as Claude Haiku 4.5, also work: VocabTube sends them the older API version they need.

   VocabTube picks the Bedrock endpoint from the model ID. Plain IDs (`anthropic.`) go to `bedrock-mantle` and run in your region. Inference profile IDs (`global.`, `apac.`, `us.`, `eu.`, `jp.`, `au.` and similar) go to `bedrock-runtime`, which needs the `bedrock:CallWithBearerToken` and `bedrock:InvokeModel` permissions instead of the `bedrock-mantle` ones.

**In the save form:**

* When you pick a new word, Claude's meaning appears under the Meaning box and fills it in, together with the word type. Turn off **Explain automatically** in the popup if you prefer to ask only when you want to.
* **Explain from context** asks Claude on demand, for example after you change the example sentence.
* If Claude suggests a dictionary form, click it to save that form instead (so "gave up" and "giving up" both land on the "give up" row).
* The meaning is written in the language you chose under **My language**, or in simple English if you chose English only.
* You can always type your own meaning instead, or change Claude's.

**Changing a saved meaning.** For a word that is already in your sheet, the saved meaning and type are locked so they are never overwritten by accident. Choose **Edit** next to Meaning to unlock them, type a new meaning or click **Use this** on Claude's suggestion, and press **Save changes**. The new meaning replaces the old one in your sheet, and the example is added as usual. **Cancel edit** puts the saved meaning back.

**Cost and privacy.** Each explanation is one short request to Claude in Amazon Bedrock, billed to your AWS account at Amazon Bedrock prices. Answers are remembered until Chrome closes, so going back to a word costs nothing. The request contains the word, the example sentence and your language, and nothing else. Your API key stays on this computer and is sent only to Amazon Bedrock.

## Reviewing your words

Click **Start review** in the popup (the toolbar icon shows how many words are waiting). The review page shows one word at a time:

1. Try to remember what the word means, then press **Show answer** (or Space).
2. The meaning appears, together with up to three sentences you saved the word from, and a link back to the video or page.
3. Rate how well you remembered it. Each button shows when you will see the word again.

| Answer | Key | When the word comes back |
|---|---|---|
| Again | 1 | Later in this session |
| Hard | 2 | Tomorrow for a new word, then gaps that grow only a little |
| Good | 3 | After a longer gap that grows each time (2 days, 5 days, 2 weeks, about a month, and so on) |
| Easy | 4 | In 4 days for a new word, then even longer gaps than Good |

Press **K** (or **I already know this word**) to stop reviewing a word, and **Z** to undo your last answer. **L** reads the word aloud.

Each day you get every word that is due, plus a few new words in the order you saved them. Choose how many new words you want each day in the popup settings (15 by default). When you finish, you can learn ten more new words if you are in the mood.

**Known words.** When a word is marked as known, it leaves your reviews, and its highlight in subtitles, transcripts and PDFs becomes a faint dotted line, so it no longer draws your eye. You can also mark a word as known in the save form: click a highlighted word, then **Mark as known**. The same button brings a word back into your reviews.

**Offline and signed out.** Every save and every review answer is stored on your computer first. If Google cannot be reached, or your sign in has expired, VocabTube says so, keeps the change, and tries again every minute (and as soon as you are back online or sign in again). Saved words are highlighted straight away, even before they reach the sheet. The popup shows how many changes are waiting and has a **Sync now** button. Problems that waiting cannot fix, such as a sheet you no longer have edit access to, are shown to you right away instead.

## Exporting to Anki or CSV

Open the popup, choose a format under **Export**, and press **Download**. By default, words you marked as known are left out; untick the box to include them.

**Anki cards** (`vocabtube-anki-<date>.txt`, for Anki 2.1.55 or newer). In Anki, choose **File**, then **Import**, and pick the file. Anki reads the settings from the file, so there is nothing to map:

* Each word becomes a Basic card in a deck called **VocabTube**.
* The front shows the word and its type. The back shows the meaning, every example with the word in bold, and links back to the videos and pages.
* Cards are tagged `vocabtube`, with the word type (for example `phrasal_verb`) and `known` for known words.
* Every word has a fixed ID, so when you import a newer export, Anki updates the cards you already have (new examples, edited meanings) and adds only the new words. Your Anki review history is kept.

**CSV spreadsheet** (`vocabtube-<date>.csv`). One row per word with Word, Meaning, Type, Examples, Sources, Date Added, Status and Next Review. It opens directly in Excel, Numbers, LibreOffice and Google Sheets, with accents and Asian scripts intact. Examples and sources sit on separate lines inside their cells.

Exports are read fresh from your Google Sheet, so they include every example. If Google cannot be reached, VocabTube exports the words saved on this computer instead and tells you that each word then has only its last few examples.

## Reading PDFs

Chrome does not let extensions add buttons or forms inside its built-in PDF viewer, so VocabTube offers two ways to work with PDFs.

### Option 1: VocabTube Reader (recommended)

The reader is built on [PDF.js](https://github.com/mozilla/pdf.js), the same engine Firefox uses to show PDFs. You can open a PDF in the reader in several ways:

* Click the VocabTube icon while a PDF is open and choose **Open this PDF in the reader**.
* Right click a link to a PDF and choose **Open PDF in VocabTube Reader**.
* Right click on an open PDF and choose **Open this PDF in VocabTube Reader** (when Chrome shows the menu for that page).
* Click **Open a PDF** in the popup, then paste a link, choose a file on your computer, or drop a file onto the page.

Inside the reader:

* **Double-click a word** to open the save form straight away. The example is the full sentence around the word.
* **Select a phrase** (up to eight words) and click the **Save to VocabTube** button that appears.
* **Select a longer passage** to use it as the example, then click the word you want inside the form.
* In the form, click or drag across words in the example to change what you save, or click **Edit** to change the sentence.
* Hover over a highlighted word to see the meaning you saved. The reader also remembers the last page you read in each PDF.

The first time you open a PDF from a website, Chrome asks for permission to read files from that site. Choose **Allow for all websites** if you read PDFs from many places, so you are not asked again. To open PDFs from your computer by their file link, switch on **Allow access to file URLs** on the VocabTube details page in `chrome://extensions`, or simply use **Choose a PDF on this computer**.

### Option 2: Right click in Chrome's own PDF viewer

If you prefer to stay in Chrome's viewer, select text, right click and choose **Save to VocabTube**. The side panel opens with the save form. Chrome only passes the selected text to extensions, so for the best result select the whole sentence and then click the word you want inside the form. A short selection is saved as the word itself, and you can type or paste the example.

## Sheet format

VocabTube reads the headers in row 1 of the tab you connect. One row is one word or phrase.

| Word | Meaning | Type | Example | Source | Date Added |
|------|---------|------|---------|--------|------------|
| give up | từ bỏ | phrasal verb | Never give up on your dreams<br>She gave up smoking last year. | https://www.youtube.com/watch?v=...&t=83s | 2026-11-26 |

* Each example sits on its own line inside the Example cell, and the matching video links sit in the Source cell.
* Column order does not matter, and common header names are recognised in English, Vietnamese, Japanese and Korean (for example English, Nghĩa, Loại từ, Ví dụ, 単語, 뜻).
* If the tab is empty, VocabTube writes the headers for you. If some columns are missing, they are added at the end of row 1. Only a Word column is required.
* If your link includes `#gid=...`, that tab is used. Otherwise the first tab is used.

### Review columns

The first time you review a word or mark one as known, VocabTube adds four more columns at the end of row 1:

| Status | Next Review | Interval (days) | Ease |
|--------|-------------|-----------------|------|
| Learning | 2026-12-02 | 5 | 2.5 |

* **Status** is empty for words you have not reviewed yet, **Learning** once you have started, and **Known** for words you marked as known. You can type these values yourself.
* **Next Review** is the date the word is due again. Change it to bring a word back sooner.
* **Interval** and **Ease** are used to plan the next review. Ease starts at 2.5, goes down when a word is hard for you and up when it is easy.
* Review answers are matched to rows by the word, not the row number, so you can sort or filter the sheet freely.

## Setup

Chrome only lets an extension sign in with Google after you register it in Google Cloud. This takes about ten minutes and only needs to be done once.

### 1. Get a stable extension ID

This project already contains a `key` in `manifest.json`, so the extension ID stays the same on every computer:

```
hcadbhcoenancfokdegmepbocbjocife
```

You can print it again at any time with `node scripts/setup.mjs`. If you prefer your own key, run `node scripts/setup.mjs --new-key` (the ID will change).

The matching private key is stored outside the project, in `~/.config/vocabtube/vocabtube.pem` (you can choose another folder with the `VOCABTUBE_KEY_DIR` environment variable). It is only needed to publish to the Chrome Web Store, so keep it safe and never put it inside the extension folder. Chrome warns about key files there and would include them in the package.

### 2. Create a Google Cloud project

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project (or choose an existing one).
2. Go to **APIs & Services > Library**, search for **Google Sheets API** and click **Enable**.
3. Go to **APIs & Services > OAuth consent screen** (shown as **Google Auth Platform** in newer consoles):
   * Choose **External** as the user type, then fill in the app name and your email.
   * Under **Data access** (or **Scopes**), add `.../auth/spreadsheets`, `openid`, `email` and `profile`.
   * While the app is in **Testing** mode, add every Google account that will use the extension under **Test users** (or **Audience**).
4. Go to **Google Auth Platform > Clients > Create client** (or **APIs & Services > Credentials > Create credentials > OAuth client ID**):
   * Application type: **Web application**.
   * Name: VocabTube.
   * Under **Authorized redirect URIs**, add exactly `https://hcadbhcoenancfokdegmepbocbjocife.chromiumapp.org/` (with the slash at the end). Leave **Authorized JavaScript origins** empty.
5. Click **Create** and copy the client ID, which ends with `.apps.googleusercontent.com`. You do not need the client secret.

Please use the **Web application** type, not **Chrome Extension**. VocabTube signs in through a normal Google sign in window (`chrome.identity.launchWebAuthFlow`), which works whether or not Chrome itself is signed in, and also works in Edge and Brave. A Chrome Extension client fails with "Custom URI scheme is not supported on Chrome apps".

### 3. Add the client ID to the extension

```
node scripts/setup.mjs --client-id 1234567890-abc.apps.googleusercontent.com
```

This writes the ID into `src/config.js`. You can also edit that file by hand.

### Troubleshooting sign in

| What you see | What to do |
|---|---|
| `Error 400: redirect_uri_mismatch` | The redirect URI in your Web application client must be exactly `https://<extension ID>.chromiumapp.org/`, including the final slash. |
| "Access blocked" or "has not completed the Google verification process" | Add your account under **Audience > Test users**. |
| "Custom URI scheme is not supported on Chrome apps" | You are using a Chrome Extension client. Create a Web application client as described above. |
| "Google hasn't verified this app" | Normal while the app is in Testing mode. Click **Continue**. |

### 4. Load the extension in Chrome

1. Open `chrome://extensions` and switch on **Developer mode**.
2. Click **Load unpacked** and choose this `vocabtube-extension` folder.
3. Pin VocabTube to the toolbar, open the popup and click **Sign in with Google**.
4. Paste your Google Sheets link and click **Connect**, or click **Create a new sheet**.
5. Open any YouTube video (or reload tabs that were already open) and start picking words.

## How to use it

1. Play a YouTube video. VocabTube turns on subtitles and shows them in its own bar.
2. Click a word, or drag across several words for a collocation. The video pauses and the save form opens.
3. Check the word, choose a type, pick or type a meaning, and edit the example if you like.
4. Press **Save word** (or Enter in the word box, or Ctrl+Enter anywhere in the form). Press Esc to close the form.
5. If the word is already in your sheet, the form tells you so, keeps the saved meaning and type, and the button changes to **Add example**. Choose **Edit** next to Meaning if you want to change them.

The VocabTube button in the player controls (next to the settings icon) shows or hides the bar.

## Project structure

```
manifest.json               Extension manifest (MV3)
src/config.js               Your Google OAuth client ID (Web application type)
src/background.js           Service worker: Google sign in, Sheets calls, message routing
src/lib/auth.js             chrome.identity tokens and an authenticated fetch for Google APIs
src/lib/sheets.js           Thin Google Sheets API v4 client and A1 helpers
src/lib/vocabulary.js       Vocabulary rules: header detection, add or update a row, local cache, syncing
src/lib/outbox.js           Saves and review answers waiting to reach the sheet (kept in chrome.storage)
src/lib/dictionary.js       Meaning, part of speech and pronunciation suggestions
src/lib/ai.js               Meanings from context with Claude in Amazon Bedrock (your own API key)
src/content/youtube.js      Subtitle bar and save form inside the YouTube player
src/content/overlay-styles.js  Styles for the overlay (inside a shadow root)
src/content/youtube.css     Positions the overlay and hides YouTube's own subtitles
src/content/yt-page-hook.js Runs in the YouTube page and passes the player's subtitle file to VocabTube
src/content/yt-transcript.js Transcript panel next to the video
src/shared/captions.js      Subtitle parsing, line timing, translation alignment, .srt and .txt export
src/content/web.js          Save button and in-page save form for any website
src/ui/dom-text.js          Maps a selection on a page to the text of its paragraph
src/reader/                 VocabTube Reader for PDFs (PDF.js viewer, word picking, highlights)
src/sidepanel/              Side panel opened by the "Save to VocabTube" right click menu
src/ui/save-form.js         Save form shared by the reader and the side panel
src/ui/vocab-store.js       Live view of the cached vocabulary for extension pages
src/popup/                  Sign in, sheet connection, review summary, sync status, PDF shortcuts and settings
src/review/                 Flashcard review page
src/shared/srs.js           Spaced repetition scheduling (a simplified SM-2)
src/shared/export.js        Anki and CSV export files
src/shared/common.js        Text normalisation and default settings shared by all parts
src/shared/text-tools.js    Sentence detection, PDF text clean up and saved word matching
vendor/pdfjs/               PDF.js 4.10.38 (Apache License 2.0), unmodified
scripts/setup.mjs           Creates the extension key and saves your OAuth client ID
scripts/make-icons.mjs      Draws the extension icons
tests/                      Node tests with a fake Google Sheets backend
```

## Development

There is no build step and there are no npm dependencies. Node 20 or newer is enough for the scripts and tests.

```
npm test          Runs the vocabulary, review, sync, export and AI tests with fake Google and Bedrock backends
npm run icons     Redraws the icons
npm run package   Creates vocabtube.zip for the Chrome Web Store
```

After you change any file, click the reload icon on the VocabTube card in `chrome://extensions` and reload the YouTube tab.

## Good to know

* **Sign in** opens a normal Google sign in window, so you can use any Google account, whether or not Chrome itself is signed in. Google access tokens last about an hour. VocabTube renews them quietly in the background while you are still signed in to Google in the browser, and asks you to sign in again only if that is no longer possible. It works in Chrome, Edge and Brave (each browser has the same redirect address because the extension ID is fixed).
* **Subtitles come from YouTube's player.** If a video has no subtitles, there are no words to pick. Auto generated subtitles work, although they have little punctuation, so you may want to tidy the example before saving.
* **Meaning suggestions are hints.** English definitions come from the free [Dictionary API](https://dictionaryapi.dev/). Translations into other languages use Google's public translate endpoint, which is unofficial and may stop working. You can always type your own meaning.
* **Privacy:** your words go only to your own Google Sheet. The extension also sends the picked word (never the sentence) to the dictionary and translation services to fetch suggestions. If you set up meanings from context, the word, its sentence and your language also go to Claude in Amazon Bedrock under your own AWS account.
* **PDF text positions:** the reader places invisible text over each page so you can select it, just like Firefox's viewer. With some fonts the selection and the yellow highlights can sit a few pixels off the printed words. Scanned PDFs that contain only images have no text to pick.
* **Phrases split across two lines** are saved correctly, but they are not highlighted on the page afterwards.
* **Permissions:** reading PDFs from websites uses optional permissions that Chrome asks for only when you open a PDF from a new site. Access to Amazon Bedrock (`https://bedrock-mantle.<region>.api.aws`, or `https://bedrock-runtime.<region>.amazonaws.com` for global routing) is also optional, and Chrome asks for it only when you save your AI settings. The `alarms` permission lets VocabTube retry waiting changes and update the review count on the toolbar icon. Chrome does not show a warning for it.
* **Scope:** the `spreadsheets` scope is needed to edit a sheet you paste by link. Google treats it as a sensitive scope, so publishing the extension publicly requires Google's OAuth verification. For personal or team use, Testing mode with test users works well.

## Ideas for next steps

* Support more video sites (Netflix, Udemy, Coursera) by adding a subtitle reader per site.
* Colour words by how common they are, using a free word frequency list.
* An option to open PDF links in the VocabTube Reader automatically.
* Highlight saved words on any website, as the PDF reader already does.
* Recognise word forms such as "running" and "ran" as the word "run".
