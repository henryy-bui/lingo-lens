# LingoLens Privacy Policy

Last updated: 24 December 2026

LingoLens is a Chrome extension that helps you learn English words from YouTube, Udemy, PDFs and web pages, and saves them to a Google Sheet that you own. This policy explains what LingoLens reads, where it sends it, and what it keeps. In short, your words go to your own Google Sheet and nowhere else, LingoLens has no servers of its own, and nothing is sold, shared for advertising or used to track you.

## Who is responsible

LingoLens is published by **[publisher name]**. If you have a question about this policy or your data, please write to **[support email address]**.

## What LingoLens stores, and where

| What | Where it is kept | Why |
| --- | --- | --- |
| The words you save, with their meaning, type, pronunciation, example sentences, the link to where you found them and your review progress | Your own Google Sheet, in your Google Drive | This is your vocabulary list. You can read, edit or delete it in Google Sheets at any time. |
| A copy of those words | Chrome's local extension storage on your computer | So saved words can be highlighted and reviewed quickly, and while you are offline. |
| Your Google account email address, name and profile picture | Chrome's local extension storage on your computer | To show which account is signed in, and to make sure one person's words are never shown to another account on the same computer. |
| A Google access token | Chrome's session storage, cleared when Chrome closes | To call the Google Sheets API on your behalf. |
| Your settings | Chrome sync storage, which Chrome syncs between your own computers when Chrome sync is on | So LingoLens works the same way on each of your computers. |
| Your review history (how many words you reviewed and how many sentences, lines and stories you practised each day, for about 400 days) | Chrome's local extension storage and, unless you switch it off in the popup, a tab called LingoLens Progress in your own Google Sheet, where each computer has a random name with the name of its operating system | For your streak and the progress page, and so they are the same on all your computers. |
| The recording you make with Record on a review card or in shadowing practice | Only in memory, until you record again or move on | So you can hear yourself after the original. It is never saved and never sent anywhere. |
| Sentence practice: how each word went (missed, partly or got it, and when), and the translations of the practised sentences | Chrome's local extension storage | To choose the words for the next rounds, and so a sentence is not sent for translation twice. What you write in the exercises is not kept. |
| Bilingual stories: the stories you ask Claude to write, with their translation and the saved words they use, and your choices for the next story | Chrome's local extension storage | So you can read your stories again. Up to 60 are kept, and you can delete any of them. |
| Grammar: the grammar explanations you ask Claude or your own AI chat for (the newest 300), each with its sentence | Chrome's local extension storage | So you can read an explanation again without asking twice, and so the Grammar page can group your sentences by grammar point. |
| Grammar practice: how many answers you gave for each grammar point and how many were right (from the Grammar page and the questions on review cards) | Chrome's local extension storage | To show your progress and suggest the points to practise next. The sentences you write on the Grammar page are not kept. |
| Library: the texts you paste (the newest twelve), with the title and the link you gave | Chrome's local extension storage | So you can read them again. They are never uploaded. |
| Library: the EPUB books you open (up to 20), as a copy of each file with a small picture of its cover, its title, its author, the place where you stopped, how much you have read and your bookmarks with the first words of their paragraph | The browser's local storage for the extension (IndexedDB and Chrome's local extension storage) | So a book opens again where you stopped. Books are never uploaded. |
| Only if you turn on the AI check, Bilingual stories or grammar explanations: your API key for the service you chose (Anthropic or Amazon Bedrock), the model and, for Amazon Bedrock, the AWS region | Chrome's local extension storage on your computer | So the AI model you chose (Claude or one of Amazon's models) can check your answers, write stories and explain grammar with your own Anthropic or AWS account. The key is read only by the extension's background worker and sent only to the service you chose. It is deleted when you choose Remove my key or remove the extension. |
| Library: the PDFs you open from your computer, and a list of the PDFs you opened (up to 20) with a small picture of their first page | The reader's own storage inside your browser | So you can reopen them with one click. They are never uploaded. |
| A short list of recent problems, with email addresses, links, sheet IDs and file paths removed | Chrome's local extension storage | So you can copy it into a problem report from the Help page if you choose to. It is never sent anywhere by LingoLens. |

