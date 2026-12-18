import { useCallback, useEffect, useRef, useState } from 'react';
import Dexie from 'dexie';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Book, type FileLink } from './db';
import { bookBlocks, toMarkdown } from './export/markdown';
import { docxBlob } from './export/docx';
import { download, exportBackup, importBackup, safeFileName } from './export/json';
import { Kataba, blobToBase64, isNative } from './native';

export type FileFormat = 'json' | 'docx' | 'md';

const PICKER_MIME: Record<FileFormat, string> = {
  json: 'application/json',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  md: 'text/markdown',
};

/**
 * Android app: open a book file saved earlier (a .json backup), load it as a book and keep saving to it.
 * Returns the new book's id, or null when the user closed the picker.
 */
export async function openBookFile(): Promise<string | null> {
  const r = await Kataba.pickFile({ mode: 'open', mime: '*/*' });
  if (r.cancelled || !r.uri) return null;
  const { text } = await Kataba.readText({ uri: r.uri });
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Bukan file buku Katabat (.json)');
  }
  const bookId = await importBackup(data);
  await db.fileLinks.put({ bookId, uri: r.uri, name: r.name ?? r.uri });
  return bookId;
}

const PICKER_TYPES: Record<FileFormat, { description: string; accept: Record<string, string[]> }> = {
  json: { description: 'Katabat (.json)', accept: { 'application/json': ['.json'] } },
  docx: {
    description: 'Word (.docx)',
    accept: { 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'] },
  },
  md: { description: 'Markdown (.md)', accept: { 'text/markdown': ['.md'] } },
};

/** Browsers that can keep writing to a file the user picked (Chrome/Edge on desktop, Chrome 132+ on Android). */
export const fileSaveSupported = () => isNative() || (typeof window !== 'undefined' && 'showSaveFilePicker' in window);

export const formatOf = (name: string): FileFormat =>
  /\.docx$/i.test(name) ? 'docx' : /\.(md|markdown|txt)$/i.test(name) ? 'md' : 'json';

export async function loadBookBlocks(book: Book, opts: { includeInbox: boolean; inboxTitle: string }) {
  const [sections, fragments] = await Promise.all([
    db.sections.where('bookId').equals(book.id).toArray(),
    db.fragments.where('bookId').equals(book.id).toArray(),
  ]);
  return bookBlocks(book, sections, fragments, opts);
}

async function bookFile(bookId: string, format: FileFormat, inboxTitle: string): Promise<Blob> {
  if (format === 'json') {
    return new Blob([JSON.stringify(await exportBackup(bookId), null, 2)], { type: 'application/json' });
  }
  const book = await db.books.get(bookId);
  if (!book) throw new Error('book not found');
  const blocks = await loadBookBlocks(book, { includeInbox: false, inboxTitle });
  return format === 'docx' ? docxBlob(blocks) : new Blob([toMarkdown(blocks)], { type: 'text/markdown;charset=utf-8' });
}

type PermissionHandle = FileSystemFileHandle & {
  queryPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (o: { mode: 'readwrite' }) => Promise<PermissionState>;
};

async function canWrite(l: FileLink, ask: boolean) {
  if (l.uri) return (await Kataba.hasAccess({ uri: l.uri })).access;
  const h = l.handle as PermissionHandle;
  if (!h) return false;
  if (!h.queryPermission) return true;
  if ((await h.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
  return ask && !!h.requestPermission && (await h.requestPermission({ mode: 'readwrite' })) === 'granted';
}

/** True when a Dexie commit touched the book data (not just the file-link table). */
const touchesBook = (parts: Record<string, unknown>) =>
  Object.keys(parts).some((k) => /\/(books|sections|fragments)\//.test(k));

export type FileState = 'none' | 'saving' | 'saved' | 'permission' | 'error';

export interface Autosave {
  /** time of the last change written to the device's storage (this session) */
  changedAt: number | null;
  link: FileLink | undefined;
  file: { state: FileState; at: number | null; error: string };
  /** false when the user closed the picker */
  chooseFile: (format: FileFormat) => Promise<boolean>;
  resume: () => Promise<void>;
  unlink: () => Promise<void>;
}

/**
 * Every edit is already committed to IndexedDB on the device. This hook reports those saves and, when
 * the user linked a file, rewrites that file shortly after each change (and when the app is hidden).
 */
export function useAutosave(book: Book | undefined, inboxTitle: string): Autosave {
  const bookId = book?.id;
  const [changedAt, setChangedAt] = useState<number | null>(null);
  const link = useLiveQuery(() => (bookId ? db.fileLinks.get(bookId) : undefined), [bookId]);
  const [file, setFile] = useState<Autosave['file']>({ state: 'none', at: null, error: '' });

  const linkRef = useRef(link);
  linkRef.current = link;
  const titleRef = useRef(inboxTitle);
  titleRef.current = inboxTitle;
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const pending = useRef(false);

  const flush = useCallback(async (ask = false): Promise<void> => {
    clearTimeout(timer.current);
    pending.current = false;
    if (running.current) {
      again.current = true;
      return running.current;
    }
    const l = linkRef.current;
    if (!l) return;
    running.current = (async () => {
      try {
        if (!(await canWrite(l, ask))) {
          setFile((f) => ({ ...f, state: 'permission' }));
          return;
        }
        // A book with no text never replaces the file: the file may be the only copy left.
        if (!(await db.fragments.where('bookId').equals(l.bookId).count())) return;
        setFile((f) => ({ ...f, state: 'saving' }));
        const blob = await bookFile(l.bookId, formatOf(l.name), titleRef.current);
        // keepExistingData: opening the file must not empty it, or a reload mid-write leaves 0 bytes (seen on Android)
        if (l.uri) {
          await Kataba.writeFile({ uri: l.uri, data: await blobToBase64(blob) });
        } else {
          const w = await l.handle!.createWritable({ keepExistingData: true });
          await w.write({ type: 'write', position: 0, data: blob });
          await w.truncate(blob.size);
          await w.close();
        }
        setFile({ state: 'saved', at: Date.now(), error: '' });
      } catch (e: any) {
        setFile((f) => ({ ...f, state: 'error', error: e?.message ?? String(e) }));
      }
    })();
    await running.current;
    running.current = null;
    if (again.current) {
      again.current = false;
      await flush();
    }
  }, []);

  // A newly opened book (or a newly linked file): bring the file up to date once.
  useEffect(() => {
    if (link === undefined) {
      setFile({ state: 'none', at: null, error: '' });
      return;
    }
    void flush();
  }, [link?.bookId, link?.handle, link?.uri, flush]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onChange = (parts: Record<string, unknown>) => {
      if (!touchesBook(parts)) return;
      setChangedAt(Date.now());
      if (!linkRef.current) return;
      clearTimeout(timer.current);
      pending.current = true;
      timer.current = setTimeout(() => void flush(), 1500);
    };
    Dexie.on('storagemutated', onChange);
    // Phones may close a backgrounded app at any moment: write pending changes when it is hidden.
    const onHide = () => document.visibilityState === 'hidden' && pending.current && void flush();
    document.addEventListener('visibilitychange', onHide);
    return () => {
      Dexie.on('storagemutated').unsubscribe(onChange);
      document.removeEventListener('visibilitychange', onHide);
      clearTimeout(timer.current);
    };
  }, [flush]);

  const chooseFile = useCallback(
    async (format: FileFormat) => {
      if (!book) return false;
      if (isNative()) {
        const r = await Kataba.pickFile({ mode: 'create', name: `${safeFileName(book.title)}.${format}`, mime: PICKER_MIME[format] });
        if (r.cancelled || !r.uri) return false;
        await db.fileLinks.put({ bookId: book.id, uri: r.uri, name: r.name ?? r.uri });
        return true;
      }
      let handle: FileSystemFileHandle;
      try {
        handle = await (window as any).showSaveFilePicker({
          suggestedName: `${safeFileName(book.title)}.${format}`,
          types: [PICKER_TYPES[format]],
          id: 'suara-buku',
        });
      } catch (e: any) {
        if (e?.name === 'AbortError') return false; // user closed the picker
        throw e;
      }
      await db.fileLinks.put({ bookId: book.id, handle, name: handle.name });
      return true;
    },
    [book],
  );

  // Linked file not writable yet: ask before leaving. Browsers show their own generic text, and phones
  // may skip this entirely when the app is swiped away.
  useEffect(() => {
    if (file.state !== 'permission') return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    // Chrome asks again only after a tap: use the first one anywhere (once, so a "No" is not nagged)
    const ask = () => void flush(true);
    document.addEventListener('click', ask, { capture: true, once: true });
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', ask, { capture: true });
    };
  }, [file.state, flush]);

  const resume = useCallback(() => flush(true), [flush]);
  const unlink = useCallback(async () => {
    if (bookId) await db.fileLinks.delete(bookId);
  }, [bookId]);

  return { changedAt, link, file, chooseFile, resume, unlink };
}

const lastCopyKey = (bookId: string) => `suara-buku:lastCopy:${bookId}`;
export const lastCopyAt = (bookId: string) => Number(localStorage.getItem(lastCopyKey(bookId))) || null;

/** One-off backup: the share sheet on phones (Files, Drive, WhatsApp…), a download elsewhere. */
export async function saveCopyNow(book: Book) {
  const name = `${safeFileName(book.title)}.json`;
  const blob = await bookFile(book.id, 'json', '');
  const f = new File([blob], name, { type: 'application/json' });
  const touch = window.matchMedia?.('(hover: none)').matches;
  if (touch && navigator.canShare?.({ files: [f] })) {
    try {
      await navigator.share({ files: [f], title: book.title });
    } catch (e: any) {
      if (e?.name === 'AbortError') return false;
      download(name, blob); // Chrome on Android refuses to share .json files (NotAllowedError)
    }
  } else {
    download(name, blob);
  }
  localStorage.setItem(lastCopyKey(book.id), String(Date.now()));
  return true;
}

export function formatTime(at: number, lang: string) {
  const d = new Date(at);
  const locale = lang === 'ar' ? 'ar' : 'id-ID';
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
