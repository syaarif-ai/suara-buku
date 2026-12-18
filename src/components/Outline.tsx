import { useMemo, useState } from 'react';
import { INBOX, type Fragment, type Section } from '../db';
import type { UndoEntry } from '../actions';
import { flattenOutline, numbering } from '../outline';
import { addSection, deleteSection, moveFragment, moveSection, renameSection } from '../actions';
import { kindLabel, type Strings } from '../i18n';
import type { SectionKind } from '../commands/parser';

interface Props {
  bookId: string;
  sections: Section[];
  fragments: Fragment[];
  activeId: string;
  /** keepOpen: leave the phone drawer open */
  onSelect: (id: string, keepOpen?: boolean) => void;
  onUndoable: (text: string, entry: UndoEntry) => void;
  t: Strings;
}

export const countWords = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);

export function Outline({ bookId, sections, fragments, activeId, onSelect, onUndoable, t }: Props) {
  const flat = useMemo(() => flattenOutline(sections), [sections]);
  const nums = useMemo(() => numbering(sections), [sections]);
  const words = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of fragments) m.set(f.sectionId, (m.get(f.sectionId) ?? 0) + countWords(f.text));
    return m;
  }, [fragments]);
  const inboxCount = fragments.filter((f) => f.sectionId === INBOX).length;
  const [editing, setEditing] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  // Row tools show only after a long press (or right click), so a stray tap cannot delete a chapter.
  const [toolsOn, setToolsOn] = useState<string | null>(null);

  const add = async (kind: SectionKind, parentId: string | null) => {
    const s = await addSection(bookId, kind, '', parentId);
    onSelect(s.id, true); // keep the drawer open: the name box below is in it
    setEditing(s.id);
  };

  const dropProps = (id: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes('text/fragment-id')) {
        e.preventDefault();
        setDropOn(id);
      }
    },
    onDragLeave: () => setDropOn((d) => (d === id ? null : d)),
    onDrop: (e: React.DragEvent) => {
      const fid = e.dataTransfer.getData('text/fragment-id');
      setDropOn(null);
      if (fid) void moveFragment(fid, id);
    },
  });

  return (
    <nav className="outline" aria-label={t.outline}>
      <button
        className={`outline-row inbox-row ${activeId === INBOX ? 'active' : ''} ${dropOn === INBOX ? 'drop' : ''}`}
        onClick={() => onSelect(INBOX)}
        {...dropProps(INBOX)}
      >
        <span className="row-icon" aria-hidden>
          ⌂
        </span>
        <span className="row-title">{t.inbox}</span>
        {inboxCount > 0 && <span className="badge">{inboxCount}</span>}
      </button>

      <div className="outline-head">
        <span>{t.outline}</span>
        <span className="outline-add">
          <button onClick={() => add('part', null)} title={`+ ${t.addPart}`}>
            + {t.addPart}
          </button>
          <button onClick={() => add('chapter', null)} title={`+ ${t.addChapter}`} data-testid="add-chapter">
            + {t.addChapter}
          </button>
        </span>
      </div>

      {flat.length === 0 && <p className="outline-empty">{t.emptyBook}</p>}

      <ul className="outline-list">
        {flat.map(({ section: s, depth }) => (
          <li
            key={s.id}
            className={`outline-item kind-${s.kind} ${activeId === s.id ? 'active' : ''} ${dropOn === s.id ? 'drop' : ''} ${toolsOn === s.id ? 'open' : ''}`}
            style={{ paddingInlineStart: 8 + depth * 16 }}
            {...dropProps(s.id)}
          >
            {editing === s.id ? (
              <input
                className="rename"
                autoFocus
                defaultValue={s.title}
                placeholder={`${kindLabel(t, s.kind)} ${nums.get(s.id)}`}
                onBlur={(e) => {
                  void renameSection(s.id, e.currentTarget.value.trim());
                  setEditing(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') setEditing(null);
                }}
              />
            ) : (
              <button
                className="outline-row"
                onClick={() => {
                  setToolsOn(null);
                  onSelect(s.id);
                }}
                onDoubleClick={() => setEditing(s.id)}
                onContextMenu={(e) => {
                  e.preventDefault(); // Android fires this on a long press
                  setToolsOn((o) => (o === s.id ? null : s.id));
                }}
              >
                <span className="row-num">
                  {kindLabel(t, s.kind)} {nums.get(s.id)}
                </span>
                <span className="row-title">{s.title || <em>{t.untitled}</em>}</span>
                {(words.get(s.id) ?? 0) > 0 && <span className="row-count">{words.get(s.id)}</span>}
              </button>
            )}
            <span className="row-actions">
              {s.kind !== 'section' && (
                <button
                  title={`+ ${s.kind === 'part' ? t.addChapter : t.addSection}`}
                  onClick={() => add(s.kind === 'part' ? 'chapter' : 'section', s.id)}
                >
                  +
                </button>
              )}
              <button title={t.rename} onClick={() => setEditing(s.id)}>
                ✎
              </button>
              <button title={t.moveUp} onClick={() => moveSection(s.id, -1)}>
                ↑
              </button>
              <button title={t.moveDown} onClick={() => moveSection(s.id, 1)}>
                ↓
              </button>
              <button
                title={t.delete}
                onClick={() => {
                  if (confirm(t.confirmDeleteSection.replace('{t}', s.title || `${kindLabel(t, s.kind)} ${nums.get(s.id)}`))) {
                    const name = s.title || `${kindLabel(t, s.kind)} ${nums.get(s.id)}`;
                    if (activeId === s.id) onSelect(INBOX, true);
                    setToolsOn(null);
                    void deleteSection(s.id).then((before) => onUndoable(t.sectionDeleted.replace('{t}', name), before));
                  }
                }}
              >
                ×
              </button>
            </span>
          </li>
        ))}
      </ul>
    </nav>
  );
}
