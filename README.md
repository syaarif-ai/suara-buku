# Suara Buku: write a book by speaking

A web app for dictating a book in **Bahasa Indonesia** or **العربية**. Each spoken piece goes into the chapter or section you choose, either with a voice command or by picking it by hand.

## Running it

```bash
npm install
npm run dev        # open http://localhost:5173 in Chrome or Edge
```

To build for hosting (GitHub Pages, Netlify, Vercel or any static server): `npm run build`, then upload the `dist/` folder. The microphone only works on **https** or **localhost**.

## On your phone (home-screen icon)

Open the app's address in your phone's browser, then:
- **Android (Chrome):** menu ⋮ → **Add to Home screen** / **Install app**
- **iPhone (Safari):** the Share button → **Add to Home Screen**

The icon opens the app full-screen. The app also opens without internet, though dictation still needs internet for speech-to-text. On iPhone, the **Whisper** engine is the more reliable choice.

## How it works

1. **Book outline** (left sidebar): add a *Bagian* (part), a *Bab* (chapter) or a *Subbab* (section). Double-click a title to rename it, and use ↑ ↓ to reorder. **Kotak Masuk** (Inbox) holds pieces that are not sorted yet.
2. **Microphone button** (or the space bar): start speaking. Text goes into the place shown under **"Masuk ke"**. You can change that place from the dropdown or with a voice command.
3. Every spoken piece becomes a card. Click a card to edit it. Use ¶ to start a new paragraph, ↑ ↓ to reorder, ⤓ to merge, **"Pindah ke…"** to move it to another chapter, or drag it onto an item in the sidebar.
4. **Pratinjau** (Preview) shows the section as finished paragraphs.
5. **Ekspor** (Export): Markdown, Word (.docx, with RTL paragraphs for Arabic) and a JSON backup. Use **"Pulihkan dari cadangan"** to restore a backup.

## Voice commands

Every command starts with a **trigger word**, so ordinary sentences are not mistaken for commands. You can change the trigger words in Pengaturan (Settings).

| Indonesia | العربية | Action |
|---|---|---|
| perintah bab tiga / bab 3 | أمر الفصل الثالث / الفصل ٣ | go to chapter 3 |
| perintah subbab dua | أمر القسم الثاني | go to section 2 of the current chapter |
| perintah bab Masa Kecil | أمر فصل الطفولة | go to a chapter by its title |
| perintah bab baru berjudul … | أمر فصل جديد بعنوان … | create a new chapter |
| perintah subbab baru … | أمر قسم جديد … | create a section in the current chapter |
| perintah paragraf baru | أمر فقرة جديدة | start a new paragraph |
| perintah hapus terakhir | أمر احذف الأخير | delete the last piece |
| perintah kotak masuk | أمر صندوق الوارد | write into the Inbox |
| perintah berhenti | أمر توقف | stop recording |

- A command can come in the middle of a sentence. Anything spoken after it goes into the new place: *"…itu akhir ceritanya **perintah bab empat** pagi itu hujan"*.
- Numbers can be spoken as words (*tiga, dua puluh satu, ketiga, الحادي عشر*) or as digits (*3, ٣*).
- If the trigger word is followed by something that is not a command (*"perintah raja harus ditaati"*), the words are kept as normal text.

## Speech engines

- **Browser** (default): free and live, in Chrome or Edge. Pick the Arabic dialect in Settings.
- **Whisper**: more accurate, and also works in Firefox and Safari. It needs an OpenAI API key, which is stored only in this browser and sent only to `api.openai.com`. Each piece is sent when you pause.

## Data

The book is stored in this browser's IndexedDB and is not sent to any server. Export a **JSON backup** regularly, or before you switch devices.

## Tests

```bash
npm test                                    # unit tests: command parser (ID/AR), numbers, outline, export
npm run build && npx vite preview --port 4173 &
npm run e2e                                 # end-to-end in Chromium with the mock speech engine (?mock)
```
