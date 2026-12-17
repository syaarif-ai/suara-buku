import { INBOX, type Book, type Fragment, type Section } from '../db';
import { flattenOutline } from '../outline';

/** Group a section's fragments into paragraphs (fragments join with a space). */
/** Fragments grouped the way they read: each group is one paragraph. */
export function paragraphGroups<T extends Pick<Fragment, 'order' | 'newParagraph'>>(fragments: T[]): T[][] {
  const groups: T[][] = [];
  for (const f of [...fragments].sort((a, b) => a.order - b.order)) {
    if (f.newParagraph || !groups.length) groups.push([f]);
    else groups[groups.length - 1].push(f);
  }
  return groups;
}

/** Swap the paragraph holding fragment `id` with its neighbour; returns the new order, or null at an edge. */
export function swapParagraph<T extends Pick<Fragment, 'id' | 'order' | 'newParagraph'>>(fragments: T[], id: string, dir: -1 | 1) {
  const groups = paragraphGroups(fragments);
  const i = groups.findIndex((g) => g.some((f) => f.id === id));
  const j = i + dir;
  if (i < 0 || j < 0 || j >= groups.length) return null;
  [groups[i], groups[j]] = [groups[j], groups[i]];
  return groups.flatMap((g) => g.map((f, k) => ({ id: f.id, order: 0, newParagraph: k === 0 }))).map((x, n) => ({ ...x, order: n + 1 }));
}

export function toParagraphs(fragments: Fragment[]): string[] {
  const paras: string[] = [];
  for (const f of [...fragments].sort((a, b) => a.order - b.order)) {
    const t = f.text.trim();
    if (!t) continue;
    if (f.newParagraph || !paras.length) paras.push(t);
    else paras[paras.length - 1] += ' ' + t;
  }
  return paras;
}

export interface ExportOptions {
  includeInbox?: boolean;
  inboxTitle?: string;
  /** put the Inbox (if it has text) before the first chapter instead of after the last */
  inboxFirst?: boolean;
  /** start with the book title (default true) */
  title?: boolean;
  /** only this section and its sub-sections */
  sectionId?: string;
}

export interface BookBlock {
  type: 'title' | 'heading' | 'paragraph';
  text: string;
  level: number; // heading level 1..6 (title = 1)
}

/** Book as an ordered list of blocks — shared by Markdown and DOCX export. */
export function bookBlocks(book: Book, sections: Section[], fragments: Fragment[], opts: ExportOptions = {}): BookBlock[] {
  const bySection = new Map<string, Fragment[]>();
  for (const f of fragments) {
    if (!bySection.has(f.sectionId)) bySection.set(f.sectionId, []);
    bySection.get(f.sectionId)!.push(f);
  }
  const blocks: BookBlock[] = opts.title === false ? [] : [{ type: 'title', text: book.title, level: 1 }];
  const pushInbox = () => {
    const inbox = toParagraphs(bySection.get(INBOX) ?? []);
    if (!inbox.length) return;
    blocks.push({ type: 'heading', text: opts.inboxTitle ?? 'Inbox', level: 2 });
    for (const p of inbox) blocks.push({ type: 'paragraph', text: p, level: 0 });
  };
  let flat = flattenOutline(sections);
  let base = 0;
  if (opts.sectionId) {
    const i = flat.findIndex((x) => x.section.id === opts.sectionId);
    if (i < 0) return blocks;
    base = flat[i].depth;
    let end = i + 1;
    while (end < flat.length && flat[end].depth > base) end++;
    flat = flat.slice(i, end);
  }
  if (opts.includeInbox && opts.inboxFirst && !opts.sectionId) pushInbox();
  for (const { section, depth } of flat) {
    blocks.push({ type: 'heading', text: section.title || '—', level: Math.min(depth - base + 2, 6) });
    for (const p of toParagraphs(bySection.get(section.id) ?? [])) blocks.push({ type: 'paragraph', text: p, level: 0 });
  }
  if (opts.includeInbox && !opts.inboxFirst && !opts.sectionId) pushInbox();
  return blocks;
}

export function toMarkdown(blocks: BookBlock[]): string {
  return (
    blocks
      // two trailing spaces keep a line break inside a Markdown paragraph
      .map((b) => (b.type === 'paragraph' ? b.text.replace(/\n/g, '  \n') : `${'#'.repeat(b.level)} ${b.text}`))
      .join('\n\n') + '\n'
  );
}

export const isArabic = (s: string) => /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(s);
