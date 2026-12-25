# Katabat (repo: suara-buku)

Web app for dictating a book in Indonesian or Arabic. React 18 + TypeScript + Vite, data in IndexedDB (Dexie), no backend. The Android app wraps the same build with Capacitor.

## How to work with me

These rules override skills and plugins.

1. **Unrelated task:** if my request has nothing to do with the current conversation, don't start it. Suggest a new conversation, give me a short prompt to paste there, and wait for my answer.
2. **Small job at the start of a conversation:** before doing it, recommend a cheaper model or lower effort in one line (`/model`, `/effort`), and wait for my answer. Skip this for questions and for big or risky work.
3. **After building or fixing something:** before running tests, builds or browser checks, ask whether I want to check it myself or have Claude check it. If I check it myself, tell me what to open and what to look for. Always say plainly what has not been tested.
4. **Compacting:** don't remind me to compact. If context size matters, suggest an auto-compact limit instead: `/autocompact 200k`.

Keep replies short. Search first and read only the parts you need, especially in `src/styles.css`, `src/i18n.ts` and `package-lock.json`.

## Commands

- `npm run dev`: http://localhost:5173 (add `?mock` for the fake speech engine, then `window.__say('text')`)
- `npm test`: unit tests
- `npm run build`: type check and build to `dist/`
- `npm run e2e`: needs a build and `npx vite preview --port 4173` running

Pushing to `main` publishes the live site (`.github/workflows/deploy.yml`).

## Where things are

- `src/App.tsx`: main screen and state
- `src/components/`: `Outline` (sidebar), `SectionView` (text and editing), `RecordBar` (microphone), `Panels` (settings, storage, export)
- `src/db.ts`: data types and database; `src/actions.ts`: all changes to books, sections and fragments
- `src/useDictation.ts`, `src/speech/`: recording and speech engines
- `src/commands/parser.ts`: tidies dictated text; its voice commands (`parseUtterance`) are tested but not used by the app
- `src/autosave.ts`: automatic file copy and backup; `src/export/`: Word, PDF, Markdown, JSON
- `src/i18n.ts`: all interface text, in Indonesian and Arabic; add new text in both
- `android/app/src/main/java/com/kataba/app/KatabaPlugin.java`: Android files and speech, called through `src/native.ts`

User guides: `README.md` (English) and `PANDUAN.md` (Indonesian).
