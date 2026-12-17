import { INBOX, type Book, type Fragment, type Section } from '../db';
import { flattenOutline } from '../outline';

/** Group a section's fragments into paragraphs (fragments join with a space). */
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
      .map((b) => (b.type === 'paragraph' ? b.text : `${'#'.repeat(b.level)} ${b.text}`))
      .join('\n\n') + '\n'
  );
}

export const isArabic = (s: string) => /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(s);
