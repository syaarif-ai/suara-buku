import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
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
  /** dictation is running: earlier cards fold back into text */
  recording: boolean;
  lang: Lang;
  t: Strings;
  /** a delete or merge happened: offer Undo that puts `before` back */
  onUndoable: (text: string, before: Fragment[]) => void;
}

// one stroke style for every card tool: text glyphs (¶ ↑ ⤓) differ in size between fonts
const Icon = ({ d }: { d: string }) => (
  <svg className="tool-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
);

export function SectionView({ bookId, sectionId, sections, fragments, interim, recording, lang, t, onUndoable }: Props) {
  const [mode, setMode] = useState<'arrange' | 'preview'>('preview');
  const [editing, setEditing] = useState<string | null>(null);
  // Sentences added after this moment show as cards; the rest reads as plain text.
  const [cardsFrom, setCardsFrom] = useState(Date.now);
  const foldCards = () => {
    setCardsFrom(Date.now());
    setMode('preview');
  };
  useEffect(() => {
    if (recording) foldCards();
  }, [recording]);
  useEffect(() => {
    const onDown = (e: Event) => {
      // the record bar folds cards only when recording starts (see above), not when it stops
      if (!(e.target as Element).closest?.('.fragment, .arrange-toggle, .undo-btn, .recordbar')) foldCards();
    };
    // on click, not pointerdown: folding moves everything below the cards, and a fold at
    // pointerdown made the tap land elsewhere (the first tap on "Type it yourself" did nothing)
    document.addEventListener('click', onDown, true);
    return () => document.removeEventListener('click', onDown, true);
  }, []);
  // consecutive fragments grouped into plain-text runs and card runs, in book order
  const runs = useMemo(() => {
    const out: { cards: boolean; list: Fragment[] }[] = [];
    for (const f of fragments) {
      const cards = mode === 'arrange' || f.createdAt >= cardsFrom || editing === f.id;
      const last = out[out.length - 1];
      if (last && last.cards === cards) last.list.push(f);
      else out.push({ cards, list: [f] });
    }
    return out;
  }, [fragments, mode, cardsFrom, editing]);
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

  // Hold a card to edit it; swipe it sideways to delete it. With a mouse only a swipe away from
  // the outline deletes: a drag toward it is the native drag that files the card in a section.
  const press = useRef<{ id: string; x: number; y: number; dx: number; dy: number; swiping: boolean; timer: ReturnType<typeof setTimeout> } | null>(null);
  const awayFromOutline = (el: HTMLElement, dx: number, dy: number) => dx * (getComputedStyle(el).direction === 'rtl' ? -1 : 1) > Math.abs(dy);
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const startEdit = (id: string) => {
    splitting.current = false; // unmount may skip blur, so clear here
    setEditing(id);
  };
  const remove = (id: string) => void deleteFragment(id).then((gone) => gone && onUndoable(t.cardDeleted, [gone]));
  const endPress = (e: PointerEvent<HTMLLIElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    clearTimeout(p.timer);
    if (!p.swiping) return;
    const el = e.currentTarget;
    if (Math.abs(p.dx) > el.offsetWidth * 0.35) {
      el.style.transform = `translateX(${Math.sign(p.dx) * el.offsetWidth}px)`;
      remove(p.id);
    } else {
      el.style.transition = 'transform 0.15s, opacity 0.15s';
      el.style.transform = el.style.opacity = '';
      setTimeout(() => (el.style.transition = ''), 160);
    }
  };
  const gestures = (f: Fragment) => ({
    onPointerDown: (e: PointerEvent<HTMLLIElement>) => {
      if (editing === f.id || e.button !== 0 || (e.target as HTMLElement).closest('.frag-tools')) return;
      clearTimeout(press.current?.timer);
      press.current = {
        id: f.id,
        x: e.clientX,
        y: e.clientY,
        dx: 0,
        dy: 0,
        swiping: false,
        timer: setTimeout(() => {
          press.current = null;
          navigator.vibrate?.(15);
          startEdit(f.id);
        }, 500),
      };
    },
    onPointerMove: (e: PointerEvent<HTMLLIElement>) => {
      const p = press.current;
      if (!p || p.id !== f.id) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (!p.swiping) {
        p.dx = dx;
        p.dy = dy; // read by onDragStart, which fires before this passes 10px
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        clearTimeout(p.timer);
        if (Math.abs(dy) > Math.abs(dx) || (e.pointerType !== 'touch' && !awayFromOutline(e.currentTarget, dx, dy))) return void (press.current = null);
        window.getSelection()?.removeAllRanges();
        p.swiping = true;
        if (e.currentTarget.hasPointerCapture?.(e.pointerId) === false) {
          try {
            e.currentTarget.setPointerCapture(e.pointerId); // keep the swipe when the finger leaves the card
          } catch {}
        }
      }
      p.dx = dx;
      e.currentTarget.style.transform = `translateX(${dx}px)`;
      e.currentTarget.style.opacity = String(1 - Math.min(0.7, Math.abs(dx) / e.currentTarget.offsetWidth));
    },
    onPointerUp: endPress,
    onPointerCancel: endPress,
    onContextMenu: (e: { preventDefault: () => void }) => editing !== f.id && e.preventDefault(),
  });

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

      {fragments.length === 0 && !interim ? null : (
        <>
          {runs.map((run) =>
            run.cards ? (
              <ol className="fragments" key={run.list[0].id}>
                {run.list.map((f) => (
                  <li
                    key={f.id}
                    className={`fragment ${f.newParagraph ? 'para' : 'joined'}`}
                    draggable={!coarse && editing !== f.id}
                    {...gestures(f)}
                    onDragStart={(e) => {
                      const p = press.current;
                      if (p && awayFromOutline(e.currentTarget, p.dx, p.dy)) return void e.preventDefault(); // a mouse swipe: the pointer handlers delete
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
                      <p
                        className="frag-text"
                        dir="auto"
                        tabIndex={0}
                        onKeyDown={(e) => e.key === 'Enter' && startEdit(f.id)}
                        title={t.cardHint}
                      >
                        {f.text}
                      </p>
                    )}
                    <div className="frag-tools">
                      <button
                        className={`para-toggle ${f.newParagraph ? 'on' : ''}`}
                        title={t.paragraph}
                        onClick={() => updateFragment(f.id, { newParagraph: !f.newParagraph })}
                      >
                        <Icon d="M13 4v16M17 4v16M19 4H9.5a4 4 0 0 0 0 8H13" />
                      </button>
                      <button title={t.moveUp} disabled={paraOf.get(f.id) === 0} onClick={() => reorderFragment(f.id, -1)}>
                        <Icon d="M12 19V5M6 11l6-6 6 6" />
                      </button>
                      <button title={t.moveDown} disabled={paraOf.get(f.id) === lastPara} onClick={() => reorderFragment(f.id, 1)}>
                        <Icon d="M12 5v14M6 13l6 6 6-6" />
                      </button>
                      <button className="merge-btn" title={t.merge} disabled={f === fragments[fragments.length - 1]} onClick={() => void mergeWithNext(f.id).then((before) => before && onUndoable(t.cardsMerged, before))}>
                        <Icon d="M12 4v12M7 11l5 5 5-5M5 20h14" />
                      </button>
                      <select
                        className="move-select"
                        value=""
                        aria-label={t.moveTo}
                        onChange={(e) => {
                          const to = e.target.value;
                          if (!to) return;
                          const name = to === INBOX ? t.inbox : label(sections.find((s) => s.id === to)!);
                          void moveFragment(f.id, to).then(() => onUndoable(t.cardMoved.replace('{t}', name), [f]));
                        }}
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
                      {/* accept: fold the cards into text, as a tap elsewhere does (delete is a swipe) */}
                      <button className="accept-btn" title={t.done} onClick={foldCards} data-testid="accept-cards">
                        <Icon d="M5 12.5l4.5 4.5L19 7" />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="prose" key={run.list[0].id}>
                {toParagraphs(run.list).map((p, i) => (
                  <p key={i} dir="auto">
                    {p}
                  </p>
                ))}
              </div>
            ),
          )}
          {interim && (
            <ol className="fragments">
              <li className="fragment interim-row">
                <p className="frag-text interim" dir="auto">
                  {interim}
                </p>
              </li>
            </ol>
          )}
          {runs.some((r) => r.cards) && <p className="hint card-hint">{t.cardHint}</p>}
        </>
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
