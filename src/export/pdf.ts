import type { BookBlock } from './markdown';

/**
 * PDF through the browser's print dialog ("Save as PDF"), which also lays out Arabic correctly.
 * The blocks are rendered into a print-only element; the app itself is hidden while printing.
 */
export function printBlocks(blocks: BookBlock[], docTitle: string) {
  document.getElementById('print-root')?.remove();
  const root = document.createElement('div');
  root.id = 'print-root';
  blocks.forEach((b, i) => {
    const el = document.createElement(b.type === 'paragraph' ? 'p' : `h${Math.min(b.level, 6)}`);
    el.textContent = b.text;
    el.dir = 'auto';
    if (i > 0 && b.type === 'heading' && b.level === 2) el.className = 'page-break';
    root.appendChild(el);
  });
  document.body.appendChild(root);
  const oldTitle = document.title;
  document.title = docTitle; // browsers suggest the PDF file name from the page title
  window.addEventListener(
    'afterprint',
    () => {
      root.remove();
      document.title = oldTitle;
    },
    { once: true },
  );
  window.print();
}
