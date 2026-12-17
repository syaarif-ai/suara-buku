// Parse spoken numbers (cardinal or ordinal) in Indonesian and Arabic.
// Input is a list of *normalized* words (see normalize.ts). Returns the value and
// how many words were consumed, or null.

import { arabicStem } from './normalize';

export interface NumberMatch {
  value: number;
  consumed: number;
}

const ID_UNITS: Record<string, number> = {
  satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9,
};
const ID_SPECIAL: Record<string, number> = { sepuluh: 10, sebelas: 11, seratus: 100, pertama: 1, nol: 0 };

function idWord(word: string): { unit?: number; special?: number } | null {
  if (word in ID_UNITS) return { unit: ID_UNITS[word] };
  if (word in ID_SPECIAL) return { special: ID_SPECIAL[word] };
  return null;
}

function parseDigits(word: string | undefined): number | null {
  if (word && /^\d{1,4}$/.test(word)) return parseInt(word, 10);
  return null;
}

export function parseIndonesianNumber(words: string[], start = 0): NumberMatch | null {
  let i = start;
  // ordinal marker: "ke 3", "ke tiga", "ketiga", "kedua puluh"
  if (words[i] === 'ke' && i + 1 < words.length) i++;
  const d = parseDigits(words[i]);
  if (d !== null) return { value: d, consumed: i - start + 1 };

  let total = 0;
  let cur = 0;
  let lastUnit = 0; // value of the most recent unit word still "open" for puluh/belas/ratus
  let consumedAny = false;

  for (; i < words.length; i++) {
    let w = words[i];
    let info = idWord(w);
    if (!info && !consumedAny && w.startsWith('ke') && w.length > 2) {
      info = idWord(w.slice(2));
      if (info) w = w.slice(2);
    }
    if (info?.unit !== undefined) {
      if (lastUnit) break; // two units in a row ("dua tiga") — stop at first
      cur += info.unit;
      lastUnit = info.unit;
    } else if (info?.special !== undefined) {
      if (lastUnit) break;
      if (info.special === 100) total += 100;
      else cur += info.special;
      lastUnit = 0;
    } else if (w === 'belas' && lastUnit) {
      cur += 10;
      lastUnit = 0;
    } else if (w === 'puluh' && lastUnit) {
      cur += lastUnit * 9;
      lastUnit = 0;
    } else if (w === 'ratus' && lastUnit) {
      total += lastUnit * 100;
      cur -= lastUnit;
      lastUnit = 0;
    } else {
      break;
    }
    consumedAny = true;
  }
  if (!consumedAny) return null;
  return { value: total + cur, consumed: i - start };
}

// Arabic — words are normalized (ة→ه, ى→ي, أ→ا) and the article is stripped with arabicStem.
const AR_UNITS: Record<string, number> = {
  // cardinals
  واحد: 1, واحده: 1, احد: 1, اثنان: 2, اثنين: 2, اثنتان: 2, اثنتين: 2, اثنا: 2, اثنتا: 2,
  ثلاث: 3, ثلاثه: 3, اربع: 4, اربعه: 4, خمس: 5, خمسه: 5, ست: 6, سته: 6, سبع: 7, سبعه: 7,
  ثمان: 8, ثماني: 8, ثمانيه: 8, تسع: 9, تسعه: 9,
  // ordinals
  اول: 1, اولي: 1, حادي: 1, حاديه: 1, ثاني: 2, ثانيه: 2, ثالث: 3, ثالثه: 3, رابع: 4, رابعه: 4,
  خامس: 5, خامسه: 5, سادس: 6, سادسه: 6, سابع: 7, سابعه: 7, ثامن: 8, ثامنه: 8, تاسع: 9, تاسعه: 9,
};
const AR_TEN = new Set(['عشر', 'عشره', 'عاشر', 'عاشره']);
const AR_TENS: Record<string, number> = {
  عشرون: 20, عشرين: 20, ثلاثون: 30, ثلاثين: 30, اربعون: 40, اربعين: 40, خمسون: 50, خمسين: 50,
  ستون: 60, ستين: 60, سبعون: 70, سبعين: 70, ثمانون: 80, ثمانين: 80, تسعون: 90, تسعين: 90,
};

function arTens(word: string | undefined): number | null {
  if (!word) return null;
  const w = word.startsWith('و') ? word.slice(1) : word;
  const v = AR_TENS[arabicStem(w)] ?? AR_TENS[w];
  return v ?? null;
}

export function parseArabicNumber(words: string[], start = 0): NumberMatch | null {
  const d = parseDigits(words[start]);
  if (d !== null) return { value: d, consumed: 1 };
  const w = words[start];
  if (!w) return null;
  const stem = arabicStem(w);
  if (AR_TEN.has(stem) || AR_TEN.has(w)) return { value: 10, consumed: 1 };
  const tens = arTens(w);
  if (tens !== null) return { value: tens, consumed: 1 };
  const unit = AR_UNITS[stem] ?? AR_UNITS[w];
  if (unit === undefined) return null;
  const next = words[start + 1];
  if (next) {
    const nStem = arabicStem(next);
    if (AR_TEN.has(nStem) || AR_TEN.has(next)) return { value: 10 + unit, consumed: 2 };
    const t = arTens(next);
    if (t !== null) return { value: t + unit, consumed: 2 };
  }
  return { value: unit, consumed: 1 };
}

export function parseNumber(words: string[], start = 0): NumberMatch | null {
  return parseIndonesianNumber(words, start) ?? parseArabicNumber(words, start);
}
