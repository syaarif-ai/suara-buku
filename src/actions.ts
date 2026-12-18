import { db, INBOX, newId, type Book, type EngineKind, type Fragment, type Lang, type Section } from './db';
import { swapParagraph } from './export/markdown';
import type { SectionKind } from './commands/parser';

export async function createBook(title: string): Promise<Book> {
  const book: Book = { id: newId(), title, createdAt: Date.now() };
  await db.books.add(book);
  return book;
}

export async function renameBook(id: string, title: string) {
  await db.books.update(id, { title });
}

export async function deleteBook(id: string) {
  await db.transaction('rw', [db.books, db.sections, db.fragments, db.fileLinks], async () => {
    await db.fragments.where('bookId').equals(id).delete();
    await db.sections.where('bookId').equals(id).delete();
    await db.fileLinks.delete(id);
    await db.books.delete(id);
  });
  localStorage.removeItem(`suara-buku:undo:${id}`);
}

async function nextOrder<T extends { order: number }>(rows: T[]) {
  return rows.reduce((m, r) => Math.max(m, r.order), 0) + 1;
}

export async function addSection(bookId: string, kind: SectionKind, title: string, parentId: string | null): Promise<Section> {
  const siblings = await db.sections.where('bookId').equals(bookId).filter((s) => s.parentId === parentId).toArray();
  const section: Section = { id: newId(), bookId, parentId, kind, title, order: await nextOrder(siblings) };
  await db.sections.add(section);
  return section;
}

export async function renameSection(id: string, title: string) {
  await db.sections.update(id, { title });
}

/** One Undo step: fragments as they were, plus sections when a chapter was deleted. */
export type UndoEntry = Fragment[] | { sections: Section[]; fragments: Fragment[] };

export async function restoreUndo(entry: UndoEntry) {
  if (Array.isArray(entry)) return restoreFragments(entry);
  await db.transaction('rw', db.sections, db.fragments, async () => {
    await db.sections.bulkPut(entry.sections);
    await db.fragments.bulkPut(entry.fragments);
  });
}

/** Delete a section and its children; their fragments move to the Inbox. Returns what Undo needs. */
export async function deleteSection(id: string): Promise<UndoEntry> {
  return db.transaction('rw', db.sections, db.fragments, async () => {
    const all = await db.sections.toArray();
    const doomed = new Set([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const s of all) if (s.parentId && doomed.has(s.parentId) && !doomed.has(s.id)) {
        doomed.add(s.id);
        grew = true;
      }
    }
    const sections = all.filter((s) => doomed.has(s.id));
    const fragments = await db.fragments.where('sectionId').anyOf([...doomed]).toArray();
    await db.fragments.where('sectionId').anyOf([...doomed]).modify({ sectionId: INBOX });
    await db.sections.bulkDelete([...doomed]);
    return { sections, fragments };
  });
}

/** Swap a section with its previous / next sibling. */
export async function moveSection(id: string, dir: -1 | 1) {
  const s = await db.sections.get(id);
  if (!s) return;
  const sibs = (await db.sections.where('bookId').equals(s.bookId).filter((x) => x.parentId === s.parentId).toArray()).sort(
    (a, b) => a.order - b.order,
  );
  const i = sibs.findIndex((x) => x.id === id);
  const j = i + dir;
  if (j < 0 || j >= sibs.length) return;
  await db.transaction('rw', db.sections, async () => {
    await db.sections.update(sibs[i].id, { order: sibs[j].order });
    await db.sections.update(sibs[j].id, { order: sibs[i].order });
  });
}

export async function sectionFragments(bookId: string, sectionId: string) {
  return (await db.fragments.where('[bookId+sectionId]').equals([bookId, sectionId]).toArray()).sort(
    (a, b) => a.order - b.order,
  );
}

export async function addFragment(opts: {
  bookId: string;
  sectionId: string;
  text: string;
  lang: Lang;
  engine: EngineKind | 'manual';
  newParagraph?: boolean;
}): Promise<Fragment> {
  const existing = await sectionFragments(opts.bookId, opts.sectionId);
  const f: Fragment = {
    id: newId(),
    bookId: opts.bookId,
    sectionId: opts.sectionId,
    text: opts.text,
    lang: opts.lang,
    engine: opts.engine,
    createdAt: Date.now(),
    order: await nextOrder(existing),
    newParagraph: opts.newParagraph ?? existing.length === 0,
  };
  await db.fragments.add(f);
  return f;
}

export async function updateFragment(id: string, patch: Partial<Fragment>) {
  await db.fragments.update(id, patch);
}

/** Delete a fragment; returns it so the caller can offer Undo. */
export async function deleteFragment(id: string) {
  const f = await db.fragments.get(id);
  await db.fragments.delete(id);
  return f;
}

/** Put fragments back exactly as they were before a delete or merge. */
export async function restoreFragments(list: Fragment[]) {
  await db.fragments.bulkPut(list);
}

/** Move a fragment to the end of another section (or the Inbox). */
export async function moveFragment(id: string, sectionId: string) {
  const f = await db.fragments.get(id);
  if (!f || f.sectionId === sectionId) return;
  const target = await sectionFragments(f.bookId, sectionId);
  await db.fragments.update(id, { sectionId, order: await nextOrder(target), newParagraph: true });
}

export async function reorderFragment(id: string, dir: -1 | 1) {
  const f = await db.fragments.get(id);
  if (!f) return;
  // moves the whole paragraph, as the reader sees it, not one dictated sentence
  const list = await sectionFragments(f.bookId, f.sectionId);
  const next = swapParagraph(list, id, dir);
  if (!next) return;
  // write only what moved: rewriting every card made ↑/↓ slow in a long chapter
  const was = new Map(list.map((x) => [x.id, x]));
  const moved = next.filter((x) => was.get(x.id)?.order !== x.order || was.get(x.id)?.newParagraph !== x.newParagraph);
  await db.transaction('rw', db.fragments, async () => {
    for (const x of moved) await db.fragments.update(x.id, { order: x.order, newParagraph: x.newParagraph });
  });
}

/** Split a fragment at `pos`: the text after it becomes a new paragraph right below. */
export async function splitFragment(id: string, text: string, pos: number) {
  const f = await db.fragments.get(id);
  if (!f) return;
  const before = text.slice(0, pos).trim();
  const after = text.slice(pos).trim();
  if (!after) return db.fragments.update(id, { text: before });
  if (!before) return db.fragments.update(id, { text: after, newParagraph: true });
  const list = await sectionFragments(f.bookId, f.sectionId);
  const i = list.findIndex((x) => x.id === id);
  const added: Fragment = { ...f, id: newId(), text: after, newParagraph: true, createdAt: Date.now() };
  list.splice(i + 1, 0, added);
  await db.transaction('rw', db.fragments, async () => {
    await db.fragments.update(id, { text: before });
    await db.fragments.add({ ...added, order: i + 2 });
    for (let n = 0; n < list.length; n++) if (list[n] !== added) await db.fragments.update(list[n].id, { order: n + 1 });
  });
}

/** Merge a fragment with the one after it. */
export async function mergeWithNext(id: string) {
  const f = await db.fragments.get(id);
  if (!f) return;
  const list = await sectionFragments(f.bookId, f.sectionId);
  const i = list.findIndex((x) => x.id === id);
  const next = list[i + 1];
  if (!next) return;
  await db.transaction('rw', db.fragments, async () => {
    await db.fragments.update(id, { text: `${f.text} ${next.text}`.trim() });
    await db.fragments.delete(next.id);
  });
  return [f, next]; // both as they were, for Undo
}

export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* ignore */
  }
}
