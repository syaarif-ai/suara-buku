import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, INBOX, type Fragment, type Section } from './db';
import { addSection, createBook, deleteBook, renameBook, requestPersistence, restoreUndo, type UndoEntry } from './actions';
import { useSettings } from './settings';
import { kindLabel, strings } from './i18n';
import { flattenOutline, numbering } from './outline';
import { useDictation } from './useDictation';
import { Outline } from './components/Outline';
import { SectionView } from './components/SectionView';
import { RecordBar } from './components/RecordBar';
import { ExportPanel, SavePanel, SettingsPanel, WelcomePanel, needsWelcome } from './components/Panels';
import { useAutosave } from './autosave';
import { webSpeechSupported } from './speech/webSpeech';
import { mockEnabled } from './speech/mockEngine';
import { nativeSpeech } from './speech/nativeAndroid';

const EMPTY_SECTIONS: Section[] = [];
const EMPTY_FRAGMENTS: Fragment[] = [];

interface Toast {
  id: number;
  text: string;
  kind: 'ok' | 'warn';
}

const MAX_UNDO = 30;

export default function App() {
  const [settings, update] = useSettings();
  const t = strings[settings.lang];
  const rtl = settings.lang === 'ar';

  const books = useLiveQuery(() => db.books.orderBy('createdAt').toArray(), []);
  const bookId = settings.bookId && books?.some((b) => b.id === settings.bookId) ? settings.bookId : (books?.[0]?.id ?? null);
  const book = books?.find((b) => b.id === bookId);
  const sectionsQ = useLiveQuery(() => (bookId ? db.sections.where('bookId').equals(bookId).toArray() : []), [bookId]);
  const sections = sectionsQ ?? EMPTY_SECTIONS;
  const fragments = useLiveQuery(() => (bookId ? db.fragments.where('bookId').equals(bookId).toArray() : []), [bookId]) ?? EMPTY_FRAGMENTS;

  const [activeId, setActiveIdState] = useState<string>(() => localStorage.getItem('suara-buku:active') ?? INBOX);
  const setActiveId = useCallback((id: string) => {
    setActiveIdState(id);
    localStorage.setItem('suara-buku:active', id);
  }, []);
  const [panel, setPanel] = useState<'settings' | 'export' | 'save' | null>(null);
  const [sidebar, setSidebar] = useState(false);
  const [menu, setMenu] = useState(false);
  const open = (p: 'settings' | 'export' | 'save') => {
    setMenu(false);
    setPanel(p);
  };
  const [welcome, setWelcome] = useState(needsWelcome);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'ok') => {
    const id = ++toastId.current;
    setToasts((ts) => [...ts.slice(-1), { id, text, kind }]);
    setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), kind === 'warn' ? 8000 : 2400);
  }, []);

  // Deletes and merges, newest last; Undo (under the Menu button) puts them back one by one.
  // Kept per book in localStorage so a reload or closing the app does not lose them.
  const undoKey = bookId ? `suara-buku:undo:${bookId}` : null;
  const [undos, setUndos] = useState<UndoEntry[]>([]);
  const keepUndos = useCallback(
    (u: UndoEntry[]) => {
      try {
        if (undoKey) localStorage.setItem(undoKey, JSON.stringify(u));
      } catch {} // storage full: Undo still works until reload
      return u;
    },
    [undoKey],
  );
  // The "Undo" label shows for 5 s after each new step, then shrinks to an icon with the count.
  const [undoWide, setUndoWide] = useState(false);
  const undoTimer = useRef<ReturnType<typeof setTimeout>>();
  const pushUndo = useCallback(
    (text: string, before: UndoEntry) => {
      setUndos((u) => keepUndos([...u, before].slice(-MAX_UNDO)));
      toast(text);
      setUndoWide(true);
      clearTimeout(undoTimer.current);
      undoTimer.current = setTimeout(() => setUndoWide(false), 5000);
    },
    [toast, keepUndos],
  );
  useEffect(() => () => clearTimeout(undoTimer.current), []);
  const undo = () => {
    const before = undos[undos.length - 1];
    if (!before) return;
    setUndos((u) => keepUndos(u.slice(0, -1)));
    void restoreUndo(before).then(() => toast(t.undone));
  };

  // First run: make a book with one chapter so dictation can start right away.
  const booting = useRef(false);
  useEffect(() => {
    if (books?.length) booting.current = false; // deleting the last book later makes a fresh one again
    if (books && books.length === 0 && !booting.current) {
      booting.current = true;
      void (async () => {
        const b = await createBook(settings.lang === 'ar' ? 'كتابي' : 'Buku Saya');
        const ch = await addSection(b.id, 'chapter', '', null);
        update({ bookId: b.id });
        setActiveId(ch.id);
      })();
    }
  }, [books, settings.lang, update, setActiveId]);

  useEffect(() => {
    void requestPersistence();
  }, []);

  // Keep the active target valid when the book or its sections change.
  useEffect(() => {
    if (sectionsQ === undefined || activeId === INBOX) return;
    if (!sections.some((s) => s.id === activeId)) {
      const firstReal = sections.length ? sections[0] : null;
      // a section created a moment ago may not be in the live query yet
      const timer = setTimeout(() => {
        void db.sections.get(activeId).then((s) => {
          if (!s || s.bookId !== bookId) setActiveId(firstReal?.id ?? INBOX);
        });
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [sectionsQ, sections, activeId, bookId, setActiveId]);

  // undo stays within one book
  useEffect(() => {
    try {
      setUndos(undoKey ? JSON.parse(localStorage.getItem(undoKey) ?? '[]') : []);
    } catch {
      setUndos([]);
    }
  }, [undoKey]);

  const nums = useMemo(() => numbering(sections), [sections]);
  const autosave = useAutosave(book, t.inbox);
  const fileWarn = autosave.file.state === 'permission' || autosave.file.state === 'error';

  const onError = useCallback(
    (msg: string) => {
      if (msg === 'unsupported') toast(t.noSpeech, 'warn');
      else if (msg === 'no-key') {
        toast(t.needKey, 'warn');
        setPanel('settings');
      } else if (msg === 'not-allowed' || msg === 'service-not-allowed') toast(t.micBlocked, 'warn');
      else if (msg === 'audio-capture') toast(t.micMissing, 'warn');
      else if (msg === 'network') toast(t.speechNetwork, 'warn');
      else toast(msg, 'warn');
    },
    [t, toast],
  );

  const dict = useDictation({ bookId, sections, activeId, settings, onError });

  const onOpened = (id: string) => {
    void openBook(id);
    toast(t.openedFile);
  };

  const start = () => {
    if (!mockEnabled() && !nativeSpeech() && settings.engine === 'browser' && !webSpeechSupported()) return onError('unsupported');
    if (!mockEnabled() && settings.engine === 'whisper' && !settings.openaiKey) return onError('no-key');
    void dict.start();
  };

  // Space bar toggles recording when not typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code !== 'Space' || el.closest('input, textarea, select, button, [contenteditable]')) return;
      e.preventDefault();
      dict.recording ? dict.stop() : start();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Android Back closes an open panel, menu or drawer instead of leaving the app: opening one
  // adds a history entry, Back pops it. Closing one on screen takes our entry back off again.
  const overlay = !!panel || sidebar || menu;
  const overlayNow = useRef(overlay);
  overlayNow.current = overlay;
  const ownBack = useRef(false);
  useEffect(() => {
    const onPop = () => {
      if (ownBack.current) {
        ownBack.current = false; // our own back() below, not the user's
        if (overlayNow.current) history.pushState({ overlay: true }, ''); // one opened meanwhile
        return;
      }
      setPanel(null);
      setSidebar(false);
      setMenu(false);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    if (ownBack.current) return; // its popstate will re-add the entry if needed
    if (overlay && !history.state?.overlay) history.pushState({ overlay: true }, '');
    if (!overlay && history.state?.overlay) {
      ownBack.current = true;
      history.back();
    }
  }, [overlay]);

  // Open a book at its first chapter: the Inbox is usually empty and made a full book look empty.
  const openBook = async (id: string) => {
    const first = flattenOutline(await db.sections.where('bookId').equals(id).toArray())[0];
    update({ bookId: id });
    setActiveId(first?.section.id ?? INBOX);
  };

  const viewFragments = useMemo(
    () => fragments.filter((f) => f.sectionId === activeId).sort((a, b) => a.order - b.order),
    [fragments, activeId],
  );

  if (!books || !bookId || !book) return <div className="loading">…</div>;

  return (
    <div className={`app ${sidebar ? 'sidebar-open' : ''}`} dir={rtl ? 'rtl' : 'ltr'} lang={settings.lang}>
      <header className="topbar">
        <button className="icon-btn menu-btn" onClick={() => setSidebar((s) => !s)} aria-label={t.outline}>
          ☰
        </button>
        <div className="brand" aria-hidden>
          <img className="brand-mark" src="./icon.svg" alt="" width="28" height="28" />
          <span className="brand-name">{t.appName}</span>
        </div>
        <input
          key={book.id}
          className="book-title"
          dir="auto"
          defaultValue={book.title}
          aria-label={t.bookTitle}
          onBlur={(e) => e.currentTarget.value.trim() && renameBook(book.id, e.currentTarget.value.trim())}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <select
          className="book-switch"
          value={book.id}
          aria-label={t.bookTitle}
          onChange={async (e) => {
            if (e.target.value === '__new') {
              const b = await createBook(t.newBook);
              const ch = await addSection(b.id, 'chapter', '', null);
              update({ bookId: b.id });
              setActiveId(ch.id);
            } else if (e.target.value === '__delete') {
              e.target.value = book.id;
              if (!confirm(t.confirmDeleteBook.replace('{t}', book.title))) return;
              const other = books.find((b) => b.id !== book.id);
              if (other) await openBook(other.id);
              await deleteBook(book.id); // the last book: first run makes a fresh one
            } else {
              await openBook(e.target.value);
            }
          }}
        >
          {books.map((b) => (
            <option key={b.id} value={b.id}>
              {b.title}
            </option>
          ))}
          <option value="__new">＋ {t.newBook}</option>
          <option value="__delete">× {t.deleteBook}</option>
        </select>
        <span className="spacer" />
        {undos.length > 0 && (
          <button
            className={`undo-btn ${undoWide ? 'wide' : ''}`}
            onClick={undo}
            data-testid="undo"
            title={`${t.undo} (${undos.length})`}
            aria-label={`${t.undo} (${undos.length})`}
          >
            <span aria-hidden>↶</span>
            {undoWide && <span className="undo-label">{t.undo}</span>}
            <span className="undo-count">{undos.length}</span>
          </button>
        )}
        {/* phones: these collapse behind one Menu button */}
        <button className={`icon-btn more-btn ${fileWarn ? 'warn' : ''}`} onClick={() => setMenu((m) => !m)} aria-expanded={menu} data-testid="more-btn">
          {fileWarn ? '! ' : ''}
          {t.menu}
        </button>
        <div className={`top-actions ${menu ? 'open' : ''}`}>
          <button
            className={`save-chip ${fileWarn ? 'warn' : ''}`}
            key={autosave.changedAt ?? 0}
            onClick={() => open('save')}
            data-testid="save-chip"
            title={t.savedLocal}
          >
            <span aria-hidden>{fileWarn ? '!' : '✓'}</span>
            <span className="save-label">{fileWarn ? t.filePermission : t.saved}</span>
          </button>
          <button className="ghost" onClick={() => open('export')} data-testid="open-export">
            {t.export}
          </button>
          <button className="ghost" onClick={() => open('settings')}>
            {t.settings}
          </button>
        </div>
      </header>
      {menu && <div className="menu-scrim" onClick={() => setMenu(false)} />}

      <aside className="sidebar">
        <Outline
          bookId={bookId}
          sections={sections}
          fragments={fragments}
          activeId={activeId}
          onSelect={(id, keepOpen) => {
            setActiveId(id);
            if (!keepOpen) setSidebar(false);
          }}
          onUndoable={pushUndo}
          t={t}
        />
      </aside>
      {sidebar && <div className="scrim" onClick={() => setSidebar(false)} />}

      <main className="main">
        <SectionView
          bookId={bookId}
          sectionId={activeId}
          sections={sections}
          fragments={viewFragments}
          interim={dict.status === 'listening' ? dict.interim : ''}
          recording={dict.status === 'listening'}
          lang={settings.lang}
          t={t}
          onUndoable={pushUndo}
        />
      </main>

      <RecordBar
        status={dict.status}
        onStart={start}
        onStop={dict.stop}
        sections={sections}
        activeId={activeId}
        onTarget={setActiveId}
        settings={settings}
        update={update}
        t={t}
      />

      <div className="toasts" aria-live="polite">
        {toasts.map((x) => (
          <div key={x.id} className={`toast ${x.kind}`} dir="auto" data-testid="toast">
            {x.text}
          </div>
        ))}
      </div>

      {welcome && book && <WelcomePanel autosave={autosave} onDone={() => setWelcome(false)} onOpened={onOpened} t={t} />}
      {panel === 'settings' && <SettingsPanel settings={settings} update={update} onClose={() => setPanel(null)} t={t} />}
      {panel === 'save' && (
        <SavePanel
          book={book}
          autosave={autosave}
          lang={settings.lang}
          onClose={() => setPanel(null)}
          onOpened={(id) => {
            setPanel(null);
            onOpened(id);
          }}
          t={t}
        />
      )}
      {panel === 'export' && (
        <ExportPanel
          book={book}
          onClose={() => setPanel(null)}
          onImported={(id) => {
            void openBook(id);
            setPanel(null);
            toast(t.importDone);
          }}
          t={t}
        />
      )}
    </div>
  );
}
