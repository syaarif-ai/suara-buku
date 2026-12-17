import { useMemo, useRef, useState } from 'react';
import { INBOX, type Fragment, type Lang, type Section } from '../db';
import { flattenOutline, numbering, pathTo } from '../outline';
import {
  addFragment,
  deleteFragment,
  mergeWithNext,
  moveFragment,
  renameSection,
  splitFragment,
  reorderFragment,
  updateFragment,
} from '../actions';
import { kindLabel, type Strings } from '../i18n';
import { paragraphGroups, toParagraphs } from '../export/markdown';
import { countWords } from './Outline';

interface Props {
  bookId: string;
  sectionId: string;
  sections: Section[];
  fragments: Fragment[];
  interim: string;
  lang: Lang;
  t: Strings;
  /** a delete or merge happened: offer Undo that puts `before` back */
  onUndoable: (text: string, before: Fragment[]) => void;
}

export function SectionView({ bookId, sectionId, sections, fragments, interim, lang, t, onUndoable }: Props) {
  const [mode, setMode] = useState<'arrange' | 'preview'>('preview');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [typing, setTyping] = useState(false);
  const splitting = useRef(false);
  const nums = useMemo(() => numbering(sections), [sections]);
  const flat = useMemo(() => flattenOutline(sections), [sections]);
  const isInbox = sectionId === INBOX;
  const section = sections.find((s) => s.id === sectionId);
  const path = section ? pathTo(sections, section.id) : [];
  const label = (s: Section) => `${kindLabel(t, s.kind)} ${nums.get(s.id)}`;
  // paragraph number of each fragment: ↑/↓ move whole paragraphs
  const paraOf = useMemo(() => {
    const m = new Map<string, number>();
    paragraphGroups(fragments).forEach((g, n) => g.forEach((f) => m.set(f.id, n)));
    return m;
  }, [fragments]);
  const lastPara = Math.max(0, ...paraOf.values());
  const total = fragments.reduce((n, f) => n + countWords(f.text), 0);

  const submitDraft = async () => {
    const text = draft.trim();
    if (!text) return;
    await addFragment({ bookId, sectionId, text, lang, engine: 'manual', newParagraph: true });
    setDraft('');
    setTyping(false);
  };

  return (
    <article className="section-view" data-testid="section-view">
      <header className="section-head">
        {isInbox ? (
          <>
            <div className="crumbs">
              {total} {t.words}
            </div>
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
              <span className="sep"> · </span>
              {total} {t.words}
            </div>
            <input
              key={`${section.id}:${section.title}`}
              className="section-title"
              dir="auto"
              defaultValue={section.title}
              placeholder={t.untitled}
              aria-label={t.rename}
              onBlur={(e) => e.currentTarget.value.trim() !== section.title && renameSection(section.id, e.currentTarget.value.trim())}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            {!section.title && <p className="hint">{t.titleHint}</p>}
          </>
        ) : null}
      </header>

      {fragments.length === 0 && !interim && <p className="empty">{t.emptySection}</p>}

      {fragments.length === 0 && !interim ? null : mode === 'preview' ? (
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
                      if (splitting.current) return void (splitting.current = false); // the split already saved it
                      void updateFragment(f.id, { text: e.currentTarget.value.trim() });
                      setEditing(null);
                    }}
                  />
                  <div className="frag-edit-bar">
                    <span className="hint">{t.editHint}</span>
                    {/* keep focus in the box until click; its blur then saves and closes */}
                    <button
                      className="ghost"
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => {
                        // Enter is a plain line break; this cuts a new, indented paragraph at the cursor
                        const ta = document.activeElement;
                        if (!(ta instanceof HTMLTextAreaElement)) return;
                        splitting.current = true;
                        void splitFragment(f.id, ta.value, ta.selectionStart);
                        setEditing(null);
                      }}
                      data-testid="split-para"
                    >
                      {t.splitPara}
                    </button>
                    <button className="primary" onPointerDown={(e) => e.preventDefault()} onClick={() => (document.activeElement as HTMLElement | null)?.blur()}>
                      {t.done}
                    </button>
                  </div>
                </div>
              ) : (
                <p className="frag-text" dir="auto" onClick={() => {
                    splitting.current = false; // unmount may skip blur, so clear here
                    setEditing(f.id);
                  }} title={t.edit}>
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
                <button title={t.moveUp} disabled={paraOf.get(f.id) === 0} onClick={() => reorderFragment(f.id, -1)}>
                  ↑
                </button>
                <button title={t.moveDown} disabled={paraOf.get(f.id) === lastPara} onClick={() => reorderFragment(f.id, 1)}>
                  ↓
                </button>
                <button title={t.merge} disabled={i === fragments.length - 1} onClick={() => void mergeWithNext(f.id).then((before) => before && onUndoable(t.cardsMerged, before))}>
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
                <button className="danger" title={t.delete} onClick={() => void deleteFragment(f.id).then((gone) => gone && onUndoable(t.cardDeleted, [gone]))}>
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

      {fragments.length > 0 && (
        <button className="ghost arrange-toggle" onClick={() => setMode(mode === 'preview' ? 'arrange' : 'preview')} data-testid="arrange-toggle">
          {mode === 'preview' ? t.arrangeParas : t.doneArranging}
        </button>
      )}

      {typing ? (
        <div className="typer">
          <textarea
            dir="auto"
            autoFocus
            value={draft}
            placeholder={t.typeHere}
            rows={3}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void submitDraft();
              if (e.key === 'Escape') setTyping(false);
            }}
          />
          <div className="typer-actions">
            <button className="ghost" onClick={() => setTyping(false)}>
              {t.cancel}
            </button>
            <button className="primary" onClick={submitDraft} disabled={!draft.trim()}>
              {t.add}
            </button>
          </div>
        </div>
      ) : (
        <button className="link-btn type-open" onClick={() => setTyping(true)} data-testid="type-open">
          ✎ {t.typeText}
        </button>
      )}
    </article>
  );
}
