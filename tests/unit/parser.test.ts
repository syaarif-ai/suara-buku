import { describe, expect, it } from 'vitest';
import { parseUtterance, tidyText, DEFAULT_TRIGGERS, type ParseContext } from '../../src/commands/parser';
import { parseArabicNumber, parseIndonesianNumber } from '../../src/commands/numbers';
import { normalize } from '../../src/commands/normalize';

const ctx: ParseContext = {
  triggers: [DEFAULT_TRIGGERS.id, DEFAULT_TRIGGERS.ar],
  sections: [
    { id: 's-kecil', title: 'Masa Kecil', kind: 'section' },
    { id: 'c-kampung', title: 'Kampung Halaman', kind: 'chapter' },
    { id: 's-tufula', title: 'الطفولة', kind: 'section' },
  ],
};

const n = (s: string) => normalize(s).split(' ');

describe('normalize', () => {
  it('strips Arabic diacritics and unifies letters', () => {
    expect(normalize('بَابٌ')).toBe('باب');
    expect(normalize('إلى الفصلِ الأولى')).toBe('الي الفصل الاولي');
    expect(normalize('مدرسة')).toBe('مدرسه');
    expect(normalize('الفصل ١٢')).toBe('الفصل 12');
  });
});

describe('Indonesian numbers', () => {
  const cases: [string, number][] = [
    ['tiga', 3], ['sepuluh', 10], ['sebelas', 11], ['tiga belas', 13], ['dua puluh', 20],
    ['dua puluh tiga', 23], ['seratus dua puluh lima', 125], ['ketiga', 3], ['ke tiga', 3],
    ['pertama', 1], ['kedua puluh satu', 21], ['12', 12], ['ke-4', 4],
  ];
  for (const [text, value] of cases) {
    it(text, () => expect(parseIndonesianNumber(n(text))?.value).toBe(value));
  }
  it('stops at non-number words', () => {
    expect(parseIndonesianNumber(n('tiga aku lahir'))).toEqual({ value: 3, consumed: 1 });
    expect(parseIndonesianNumber(n('kemudian'))).toBeNull();
  });
});

describe('Arabic numbers', () => {
  const cases: [string, number][] = [
    ['الثالث', 3], ['الأول', 1], ['الأولى', 1], ['العاشر', 10], ['الحادي عشر', 11],
    ['الثاني عشر', 12], ['العشرون', 20], ['الحادي والعشرون', 21], ['ثلاثة', 3], ['٧', 7],
  ];
  for (const [text, value] of cases) {
    it(text, () => expect(parseArabicNumber(n(text))?.value).toBe(value));
  }
});

describe('parseUtterance — Indonesian', () => {
  it('plain text stays text', () => {
    expect(parseUtterance('Bab tiga menceritakan masa kecil saya', ctx)).toEqual([
      { type: 'text', text: 'Bab tiga menceritakan masa kecil saya' },
    ]);
  });

  it('go to chapter by number, rest goes to new target', () => {
    const seg = parseUtterance('Perintah bab tiga lalu aku pindah ke Jakarta', ctx);
    expect(seg[0]).toMatchObject({ type: 'command', command: { type: 'goto', kind: 'chapter', number: 3 } });
    expect(seg[1]).toEqual({ type: 'text', text: 'lalu aku pindah ke Jakarta' });
  });

  it('command in the middle of an utterance', () => {
    const seg = parseUtterance('itulah akhir cerita perintah pindah ke bab 4 pagi itu', ctx);
    expect(seg.map((s) => s.type)).toEqual(['text', 'command', 'text']);
    expect(seg[0]).toEqual({ type: 'text', text: 'itulah akhir cerita' });
    expect(seg[1]).toMatchObject({ command: { type: 'goto', kind: 'chapter', number: 4 } });
  });

  it('go to section by title', () => {
    const seg = parseUtterance('Perintah, subbab masa kecil. Aku lahir di desa', ctx);
    expect(seg[0]).toMatchObject({ command: { type: 'gotoId', sectionId: 's-kecil' } });
    expect(seg[1]).toEqual({ type: 'text', text: 'Aku lahir di desa' });
  });

  it('go to chapter by title, tolerating a typo', () => {
    const seg = parseUtterance('perintah bab kampung halamn', ctx);
    expect(seg[0]).toMatchObject({ command: { type: 'gotoId', sectionId: 'c-kampung' } });
  });

  it('create a new chapter with title', () => {
    expect(parseUtterance('perintah bab baru berjudul Masa Sekolah', ctx)).toEqual([
      { type: 'command', command: { type: 'create', kind: 'chapter', title: 'Masa Sekolah' }, spoken: 'perintah bab baru berjudul Masa Sekolah' },
    ]);
    expect(parseUtterance('perintah buat sub bab baru Guru', ctx)[0]).toMatchObject({
      command: { type: 'create', kind: 'section', title: 'Guru' },
    });
  });

  it('simple commands', () => {
    const t = (s: string) => (parseUtterance(s, ctx)[0] as any).command?.type;
    expect(t('perintah paragraf baru')).toBe('newParagraph');
    expect(t('perintah hapus terakhir')).toBe('deleteLast');
    expect(t('perintah kotak masuk')).toBe('inbox');
    expect(t('perintah berhenti')).toBe('stop');
  });

  it('unknown command after the trigger stays as text', () => {
    expect(parseUtterance('perintah raja harus ditaati', ctx)).toEqual([
      { type: 'text', text: 'perintah raja harus ditaati' },
    ]);
  });
});

