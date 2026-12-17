// Text normalization used to match spoken commands and section titles.
// Works for Indonesian (Latin) and Arabic script.

const HARAKAT = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g; // diacritics + tatweel
const PUNCT = /[.,!?;:،؛؟"'“”‘’«»()[\]{}\-–—_/\\…]/g;

export function normalizeWord(word: string): string {
  return word
    .normalize('NFKC')
    .toLowerCase()
    .replace(HARAKAT, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(PUNCT, ' ')
    .trim();
}

export function normalize(text: string): string {
  return normalizeWord(text).replace(/\s+/g, ' ').trim();
}

/** Strip a leading Arabic article / clitic: الفصل → فصل, للفصل → فصل, والعشرون → عشرون. */
export function arabicStem(word: string): string {
  const m = word.match(/^(?:و|ف|ب)?(?:ال|لل)(.+)$/);
  if (m && m[1].length >= 2) return m[1];
  return word;
}

export interface Token {
  /** original text, as spoken (keeps case and punctuation) */
  raw: string;
  /** normalized form used for matching */
  norm: string;
}

/** Split text into tokens. Punctuation-only pieces are kept in `raw` but have empty `norm`. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  for (const raw of text.split(/\s+/)) {
    if (!raw) continue;
    const norm = normalizeWord(raw);
    // "ke-3" → "ke 3" after normalization: split into two tokens that share the raw word
    const parts = norm.split(/\s+/).filter(Boolean);
    if (parts.length <= 1) out.push({ raw, norm: parts[0] ?? '' });
    else parts.forEach((p, i) => out.push({ raw: i === 0 ? raw : '', norm: p }));
  }
  return out;
}

/** Levenshtein distance, small strings only. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** Loose word equality: normalized, Arabic article ignored, 1 typo allowed on longer words. */
export function wordsMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  const x = arabicStem(a);
  const y = arabicStem(b);
  if (x === y) return true;
  const len = Math.max(x.length, y.length);
  return len >= 5 && editDistance(x, y) <= 1;
}
