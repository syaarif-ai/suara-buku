import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Book, type Section } from '../db';
import { flattenOutline, numbering } from '../outline';
import { printBlocks } from '../export/pdf';
import type { Settings } from '../settings';
import { kindLabel, type Strings } from '../i18n';
import { bookBlocks, toMarkdown } from '../export/markdown';
import { docxBlob } from '../export/docx';
import { download, exportBackup, importBackup, safeFileName } from '../export/json';
import { fileSaveSupported, formatTime, lastCopyAt, openBookFile, saveCopyNow, formatOf, type Autosave, type FileFormat } from '../autosave';
import { isNative } from '../native';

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
        <label className="check">
          <input type="checkbox" checked={settings.autoPunct} onChange={(e) => update({ autoPunct: e.target.checked })} />
          <span>{t.autoPunct}</span>
        </label>
        <p className="note">{t.storageNote}</p>
      </div>
    </Modal>
  );
}

export function ExportPanel({ book, onClose, onImported, t }: { book: Book; onClose: () => void; onImported: (id: string) => void; t: Strings }) {
  // step 1: what to export (whole book or one chapter), step 2: Word / PDF / other, step 3: other formats
  const [scope, setScope] = useState<string | null>(null); // '' = whole book, otherwise a chapter id
  const [other, setOther] = useState(false);
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const sections = useLiveQuery(() => db.sections.where('bookId').equals(book.id).toArray(), [book.id]) ?? [];
  const nums = numbering(sections);
  const chapters = flattenOutline(sections).filter(({ section: s }) => s.kind === 'chapter');
  const chapterName = (s: Section) => `${kindLabel(t, s.kind)} ${nums.get(s.id)}${s.title ? ` · ${s.title}` : ''}`;
  const chosen = scope ? sections.find((s) => s.id === scope) : undefined;
  const name = safeFileName(chosen ? `${book.title} - ${chapterName(chosen)}` : book.title);
  const bookName = safeFileName(book.title);

  /** Word/PDF: no title page, the whole book starts with the Inbox (if it has text), else the first chapter. */
  const readable = async () => {
    const fragments = await db.fragments.where('bookId').equals(book.id).toArray();
    const named = sections.map((s) => (s.title ? s : { ...s, title: `${kindLabel(t, s.kind)} ${nums.get(s.id)}` }));
    return bookBlocks(book, named, fragments, {
      title: false,
      includeInbox: !scope,
      inboxFirst: true,
      inboxTitle: t.inbox,
      sectionId: scope || undefined,
    });
  };
  /** Markdown always holds the whole book, whatever was picked in step 1. */
  const wholeBook = async () => {
    const fragments = await db.fragments.where('bookId').equals(book.id).toArray();
    const named = sections.map((s) => (s.title ? s : { ...s, title: `${kindLabel(t, s.kind)} ${nums.get(s.id)}` }));
    return bookBlocks(book, named, fragments, { includeInbox: true, inboxFirst: true, inboxTitle: t.inbox });
  };
  const run = (fn: () => Promise<unknown>) => async () => {
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    }
  };

  return (
    <Modal title={t.export} onClose={onClose} t={t}>
      <div className="export-list">
        {scope === null ? (
          <>
            <p className="export-step">{t.exportWhat}</p>
            <button onClick={() => setScope('')} data-testid="export-whole">
              {t.wholeBook}
            </button>
            {chapters.map(({ section: s }) => (
              <button key={s.id} dir="auto" onClick={() => setScope(s.id)} data-testid="export-chapter">
                {chapterName(s)}
              </button>
            ))}
          </>
        ) : !other ? (
          <>
            <p className="export-step" dir="auto">
              {chosen ? chapterName(chosen) : t.wholeBook}
            </p>
            <button onClick={run(async () => download(`${name}.docx`, await docxBlob(await readable())))} data-testid="export-docx">
              {t.exportWord}
            </button>
            <button onClick={run(async () => printBlocks(await readable(), name))} data-testid="export-pdf">
              {t.exportPdf}
            </button>
            <button onClick={() => setOther(true)} data-testid="export-other">
              {t.exportOther}
            </button>
            <button className="ghost back" onClick={() => setScope(null)}>
              ← {t.back}
            </button>
          </>
        ) : (
          <>
            <p className="export-step">{t.exportOtherNote}</p>
            <button data-testid="export-md" onClick={run(async () => download(`${bookName}.md`, toMarkdown(await wholeBook()), 'text/markdown'))}>
              {t.exportMd}
            </button>
            <button onClick={run(async () => download(`${bookName}.json`, JSON.stringify(await exportBackup(book.id), null, 2), 'application/json'))}>
              {t.exportJson}
            </button>
            <button onClick={() => file.current?.click()}>{t.importJson}</button>
            <input
              ref={file}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={run(async () => {
                const f = file.current?.files?.[0];
                if (!f) return;
                onImported(await importBackup(JSON.parse(await f.text())));
              })}
            />
            <button className="ghost back" onClick={() => setOther(false)}>
              ← {t.back}
            </button>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </Modal>
  );
}

export function SavePanel({
  book,
  autosave,
  lang,
  onClose,
  onOpened,
  t,
}: {
  book: Book;
  autosave: Autosave;
  lang: string;
  onClose: () => void;
  onOpened: (bookId: string) => void;
  t: Strings;
}) {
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
                  {link.name}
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
          {isNative() && (
            <button
              className="ghost"
              data-testid="file-open"
              onClick={run(async () => {
                const id = await openBookFile();
                if (id) onOpened(id);
              })}
            >
              {t.openExisting}
            </button>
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

const WELCOMED = 'suara-buku:welcomed';
const isStandalone = () => isNative() || matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);

/** First run on a phone (touch screen, never welcomed before). */
export const needsWelcome = () =>
  !localStorage.getItem(WELCOMED) && matchMedia('(hover: none) and (pointer: coarse)').matches && !location.search.includes('mock');

/** First run on a phone: offer the home-screen icon, then ask where the book is kept. */
export function WelcomePanel({ autosave, onDone, onOpened, t }: { autosave: Autosave; onDone: () => void; onOpened: (bookId: string) => void; t: Strings }) {
  const [step, setStep] = useState<'icon' | 'save'>(isStandalone() ? 'save' : 'icon');
  const [error, setError] = useState('');
  const prompt = (window as any).__installPrompt as { prompt: () => Promise<void>; userChoice: Promise<unknown> } | undefined;
  const finish = () => {
    localStorage.setItem(WELCOMED, '1');
    onDone();
  };
  const install = async () => {
    if (prompt) {
      await prompt.prompt();
      await prompt.userChoice;
      (window as any).__installPrompt = undefined;
    }
    setStep('save');
  };
  const chooseFolder = async () => {
    try {
      if (await autosave.chooseFile('json')) finish();
    } catch (e: any) {
      setError(e?.message ?? String(e));
    }
  };
  const openExisting = async () => {
    try {
      const id = await openBookFile();
      if (!id) return;
      finish();
      onOpened(id);
    } catch (e: any) {
      setError(e?.message ?? String(e));
    }
  };

  return (
    <Modal title={t.welcomeTitle} onClose={finish} t={t}>
      <div className="form welcome" data-testid="welcome">
        {step === 'icon' ? (
          <>
            <p className="welcome-q">{t.welcomeIconQ}</p>
            {!prompt && <p className="note">{isIos() ? t.welcomeIconIos : t.welcomeIconAndroid}</p>}
            <div className="btn-row">
              {prompt && (
                <button className="primary" onClick={install} data-testid="welcome-install">
                  {t.welcomeIconYes}
                </button>
              )}
              <button className={prompt ? 'ghost' : 'primary'} onClick={() => setStep('save')} data-testid="welcome-next">
                {prompt ? t.welcomeLater : t.welcomeNext}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="welcome-q">{t.welcomeSaveQ}</p>
            <p className="note">{t.welcomeSaveInfo}</p>
            {fileSaveSupported() ? (
              <div className="btn-col">
                <button className="primary" onClick={chooseFolder} data-testid="welcome-folder">
                  {t.welcomeSaveFolder}
                </button>
                {isNative() && (
                  <button className="ghost" onClick={openExisting} data-testid="welcome-open">
                    {t.openExisting}
                  </button>
                )}
                <button className="ghost" onClick={finish} data-testid="welcome-app-only">
                  {t.welcomeSaveAppOnly}
                </button>
              </div>
            ) : (
              <>
                <p className="note">{t.welcomeSaveNoFolder}</p>
                <button className="primary" onClick={finish} data-testid="welcome-done">
                  {t.welcomeOk}
                </button>
              </>
            )}
            {error && <p className="error">{error}</p>}
          </>
        )}
      </div>
    </Modal>
  );
}
