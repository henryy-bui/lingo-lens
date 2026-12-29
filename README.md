# LingoLens

LingoLens is a Chrome extension that helps you learn English while you watch YouTube or Udemy, read PDFs and browse the web. It adds a clickable subtitle bar inside the YouTube and Udemy players and comes with its own PDF reader. When you click a word, or pick a collocation, a small form opens so you can save the word, its meaning, its type and the example sentence straight into your own Google Sheet.

Your Google Sheet is the vocabulary database. If you save a word that is already in the sheet, LingoLens does not create a second row. It simply adds the new example to the existing row, so each word keeps a growing list of real examples.

## Features

* **Sign in with Google** using the Google account in Chrome.
* **Choose any Google Sheet from your Drive**, or paste its link, to use it as your vocabulary list, or let LingoLens create a new sheet for you. LingoLens can only open the sheets you give it, never the rest of your Drive.
* **Subtitle bar inside the YouTube player** with words you can click, plus arrows to move between lines.
* **Dual subtitles:** a translation in your language under each line, from YouTube's own auto translation (or Google Translate as a backup).
* **Transcript panel** next to the video with every line, its time and translation. It follows the video, lets you jump to any line, pick words to save, and copy or download the transcript as .txt or .srt.
* **Words worth learning.** On YouTube, on Udemy and in the PDF reader, a list of the harder words (B2 and up, or from your level marks setting) that you have not saved yet, the most used first, each with its sentence. Tick the ones you want and save them in one go.
* **Learning playback:** press **A** for the previous line, **S** to repeat the line, **D** for the next line, and **Q** to pause automatically after every line. **H** shows or hides the translations.
* **Listening practice:** blur the subtitles until you hover over them.
* **Dictation and shadowing.** Press **P** on YouTube, or **Practise** on Udemy, to practise one line at a time. Type what you hear, or say the line aloud, and see each word marked as right, nearly right, wrong or missed.
* **Pronunciation and sentence translation** in the save form, using your browser's built in voice, or online audio when the browser has no voice with the accent you chose.
* **Pick single words or collocations.** Click one word, drag across several words, or Shift+click to extend the selection.
* **Smart save form** that fills in the example sentence from the video, suggests meanings and the word type, and shows the pronunciation.
* **Meanings that fit the sentence.** Words have many senses ("run" a company, "run" every morning). LingoLens reads the sentence where you found the word, works out whether it is used as a verb, noun or adverb, and puts the sense that fits first, in your language. No AI is involved, and the sentence never leaves your browser.
* **Your own meanings, always.** Type any meaning you like. For a word that is already saved, choose **Edit** to change its meaning or type in the sheet.
* **No duplicate rows.** Matching ignores letter case and punctuation, so "Give up", "give up" and "give up!" are the same entry. Saving an existing word only adds the example (and the video link) to that row. An example that is already saved is not added twice, and an existing meaning is never overwritten.
* **Words you already saved are highlighted** in the subtitles. Hover over one to see its meaning.
* **Every form of a word counts.** Save "run" and LingoLens also finds "runs", "running" and "ran". Phrasal verbs work too ("gave up" for "give up"), as do plurals ("companies") and comparatives ("bigger"). When you pick "running" and "run" is already saved, the form offers to add the example to "run", so you do not get two rows for one word.
* **Comfortable learning:** the video pauses while you pick a word and resumes when you finish. Optional settings let you pause on hover, turn on subtitles automatically and hide YouTube's own subtitles.
* **LingoLens Reader for PDFs.** Double-click any word, or select a phrase, and the save form opens with the whole sentence already filled in, even when the sentence runs across several lines. Saved words are highlighted on the page, and the source is saved as the PDF link with its page number.
* **A comfortable PDF reader.** Search the whole PDF with **Ctrl+F**, move around with page thumbnails and the PDF's own contents, read in light, sepia or dark colours, and press **F** for a full screen focus mode. The library lists your recent PDFs, including the ones from your computer, so you can carry on where you stopped with one click.
* **Your words in each PDF.** The reader's **Words** panel lists the saved words that appear in the PDF, with the pages they are on. Click one to jump to it, or review just those words before you read.
* **Save from any website.** Select a word and press **Alt+Shift+S**, or right click and choose **Save to LingoLens**. The save form opens right on the page with the sentence filled in. You can also turn on a small round save button (a bookmark with a plus sign) that appears next to the mouse whenever you select text.
* **Translate a longer passage.** Select more than eight words, on a website, in a PDF or in a text you pasted, and the save form shows the translation of the whole passage at once. With your own AI key, **Translate with AI** gives a translation that fits the text around it, and suggests a few phrases worth learning.
* **Links back to the sentence.** For web pages, the Source column holds a link that opens the page and scrolls to the exact sentence, using Chrome's text fragment links.
* **Pronunciation saved with every word.** The save form shows the word's pronunciation in the International Phonetic Alphabet (IPA) and saves it in the IPA column of your sheet.
* **Review with spaced repetition.** A flashcard page shows the words that are due today, each with its IPA so you can practise saying it, and the real sentences you saved. Answer Again, Hard, Good or Easy, and each word comes back just before you would forget it. The number of words to review is shown on the toolbar icon.
* **Cards that ask for the word.** Words you have seen before also come as cards where you type the word from its meaning, fill the gap in your own saved sentence, or type what you hear.
* **Hear the word where you met it.** For words saved from YouTube, the review card can play the ten seconds of the video where you found the word, with subtitles on.
* **Practise saying each word.** On a review card, press **S** or the microphone button and say the word. LingoLens tells you whether it came through clearly, was close, or sounded like another word.
* **Record and compare your voice.** Press **R** on a review card, or **Record** in shadowing practice, and hear the original followed by your own voice. It works in every browser LingoLens runs in, Brave included.
* **Mark words as known.** Words you already know leave your reviews and get a softer highlight, so the subtitles point you to the words you are still learning.
* **Sentence practice.** Translate the sentences you saved into your own language, and write them back in English using the saved word. Each sentence comes from a video, PDF or page where you met the word, so you practise each word many times, in real context. An optional AI check (Claude or an Amazon model, with your own key from Anthropic or Amazon Bedrock, or by copy and paste in your own AI chat, such as Claude, ChatGPT or Gemini) accepts any good wording, points out mistakes and suggests a more natural version.
* **Grammar from your sentences.** Choose **Grammar** next to a saved example to see the grammar it uses, such as the present perfect, the passive or a conditional, each explained in your language. LingoLens finds 28 common grammar points by itself, for free. For a fuller explanation with new examples, ask Claude with your own key, or your own AI chat by copy and paste. The Grammar page groups all your sentences by grammar point and lets you practise each one.
* **Bilingual stories (optional, AI).** Claude writes a short story, a conversation or a story from history around your saved words, mixed with everyday words at your level, and translates it sentence by sentence. Read English and Vietnamese (or your language) side by side, save the new words it brings, and keep every story in your own library. Use your own API key, or ask your own AI chat (Claude, ChatGPT, Gemini or another one) by copy and paste.
* **Export to Anki or CSV.** Download your words with their meanings, examples and source links as Anki cards or as a spreadsheet file.
* **Udemy, Coursera and Netflix (optional).** The same clickable subtitle bar on Udemy and Coursera lectures and on Netflix, with saved words and level marks, and the full sentence as the example.
* **Your words highlighted on any website (optional).** Saved words get a soft highlight on every page you read, and pointing at one shows its meaning.
* **Harder words marked by level (optional).** Words you have not saved yet get a coloured underline by their CEFR level (B1, B2, C1 or C2 and harder), on YouTube, Udemy, in PDFs and on websites, so you can spot the ones worth learning.
* **PDF links open in the reader (optional).** Links that end in .pdf open straight in the LingoLens Reader. The reader menu still opens any PDF in Chrome's own viewer.
* **The same progress on every computer.** Your streak, daily goal, daily limits and review history are added up across your computers through a tab in your own sheet.
* **The same library and settings on every computer.** Sign in with the same Google account on another computer and everything is there: your books, PDFs and texts with the place where you stopped, your bookmarks, your stories, your grammar notes, your practice, your settings and your sheet. It is kept in a folder called LingoLens in your own Google Drive.
* **Progress page.** Your daily streak, words saved per week, reviews per day, the reviews coming up this week, your words by CEFR level and where your words come from.
* **Light and dark colours.** Every LingoLens page and panel follows your computer's light or dark theme, or the one you choose under **Appearance** in the popup. On YouTube, **Match my computer** follows YouTube's own theme, so the transcript panel always fits the page around it.
* **My words.** One page with every saved word: search it, filter it by status or level, change a meaning, mark a word as known or delete it from your sheet.
* **Backup and restore.** Download every word with its examples and review progress, your settings and your review history as one file, and restore it later into any sheet. Words already in the sheet are never changed.
* **A guided start.** A welcome page opens after you install LingoLens and walks you through signing in, choosing a sheet and your language, with a sample PDF to try.
* **Help when something goes wrong.** The Help page has answers to common questions and a **Copy diagnostics** button that copies your set up and recent problems, with personal details removed, for a problem report.
* **Nothing is lost when you are offline.** If Google cannot be reached, or your sign in has expired, saves and review answers are kept on your computer and added to your sheet automatically later.

## Learning with YouTube

Open any video with subtitles (LingoLens turns them on for you). You get three things:

1. **The subtitle bar** on the video shows the current **full sentence** and, under it, the translation in your language. YouTube's auto generated subtitles arrive in short pieces, so LingoLens joins them into complete sentences using the timing of each word (when a track has no punctuation at all, lines are cut at natural pauses instead). Click a word to save it, drag across several words (or Shift+click) for a collocation.
2. **The transcript panel** on the right lists every line. Click a time or a line to jump there, click a word to save it, and use **Copy**, **.txt** or **.srt** to export. **Words to learn** at the top of the panel lists the harder words of the video that you have not saved yet.
3. **Keyboard shortcuts** for focused practice:

