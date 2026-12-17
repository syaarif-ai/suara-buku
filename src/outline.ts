// Pure helpers for the book outline (tree of parts → chapters → sections).
import type { Section } from './db';
import type { SectionKind } from './commands/parser';

export interface FlatNode {
  section: Section;
  depth: number;
}

/** Depth-first, ordered list of sections. */
export function flattenOutline(sections: Section[]): FlatNode[] {
  const byParent = new Map<string | null, Section[]>();
  for (const s of sections) {
    const key = s.parentId ?? null;
    if (!byParent.has(key)) byParent.set(key, []);
    byParent.get(key)!.push(s);
  }
  for (const list of byParent.values()) list.sort((a, b) => a.order - b.order);
  const ids = new Set(sections.map((s) => s.id));
  const out: FlatNode[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const s of byParent.get(parent) ?? []) {
      out.push({ section: s, depth });
      walk(s.id, depth + 1);
    }
  };
  walk(null, 0);
  // orphans (parent deleted) — show at root so nothing is lost
  for (const s of sections) if (s.parentId && !ids.has(s.parentId) && !out.some((n) => n.section.id === s.id)) {
    out.push({ section: s, depth: 0 });
    walk(s.id, 1);
  }
  return out;
}

/** The n-th (1-based) section of a kind, in reading order. For sections, counted inside `scopeId`'s chapter. */
export function findNth(sections: Section[], kind: SectionKind, n: number, scopeId?: string | null): Section | undefined {
  const flat = flattenOutline(sections).map((f) => f.section);
  if (kind === 'section') {
    const chapter = scopeId ? enclosing(sections, scopeId, 'chapter') : undefined;
    const pool = flat.filter((s) => s.kind === 'section' && (!chapter || s.parentId === chapter.id));
    return pool[n - 1];
  }
  return flat.filter((s) => s.kind === kind)[n - 1];
}

/** The nearest ancestor-or-self of a given kind. */
export function enclosing(sections: Section[], id: string, kind: SectionKind): Section | undefined {
  const byId = new Map(sections.map((s) => [s.id, s]));
  let cur = byId.get(id);
  const seen = new Set<string>();
  while (cur && !seen.has(cur.id)) {
    if (cur.kind === kind) return cur;
    seen.add(cur.id);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return undefined;
}

/** Where a new section of `kind` goes, given the active section. Returns undefined parent = root; null = impossible. */
export function parentForNew(sections: Section[], activeId: string | null, kind: SectionKind): string | null | undefined {
  if (kind === 'part') return undefined;
  if (kind === 'chapter') return activeId ? enclosing(sections, activeId, 'part')?.id : undefined;
  const ch = activeId ? enclosing(sections, activeId, 'chapter') : undefined;
  return ch ? ch.id : null;
}

/** Chapter numbers in reading order (for labels like "Bab 3"). */
export function numbering(sections: Section[]): Map<string, number> {
  const flat = flattenOutline(sections).map((f) => f.section);
  const res = new Map<string, number>();
  const counters: Record<string, number> = { part: 0, chapter: 0 };
  const secCount = new Map<string, number>();
  for (const s of flat) {
    if (s.kind === 'section') {
      const k = s.parentId ?? '';
      secCount.set(k, (secCount.get(k) ?? 0) + 1);
      res.set(s.id, secCount.get(k)!);
    } else {
      counters[s.kind]++;
      res.set(s.id, counters[s.kind]);
    }
  }
  return res;
}

export function pathTo(sections: Section[], id: string): Section[] {
  const byId = new Map(sections.map((s) => [s.id, s]));
  const path: Section[] = [];
  let cur = byId.get(id);
  while (cur && path.length < 10) {
    path.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return path;
}
