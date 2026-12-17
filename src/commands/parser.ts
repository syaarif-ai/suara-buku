// Voice command parser. An utterance is split into plain-text segments and command
// segments. A command starts with a trigger word ("perintah" / "أمر") and is only
// accepted if what follows is a known command; otherwise the words stay as text.

import { normalize, normalizeWord, tokenize, wordsMatch, type Token } from './normalize';
import { parseNumber } from './numbers';

export type SectionKind = 'part' | 'chapter' | 'section';

export type Command =
  | { type: 'goto'; kind: SectionKind; number: number }
  | { type: 'gotoId'; sectionId: string }
  | { type: 'create'; kind: SectionKind; title: string }
  | { type: 'rename'; title: string }
  | { type: 'newParagraph' }
  | { type: 'deleteLast' }
  | { type: 'inbox' }
  | { type: 'stop' };

export type Segment = { type: 'text'; text: string } | { type: 'command'; command: Command; spoken: string };

export interface TitleRef {
  id: string;
  title: string;
  kind: SectionKind;
}

export interface ParseContext {
  triggers: string[];
  sections: TitleRef[];
}

export const DEFAULT_TRIGGERS = { id: 'perintah', ar: 'أمر' };

// Keywords, written in normalized form (see normalize.ts).
const KIND_WORDS: Record<string, SectionKind> = {
  bab: 'chapter', chapter: 'chapter', فصل: 'chapter', باب: 'chapter',
  subbab: 'section', section: 'section', قسم: 'section', مبحث: 'section', فرع: 'section',
  bagian: 'part', part: 'part', جزء: 'part',
};
const FILLERS = new Set([
  'masuk', 'pindah', 'ke', 'buka', 'tulis', 'di', 'pergi', 'tambah', 'tambahkan', 'lanjut', 'ganti',
  'انتقل', 'اذهب', 'الي', 'افتح', 'اكتب', 'في', 'الى', 'اضف',
]);
const NEW_WORDS = new Set(['baru', 'جديد', 'جديده']);
const TITLE_INTRO = new Set(['berjudul', 'judul', 'judulnya', 'namanya', 'bernama', 'بعنوان', 'عنوانه', 'عنوان', 'اسمه']);
// "tambahkan ke bab 3" means *add text to* chapter 3, so only these words mean "create".
const NEW_PREFIX = new Set(['buat', 'bikin', 'انشئ']);

function stem(n: string) {
  // strip Arabic article for keyword lookup (الفصل → فصل)
  const m = n.match(/^(?:و|ف|ب)?(?:ال|لل)(.{2,})$/);
  return m ? m[1] : n;
}

function kindOf(n: string | undefined): SectionKind | undefined {
  if (!n) return undefined;
  return KIND_WORDS[n] ?? KIND_WORDS[stem(n)];
}

function joinRaw(tokens: Token[]): string {
  return tokens
    .map((t) => t.raw)
    .filter(Boolean)
    .join(' ')
    .replace(/^[\s,.:;،؛\-–—]+/, '')
    .trim();
}

/** Find the section whose title best matches the tokens starting at `start`. */
function matchTitle(words: string[], start: number, sections: TitleRef[], kind?: SectionKind) {
  let best: { ref: TitleRef; consumed: number } | null = null;
  const pools = kind ? [sections.filter((s) => s.kind === kind), sections] : [sections];
  for (const pool of pools) {
    for (const ref of pool) {
      const tw = normalize(ref.title).split(' ').filter(Boolean);
      if (!tw.length || start + tw.length > words.length) continue;
      if (tw.every((w, i) => wordsMatch(w, words[start + i]))) {
        if (!best || tw.length > best.consumed) best = { ref, consumed: tw.length };
      }
    }
    if (best) return best;
  }
  return best;
}