Changes that could not reach your sheet yet (for example while you are offline) wait in local storage and are sent to your sheet as soon as possible.

## What LingoLens sends to other services

LingoLens has no servers of its own and does not collect any data. To work, it talks to the services below, and only sends what each one needs.

* **Google sign in and Google Sheets** (accounts.google.com, oauth2.googleapis.com, www.googleapis.com, sheets.googleapis.com). Used to sign you in and to read and write the sheet you chose. LingoLens asks only for the `drive.file` permission, which reaches the sheets LingoLens creates and the sheets you choose in Google's file chooser, and nothing else in your Google Drive. It also reads your email address, name and picture to show who is signed in.
* **Dictionary services** (api.dictionaryapi.dev and api.datamuse.com). When the save form opens, the word or phrase you picked is sent to fetch definitions and its pronunciation. The sentence it came from is not sent.
* **Thesaurus.com** (www.thesaurus.com). When the save form opens, the word or phrase you picked is sent to fetch its popular synonyms and antonyms. The sentence it came from is not sent, and no cookies are sent with the request. If the page cannot be read, api.datamuse.com is asked instead.
* **Google Translate** (translate.googleapis.com). To show a meaning in your language, LingoLens sends the picked word and the English definition it chose. When you press Translate in the save form, the example sentence is sent. When you select a longer passage (more than eight words, or a sentence in the side panel) and open the save form, the passage you selected is sent straight away, to show its translation. When translations under YouTube or Udemy subtitles are on and the video has no subtitles of its own in your language, the subtitle lines are sent. When you start a round of sentence practice, the saved example sentences of that round that were not translated before are sent.
* **Google's speech service** (translate.googleapis.com). Only in browsers that have no voice with the accent you chose, the word or example you choose to listen to is sent to get the audio.
* **Speech recognition in Chrome.** When you press the microphone button on a review card to practise saying a word, or press Say the line in shadowing practice on YouTube or Udemy, Chrome sends that short recording to Google's speech recognition to turn it into text. Nothing is recorded until you press the button, and LingoLens keeps no recording.
* **Anthropic** (api.anthropic.com) **or Amazon Bedrock** (bedrock-mantle.<region>.api.aws for Claude, or bedrock-runtime.<region>.amazonaws.com for Amazon's models, run by Amazon Web Services), only if you save your own key for one of them for the optional AI features, and only to the one you chose. When you ask for a bilingual story, the saved words you chose for it (with their type and the meaning you saved), the kind, level, length and language you chose and your topic are sent, so the AI can write the story. With the AI check in Sentence practice on, each answer you check is sent with its sentence (in English and in your language) and the saved word with the meaning you saved, so the AI can say whether it means the same and suggest a more natural version. When you choose Explain with AI for the grammar of a saved example, that sentence is sent with the saved word, the meaning you saved and the grammar points LingoLens found in it by itself, so the AI can explain its grammar. When you choose Check with AI for a sentence you wrote on the Grammar page, that sentence is sent with the grammar point you practise, one of your saved words that was suggested to you and whether LingoLens found the point in it, so the AI can check it. When you choose Translate with AI in the save form, the passage or example is sent with up to about 700 characters of the text before and after it, the title of the page, document or video and the heading above the passage, so the AI can translate it to fit its context and, for a longer passage, suggest phrases worth learning. Saving a new key sends one short sample sentence to check that the key works (with Amazon Bedrock, also when you change the region or the model). With Amazon's models, AWS may process a request in another AWS region than the one you chose. Nothing is sent until you save a key, and then only when you check an answer with the AI check on, ask for a story, ask for a grammar explanation or a check of your sentence, or ask for a translation with AI. If you tick Do this for every long selection, each longer passage you open in LingoLens's own pages is also sent this way without another click, until you untick it. The service charges your own account for these requests, and handles them under its own privacy terms: Anthropic's [privacy policy](https://www.anthropic.com/legal/privacy), or for Amazon Bedrock, [data protection in Amazon Bedrock](https://docs.aws.amazon.com/bedrock/latest/userguide/data-protection.html).
* **Your own AI chat**, only if you choose it, and LingoLens itself sends nothing. Without a key, you can choose Copy the request in Sentence practice, Bilingual stories or a grammar explanation: LingoLens puts the same request on your clipboard (the answer you checked with its sentence and saved word, the words and choices for a story, the sentence whose grammar you want explained with its saved word, or the sentence you wrote with its grammar point), you paste it yourself into the AI chat you choose (for example Claude, ChatGPT or Gemini), and you paste its reply back into LingoLens. That service handles what you paste under the terms of your own account with it.
* **YouTube** (www.youtube-nocookie.com and i.ytimg.com). When you press Watch the clip on a review card, the few seconds of the video where you found the word are loaded from YouTube's privacy enhanced player, and the video's picture is shown while it loads. YouTube plays an embedded video only when the request names the app that shows it, so LingoLens adds its own name and extension ID to that request. It holds nothing about you.

What these services do with the requests is covered by their own privacy policies, such as the [Google Privacy Policy](https://policies.google.com/privacy).

## Web pages, PDFs and videos

* **YouTube, Udemy, Coursera and Netflix.** On video pages, LingoLens reads the subtitles that the video player loads, so you can click their words. On Udemy, it may also download the lecture's English subtitles and, when translations are on, the lecture's subtitles in your language, straight from Udemy and without your Udemy sign in details. Udemy support is off until you turn it on and allow access to udemy.com. On Coursera, it reads the subtitle tracks of the lecture in the same way and downloads the English subtitles and, when translations are on, the ones in your language, straight from Coursera and without your Coursera sign in details. Coursera support is off until you turn it on and allow access to coursera.org. On Netflix, it reads the list of subtitle languages that Netflix's player gets for the title you watch, and downloads the English subtitles and, when translations are on, the ones in your language, straight from Netflix and without your Netflix sign in details. It also asks Netflix's player to move the video when you use the line arrows, the transcript or practice. It never reads your profile, your viewing history or anything about your account. Netflix support is off until you turn it on and allow access to netflix.com.
* **Other websites.** By default, LingoLens reads a page only when you ask it to, with the keyboard shortcut or the right click menu, and only to fill in the word and its sentence, or the passage you selected and the text around it. If you turn on the Save button or highlighting of your saved words, Chrome first asks you to allow access to websites. LingoLens then reads the text of the pages you visit inside your browser to find your saved words. Finding your saved words sends no page text anywhere. Text from a page is sent only for a passage or example you choose to translate, as described above, and your browsing history is not recorded.
* **PDF links.** If you turn on opening PDF links in the LingoLens Reader, links that end in .pdf open in the reader, which downloads the PDF from its website directly. You can switch this off at any time.

## What LingoLens never does

* It never sells or shares your data, and never uses it for advertising, credit decisions or any purpose other than helping you learn the words you save.
* It never shows advertising and contains no analytics or tracking code.
* It never runs code from outside the extension.

LingoLens's use and transfer of information received from Google APIs adheres to the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

## Your choices

* **See and change your words** in your Google Sheet at any time.
* **Make a backup or move your words** from the Help page in LingoLens.
* **Sign out** from the LingoLens popup. This removes the access token and the account details stored by LingoLens. You can also remove LingoLens's access to your Google account at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
* **Delete stories** from the Bilingual stories page at any time.
* **Turn the AI check off** in Sentence practice, or choose Remove my key in the AI settings, which deletes your API key from your browser and gives back the permission to reach Anthropic or Amazon Bedrock.
* **Turn off website access** by switching off the website options in the popup, or in Chrome's extension settings.
* **Remove everything stored in your browser** by removing the extension from Chrome. Your Google Sheet stays in your Google Drive until you delete it.

## Children

LingoLens is a general learning tool and is not directed at children under 13.

## Changes to this policy

If this policy changes, the new version will be published at the same address with a new date at the top. Important changes will also be described in the extension's release notes.
