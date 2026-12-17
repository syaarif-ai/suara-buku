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

1. **First run on a phone:** the app asks whether to add a home-screen icon, and where to keep a copy of the book (a folder on the phone, or only in the app).
2. **Book outline** (left sidebar): add a *Bagian* (part), a *Bab* (chapter) or a *Subbab* (section). Double-click a title to rename it, and use ↑ ↓ to reorder. **Kotak Masuk** (Inbox) holds pieces that are not sorted yet.
3. **Microphone button** (**Mulai bicara**): start speaking. Text goes into the place shown under **"Masuk ke"**; change it from that dropdown or the sidebar. Each new recording starts a new paragraph. There are no voice commands: everything spoken is text.
4. **Chapter title by voice:** tap the title, press the microphone, say the title.
5. The section shows as finished paragraphs. **Susun paragraf** (below the text) opens the editing view: click a piece to edit it, ¶ for a new paragraph, ↑ ↓ to reorder, ⤓ to merge, **"Pindah ke…"** to move it to another chapter.
6. **Ekspor** (Export): pick the whole book or one chapter, then **Word** or **PDF** (via the print dialog). Word/PDF start straight with the text: the Inbox first if it has text, otherwise the first chapter. **Lainnya…** holds Markdown, the JSON backup and **"Pulihkan dari cadangan"**; these always cover the whole book.

## Speech engine

The browser's built-in speech recognition (Chrome or Edge), free and live. It needs internet. Pick the Arabic dialect in Settings.

## Data

**Autosave:** every change is saved right away in this device's browser storage (IndexedDB). There is no Save button to press; the green **✓ Tersimpan** in the top bar shows that the change is saved. Nothing is sent to a server.

Tap **✓ Tersimpan** to open **Penyimpanan** (Storage):

- **Automatic file copy (Salinan file otomatis):** pick a file location once, for example Documents or Download. After that, the app rewrites the file about 1.5 seconds after each change, and again when you leave the app. Formats: `.json` (restorable), `.docx` or `.md`. This works in Chrome/Edge on a computer and in Chrome 132+ on Android. After the app is reopened, the browser may ask for permission again; the ✓ then turns into a red **!**, so tap it and allow.
- **Manual copy (Salinan manual):** saves a `.json` backup now. On a phone this opens the share sheet (Files, Drive, WhatsApp…). This is the option to use on iPhone, where Safari can't update a file automatically.

Restore a `.json` with **Ekspor → Pulihkan dari cadangan…**; it is added as a separate book.

## Tests

```bash
npm test                                    # unit tests: command parser (ID/AR), numbers, outline, export
npm run build && npx vite preview --port 4173 &
npm run e2e                                 # end-to-end in Chromium with the mock speech engine (?mock)
```