| Key | Action |
|---|---|
| A | Go to the previous line |
| S | Repeat the current line |
| D | Go to the next line |
| Q | Pause automatically at the end of every line (on or off) |
| H | Show or hide translated subtitles |
| P | Practise the lines with dictation or shadowing (see below) |
| + and - | Make the subtitle text bigger or smaller |

A long sentence is shown over a few short lines (split after a comma where possible), so the bar never covers much of the video. When you save a word, the example still holds the whole sentence. Hover over the bar to see a small tab above it. Click **A-** or **A+** to make the text smaller or bigger (or press **-** and **+**). Drag the dots between them to move the bar up, down, left or right, and double click the dots to put it back in its usual place. The text size can also be set in the popup.

Choose **My language** in the popup to see translations. Pick **English only** if you prefer not to see them. Settings in the popup also let you hide the transcript panel and blur the subtitles until you hover (good for listening practice).

**How it works:** when the YouTube player downloads its subtitle file, a tiny script in the page passes a copy to LingoLens. That gives the full timed transcript without any extra requests to YouTube. Translations come from YouTube's own auto translation of that track, and from Google's public translate service if that is not available. If the player's download is not seen, LingoLens asks the player for its list of subtitle tracks and loads the English one directly. If that also fails, the subtitle bar falls back to the subtitles shown on screen, still joining the pieces into full sentences, and the keys A and D move through the sentences you have already seen.

All of this is free. LingoLens does not use paid translation services.

## Practising with dictation and shadowing

Press **P** while a video plays, or click **Practise** in the tab above the subtitle bar or at the top of the transcript panel. On Udemy, click **Practise** at the top right of the lecture. The practice panel takes the place of the subtitle bar, and the subtitles are hidden (the transcript panel is blurred) so the answer is not on screen. LingoLens plays the current sentence on its own and pauses the video at its end. Lines with nothing to say, such as [Music], are skipped.

**Dictation.** Type what you hear and press **Enter**. Each word of the line comes back in colour: green when it is right, yellow when it is nearly right (a small typing slip, with what you typed shown above it), red when another word is in its place, and underlined in red when you missed it. Case and punctuation never count, number words match digits ("ten" and "10"), and compound words may be written apart or together ("seashore" and "sea shore"). Press **Enter** again to go on to the next line.

**Shadowing.** The line is shown in the panel (or hidden, if you choose **Hide the line**). Listen, press **Say the line** (or **M**) and repeat it in the same rhythm. LingoLens marks the words it heard in the same colours and shows what it heard. This uses the speech recognition built into Chrome and Edge, which needs an internet connection. The first time, the browser asks to use the microphone on that site (youtube.com or udemy.com).

Press **Record** (or **R**) to hear yourself instead: say the line, press it again, and LingoLens plays the line of the video and then your recording. **Play both** and **Only mine** play them again. A recording stops by itself after 30 seconds. It needs no speech recognition, so it also works in Brave.

| Key | Action |
|---|---|
| Enter | Check what you typed, then go on to the next line |
| Up arrow (while typing), or S | Play the line again |
| A and D | Previous and next line |
| M | Say the line (shadowing) |
| R | Record yourself, then hear the line and your recording (shadowing) |
| Esc or P | Close the panel |

**Slower** plays the line at three quarters of the speed, **Show a hint** gives the first letter of each word, and **Show the line** shows the answer. The panel keeps a score for the session (the lines you tried and your average). Dictation or shadowing, and Slower, are remembered for next time. When you close the panel, the video keeps its own speed again and stays paused where you stopped.

## Saving from any website

You can save words from news sites, blogs, documentation, Wikipedia or any other page.

* **Keyboard shortcut:** select a word or phrase and press **Alt+Shift+S**. You can change the shortcut at `chrome://extensions/shortcuts`.
* **Right click menu:** select text, right click and choose **Save to LingoLens**.
* **Save button (optional):** in the popup, switch on **Also show a Save button whenever I select text on a website**. A small button then appears next to your selection. Use **Hide here** in the popup to turn it off on sites where you do not want it.

The form opens on the page, next to your selection. LingoLens finds the full sentence around the word within the same paragraph, so headings, menus and neighbouring paragraphs are never mixed into the example. If you select more than eight words, the form shows the passage with its translation first. Click any word in it to save that word.

### Translating a longer passage

When you select more than eight words, the save form translates the whole passage into your language as soon as it opens (up to about 1,000 characters; a longer passage is cut there and ends with "…"). To save a word, click it in the passage, or drag across a phrase: the boxes for its meaning and type then appear, and the word is saved with its own sentence (underlined in the form), not with the whole passage.

This translation is free and comes from Google Translate, which translates each sentence by itself. It does not look at the text around the passage, so a word with several meanings, or a pronoun such as "she", can come out wrong.

