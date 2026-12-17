import { useRef, useState, type ReactNode } from 'react';
import { db, type Book } from '../db';
import type { Settings } from '../settings';
import type { Strings } from '../i18n';
import { bookBlocks, toMarkdown } from '../export/markdown';
import { docxBlob } from '../export/docx';
import { download, exportBackup, importBackup, safeFileName } from '../export/json';

function Modal({ title, onClose, children, t }: { title: string; onClose: () => void; children: ReactNode; t: Strings }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={t.close}>
            ×
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

export function SettingsPanel({ settings, update, onClose, t }: { settings: Settings; update: (p: Partial<Settings>) => void; onClose: () => void; t: Strings }) {
  return (
    <Modal title={t.settings} onClose={onClose} t={t}>
      <div className="form">
        <label>
          <span>{t.language}</span>
          <select value={settings.lang} onChange={(e) => update({ lang: e.target.value as Settings['lang'] })}>
            <option value="id">{t.langId}</option>
            <option value="ar">{t.langAr}</option>
          </select>
        </label>
        <label>
          <span>{t.dialect}</span>
          <select value={settings.arDialect} onChange={(e) => update({ arDialect: e.target.value })}>
            <option value="ar-SA">العربية الفصحى / السعودية (ar-SA)</option>
            <option value="ar-EG">مصر (ar-EG)</option>
            <option value="ar-AE">الإمارات (ar-AE)</option>
            <option value="ar-JO">الأردن (ar-JO)</option>
            <option value="ar-MA">المغرب (ar-MA)</option>
            <option value="ar-IQ">العراق (ar-IQ)</option>
          </select>
        </label>
        <fieldset>
          <legend>{t.trigger}</legend>
          <div className="row2">
            <label>
              <span>Indonesia</span>
              <input value={settings.triggerId} onChange={(e) => update({ triggerId: e.target.value })} />
            </label>
            <label>
              <span>العربية</span>
              <input dir="rtl" value={settings.triggerAr} onChange={(e) => update({ triggerAr: e.target.value })} />
            </label>
          </div>
          <small>{t.triggerHelp}</small>
        </fieldset>
        <label className="check">
          <input type="checkbox" checked={settings.autoPunct} onChange={(e) => update({ autoPunct: e.target.checked })} />
          <span>{t.autoPunct}</span>
        </label>
        <fieldset>
          <legend>Whisper</legend>
          <label>
            <span>{t.apiKey}</span>
            <input
              type="password"
              autoComplete="off"
              value={settings.openaiKey}
              placeholder="sk-…"
              onChange={(e) => update({ openaiKey: e.target.value.trim() })}
            />
          </label>
          <small>{t.apiKeyHelp}</small>
          <label>
            <span>{t.whisperModel}</span>
            <select value={settings.whisperModel} onChange={(e) => update({ whisperModel: e.target.value })}>
              <option value="whisper-1">whisper-1</option>
              <option value="gpt-4o-transcribe">gpt-4o-transcribe</option>
              <option value="gpt-4o-mini-transcribe">gpt-4o-mini-transcribe</option>
            </select>
          </label>
        </fieldset>
        <p className="note">{t.storageNote}</p>
      </div>
    </Modal>
  );
}

export function ExportPanel({ book, onClose, onImported, t }: { book: Book; onClose: () => void; onImported: (id: string) => void; t: Strings }) {
  const [includeInbox, setIncludeInbox] = useState(false);
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);

  const blocks = async () => {
    const [sections, fragments] = await Promise.all([
      db.sections.where('bookId').equals(book.id).toArray(),
      db.fragments.where('bookId').equals(book.id).toArray(),
    ]);
    return bookBlocks(book, sections, fragments, { includeInbox, inboxTitle: t.inbox });
  };
  const name = safeFileName(book.title);

  return (
    <Modal title={t.export} onClose={onClose} t={t}>
      <div className="export-list">
        <label className="check">
          <input type="checkbox" checked={includeInbox} onChange={(e) => setIncludeInbox(e.target.checked)} />
          <span>{t.includeInbox}</span>
        </label>
        <button data-testid="export-md" onClick={async () => download(`${name}.md`, toMarkdown(await blocks()), 'text/markdown')}>
          {t.exportMd}
        </button>
        <button onClick={async () => download(`${name}.docx`, await docxBlob(await blocks()))}>{t.exportDocx}</button>
        <button onClick={async () => download(`${name}.json`, JSON.stringify(await exportBackup(book.id), null, 2), 'application/json')}>
          {t.exportJson}
        </button>
        <hr />
        <button onClick={() => file.current?.click()}>{t.importJson}</button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const id = await importBackup(JSON.parse(await f.text()));
              onImported(id);
            } catch (err: any) {
              setError(err?.message ?? String(err));
            }
          }}
        />
        {error && <p className="error">{error}</p>}
      </div>
    </Modal>
  );
}
