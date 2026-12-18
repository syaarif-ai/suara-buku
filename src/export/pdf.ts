import type { BookBlock } from './markdown';

const appTitle = typeof document === 'undefined' ? '' : document.title;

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
  document.title = docTitle; // browsers suggest the PDF file name from the page title
  // Chrome on Android fires afterprint at once, before it renders the pages: so the print-only
  // element stays (hidden outside print, replaced by the next export) and the title comes back
  // on the next tap, when the print screen is gone.
  window.addEventListener('pointerdown', () => (document.title = appTitle), { once: true, capture: true });
  window.print();
}
