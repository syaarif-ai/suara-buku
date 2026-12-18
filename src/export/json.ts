import { db, newId, type Book, type Fragment, type Section } from '../db';

export interface Backup {
  app: 'suara-buku';
  version: 1;
  exportedAt: string;
  book: Book;
  sections: Section[];
  fragments: Fragment[];
}

export async function exportBackup(bookId: string): Promise<Backup> {
  const book = await db.books.get(bookId);
  if (!book) throw new Error('book not found');
  return {
    app: 'suara-buku',
    version: 1,
    exportedAt: new Date().toISOString(),
    book,
    sections: await db.sections.where('bookId').equals(bookId).toArray(),
    fragments: await db.fragments.where('bookId').equals(bookId).toArray(),
  };
}

/** Restore a backup as a *new* book (never overwrites), with fresh ids. Returns the new book id. */
export async function importBackup(data: unknown): Promise<string> {
  const b = data as Backup;
  if (!b || b.app !== 'suara-buku' || !b.book || !Array.isArray(b.sections) || !Array.isArray(b.fragments)) {
    throw new Error('Not a Suara Buku backup file');
  }
  const ids = new Map<string, string>();
  const map = (id: string) => {
    if (!ids.has(id)) ids.set(id, newId());
    return ids.get(id)!;
  };
  const bookId = newId();
  // a restore is a new book: give it a name the book list can tell apart
  const taken = new Set((await db.books.toArray()).map((x) => x.title));
  let title = b.book.title;
  for (let n = 2; taken.has(title); n++) title = `${b.book.title} (${n})`;
  await db.transaction('rw', db.books, db.sections, db.fragments, async () => {
    await db.books.add({ ...b.book, title, id: bookId, createdAt: Date.now() });
    await db.sections.bulkAdd(
      b.sections.map((s) => ({ ...s, id: map(s.id), bookId, parentId: s.parentId ? map(s.parentId) : null })),
    );
    await db.fragments.bulkAdd(
      b.fragments.map((f) => ({
        ...f,
        id: newId(),
        bookId,
        sectionId: f.sectionId.startsWith('__') ? f.sectionId : map(f.sectionId),
      })),
    );
  });
  return bookId;
}

export function download(name: string, data: Blob | string, type = 'text/plain') {
  const blob = typeof data === 'string' ? new Blob([data], { type: `${type};charset=utf-8` }) : data;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function safeFileName(s: string) {
  return (s || 'buku').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 80) || 'buku';
}
