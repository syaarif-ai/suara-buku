import { describe, expect, it } from 'vitest';
import { bookBlocks, swapParagraph, toMarkdown, toParagraphs } from '../../src/export/markdown';
import { docxBuffer } from '../../src/export/docx';
import { findNth, flattenOutline, numbering, parentForNew } from '../../src/outline';
import { INBOX, type Fragment, type Section } from '../../src/db';

const S = (id: string, kind: Section['kind'], title: string, parentId: string | null, order: number): Section => ({
  id, bookId: 'b', kind, title, parentId, order,
});
const F = (sectionId: string, text: string, order: number, newParagraph = false): Fragment => ({
  id: `${sectionId}-${order}`, bookId: 'b', sectionId, text, order, newParagraph, lang: 'id', engine: 'browser', createdAt: 0,
});

const sections = [
  S('p1', 'part', 'Bagian Awal', null, 1),
  S('c2', 'chapter', 'Sekolah', 'p1', 2),
  S('c1', 'chapter', 'Kampung', 'p1', 1),
  S('s1', 'section', 'Masa Kecil', 'c1', 1),
  S('c3', 'chapter', 'الطفولة', null, 2),
];

describe('outline', () => {
  it('flattens in reading order with depth', () => {
    expect(flattenOutline(sections).map((n) => `${n.depth}:${n.section.id}`)).toEqual(['0:p1', '1:c1', '2:s1', '1:c2', '0:c3']);
  });
  it('numbers chapters across parts', () => {
    const n = numbering(sections);
    expect([n.get('c1'), n.get('c2'), n.get('c3'), n.get('s1')]).toEqual([1, 2, 3, 1]);
  });
  it('finds the n-th chapter / section', () => {
    expect(findNth(sections, 'chapter', 3)?.id).toBe('c3');
    expect(findNth(sections, 'section', 1, 's1')?.id).toBe('s1');
    expect(findNth(sections, 'chapter', 9)).toBeUndefined();
  });
  it('picks a parent for new items', () => {
    expect(parentForNew(sections, 's1', 'section')).toBe('c1');
    expect(parentForNew(sections, 'c1', 'chapter')).toBe('p1');
    expect(parentForNew(sections, null, 'section')).toBeNull();
  });
});

describe('export', () => {
  const fragments = [
    F('c1', 'Aku lahir di desa.', 1, true),
    F('c1', 'Desanya kecil.', 2),
    F('c1', 'Paragraf kedua.', 3, true),
    F('c3', 'وُلدتُ في القرية.', 1, true),
    F(INBOX, 'Catatan lepas.', 1, true),
  ];

  it('joins fragments into paragraphs', () => {
    expect(toParagraphs(fragments.filter((f) => f.sectionId === 'c1'))).toEqual(['Aku lahir di desa. Desanya kecil.', 'Paragraf kedua.']);
  });

  it('builds markdown with heading levels from the outline', () => {
    const md = toMarkdown(bookBlocks({ id: 'b', title: 'Buku Saya', createdAt: 0 }, sections, fragments));
    expect(md).toBe(
      [
        '# Buku Saya',
        '## Bagian Awal',
        '### Kampung',
        'Aku lahir di desa. Desanya kecil.',
        'Paragraf kedua.',
        '#### Masa Kecil',
        '### Sekolah',
        '## الطفولة',
        'وُلدتُ في القرية.',
      ].join('\n\n') + '\n',
    );
  });

  it('includes the inbox only when asked', () => {
    const md = toMarkdown(bookBlocks({ id: 'b', title: 'B', createdAt: 0 }, sections, fragments, { includeInbox: true, inboxTitle: 'Kotak Masuk' }));
    expect(md).toContain('## Kotak Masuk\n\nCatatan lepas.');
  });

  it('Word/PDF of the whole book: no title, starts with the inbox', () => {
    const blocks = bookBlocks({ id: 'b', title: 'Buku Saya', createdAt: 0 }, sections, fragments, {
      title: false, includeInbox: true, inboxFirst: true, inboxTitle: 'Kotak Masuk',
    });
    expect(blocks.slice(0, 3).map((b) => b.text)).toEqual(['Kotak Masuk', 'Catatan lepas.', 'Bagian Awal']);
    expect(blocks.some((b) => b.type === 'title')).toBe(false);
  });

  it('starts with the first chapter when the inbox is empty', () => {
    const noInbox = fragments.filter((f) => f.sectionId !== INBOX);
    const blocks = bookBlocks({ id: 'b', title: 'B', createdAt: 0 }, sections, noInbox, { title: false, includeInbox: true, inboxFirst: true });
    expect(blocks[0]).toMatchObject({ type: 'heading', text: 'Bagian Awal', level: 2 });
  });

  it('one chapter: that chapter and its sub-sections only, chapter as top heading', () => {
    const md = toMarkdown(bookBlocks({ id: 'b', title: 'B', createdAt: 0 }, sections, fragments, { title: false, sectionId: 'c1' }));
    expect(md).toBe(['## Kampung', 'Aku lahir di desa. Desanya kecil.', 'Paragraf kedua.', '### Masa Kecil'].join('\n\n') + '\n');
  });

  it('builds a valid docx file', async () => {
    const buf = await docxBuffer(bookBlocks({ id: 'b', title: 'Buku Saya', createdAt: 0 }, sections, fragments));
    expect(buf.subarray(0, 2).toString()).toBe('PK');
    expect(buf.length).toBeGreaterThan(3000);
  });
});

describe('moving paragraphs', () => {
  const frag = (id: string, order: number, newParagraph: boolean) => ({ id, order, newParagraph });
  // paragraphs: [a1 a2] [b1] [c1 c2]
  const list = [frag('a1', 1, true), frag('a2', 2, false), frag('b1', 3, true), frag('c1', 4, true), frag('c2', 5, false)];
  const read = (xs: { id: string; newParagraph: boolean }[]) => xs.map((x) => (x.newParagraph ? '|' : '') + x.id).join(' ');

  it('moves the whole paragraph up, from any sentence in it', () => {
    expect(read(swapParagraph(list, 'c2', -1)!)).toBe('|a1 a2 |c1 c2 |b1');
  });
  it('moves the whole paragraph down and keeps its sentences together', () => {
    expect(read(swapParagraph(list, 'a1', 1)!)).toBe('|b1 |a1 a2 |c1 c2');
  });
  it('does nothing at the edges', () => {
    expect(swapParagraph(list, 'a2', -1)).toBeNull();
    expect(swapParagraph(list, 'c1', 1)).toBeNull();
  });
  it('treats a first fragment without the paragraph mark as a paragraph start', () => {
    const odd = [frag('x', 1, false), frag('y', 2, true)];
    expect(read(swapParagraph(odd, 'y', -1)!)).toBe('|y |x');
  });
});

describe('line break inside a paragraph', () => {
  const blocks = [{ type: 'paragraph' as const, text: 'Baris satu\nBaris dua', level: 0 }];

  it('keeps it in Markdown', () => {
    expect(toMarkdown(blocks)).toBe('Baris satu  \nBaris dua\n');
  });
  it('keeps it in Word, with the first line indented', async () => {
    const { strFromU8, unzipSync } = await import('fflate'); // already installed with docx
    const xml = strFromU8(unzipSync(new Uint8Array(await docxBuffer(blocks)))['word/document.xml']);
    expect(xml).toContain('<w:br/>');
    expect(xml).toContain('w:firstLine="425"');
  });
});