describe('parseUtterance — Arabic', () => {
  it('go to chapter (ordinal word)', () => {
    const seg = parseUtterance('أمر الفصل الثالث وُلدتُ في القرية', ctx);
    expect(seg[0]).toMatchObject({ command: { type: 'goto', kind: 'chapter', number: 3 } });
    expect(seg[1]).toEqual({ type: 'text', text: 'وُلدتُ في القرية' });
  });

  it('go to chapter with filler words and Arabic-Indic digits', () => {
    expect(parseUtterance('أمر انتقل إلى الباب ١٢', ctx)[0]).toMatchObject({
      command: { type: 'goto', kind: 'chapter', number: 12 },
    });
  });

  it('go to section by title, with article and diacritics', () => {
    expect(parseUtterance('أمر قسم الطُّفولة', ctx)[0]).toMatchObject({
      command: { type: 'gotoId', sectionId: 's-tufula' },
    });
  });

  it('create chapter with title', () => {
    expect(parseUtterance('أمر فصل جديد بعنوان أيام المدرسة', ctx)[0]).toMatchObject({
      command: { type: 'create', kind: 'chapter', title: 'أيام المدرسة' },
    });
  });

  it('simple commands', () => {
    const t = (s: string) => (parseUtterance(s, ctx)[0] as any).command?.type;
    expect(t('أمر فقرة جديدة')).toBe('newParagraph');
    expect(t('أمر احذف الأخير')).toBe('deleteLast');
    expect(t('أمر صندوق الوارد')).toBe('inbox');
    expect(t('أمر توقف')).toBe('stop');
  });

  it('normal sentence starting with أمر stays text', () => {
    expect(parseUtterance('أمر الملك بذلك', ctx)).toEqual([{ type: 'text', text: 'أمر الملك بذلك' }]);
  });
});

describe('tidyText', () => {
  it('capitalizes and adds a full stop', () => {
    expect(tidyText('aku lahir di desa', true)).toBe('Aku lahir di desa.');
    expect(tidyText('apa kabar?', true)).toBe('Apa kabar?');
    expect(tidyText('وُلدتُ في القرية', true)).toBe('وُلدتُ في القرية.');
    expect(tidyText('aku lahir', false)).toBe('aku lahir');
  });
});

describe('add-to vs create', () => {
  it('"tambahkan ke bab 3" goes to chapter 3', () => {
    expect(parseUtterance('perintah tambahkan ke bab 3', ctx)[0]).toMatchObject({
      command: { type: 'goto', kind: 'chapter', number: 3 },
    });
  });
});

describe('rename by voice', () => {
  it('"perintah judul …" renames the current section with the rest of the utterance', () => {
    expect(parseUtterance('ini akhir perintah ganti judul Masa Remaja', ctx)).toMatchObject([
      { type: 'text', text: 'ini akhir' },
      { type: 'command', command: { type: 'rename', title: 'Masa Remaja' } },
    ]);
  });
  it('Arabic: "أمر عنوان …"', () => {
    expect(parseUtterance('أمر العنوان أيام الطفولة', ctx)[0]).toMatchObject({
      command: { type: 'rename', title: 'أيام الطفولة' },
    });
  });
});
