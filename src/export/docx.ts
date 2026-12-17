import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { isArabic, type BookBlock } from './markdown';

const HEADINGS = [
  HeadingLevel.TITLE,
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
];

export function buildDocx(blocks: BookBlock[]): Document {
  const children = blocks.map((b, i) => {
    const rtl = isArabic(b.text);
    const run = new TextRun({ text: b.text, rightToLeft: rtl, font: rtl ? 'Traditional Arabic' : undefined, size: b.type === 'paragraph' ? 24 : undefined });
    if (b.type === 'paragraph') {
      // a line break inside a paragraph: new line, no indent
      const runs = b.text.split('\n').map(
        (line, k) => new TextRun({ text: line, break: k ? 1 : 0, rightToLeft: rtl, font: rtl ? 'Traditional Arabic' : undefined, size: 24 }),
      );
      return new Paragraph({
        children: runs,
        indent: { firstLine: 425 },
        bidirectional: rtl,
        alignment: rtl ? AlignmentType.RIGHT : AlignmentType.JUSTIFIED,
        spacing: { after: 160, line: 360 },
      });
    }
    return new Paragraph({
      children: [run],
      heading: b.type === 'title' ? HeadingLevel.TITLE : HEADINGS[Math.min(b.level - 1, 5)],
      bidirectional: rtl,
      alignment: rtl ? AlignmentType.RIGHT : undefined,
      // each chapter on a new page, but never a blank first page
      pageBreakBefore: i > 0 && b.type === 'heading' && b.level === 2,
    });
  });
  return new Document({ creator: 'Katabat', sections: [{ children }] });
}

export const docxBlob = (blocks: BookBlock[]) => Packer.toBlob(buildDocx(blocks));
export const docxBuffer = (blocks: BookBlock[]) => Packer.toBuffer(buildDocx(blocks));