/** Try to parse a command at `words[start]` (just after the trigger). */
function parseCommandAt(
  words: string[],
  start: number,
  ctx: ParseContext,
): { command: Command; consumed: number } | null {
  let i = start;
  let wantsNew = false;
  while (i < words.length && (FILLERS.has(words[i]) || NEW_PREFIX.has(words[i]))) {
    if (NEW_PREFIX.has(words[i])) wantsNew = true;
    i++;
  }
  const w0 = words[i];
  const w1 = words[i + 1];
  if (!w0) return null;
  const s0 = stem(w0);
  const s1 = w1 ? stem(w1) : '';

  // Simple commands
  if ((w0 === 'paragraf' || w0 === 'alinea' || s0 === 'فقره' || s0 === 'سطر') && w1 && NEW_WORDS.has(s1))
    return { command: { type: 'newParagraph' }, consumed: i + 2 - start };
  if (w0 === 'enter' || w0 === 'baris' && w1 === 'baru')
    return { command: { type: 'newParagraph' }, consumed: i + (w0 === 'enter' ? 1 : 2) - start };
  if (['hapus', 'batal', 'batalkan', 'undo', 'احذف', 'امسح', 'تراجع', 'الغ'].includes(w0)) {
    const extra = w1 && ['terakhir', 'tadi', 'اخير', 'اخيره'].includes(s1) ? 1 : 0;
    return { command: { type: 'deleteLast' }, consumed: i + 1 + extra - start };
  }
  if ((w0 === 'kotak' && w1 === 'masuk') || (s0 === 'صندوق' && s1 === 'وارد'))
    return { command: { type: 'inbox' }, consumed: i + 2 - start };
  if (w0 === 'inbox' || s0 === 'وارد') return { command: { type: 'inbox' }, consumed: i + 1 - start };
  if (['berhenti', 'stop', 'selesai', 'توقف', 'قف', 'انتهي', 'انهاء'].includes(w0))
    return { command: { type: 'stop' }, consumed: i + 1 - start };

  if (['judul', 'judulnya', 'عنوان'].includes(s0)) return { command: { type: 'rename', title: '' }, consumed: i + 1 - start };

  // "sub bab" spoken as two words
  let kind = kindOf(w0);
  let k = i + 1;
  if (w0 === 'sub' && w1 === 'bab') {
    kind = 'section';
    k = i + 2;
  }

  if (!kind) return null;

  if (words[k] && NEW_WORDS.has(stem(words[k]))) {
    return { command: { type: 'create', kind, title: '' }, consumed: k + 1 - start };
  }
  if (wantsNew) return { command: { type: 'create', kind, title: '' }, consumed: k - start };
  const num = parseNumber(words, k);
  if (num) return { command: { type: 'goto', kind, number: num.value }, consumed: k + num.consumed - start };
  const t = matchTitle(words, k, ctx.sections, kind);
  if (t) return { command: { type: 'gotoId', sectionId: t.ref.id }, consumed: k + t.consumed - start };
  return null;
}

/** Split an utterance into text and command segments. */
export function parseUtterance(text: string, ctx: ParseContext): Segment[] {
  const tokens = tokenize(text);
  const words = tokens.map((t) => t.norm);
  const triggers = new Set(ctx.triggers.map((t) => normalizeWord(t)).filter(Boolean));
  const segments: Segment[] = [];
  let textStart = 0;
  let i = 0;
  while (i < tokens.length) {
    if (triggers.has(words[i])) {
      const parsed = parseCommandAt(words, i + 1, ctx);
      if (parsed) {
        const before = joinRaw(tokens.slice(textStart, i));
        if (before) segments.push({ type: 'text', text: before });
        let end = i + 1 + parsed.consumed;
        let command = parsed.command;
        if (command.type === 'create' || command.type === 'rename') {
          // the rest of the utterance is the new title
          let t0 = end;
          while (t0 < tokens.length && TITLE_INTRO.has(words[t0])) t0++;
          command = { ...command, title: joinRaw(tokens.slice(t0)) };
          end = tokens.length;
        }
        segments.push({ type: 'command', command, spoken: joinRaw(tokens.slice(i, end)) });
        i = end;
        textStart = end;
        if (command.type === 'stop') break;
        continue;
      }
    }
    i++;
  }
  const rest = joinRaw(tokens.slice(textStart));
  if (rest) segments.push({ type: 'text', text: rest });
  return segments;
}

/** Light clean-up of a dictated piece: capital first letter, end with a full stop. */
export function tidyText(text: string, autoPunct: boolean): string {
  let t = text.replace(/\s+/g, ' ').trim();
  if (!t || !autoPunct) return t;
  t = t.charAt(0).toLocaleUpperCase('id') + t.slice(1);
  if (!/[.!?…؟!:"”»)]$/.test(t)) t += '.';
  return t;
}
