import { useEffect, useRef, useState, type ReactNode } from 'react';
import { db, type Book } from '../db';
import type { Settings } from '../settings';
import type { Strings } from '../i18n';
import { bookBlocks, toMarkdown } from '../export/markdown';
import { docxBlob } from '../export/docx';
import { download, exportBackup, importBackup, safeFileName } from '../export/json';
import { fileSaveSupported, formatTime, lastCopyAt, saveCopyNow, formatOf, type Autosave, type FileFormat } from '../autosave';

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

export function SavePanel({ book, autosave, lang, onClose, t }: { book: Book; autosave: Autosave; lang: string; onClose: () => void; t: Strings }) {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [format, setFormat] = useState<FileFormat>('json');
  const [copyAt, setCopyAt] = useState(() => lastCopyAt(book.id));
  const [error, setError] = useState('');
  const { link, file, changedAt } = autosave;

  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted, () => setPersisted(null));
  }, []);

  const run = (fn: () => Promise<unknown>) => async () => {
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    }
  };

  return (
    <Modal title={t.savePanel} onClose={onClose} t={t}>
      <div className="form save-panel" data-testid="save-panel">
        <div className="save-ok">
          <span className="save-check" aria-hidden>
            ✓
          </span>
          <div>
            <p>{t.savedLocal}</p>
            {changedAt && (
              <small>
                {t.lastChange}: {formatTime(changedAt, lang)}
              </small>
            )}
          </div>
        </div>
        {persisted !== null && <p className={persisted ? 'note' : 'note warn-note'}>{persisted ? t.persistedYes : t.persistedNo}</p>}

        <fieldset>
          <legend>{t.fileTitle}</legend>
          {!fileSaveSupported() ? (
            <small>{t.fileUnsupported}</small>
          ) : link ? (
            <>
              <div className="file-row" data-testid="file-link">
                <span className="file-name" dir="auto">
                  📄 {link.name}
                </span>
                <span className={`file-state ${file.state}`} data-testid="file-state">
                  {file.state === 'saving'
                    ? t.fileSaving
                    : file.state === 'saved' && file.at
                      ? `✓ ${t.fileSavedAt} ${formatTime(file.at, lang)}`
                      : file.state === 'error'
                        ? `${t.fileError}: ${file.error}`
                        : ''}
                </span>
              </div>
              {file.state === 'permission' && (
                <>
                  <button className="primary" onClick={run(autosave.resume)} data-testid="file-resume">
                    {t.filePermission}
                  </button>
                  <small>{t.filePermissionHelp}</small>
                </>
              )}
              <div className="btn-row">
                <button className="ghost" onClick={run(() => autosave.chooseFile(formatOf(link.name)))}>
                  {t.changeFile}
                </button>
                <button className="ghost" onClick={run(autosave.unlink)} data-testid="file-unlink">
                  {t.stopFile}
                </button>
              </div>
            </>
          ) : (
            <>
              <small>{t.fileHelp}</small>
              <label>
                <span>{t.fileFormat}</span>
                <select value={format} onChange={(e) => setFormat(e.target.value as FileFormat)} data-testid="file-format">
                  <option value="json">{t.fmtJson}</option>
                  <option value="docx">{t.fmtDocx}</option>
                  <option value="md">{t.fmtMd}</option>
                </select>
              </label>
              <button className="primary" onClick={run(() => autosave.chooseFile(format))} data-testid="file-choose">
                {t.chooseFile}
              </button>
            </>
          )}
        </fieldset>

        <fieldset>
          <legend>{t.copyTitle}</legend>
          <small>{t.copyHelp}</small>
          <button
            className="ghost"
            data-testid="copy-now"
            onClick={run(async () => {
              if (await saveCopyNow(book)) setCopyAt(Date.now());
            })}
          >
            {t.copyNow}
          </button>
          <small>
            {t.lastCopy}: {copyAt ? formatTime(copyAt, lang) : t.never}
          </small>
        </fieldset>
        {error && <p className="error">{error}</p>}
      </div>
    </Modal>
  );
}