For a translation that fits the context, choose **Translate with AI** under the translation. The passage is then sent with a little of the text before and after it (up to about 700 characters on each side, without menus, and from the next or previous page of a PDF when needed), the title of the page, text or video and the heading above the passage to the AI service you chose, with your own key (see [Optional AI check](#optional-ai-check)). Each translation is one request that your account pays for, so it runs only when you ask, and LingoLens keeps the answer until you close the browser, so the same passage is not paid for twice. To have it every time, tick **Do this for every long selection**, which appears under an AI translation. It works in the PDF reader, the text reader and the side panel.

**Phrases worth learning.** Under the AI translation of a longer passage you also find up to four useful phrases from it, such as phrasal verbs, collocations and idioms, each with its meaning in that passage. Choose **Save** next to a phrase to add it to your sheet with that meaning and its own sentence. The form stays open, so you can save several. They come in the same request as the translation, which makes the answer a little longer. A phrase that is already in your sheet offers **Add example** instead.

On websites and video pages, **Translate with AI** opens the passage in the LingoLens side panel, where you choose it once more. Your key works only in LingoLens's own pages, so no website can ever use it. In the PDF reader, the text reader and the side panel, the AI translation appears right in the form.

The shortcut and the right click menu need no extra permission, because Chrome gives the extension access to the current tab only at the moment you use them. The optional Save button needs access to all websites, so Chrome asks for that permission only when you switch the button on. LingoLens never reads pages in the background. It only looks at the text around your selection when you choose to save a word.

The extension cannot run on Chrome's own pages (such as `chrome://` pages and the Chrome Web Store). There the right click menu falls back to the side panel.

### Highlighting your words on websites

In the popup, switch on **Highlight my saved words on websites**. Chrome asks for access to websites the first time. Your saved words then get a soft yellow highlight on every page (known words get a dotted underline), including text that appears later, such as comments that load as you scroll. Point at a highlighted word to see its IPA, type and meaning. If you also choose a level under **Mark harder words I have not saved**, harder words get a coloured underline.

Highlights use Chrome's highlight feature, so the page itself is never changed, and text boxes are left alone. **Turn off here** in the popup switches LingoLens off on the current site.

## Udemy

In the popup, switch on **Show the LingoLens subtitle bar on Udemy lectures**. Chrome asks for access to udemy.com (and its company subdomains) the first time. Then open a lecture and turn on English subtitles in the Udemy player.

The LingoLens bar appears over the video. Click a word, or drag across several words, and the save form opens while the video pauses. **Practise** at the top right opens dictation and shadowing with the sentences of the lecture (see [Practising with dictation and shadowing](#practising-with-dictation-and-shadowing)). The example is the full sentence, even when it runs across several subtitle lines, and the source is the lecture link with the time. Saved words and level marks show in the bar, and the settings for hiding the original subtitles and pausing on hover apply too. **Words to learn** at the top right of the video lists the harder words of the lecture that you have not saved yet, so you can save several at once. If the player shows subtitles in another language, LingoLens loads the English ones for its bar when the lecture has them.

Hover over the bar to see its controls. **A-** and **A+** change the text size, the dots between them move the bar when you drag them (double click the dots to put it back), and the arrows play the line before or the next line. **Transcript** at the top right lists every line of the lecture with its time. The line that is playing is marked, and a click on a line plays from there. A click on a word in the transcript saves that word with its line as the example, and a drag across words of one line saves a phrase. Saved words and harder words are marked there as they are in the bar. The popup settings **Pause automatically after each subtitle line** and **Blur subtitles until I hover over them** work here as they do on YouTube, and the text size and the place of the bar are shared with YouTube. The keys of the YouTube bar (**A**, **S** and **D** for the line before, the line again and the next line, **Q** auto pause, **H** translation, **P** practice, **+** and **-** text size) are off on Udemy, Coursera and Netflix at first, so they cannot clash with the keys of those players. Switch on **Use the LingoLens keys on these sites** in the popup settings to use them there too. On Netflix, **S** stays Skip intro.

LingoLens reads the subtitle file Udemy's player downloads. If Udemy changes how its player works, the bar falls back to the subtitles shown on the video. This was built and tested against a page shaped like a Udemy lecture; please report any lecture where the bar does not appear. When a lecture has played for half a minute and the bar has found no subtitle line, LingoLens notes what it saw (only counts and yes or no answers, never a link or the text of the lecture), so **Copy diagnostics** on the Help page includes it in your report.

## Coursera

In the popup, switch on **Show the LingoLens subtitle bar on Coursera lectures**. Chrome asks for access to coursera.org the first time. Then open a lecture video. You do not need to turn on subtitles in the Coursera player, as long as the lecture has English subtitles.

The bar works as it does on Udemy, with the same controls and the same **Transcript** list: click a word or drag across several words to save them with the full sentence, open **Words to learn** for the harder words of the lecture, and use **Practise** for dictation and shadowing. The source saved with a word is the lecture link with the time. When translations are on and the lecture has subtitles in your language, the line under the subtitle comes from those. Otherwise it comes from Google Translate. A lecture can offer subtitles in dozens of languages, and LingoLens downloads only the English file and, for the translation, the one in your language.

LingoLens reads the subtitle tracks that Coursera's player puts on the video. This was built from the way that player is known to work and tested against a page shaped like a Coursera lecture, not yet on a real course, so please report any lecture where the bar does not appear. The same self check as on Udemy adds what the bar saw to **Copy diagnostics** on the Help page.

## Netflix

In the popup, switch on **Show the LingoLens subtitle bar on Netflix**. Chrome asks for access to netflix.com the first time. Then play a film or an episode that has English subtitles. You do not need to turn on subtitles in the Netflix player: LingoLens finds the English subtitles of the title by itself, and prefers the ones without descriptions of sounds such as [door closes], so the lines read like speech.

The bar works as it does on Udemy and Coursera, with the same controls, **Transcript**, **Words to learn** and **Practise**. The source saved with a word is the title link with the time. When translations are on and the title has subtitles in your language, the line under the subtitle comes from those. Otherwise it comes from Google Translate. Netflix stops playback when a script moves the video by itself, so the line arrows, the transcript and practice ask Netflix's own player to move it.

LingoLens reads the list of subtitle files that Netflix's player gets for each title. When it cannot find that list, the bar falls back to the subtitles shown on the video, which means you need to turn them on in the player. This was built from the way that player is known to work and tested against a page shaped like it, not yet on a real title, so please report any title where the bar does not appear. The same self check as on Udemy adds what the bar saw to **Copy diagnostics** on the Help page.

## Changing a saved meaning

For a word that is already in your sheet, the saved meaning and type are locked so they are never overwritten by accident. Choose **Edit** next to "Already in your sheet" to unlock them, type a new meaning or click one of the suggestions, and press **Save changes**. The new meaning replaces the old one in your sheet, and the example is added as usual. **Cancel** puts the saved meaning back.

## Library

The **Library** (in the popup and the top bar of every page) keeps everything you read in one place: EPUB books, PDFs and pasted texts on one shelf, the one you read last first. **Continue reading** at the top opens the book or PDF you read last and have not finished. Choose **Open a book or PDF** or **Paste a text**, drop a file anywhere on the page, or paste a link to a PDF in the search box. In both readers, **Library** in the bar brings you back.

The shelf has two lists. **Reading** shows what you opened on this computer, and **Library** shows everything of your account, also the books you added on another computer and have not opened here yet. A book moves to **Reading** the first time you open it on this computer.

Search by title or author (accents do not matter, and **/** leads to the search box), choose **EPUB**, **PDF** or **Text** to see one type, and sort by the one read last, by reading status (reading, then not started, then finished) or by progress. The order you choose is remembered, and the bar with these controls stays in view while you scroll the shelf. A PDF counts as started from its second page and as finished on its last page. Pasted texts have no progress, so they come last in those orders. After **Remove**, choose **Undo** in the message to bring back a book, PDF or text with everything that was kept with it.

### Pasted texts

**Paste a text** is for any English text that is not a video, a PDF or a web page you can open in Chrome: an email, a chapter you copied from an e-book, a transcript or a message from a colleague. Paste the text, add a title and a link to where it comes from if you like, and choose **Read this text**.

The text is shown as clean paragraphs. Your saved words are marked, words you marked as known get a faint line, and harder words are underlined by level when level marks are on. To save a word, double click it. To save a phrase, select up to eight words and press the round button. Select more to see the passage translated. The example is the sentence around the word, and the source is the link you gave, or else the title of the text. Click a marked word to see what you saved for it or to mark it as known. **Words to learn** lists the harder words of the text that you have not saved yet, so you can save several at once.

Your newest twelve texts are kept, so you can come back to them. When you are signed in, they are also on your other computers (see **The same library on every computer**). They are not written to your Google Sheet and are not part of a backup. **Remove** deletes a text from the computer, and the words you saved from it stay in your sheet. A text can be up to 60,000 characters long, which is about 10,000 words.

### EPUB books

Choose **Open a book or PDF** to read an e-book in the EPUB format from your computer. The book opens on a page of its own and looks like the book: headings, pictures, tables, program code, lists, quotes and links. Your saved words are marked and harder words are underlined, and you save or translate a word, a phrase or a passage in the same ways as in a pasted text, also when the passage goes over several paragraphs. The AI translation is told the title of the book and the headings the passage stands under, so it fits the subject. Point at a marked word to see its meaning. The source saved with a word is the title of the book and its chapter, and the Progress page counts those words under the title of the book.

The button at the left of the bar opens **Contents**, with every chapter and section of the book and the one on screen highlighted, and **Words** with the harder words of the whole chapter that you have not saved yet. **Show** goes to a word in the text, and pressing it again goes to the next place where it is used. The bar also shows how much of the book you have read and about how long the rest of the chapter takes. A note number opens its note in a small box, and after you follow a link in the text, **Back to where you were** returns to your place. Choose the magnifying glass to find a word or a phrase in the whole book: the places are listed under their chapter and section, and Enter goes from one to the next. The bookmark button keeps the place you are reading, and **Bookmarks** lists these places and leads back to them. Choose **Aa** to change the text size, the font, the space between the lines, the page width and the colours (light, sepia or dark). The book opens again at the paragraph where you stopped.

You can scroll through a book or turn its pages: choose **Scroll** or **Pages** in the **Aa** menu. With pages, a wide window shows two of them side by side, and the arrows at the sides, the keys and the mouse wheel turn them. Wide program code is folded to fit the page. Your place, bookmarks and search work the same in both.

| Key | What it does |
| --- | --- |
| **Right arrow**, **Left arrow** | Go to the next or the previous part of the book, or turn the page |
| **Space**, **Page Down**, **Page Up**, **Home**, **End** | Scroll, or turn the pages |
| **S** | Save or translate the selected text |
| **B** | Bookmark this place, or remove its bookmark |
| **/** or **Ctrl+F** | Find in this book |
| **C**, **W** | Open or close the contents, or the words to learn |
| **+**, **-** | Larger or smaller text |
| **?** | Show the list of keys |

**Your books** shows each book with its cover and how much you have read, and the book you read last comes first. LingoLens keeps up to 20 books, as a copy of the file in the browser's storage for LingoLens. When you are signed in, a copy is also kept in your own Google Drive, so your other computers have the same books (see **The same library on every computer**). It never removes a book by itself: when the library is full, remove one you have finished. A book can be up to 200 MB. Scripts in a book never run, and nothing in a book is loaded from the internet. Video, sound and the fonts of the book are left out. Books with copy protection, as most shops sell them, cannot be opened, because only the app of the shop can read them. For such a book, you can paste a passage as a text instead.

## My words

**My words** (in the popup and on the review page) lists every word you saved. Type in the search box to find a word by the word itself, its meaning, its type or one of its examples. Capital letters and accents make no difference, and the **/** key jumps to the search box. The filters show only the words that are not started, being learned, due today, hard for you or known, or the words of one CEFR level, and you can sort by date, by alphabet, by the next review or by how often you forgot a word. **Hard for me** lists the words you forgot four times or more, which are good candidates for a clearer meaning, a better example or a round of sentence practice. A long list is shown fifty words to a page, with page buttons under the list.

Click a word to see its pronunciation, its newest examples, its sources and when it comes back for review. From there you can:

* **Edit meaning** to change the meaning and the type. The examples and the review progress stay as they are.
* **Edit examples** to correct an example, remove one you no longer want or add one of your own. LingoLens reads the full list from your Google Sheet, shows one box for each example and writes your changes back when you choose **Save**. This needs a connection to Google Sheets. If the word received a new example while you were editing, LingoLens asks you to open the examples again, so nothing is lost.
* **Mark as known** to take the word out of your daily reviews, or **Review again** to bring a known word back today.
* **Delete** to remove the word. LingoLens asks first, then deletes the row of the word in your Google Sheet, with its examples and its review progress. Deleting needs a connection to Google Sheets. If you delete a word by mistake, the version history of the sheet (**File**, then **Version history**) can bring the row back.

## Reviewing your words

Click **Start review** in the popup (the toolbar icon shows how many words are waiting). The review page shows one word at a time:

1. Try to remember what the word means, then press **Show answer** (or Space). With mixed cards, a word you have reviewed before may instead ask you to type it (see below).
2. The meaning appears, together with up to three sentences you saved the word from, and a link back to the video or page. For a word saved from YouTube, **Watch the clip** (or **C**) plays the ten seconds of the video where you found it, right on the card.
3. Rate how well you remembered it. Each button shows when you will see the word again.

| Answer | Key | When the word comes back |
|---|---|---|
| Again | 1 | Later in this session |
| Hard | 2 | Tomorrow for a new word, then gaps that grow only a little |
| Good | 3 | After a longer gap that grows each time (2 days, 5 days, 2 weeks, about a month, and so on) |
| Easy | 4 | In 4 days for a new word, then even longer gaps than Good |

For gaps of five days or more, LingoLens moves the date by a few days, earlier or later, so that words you saved from the same video do not all come back on the same day. The button still shows the planned gap.

Press **K** (or **I already know this word**) to stop reviewing a word, and **Z** to undo your last answer. **L** reads the word aloud.

**Saying the word.** The word's IPA sits under it so you can practise the pronunciation. Press **S** (or the microphone button) and say the word. LingoLens shows **Well said** when it hears the word, **Close** when it hears something very similar, and otherwise the word it heard, so you can listen with **L** and try again. The first time, the browser asks for permission to use the microphone. This uses the speech recognition built into Chrome and Edge, which needs an internet connection. Brave does not offer it. Speaking practice does not change when a word comes back; that still depends only on your answer.

**Recording yourself.** Press **R** (or the record button), say the word, and press **R** again. LingoLens reads the word aloud and then plays your recording, so you can hear the difference. **Play both** and **Only mine** play them again, and **R** records once more. This needs a microphone but no speech recognition, so it works in Brave too. A recording stops by itself after 10 seconds. Only the last one is kept, in memory: it is never saved or sent anywhere, and it is gone when you move to the next card.

**Mixed cards.** With **Cards: Mixed** at the top of the review page (the default), words you have seen before also come as cards that ask for the word itself:

* **Type the word** from its meaning. The word is hidden in the meaning, so it does not give the answer away.
* **Fill the gap** in one of your own saved sentences. The form in the sentence counts ("remembered", not "remember").
* **Type what you hear.** The word is read aloud, and **Play again** repeats it.
* **Listen to your sentence.** One of your saved sentences is read aloud in full and shown with the word left out, so you catch the word in running speech. **Play again** repeats the sentence.

Press Enter to check. LingoLens says whether the answer is right, nearly right (a small typing slip, or another form of the word) or wrong, shows the whole card, and puts the focus on the fitting rating (Good, Hard or Again), so pressing Enter accepts it. You can still choose any rating. **Show a hint** gives the first letter and the length, and **I don't know** shows the answer. New words always start as a classic flashcard. Choose **Flashcards only** at the top of the review page, or in the popup, to turn the typed cards off.

Each day you get every word that is due, plus a few new words in the order you saved them. Choose how many new words you want each day in the popup settings (15 by default). When you finish, you can learn ten more new words if you are in the mood.

**A limit for busy days.** After a break, many words can be due at once. Under **Reviews each day, at most** in the popup settings you can choose 20, 50, 100 or 200 (the default is no limit). LingoLens then asks only that many due words in one day, the longest overdue first, and tells you how many wait for another day. Nothing is lost: the other words stay due and come back on the following days. When you finish and still have energy, **Review 20 more now** goes past the limit. New words and the checks of known words have their own limits and are not counted.

**Daily goal and reminder.** The popup and the end of each review show your day streak and how far you are towards your daily goal (20 answers by default). Every answer counts: review cards, sentences you translate in Sentence practice, lines of a video you type or say, and stories you read. Change the goal, or switch it off, under **Daily goal** in the popup settings. Under **Remind me to review** you can choose a time of day. LingoLens then shows a notification at that time on days when words are waiting, while Chrome is open. Click it to open the review page.

**Voice.** Under **Voice** in the popup settings, choose American, British or Australian English for reading words and sentences aloud and for checking how you say a word. If your browser has no voice with that accent (Chrome, for example, has no Australian voice), LingoLens plays online audio in that accent instead, and uses another English voice of the browser only when the online audio cannot be reached. **Listen** on a story page always uses the voices of your browser.

**Known words.** When a word is marked as known, it leaves your daily reviews, and its highlight in subtitles, transcripts and PDFs becomes a faint dotted line, so it no longer draws your eye. You can also mark a word as known in the save form: click a highlighted word, then **Mark as known**. The same button brings a word back into your reviews. Up to three known words come back each day for a quick check, on a card marked **Still known?**. Answer **Good** or **Easy** and the word stays known, with the next check in six months or a year. Answer **Again** or **Hard** and it returns to your daily reviews, so a word marked by mistake is never lost. You can switch these checks off in the popup settings.

**Offline and signed out.** Every save and every review answer is stored on your computer first. If Google cannot be reached, or your sign in has expired, LingoLens says so, keeps the change, and tries again every minute (and as soon as you are back online or sign in again). Saved words are highlighted straight away, even before they reach the sheet. The popup shows how many changes are waiting and has a **Sync now** button. Problems that waiting cannot fix, such as a sheet you no longer have edit access to, are shown to you right away instead.

## Sentence practice

Open **Sentence practice** from the popup (under Review), from the top of the review page, or when you finish a review session. Each round has about ten sentences taken from the examples you saved with your words, so every sentence is one you really met in a video, a PDF or on a website. A sentence is used alone, or with the next one when it is very short, and long sentences are cut to the part around the word. Other saved words in the same sentence are marked too, so one sentence often practises two or three words.

There are two kinds of exercise, and by default they take turns (choose **Both ways**, **English to my language** or **My language to English** at the top of the page):

* **English to your language.** The English sentence is shown with the saved word marked. Write it in your language and press **Enter**. LingoLens shows a machine translation next to yours and the meanings you saved for the marked words, and tells you whether your translation uses your meaning. Only you can judge a translation, so this is a comparison, not a mark.
* **Your language to English.** The sentence is shown in your language, with the saved word to use (for example "Use: high leverage"). Write it in English. LingoLens checks that you used the word, in any of its forms ("gave up" for "give up"), and shows the original sentence with the words you have in common in green. Other wordings can be right too. **Show a hint** gives the first letter of each word of the original.

After each sentence, choose **Missed it** (1), **Partly** (2) or **Got it** (3). The button LingoLens suggests is ready to press. Words you missed or got partly come back first in the next rounds, words you practised today wait, and each round uses another of a word's saved examples where it has more than one. Sentence practice never changes when a word comes back for review, and nothing is written to your sheet.

The sentences in your language come from Google Translate, so they may not be perfect. Each sentence is translated once and kept on your computer, so it is not sent again. Sentence practice needs your language: choose it in the popup, or on the page the first time. Words marked as known are left out.

### Optional AI check

A sentence can be translated in many good ways, and a single machine translation cannot judge them all. For a real second opinion, choose **AI check** at the top of the Sentence practice page, choose the service that runs the AI and paste your own key for it. Chrome then asks once for permission to reach that service.

* **Anthropic:** an Anthropic API key, which you can create in the [Claude Console](https://console.anthropic.com/settings/keys). Requests go to api.anthropic.com and are charged to your Anthropic account.
* **Amazon Bedrock:** an Amazon Bedrock API key and the AWS region, so requests are charged to your AWS account (and AWS credit pays for them). Create the key in the Amazon Bedrock console ([how to create one](https://docs.aws.amazon.com/bedrock/latest/userguide/api-keys.html)). A long term key keeps working until the date you choose; a short term key lasts at most 12 hours and works only in the region where you made it. The same key runs both Claude and Amazon's own models. Your AWS account must be allowed to use the model. AWS decides which models each account may use, and it differs between accounts: if AWS refuses a model, LingoLens says so and suggests others to try.
  * **Claude** requests go to `bedrock-mantle.<region>.api.aws`. The IAM user behind the key needs `bedrock-mantle:CallWithBearerToken` and `bedrock-mantle:CreateInference`.
  * **Amazon's models** (Ergo 1.0, Nova 2 Lite, Nova Pro, Nova Lite and Nova Micro): requests go to `bedrock-runtime.<region>.amazonaws.com`. The IAM user needs `bedrock:CallWithBearerToken` and `bedrock:InvokeModel`. Not every region offers every Amazon model, and LingoLens tells you when yours does not. AWS may run a request in another region: anywhere in the world for Ergo 1.0 and Nova 2 Lite, and usually within the same part of the world for the others.

  The policy AWS attaches to a new long term key by default, `AmazonBedrockLimitedAccess`, covers both.

With the AI check on, every answer you check is also read by the AI. Under the free checks, an **AI review** says whether your answer means the same as the sentence (**Means the same**, **Nearly there** or **Different meaning**), lists real mistakes with a fix and a short reason in your language, underlines them in your answer, and suggests a more natural version that keeps as much of your own wording as possible. The AI's judgement then becomes the suggested button. The free checks still appear at once, and stay on their own when the AI check is off or cannot answer.

* **Model:** Claude Opus 5.5 by default, for the best judgement in both languages. Claude Sonnet 5.5 and Claude Haiku 5.5 cost less. With Anthropic, each answer costs roughly 1 US cent with Opus, half a cent with Sonnet and much less with Haiku for a short sentence. Amazon Bedrock charges its own prices. Amazon Ergo 1.0 always thinks before it answers, so it can take longer, and AWS made it mainly for software work. The Nova models answer in JSON less strictly than Claude, and AWS does not list Vietnamese among the languages the first Nova models (Pro, Lite and Micro) are optimized for, so Claude remains the better choice for feedback in Vietnamese. An answer you check twice in the same session is not sent again.
* **If Claude declines:** with Anthropic, the API asks the model Anthropic recommends instead, in the same request. Amazon Bedrock has no such option, so LingoLens asks once more itself, with Claude Opus 4.8 for Opus 5.5 and Claude Sonnet 5 for Sonnet 5.5. Amazon's models are not asked again.
* **Your key** is kept in this browser only (chrome.storage.local), is read only by the extension's background worker, and is sent only to the service you chose. When you save a new key, LingoLens tries it first, so a mistyped key is caught at once: with Anthropic through the free token counting request, and with Amazon Bedrock through a tiny request of a few tokens (also when you change the region or the model, since AWS allows each model for an account separately). You can pause the AI check and keep the key, or choose **Remove my key**, which also gives back the permission.
* **Off by default:** nothing is sent to Anthropic or Amazon Bedrock until you save a key, and only answers you check are sent, together with their sentence and the saved word with your meaning.

**Without a key: ask Claude in your own chat.** If you use Claude at claude.ai or in the Claude app, you can get the same review for free with your Claude plan. After you check an answer, open **Ask Claude for a second opinion**, choose **Copy the request** and paste it into a new Claude chat. When Claude has answered, copy its whole reply (with the copy button under it), paste it back into LingoLens and choose **Show the review**. The AI review appears just as it does with a key. The request holds the same instructions, your answer, the sentence and the saved word with your meaning. LingoLens itself sends nothing: you move the text both ways, and Claude handles it under the terms of your own Claude account.

## Grammar from your sentences

The example sentences you save with your words are real English, so they are a good place to learn grammar too.

**On a sentence.** Choose **Grammar** next to an example on **My words**, under an example on a review card once the answer is shown, or **Grammar in this sentence** after you check a sentence in Sentence practice. The panel marks the grammar points LingoLens finds in the sentence by itself, for free and without sending anything: 28 common points from A1 to B2, such as the present continuous, the present perfect, the passive, the three conditionals, relative clauses, comparatives, used to, and verbs followed by to or by -ing. Open a point to see its pattern, a short explanation (in Vietnamese if that is your language, otherwise in English) and an example. The rules look for common shapes, so a sentence with an unusual shape may show no point.

**A fuller explanation (optional, AI).** With your own key (the same AI settings as Sentence practice and Bilingual stories), choose **Explain with AI**. Claude checks the points LingoLens found, leaves out any that are wrong, adds what was missed, and explains each one in your language, with two new examples and a note on how your saved word fits the sentence. Without a key, copy the request into your own AI chat, such as Claude, ChatGPT or Gemini, and paste the reply back. Each explanation is kept on your computer (the newest 300), so it opens again without asking twice. The sentence, the saved word with your meaning and the points LingoLens found are sent only when you ask.

**The Grammar page.** Open **Grammar** from the popup or from the top of the My words and Sentence practice pages. **Suggested for you** shows up to three points to practise next: points in the sentences of words you missed or got partly in Sentence practice, points you often answer wrongly, then points in your sentences you have not practised yet. Below come the grammar points found in your sentences, the most used first, and then every point by level. Choose a point to read its explanation and your sentences that use it, each with its own Grammar panel. **Practise this point** mixes the marked words of each sentence (and of the point's own example, when you have few sentences that use it) for you to put back in order. Practice counts towards your streak and daily goal, is kept on your computer, and never changes your review schedule.

**Write your own sentence.** Each point asks you to write a new sentence with it, ideally with one of your saved words. When you choose **Check**, LingoLens says at once whether its rules find the point in your sentence. For a real judgement, choose **Check with AI** (with your own key) or ask your own AI chat: it says whether you used the point correctly (**Well used**, **Nearly there** or **Not this point yet**), lists real mistakes with a reason in your language, and gives a correct version that keeps your own words.

**Questions on review cards.** About one review card in three (the same cards all day) asks which grammar point is marked in one of the word's examples, once you show the answer. Your choice is checked at once, with a short explanation and a link to the point on the Grammar page. It never changes when the word comes back, and you can switch it off in the popup under **Ask a quick grammar question on some review cards**.

## Bilingual stories

Open **Bilingual stories** from the popup (under Review), or from the top of the review and Sentence practice pages. Meeting your words again in a story, next to everyday words, helps them stick, and reading English next to your own language shows how each sentence is built.

**Writing a story.** LingoLens chooses up to eight of your saved words that need practice most: words you are learning, words due soon and words you missed in Sentence practice, but not words marked as known, and not the words of your last few stories. Leave any out with **×**, choose **Choose other words**, or add a saved word by typing it. Then choose:

* **Kind:** a short story, a conversation between two or three people, or a story from history (true events told simply; Claude is asked to leave out any date or name it is not sure of).
* **Level:** A2, B1, B2 or C1. The saved words stand out, and the rest is written with common words at that level.
* **Length:** short (about 150 words), medium (about 300) or long (about 500).
* **Translation:** your language from the settings, Vietnamese by default.
* **Topic (optional):** for example "a first job in Ho Chi Minh City" or "the story of Vietnamese coffee".

Choose **Write my story**. Claude uses every saved word you chose, in the meaning you saved, plus up to four useful new words a little above your level, and translates the story sentence by sentence. It takes 20 to 60 seconds, and the story is kept even if you close the page while it is being written.

**Reading.** Choose how to read at the top of the story:

* **Side by side:** each English sentence next to its translation. Click an English sentence to hear it.
* **English first:** read in English and click a sentence when you want to see it in your language.
* **Vietnamese first** (or your language): read in your language, then click a sentence to see how it is said in English. This is good practice before you look.

Your saved words are highlighted in yellow, and new words have a dotted underline. Click a word for its meaning, and **Save to my words** for a new one. You can also select any words in the English text and choose **Save to my words**: the save form opens with the sentence from the story as the example. **Listen** reads the whole story aloud and marks each sentence as it goes. Under the story, LingoLens lists your saved words it used (and any it could not fit in) and the new words with their meanings.

**Your library.** Every story is kept, newest first (up to 60), so you can read it again whenever you like, on any computer where you are signed in. New stories are marked **New** until you open them. **Write another story with these words** starts a new story with the same words, and **Delete** removes a story.

Stories are written by Claude or an Amazon model with your own key, from Anthropic or Amazon Bedrock, the same key as the AI check (see [Optional AI check](#optional-ai-check)). Choose **AI settings** at the top of the page to add it. Without a key, open **Ask Claude in your own chat instead** under the Write button: copy the request into a new Claude chat, then paste Claude's whole reply back and choose **Add the story**. The story joins your library just like one written with a key. If you change the words or choices after copying, copy the request again. With Anthropic, a medium story costs roughly 5 US cents with Claude Opus 5.5, 3 cents with Sonnet 5.5 and well under 1 cent with Haiku 5.5. With Amazon Bedrock, your AWS account is charged at Bedrock prices. Nothing is sent until you ask for a story, and then only the words you chose (with their type and saved meaning), your choices and the topic are sent.

## Exporting to Anki or CSV

Open the popup, choose a format under **Export**, and press **Download**. By default, words you marked as known are left out; untick the box to include them.

**Anki cards** (`lingolens-anki-<date>.txt`, for Anki 2.1.55 or newer). In Anki, choose **File**, then **Import**, and pick the file. Anki reads the settings from the file, so there is nothing to map:

* Each word becomes a Basic card in a deck called **LingoLens**.
* The front shows the word, its IPA and its type. The back shows the meaning, every example with the word in bold, and links back to the videos and pages.
* Cards are tagged `lingolens`, with the word type (for example `phrasal_verb`) and `known` for known words.
* Every word has a fixed ID, so when you import a newer export, Anki updates the cards you already have (new examples, edited meanings) and adds only the new words. Your Anki review history is kept.

**CSV spreadsheet** (`lingolens-<date>.csv`). One row per word with Word, IPA, Meaning, Type, Examples, Sources, Date Added, Status and Next Review. It opens directly in Excel, Numbers, LibreOffice and Google Sheets, with accents and Asian scripts intact. Examples and sources sit on separate lines inside their cells.

Exports are read fresh from your Google Sheet, so they include every example. If Google cannot be reached, LingoLens exports the words saved on this computer instead and tells you that each word then has only its last few examples.

## Progress, backup and help

**My progress** (in the popup and on the review page) shows your streak (days in a row on which you reviewed, practised or saved a word), the words you saved each week, your reviews each day, how well you remembered the words you had already learned over the last 30 days (the share of those reviews you did not answer with **Again**), how many words are hard for you, how many words are due over the next seven days, your words by CEFR level and the places most of your words came from. Every chart has a table view.

**Help and backup** (in the popup) has:

* **Download a backup:** one JSON file with every word, all its examples and sources, its review progress, your settings and your review history.
* **Restore from a backup:** choose a backup file and LingoLens shows what it contains first. You choose whether to add the words, the settings and the review history. Words are added to the connected sheet in one go, and words already in the sheet stay exactly as they are, so restoring twice changes nothing. Website access and Udemy are not restored, because Chrome must ask you for those permissions itself.
* **Copy diagnostics:** copies the LingoLens version, your settings and the last problems LingoLens noted, without your email address, sheet, links or words, so you can paste it into a problem report.

## Reading PDFs

Chrome does not let extensions add buttons or forms inside its built-in PDF viewer, so LingoLens offers two ways to work with PDFs.

### Option 1: LingoLens Reader (recommended)

The reader is built on [PDF.js](https://github.com/mozilla/pdf.js), the same engine Firefox uses to show PDFs. You can open a PDF in the reader in several ways:

* Click the LingoLens icon while a PDF is open and choose **Open this PDF in the reader**.
* Right click a link to a PDF and choose **Open PDF in LingoLens Reader**.
* Switch on **Open PDF links in the LingoLens Reader automatically** in the popup. Links that end in .pdf then open in the reader. **Open in the Chrome viewer** in the reader menu opens the same PDF in Chrome's own viewer when you need it.
* Right click on an open PDF and choose **Open this PDF in LingoLens Reader** (when Chrome shows the menu for that page).
* Click **Open a PDF** in the popup. The library opens, where you paste a link, choose a file on your computer, or drop a file onto the page.

Inside the reader:

* **Double-click a word** to open the save form straight away. The example is the full sentence around the word.
* **Select a phrase** (up to eight words) and click the round save button (a bookmark with a plus sign) that appears just under the selection.
* **Select a longer passage** to see it translated, then click the word you want to save inside the form.
* In the form, click or drag across words in the example to change what you save, or click **Edit** to change the sentence.
* Hover over a highlighted word to see the meaning you saved. The reader also remembers the last page you read in each PDF.
* Press **Ctrl+F** to search the whole PDF. **Enter** goes to the next match and **Shift+Enter** to the previous one. You can also match the letter case or whole words only.
* Click the sidebar button at the top left to see **Pages** (thumbnails), **Contents** (when the PDF has a table of contents) and **Words**. The **Words** panel lists every saved word that appears in the PDF, learning words first, with the pages it is on. Click a word or a page number to jump there, and the word flashes on the page. The **Review** button above the list opens a review of just the words that are due or new. Below your words, **Words worth learning** lists the harder words of the PDF that you have not saved yet, with their sentences. Tick some and press **Save** to add them all at once, each with the meaning the save form would have chosen first.
* Choose **Light**, **Sepia** or **Dark** page colours from the display button, and press **F** (or choose **Focus mode**) to read in full screen. In focus mode the toolbar slides in when you move the mouse to the top of the screen.
* Zoom with **Ctrl and plus or minus**, **Ctrl+0** to fit again, or hold **Ctrl** and scroll. The pages are redrawn sharply at every zoom.
* The library shows the PDFs you opened recently next to your books. While you read, choose **Library** in the toolbar to go back to it and open another one. Each PDF opens again at the page you left. The library holds up to 20 PDFs and never removes one by itself. When it is full, a new PDF still opens but is not added until you remove another. LingoLens keeps a copy of the PDFs you opened from your computer (up to 100 MB each) inside the browser, so you can open them again with one click, even after a restart. Remove one from the library to delete its copy.

The first time you open a PDF from a website, Chrome asks for permission to read files from that site. Choose **Allow for all websites** if you read PDFs from many places, so you are not asked again. To open PDFs from your computer by their file link, switch on **Allow access to file URLs** on the LingoLens details page in `chrome://extensions`, or simply use **Choose a PDF on this computer**.

### Option 2: Right click in Chrome's own PDF viewer

If you prefer to stay in Chrome's viewer, select text, right click and choose **Save to LingoLens**. The side panel opens with the save form. Chrome only passes the selected text to extensions, so for the best result select the whole sentence and then click the word you want inside the form. A short selection is saved as the word itself, and you can type or paste the example. A longer one is translated, but an AI translation there knows only the title of the document, so the panel offers to open the PDF in the LingoLens Reader, where the text around your selection is used too.

## Sheet format

LingoLens reads the headers in row 1 of the tab you connect. One row is one word or phrase.

| Word | IPA | Meaning | Type | Example | Source | Date Added |
|------|-----|---------|------|---------|--------|------------|
| give up | /ɡɪv ʌp/ | từ bỏ | phrasal verb | Never give up on your dreams<br>She gave up smoking last year. | https://www.youtube.com/watch?v=...&t=83s | 2026-11-26 |

* Each example sits on its own line inside the Example cell, and the matching video links sit in the Source cell.
* Column order does not matter, and common header names are recognised in English, Vietnamese, Japanese and Korean (for example English, Phiên âm, Nghĩa, Loại từ, Ví dụ, 単語, 発音, 뜻).
* If the tab is empty, LingoLens writes the headers for you. If some columns are missing, they are added at the end of row 1. Only a Word column is required.
* If your link includes `#gid=...`, that tab is used. Otherwise the first tab is used.

### IPA column

The IPA column holds each word's pronunciation in the International Phonetic Alphabet, written between slashes, for example `/rɪˈzɪliənt/`. LingoLens finds it in the Free Dictionary API, or in Datamuse when the dictionary has none.

Phrasal verbs, collocations and idioms get an IPA too, for example `/ɡɪv ʌp/`. When the dictionary lists the phrase as a whole, its IPA is used. Otherwise the IPA of each word is joined with a space between words, the way learner dictionaries write phrases. If any word in the phrase cannot be found, the cell is left empty rather than showing a pronunciation with a gap.

* A new sheet has the IPA column next to Word. A sheet you made before this column existed gets it at the end of row 1 the first time a word is saved with its IPA.
* LingoLens only fills an empty IPA cell. A pronunciation you type yourself is never replaced.
* Words saved before LingoLens kept the IPA get it the first time they appear on a review card.

### Review columns

The first time you review a word or mark one as known, LingoLens adds four more columns at the end of row 1, and a fifth one, **Lapses**, the first time you forget a word you had learned:

| Status | Next Review | Interval (days) | Ease | Lapses |
|--------|-------------|-----------------|------|--------|
| Learning | 2026-12-02 | 5 | 2.5 | 1 |

* **Status** is empty for words you have not reviewed yet, **Learning** once you have started, and **Known** for words you marked as known. You can type these values yourself.
* **Next Review** is the date the word is due again. Change it to bring a word back sooner. For a word marked as known, it is the date of its next check.
* **Interval** and **Ease** are used to plan the next review. Ease starts at 2.5, goes down when a word is hard for you and up when it is easy.
* **Lapses** counts how many times you forgot a word after you had learned it: **Again** on a word that was due after a day or more, or on the check of a known word. **Again** on a new word does not count. A word forgotten four times or more is marked **Hard for me**. You can change the number yourself, or clear it to start again.
* Review answers are matched to rows by the word, not the row number, so you can sort or filter the sheet freely.

### Progress tab

LingoLens keeps your daily counts in a second tab called **LingoLens Progress**, so your streak, daily goal, daily limits and review history are the same on all your computers. It is added at the end of the spreadsheet with your first answer, or at once when you already have a review history.

| Day | Computer | Answers | New words | Practice | Learned words tested | Forgotten | Due words answered | Known words checked |
|-----|----------|---------|-----------|----------|----------------------|-----------|--------------------|---------------------|
| 2026-12-15 | Windows k3f9a2 | 12 | 3 | 2 | 8 | 1 | 9 | 1 |

* Each computer has a random name and writes only its own rows, so two computers never overwrite each other. The pages show the total of all of them.
* **Before sync** holds the days from before LingoLens shared your progress. When two computers have counts for the same day, the larger one is kept, so a backup restored on both is not counted twice.
* LingoLens reads and writes the tab when the browser starts, a few seconds after you answer or practise, and when you open the review or progress page. Without a connection your answers stay on the computer and are sent later.
* Please do not change the order of its columns. To stop using it, switch off **Share my streak and progress between my computers** in the popup. You can then delete the tab.
* Two people who use the same spreadsheet also share its progress, as they already share its review columns. For separate progress, each person needs a spreadsheet of their own.
* Grammar results, stories, texts and PDFs stay on the computer where you made or opened them.


## The same library on every computer

Sign in with the same Google account on each computer, and LingoLens keeps them the same. There is nothing else to set up.

| What | How it is shared |
|---|---|
| Your words and their review progress | Your Google Sheet |
| Your streak, daily goal and review history | The LingoLens Progress tab of your sheet |
| Books, PDFs and texts, the place where you stopped in each, and your bookmarks | The LingoLens folder in your Google Drive |
| Stories, grammar notes, grammar and sentence practice | The LingoLens folder in your Google Drive |
| Settings, the look of the readers and the sheet you connected | The LingoLens folder in your Google Drive |

**How it works.** A few seconds after you turn a page, add a book or change a setting, LingoLens writes the change to a small file in the LingoLens folder of your own Google Drive. Your other computers read it when Chrome starts, when you open the library, a book or a PDF, and once an hour. When two computers changed the same thing, the change made last is kept. Without a connection everything works as usual, and the changes are sent later.

**Books and PDFs.** The file of each book and of each PDF from your computer that you choose for it (see below) is sent to the same folder, in pieces, so a large book does not have to start again after a break in the connection. Another computer shows the book on the shelf at once, and its cover a moment later, as the small picture of each cover is kept in the same folder. Files up to 30 MB are fetched in the background, and a larger one is fetched the first time you open it. To save space on a computer, choose in the popup to keep only the 3 books and PDFs you read last, or only the one you read last. The files of the others then leave that computer once Google Drive holds them, the books stay on the shelf with their cover, place and bookmarks, and a file is fetched again when you open its book. That choice is made for each computer by itself.

**Which files go to Drive.** You decide for each book and PDF: under its cover on the shelf, **Drive: on** sends its file to your Google Drive and **Drive: off** keeps it on this computer only. A file that was in Drive leaves it when you switch it off, from a computer that has the file, and the copies on your computers stay. No file goes to Drive before you choose it: a new book starts with **Drive: off**. To send every book and PDF by itself, switch on **Send the files of my books and PDFs to Google Drive** in the popup. A file that is in Drive already stays there until you switch it off. The place and the bookmarks are shared either way.

**Reading an EPUB without keeping a copy.** Switch off **Keep a copy of each EPUB book in LingoLens** in the popup, and a book you open is read from its own file: nothing of it is kept in the browser or sent to Drive, apart from its title, your place and your bookmarks. LingoLens asks you to choose the file again each time you open the book. PDFs opened from a website only share their link. Books count towards the space of your Google Drive.

**Removing.** A book you remove is removed on every computer, and its file moves to the bin of your Google Drive a minute later, where Google keeps it for 30 days. **Undo** brings it back everywhere.

**The look of the readers.** The colours, the text size, the zoom, the sidebar and the order of the shelf follow you too, and so do the translations that sentence practice already made.

**Options that need a permission of Chrome.** The website button, highlights on websites, PDF links, Udemy, Coursera and Netflix are shared as well. Chrome gives its permission on each computer separately, so the popup of another computer shows a short note under the option, and one tick there allows it.

**What stays on one computer.** The key of your AI service.

**Switching it off.** Untick **Keep my library and settings the same on all my computers** in the popup. Nothing is deleted: each computer keeps what it has, and the folder stays in your Google Drive until you delete it.

A book that two computers added separately appears twice, because each copy has its own place and bookmarks. Remove the one you do not need.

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
2. Go to **APIs & Services > Library** and enable **Google Sheets API**, **Google Drive API** and **Google Picker API**. The Picker API shows the file chooser that lets learners pick an existing sheet, and the Drive API keeps the library and the settings the same on every computer.
3. Go to **APIs & Services > OAuth consent screen** (shown as **Google Auth Platform** in newer consoles):
   * Choose **External** as the user type, then fill in the app name and your email.
   * Under **Data access** (or **Scopes**), add `.../auth/drive.file`, `openid`, `email` and `profile`. If you set the app up before, remove `.../auth/spreadsheets`.
   * While the app is in **Testing** mode, add every Google account that will use the extension under **Test users** (or **Audience**).
4. Go to **Google Auth Platform > Clients > Create client** (or **APIs & Services > Credentials > Create credentials > OAuth client ID**):
   * Application type: **Web application**.
   * Name: LingoLens.
   * Under **Authorized redirect URIs**, add exactly `https://hcadbhcoenancfokdegmepbocbjocife.chromiumapp.org/` (with the slash at the end). Leave **Authorized JavaScript origins** empty.
5. Click **Create** and copy the client ID, which ends with `.apps.googleusercontent.com`. You do not need the client secret.

Please use the **Web application** type, not **Chrome Extension**. LingoLens signs in through a normal Google sign in window (`chrome.identity.launchWebAuthFlow`), which works whether or not Chrome itself is signed in, and also works in Edge and Brave. A Chrome Extension client fails with "Custom URI scheme is not supported on Chrome apps".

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
| "LingoLens needs your permission to open this Google Sheet" | LingoLens can only open the sheets it created and the ones you chose for it. Click **Choose the sheet** in the popup and pick it in the Google window. This happens once for each sheet you connected before LingoLens moved to the `drive.file` scope. |
| The Google window shows an error instead of the file chooser | Check that the **Google Picker API** is enabled in your Cloud project. |
| The library says "The Google Drive API is not enabled for this extension yet" | Enable the **Google Drive API** in your Cloud project. Words and progress sync without it, but the library and the settings do not. |

### 4. Load the extension in Chrome

1. Open `chrome://extensions` and switch on **Developer mode**.
2. Click **Load unpacked** and choose this `vocabtube-extension` folder.
3. Pin LingoLens to the toolbar, open the popup and click **Sign in with Google**.
4. Click **Choose from Google Drive** and pick your sheet, or click **Create a new sheet**. You can also paste a sheet's link; Google then asks you to confirm that sheet once.
5. Open any YouTube video (or reload tabs that were already open) and start picking words.

## How to use it

1. Play a YouTube video. LingoLens turns on subtitles and shows them in its own bar.
2. Click a word, or drag across several words for a collocation. The video pauses and the save form opens.
3. Check the word, choose a type, pick or type a meaning, and edit the example if you like.
4. Press **Save word** (or Enter in the word box, or Ctrl+Enter anywhere in the form). Press Esc to close the form.
5. If the word is already in your sheet, the form tells you so, keeps the saved meaning and type, and the button changes to **Add example**. Choose **Edit** next to "Already in your sheet" if you want to change them.

The LingoLens button in the player controls (next to the settings icon) shows or hides the bar.

**Finding your way around.** The popup has two tabs. **Home** holds your review, your sheet, a button to open a PDF and links to the other pages. **Settings** holds every setting, grouped by YouTube, Udemy, Coursera and Netflix, websites, PDFs, review, and language and appearance, with the export at the end. Every LingoLens page has the same top bar, with links to Review, My words, Sentence practice, Grammar, Stories, Library, My progress and Help, and the page you are on is marked.

## Project structure

```
manifest.json               Extension manifest (MV3)
src/config.js               Your Google OAuth client ID (Web application type)
src/background.js           Service worker: what runs at start, the events it listens to and message routing
src/background/             The worker's features, one file each: registered scripts and pages, the review badge
                            and syncing, lookups that can be stopped, pronunciation and the error log
src/background/handlers/    The answer to each message, grouped by feature (account, words, review, data, AI, pages)
src/lib/auth.js             chrome.identity tokens and an authenticated fetch for Google APIs
src/lib/sheets.js           Thin Google Sheets API v4 client and A1 helpers
src/lib/vocabulary.js       Vocabulary rules: header detection, add or update a row, local cache, syncing
src/lib/outbox.js           Saves and review answers waiting to reach the sheet (kept in chrome.storage)
src/lib/progress-sync.js    Shares the daily counts between computers through the LingoLens Progress tab
src/lib/account-sync.js     Keeps the library, the settings and the practice the same on every computer, through Google Drive
src/lib/drive.js            The Google Drive calls: the LingoLens folder, its file of records, and books sent and fetched in pieces
src/lib/library-files.js    The files of the books and PDFs, as the background worker reaches them
src/lib/dictionary.js       Dictionary and translation requests
src/lib/context-meaning.js  Meaning suggestions chosen for the sentence the word came from
src/lib/speech.js           Online pronunciation links for browsers without a voice of their own
src/lib/claude.js           Claude or an Amazon model with the learner's own key (Anthropic or Amazon Bedrock): settings and the request shared by the AI features
src/lib/ai-check.js         The optional AI check for Sentence practice
src/lib/ai-translate.js     The translation of a passage that fits the text around it, and its phrases worth learning
src/lib/ai-story.js         Bilingual stories written by Claude, added to the library in the background
src/ui/claude-paste.js      Ask Claude in your own chat: the copy and paste steps shared by both AI pages
src/offscreen/              Hidden page that plays the online pronunciation
src/content/youtube.js      Subtitle bar and save form inside the YouTube player
src/content/video-shared.js What the YouTube and Udemy subtitle bars share: words, marks and loading the shared panels
src/content/overlay-styles.js  Styles for the overlay (inside a shadow root)
src/content/youtube.css     Positions the overlay and hides YouTube's own subtitles
src/content/yt-page-hook.js Runs in the YouTube page and passes the player's subtitle file to LingoLens
src/content/yt-transcript.js Transcript panel next to the video
src/shared/captions.js      Subtitle parsing, line timing, translation alignment, .srt and .txt export
src/content/web.js          Save button, in-page save form and highlighting of saved words for any website
src/content/video-bar.js    Subtitle bar and save form for lecture videos, started by each lecture site
src/content/udemy.js        What is special about Udemy's player, for the subtitle bar
src/content/udemy-hook.js   Runs in the Udemy page and passes the player's subtitle files to LingoLens
src/content/coursera.js     What is special about Coursera's player, for the subtitle bar
src/content/netflix.js      What is special about Netflix's player, for the subtitle bar
src/content/netflix-hook.js Runs in the Netflix page: passes on the list of subtitle files and moves the video
src/ui/dom-text.js          Maps a selection on a page to the text of its paragraph
src/reader/                 LingoLens Reader for PDFs (PDF.js viewer, word picking, highlights, search,
                            thumbnails, contents, the Words panel, page colours and recent PDFs)
src/sidepanel/              Side panel opened by the "Save to LingoLens" right click menu
src/ui/save-form.js         Save form shared by websites, YouTube, Udemy, the reader, stories and the side panel
src/ui/speak.js             Reads a word or a sentence aloud
src/ui/voice-recorder.js    Records your own voice, to hear it after the original (review cards and shadowing)
src/ui/vocab-store.js       Live view of the cached vocabulary for extension pages
src/ui/theme.js             Light or dark colours for every LingoLens page, from Appearance in the popup
src/ui/base.css             The shared look of every LingoLens page: colours for light and dark, top bar, buttons, panels
src/ui/nav.js               The links of the top bar, the same on every page, with the open page marked
src/ui/ai-settings.js       The AI settings window (service, key, model and AWS region) shared by the AI features
src/popup/                  Home (sign in, review, sheet, sync status, PDF shortcuts, links) and Settings tabs
src/review/                 Flashcard review page
src/sentences/              Sentence practice: translating saved sentences into your language and back into English
src/stories/                Bilingual stories: writing stories around saved words, the library, and reading in two languages
src/words/                  My words page: the list of saved words with search, filters, editing and deleting
src/text/                   The library of books, PDFs and texts, and reading a pasted text with saved words marked
src/book/                   Book reader: one EPUB book with its contents, pictures, notes and reading settings
src/book/chapter.js         Builds a page of a book from safe elements only, and finds its pieces of text
src/book/book-style.js      Keeps the useful and harmless part of a book's own styles
src/book/marks.js           Marks saved and harder words in a book without changing its text
src/book/search-panel.js    Finding words and phrases in a whole book
src/book/covers.js          Small pictures of the covers for the library
src/book/flow.js            Scrolling or turning pages, and the place on screen
src/book/keys.js            The keyboard shortcuts of the book reader and their list
src/book/bookmarks.js       The bookmarks of a book: the button, the list and the line next to the text
src/book/books.js           The books kept on this computer and the place in each
src/ui/word-picker.js       Saving a word or translating a passage from a text, shared by the Text reader and the book reader
src/ui/word-tip.js          The box that explains a marked word, shared by the PDF reader and the book reader
src/progress/               Progress page: streak, words per week, reviews per day, forecast, levels, sources
src/help/                   Help page: backup and restore, common questions and diagnostics
src/welcome/                Welcome page opened after install, and the sample PDF
src/ui/report-errors.js     Notes unexpected errors on LingoLens's pages for the diagnostics
src/shared/srs.js           Spaced repetition scheduling (a simplified SM-2)
src/shared/practice.js      Review cards that ask for the word: choosing the kind, gaps, hints and checking typed answers
src/shared/suggest.js       Words worth learning: harder words of a video or PDF that are not saved yet
src/ui/learn-list.js        The Words worth learning list shared by the reader, YouTube and Udemy
src/shared/line-practice.js Dictation and shadowing: lining up an attempt with a subtitle line, word by word
src/ui/line-practice.js     The practice panel shared by YouTube and Udemy
src/shared/sentence-practice.js  Sentence practice: picking sentences from saved examples and checking answers
src/shared/ai-providers.js  The services that run the AI (Anthropic and Amazon Bedrock): models, regions and addresses
src/shared/claude-paste.js  Ask Claude in your own chat: the request to copy, and reading the reply pasted back
src/shared/stories.js       Bilingual stories: choosing words, tidying Claude's answer, finding words in the text, the library
src/shared/export.js        Anki and CSV export files
src/shared/common.js        Text normalisation and default settings shared by all parts
src/shared/text-tools.js    Sentence detection, PDF text clean up and saved word matching
src/shared/pdf-text.js      Finding saved words across PDF.js text runs and pages, and the recent PDFs list
src/shared/cefr-data.js     CEFR word list (A1 to C2), made by scripts/make-cefr.mjs; video pages and websites load it only for level marks
src/shared/levels.js        The CEFR level of any word or word form, and level marks for a piece of text
src/shared/words-list.js    Search, filters and sorting for the My words page
src/shared/shelf.js         Library: searching, filtering and sorting books and PDFs
src/shared/pasted-text.js   Text reader: paragraphs, titles, marks and the list of kept texts
src/shared/zip.js           Reads the files of a ZIP archive, which is what an EPUB book is
src/shared/find-text.js     Matching what the learner searches for, whatever the case, quotes, dashes and spaces
src/shared/epub.js          Opens an EPUB book: its title, its parts in reading order and its table of contents
src/shared/progress.js      Streak, weekly and daily counts and the review forecast for the progress page
src/shared/progress-merge.js  Adding up the counts of several computers, and the rows of the Progress tab
src/shared/account-merge.js   Joining the records of several computers, where the change made last is kept
src/shared/backup.js        The backup file: building, reading, the restore preview and merging
src/shared/diagnostics.js   Error log entries, redaction of personal details and the diagnostics text
vendor/pdfjs/               PDF.js 6.5.438 (Apache License 2.0), unmodified, without the toolbar images the reader never shows
scripts/setup.mjs           Creates the extension key and saves your OAuth client ID
scripts/make-icons.mjs      Draws the extension icons
scripts/make-sample-pdf.mjs Prints scripts/sample-article.html to src/welcome/sample.pdf
scripts/store-screenshots.mjs  Makes the Chrome Web Store screenshots in store/
scripts/make-privacy-page.mjs  Builds docs/privacy-policy.html from docs/privacy-policy.md
scripts/check.mjs           Syntax, manifest and writing style checks
docs/                       Privacy policy and the Chrome Web Store listing text
store/                      Chrome Web Store screenshots
tests/                      Node tests with a fake Google Sheets backend
tests/e2e/                  Browser tests that load the extension in headless Chrome
.github/workflows/ci.yml    Runs the checks, the unit tests and the browser tests on every push
```

## Development

There is no build step and the extension has no npm dependencies. Node 20 or newer is enough for the scripts and tests. Only the linter needs `npm install`, which adds ESLint as a development tool.

```
npm test               Runs the unit tests with a fake Google backend
npm run e2e            Runs the browser tests in headless Chrome (set CHROME_PATH if Chrome is not found)
npm run check          Checks that every script parses, the manifest names real files, and no long dashes slipped in
npm run lint           Runs ESLint, the only development dependency (run npm install once first)
npm run screenshots    Makes the Chrome Web Store screenshots in store/
npm run privacy-page   Rebuilds docs/privacy-policy.html after you edit docs/privacy-policy.md
npm run sample-pdf     Rebuilds the sample PDF from scripts/sample-article.html
npm run icons          Redraws the icons
npm run package        Creates lingolens.zip for the Chrome Web Store
```

The browser tests load a copy of the extension that already has access to all websites, and serve small local pages from `tests/e2e/fixtures`, including a page shaped like a Udemy lecture. YouTube, Udemy and Google sign in are not reached from the tests. GitHub Actions runs the checks, the unit tests and the browser tests on every push and pull request.

To publish, follow `docs/store-listing.md`. It has the store text, the permission justifications, the data disclosures and a checklist.

After you change any file, click the reload icon on the LingoLens card in `chrome://extensions` and reload the YouTube tab.

## Good to know

* **Sign in** opens a normal Google sign in window, so you can use any Google account, whether or not Chrome itself is signed in. Google access tokens last about an hour. LingoLens renews them quietly in the background while you are still signed in to Google in the browser, and asks you to sign in again only if that is no longer possible. It works in Chrome, Edge and Brave (each browser has the same redirect address because the extension ID is fixed).
* **Subtitles come from YouTube's player.** If a video has no subtitles, there are no words to pick. Auto generated subtitles work, although they have little punctuation, so you may want to tidy the example before saving.
* **Meaning suggestions are hints.** English definitions come from Google's dictionary data and the free [Dictionary API](https://dictionaryapi.dev/). LingoLens ranks them for your sentence with simple rules: the words just before the term show whether it is a verb or a noun ("to run", "your address"), and senses that share words with the sentence move up. This picks the right sense most of the time, but not always, so the other senses stay one click away under **more**. The meaning in your language is a machine translation of the chosen definition. Google's translate endpoint is unofficial and may stop working. You can always type your own meaning.
* **Synonyms and antonyms are read from Thesaurus.com.** The save form shows the top five synonyms and the top five antonyms for the sense it chose, strongest matches first. Thesaurus.com has no public API, so LingoLens reads the word's page, which may stop working if the site changes its layout or its terms. [Datamuse](https://www.datamuse.com/api/) answers when the page cannot be read. They are shown to help you learn the word and are not saved to your sheet.
* **Privacy:** your words go only to your own Google Sheet. The extension also sends the picked word (never the sentence) to the dictionary and translation services to fetch suggestions, and the dictionary definition it chose, to translate it into your language. The sentence is used only inside your browser to choose that definition. When you choose Translate, the example goes to the translation service. When you select a longer passage (more than eight words, or a sentence in the side panel) and open the save form, that passage goes to the translation service at once. When you choose Translate with AI, the text goes with its title and heading and up to about 700 characters before and after it to the AI service whose key you saved; that happens without a click only after you tick Do this for every long selection. When you choose to listen in a browser without a voice with the accent you chose, the word or example goes to Google's speech service. When you practise saying a word on a review card, or say a subtitle line in shadowing practice, Chrome sends that short recording to Google's speech recognition to turn it into text. What you type in dictation practice stays in your browser. Sentence practice sends the saved sentences of a round to the translation service once, to show them in your language, and keeps the translations on your computer. What you write there is checked in your browser and never sent, unless you turn on the optional AI check: then each answer you check is sent with its sentence and the saved word, using your own key, to the service you chose: Anthropic (api.anthropic.com) or Amazon Bedrock (bedrock-mantle.<region>.api.aws for Claude, bedrock-runtime.<region>.amazonaws.com for Amazon's models). Bilingual stories send the saved words you chose for a story (with their type and meaning), your choices and the topic to that service when you ask for a story, and keep the stories on your computer. When you ask Claude in your own chat instead, LingoLens only copies the request to your clipboard and reads the reply you paste back: you move the text yourself. LingoLens never records anything until you press the microphone or the record button. A recording made with Record stays in memory on your computer until you move on, and is never saved or sent. A video clip on a review card is loaded from YouTube's privacy enhanced player (youtube-nocookie.com), with the video's picture (i.ytimg.com) while it loads, and only when you press **Watch the clip**.
* **Pronunciation in Brave and other browsers without voices.** Chrome includes Google's voices, so pronunciation works offline. Brave on Linux has no voice unless it is started with `--enable-speech-dispatcher`, so LingoLens plays online audio from Google's public speech endpoint instead, which is unofficial and may stop working. To use the voices on your computer, start Brave with `brave-browser --enable-speech-dispatcher` (or add the flag to the `Exec=` line of its launcher).
* **PDF text positions:** the reader places invisible text over each page so you can select it, just like Firefox's viewer. With some fonts the selection and the yellow highlights can sit a few pixels off the printed words. Scanned PDFs that contain only images have no text to pick.
* **Phrases split across two lines** are saved and highlighted correctly. A single word broken with a hyphen at the end of a line ("vocabu-" and "lary") is saved correctly, but it is not highlighted on the page.
* **Large PDFs:** the reader draws only the pages and thumbnails near what you are reading, and lets go of pages far away, so long books stay fast. The **Words** panel reads the text of every page in the background after the PDF opens, so on a very long PDF its list fills in over a few seconds.
* **PDFs from your computer** are kept inside your browser (in the reader's own storage). When you are signed in, a copy goes to the LingoLens folder in your own Google Drive for your other computers, and nowhere else. Switch this off in the popup if you prefer to keep them on one computer.
* **Level marks** come from two open word lists bundled with LingoLens: the CEFR-J Wordlist 1.5 (A1 to B2, compiled by Yukio Tono, Tokyo University of Foreign Studies) and the Octanove Vocabulary Profile C1/C2 1.0 (Octanove Labs, CC BY-SA 4.0). A word form takes the easier of its own level and its base word's level, so "trying" counts as a form of "try". Names in the middle of a sentence and words shorter than three letters are never marked.
* **Permissions:** reading PDFs from websites uses optional permissions that Chrome asks for only when you open a PDF from a new site. The `alarms` permission lets LingoLens retry waiting changes, update the review count on the toolbar icon and ring the daily reminder. The `notifications` permission shows that reminder, and only after you choose a time for it in the popup. The `offscreen` permission lets it play online pronunciation from a hidden page. `declarativeNetRequestWithHostAccess` is used only when you switch on opening PDF links in the reader, to send links that end in .pdf there. Access to udemy.com is optional and asked for only when you switch on Udemy. Chrome does not show a warning when LingoLens is installed for any of these. The extension's content security policy allows WebAssembly (`wasm-unsafe-eval`), which PDF.js uses to decode some kinds of images inside PDFs. It does not allow any code from outside the extension. Access to www.youtube-nocookie.com lets LingoLens tell YouTube which app shows the clip on a review card: YouTube refuses to play an embedded video without that ("Error 153"), and Chrome does not send it from an extension page by itself, so a network rule adds it to the clip player's requests from LingoLens's own pages, and to nothing else. Access to api.anthropic.com, or to Amazon Bedrock in one AWS region (`*.api.aws` for Claude, `*.amazonaws.com` for Amazon's models), is optional and asked for only when you add your key for the AI check or Bilingual stories.
* **Scope:** LingoLens asks only for `drive.file`, which reaches the sheets LingoLens creates and the sheets you choose for it in Google's file chooser, and nothing else in your Drive. Google does not treat it as a sensitive scope, so the extension can be published without Google's OAuth verification for sensitive scopes. The file chooser opens inside Google's own window (the `trigger_onepick` option of Google sign in), so no web page outside the extension is needed.

## Ideas for next steps

* Support more video sites (edX, Khan Academy) by adding a short description of each player, as for Udemy, Coursera and Netflix (see `src/content/video-bar.js`).
* Check what you say and record it with one button, once both are known to work together with real microphones.
* A word frequency list next to the CEFR levels, for words the CEFR lists do not cover.
