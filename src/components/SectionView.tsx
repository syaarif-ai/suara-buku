import { useMemo, useState } from 'react';
import { INBOX, type Fragment, type Lang, type Section } from '../db';
import { flattenOutline, numbering, pathTo } from '../outline';
import {
  addFragment,
  deleteFragment,
  mergeWithNext,
  moveFragment,
  renameSection,
  reorderFragment,
  updateFragment,
} from '../actions';
import { kindLabel, type Strings } from '../i18n';
import { toParagraphs } from '../export/markdown';
import { countWords } from './Outline';

interface Props {
  bookId: string;
  sectionId: string;
  sections: Section[];
  fragments: Fragment[];
  interim: string;
  lang: Lang;
  t: Strings;
}

export function SectionView({ bookId, sectionId, sections, fragments, interim, lang, t }: Props) {
  const [mode, setMode] = useState<'arrange' | 'preview'>('arrange');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const nums = useMemo(() => numbering(sections), [sections]);
  const flat = useMemo(() => flattenOutline(sections), [sections]);
  const isInbox = sectionId === INBOX;
  const section = sections.find((s) => s.id === sectionId);
  const path = section ? pathTo(sections, section.id) : [];
  const label = (s: Section) => `${kindLabel(t, s.kind)} ${nums.get(s.id)}`;
  const total = fragments.reduce((n, f) => n + countWords(f.text), 0);

  const submitDraft = async () => {
    const text = draft.trim();
    if (!text) return;
    await addFragment({ bookId, sectionId, text, lang, engine: 'manual', newParagraph: true });
    setDraft('');
  };

  return (
    <article className="section-view" data-testid="section-view">
      <header className="section-head">
        {isInbox ? (
          <>
            <div className="crumbs">{t.inbox}</div>
            <h1 className="section-title">{t.inbox}</h1>
            <p className="hint">{t.inboxHint}</p>
          </>
        ) : section ? (
          <>
            <div className="crumbs">
              {path.map((p, i) => (
                <span key={p.id}>
                  {i > 0 && <span className="sep"> › </span>}
                  {label(p)}
                  {p.title && i < path.length - 1 ? ` · ${p.title}` : ''}
                </span>
              ))}
            </div>
            <input
              key={section.id}
              className="section-title"
              dir="auto"
              defaultValue={section.title}
              placeholder={t.untitled}
              aria-label={t.rename}
              onBlur={(e) => e.currentTarget.value.trim() !== section.title && renameSection(section.id, e.currentTarget.value.trim())}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          </>
        ) : null}
        <div className="section-meta">
          <span>
            {total} {t.words}
          </span>
          <span className="seg">
            <button className={mode === 'arrange' ? 'on' : ''} onClick={() => setMode('arrange')}>
              {t.editMode}
            </button>
            <button className={mode === 'preview' ? 'on' : ''} onClick={() => setMode('preview')}>
              {t.preview}
            </button>
          </span>
        </div>
      </header>

      {fragments.length === 0 && !interim && <p className="empty">{t.emptySection}</p>}

      {mode === 'preview' ? (
        <div className="prose">
          {toParagraphs(fragments).map((p, i) => (
            <p key={i} dir="auto">
              {p}
            </p>
          ))}
          {interim && (
            <p className="interim" dir="auto">
              {interim}
            </p>
          )}
        </div>
      ) : (
        <ol className="fragments">
          {fragments.map((f, i) => (
            <li
              key={f.id}
              className={`fragment ${f.newParagraph ? 'para' : 'joined'}`}
              draggable={editing !== f.id}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/fragment-id', f.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              data-testid="fragment"
            >
              {editing === f.id ? (
                <div className="frag-edit">
                  <textarea
                    dir="auto"
                    autoFocus
                    defaultValue={f.text}
                    rows={Math.max(2, Math.ceil(f.text.length / 70))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                        void updateFragment(f.id, { text: e.currentTarget.value.trim() });
                        setEditing(null);
                      }
                      if (e.key === 'Escape') setEditing(null);
                    }}
                    onBlur={(e) => {
                      void updateFragment(f.id, { text: e.currentTarget.value.trim() });
                      setEditing(null);
                    }}
                  />
                </div>
              ) : (
                <p className="frag-text" dir="auto" onClick={() => setEditing(f.id)} title={t.edit}>
                  {f.text}
                </p>
              )}
              <div className="frag-tools">
                <button
                  className={`para-toggle ${f.newParagraph ? 'on' : ''}`}
                  title={t.paragraph}
                  onClick={() => updateFragment(f.id, { newParagraph: !f.newParagraph })}
                >
                  ¶
                </button>
                <button title={t.moveUp} disabled={i === 0} onClick={() => reorderFragment(f.id, -1)}>
                  ↑
                </button>
                <button title={t.moveDown} disabled={i === fragments.length - 1} onClick={() => reorderFragment(f.id, 1)}>
                  ↓
                </button>
                <button title={t.merge} disabled={i === fragments.length - 1} onClick={() => mergeWithNext(f.id)}>
                  ⤓
                </button>
                <select
                  className="move-select"
                  value=""
                  aria-label={t.moveTo}
                  onChange={(e) => e.target.value && moveFragment(f.id, e.target.value)}
                  data-testid="move-select"
                >
                  <option value="">{t.moveTo}</option>
                  {!isInbox && <option value={INBOX}>{t.inbox}</option>}
                  {flat
                    .filter(({ section: s }) => s.id !== sectionId)
                    .map(({ section: s, depth }) => (
                      <option key={s.id} value={s.id}>
                        {'\u00a0\u00a0'.repeat(depth)}
                        {label(s)}
                        {s.title ? ` · ${s.title}` : ''}
                      </option>
                    ))}
                </select>
                <button className="danger" title={t.delete} onClick={() => deleteFragment(f.id)}>
                  ×
                </button>
              </div>
            </li>
          ))}
          {interim && (
            <li className="fragment interim-row">
              <p className="frag-text interim" dir="auto">
                {interim}
              </p>
            </li>
          )}
        </ol>
      )}

      <div className="typer">
        <textarea
          dir="auto"
          value={draft}
          placeholder={t.typeHere}
          rows={2}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submitDraft();
          }}
        />
        <button onClick={submitDraft} disabled={!draft.trim()}>
          {t.add}
        </button>
      </div>
    </article>
  );
}
