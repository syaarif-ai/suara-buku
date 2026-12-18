import Dexie, { type Table } from 'dexie';
import type { SectionKind } from './commands/parser';

export type Lang = 'id' | 'ar';
export type EngineKind = 'browser' | 'whisper';

/** Fragments in the Inbox have this sectionId. */
export const INBOX = '__inbox__';

export interface Book {
  id: string;
  title: string;
  createdAt: number;
}

export interface Section {
  id: string;
  bookId: string;
  parentId: string | null;
  kind: SectionKind;
  title: string;
  order: number;
}

export interface Fragment {
  id: string;
  bookId: string;
  sectionId: string; // section id or INBOX
  text: string;
  lang: Lang;
  engine: EngineKind | 'manual';
  createdAt: number;
  order: number;
  /** starts a new paragraph (otherwise joins the previous fragment in export) */
  newParagraph: boolean;
}

/** A file on the device that the book is copied to after every change. */
export interface FileLink {
  bookId: string;
  /** browser file (Chrome) */
  handle?: FileSystemFileHandle;
  /** Android app: content:// address the app keeps write permission for */
  uri?: string;
  name: string;
}

class BookDB extends Dexie {
  books!: Table<Book, string>;
  fileLinks!: Table<FileLink, string>;
  sections!: Table<Section, string>;
  fragments!: Table<Fragment, string>;

  constructor() {
    super('suara-buku');
    this.version(1).stores({
      books: 'id, createdAt',
      sections: 'id, bookId, parentId, order',
      fragments: 'id, bookId, sectionId, [bookId+sectionId], order, createdAt',
    });
    this.version(2).stores({ fileLinks: 'bookId' });
  }
}

export const db = new BookDB();

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
