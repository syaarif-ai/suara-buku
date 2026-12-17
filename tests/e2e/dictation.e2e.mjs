// End-to-end test: drives the real app in headless Chromium with the mock speech engine.
// Usage: npm run build && npx vite preview --port 4173 &  node tests/e2e/dictation.e2e.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Use the Playwright installed on this machine (globally or in the project).
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const BASE = process.env.BASE_URL ?? 'http://localhost:4173';
const SHOTS = process.env.SHOTS_DIR;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && !m.text().includes('fonts.g') && errors.push(m.text()));

const step = (name) => console.log('✓', name);
const say = async (text) => {
  await page.evaluate((t) => window.__say(t), text);
  await page.waitForTimeout(250);
};
const fragments = () => page.locator('[data-testid=fragment] .frag-text').allInnerTexts();
const targetLabel = () => page.locator('[data-testid=target-select] option:checked').innerText();

await page.goto(`${BASE}/?mock`);
await page.waitForSelector('[data-testid=section-view]');
await page.waitForFunction(() => document.querySelector('[data-testid=target-select]')?.value !== '__inbox__');
assert.match(await targetLabel(), /Bab 1/);
step('first run creates a book with Bab 1 selected');

await page.click('[data-testid=mic]');
await page.waitForFunction(() => typeof window.__say === 'function');
await say('aku lahir di sebuah desa kecil di kaki gunung');
assert.deepEqual(await fragments(), ['Aku lahir di sebuah desa kecil di kaki gunung.']);
step('dictation lands in the active chapter, tidied');

await say('perintah bab baru berjudul Masa Sekolah');
assert.match(await targetLabel(), /Bab 2 · Masa Sekolah/);
await say('hari pertama sekolah aku menangis');
assert.deepEqual(await fragments(), ['Hari pertama sekolah aku menangis.']);
step('voice command creates "Bab 2 · Masa Sekolah" and switches to it');

await say('perintah bab satu lalu ibuku seorang guru');
assert.match(await targetLabel(), /Bab 1/);
assert.deepEqual(await fragments(), ['Aku lahir di sebuah desa kecil di kaki gunung.', 'Lalu ibuku seorang guru.']);
step('"perintah bab satu …" jumps back and keeps the rest of the sentence');

await say('perintah hapus terakhir');
assert.deepEqual(await fragments(), ['Aku lahir di sebuah desa kecil di kaki gunung.']);
step('"perintah hapus terakhir" removes the last piece');

await say('perintah paragraf baru');
await say('ayahku seorang petani');
assert.equal(await page.locator('[data-testid=fragment].para').count(), 2);
step('"perintah paragraf baru" starts a new paragraph');

await say('perintah raja harus ditaati');
assert.equal((await fragments()).at(-1), 'Perintah raja harus ditaati.');
step('unknown command after trigger is kept as text');

if (SHOTS) {
  await say('perintah bab dua');
  await say('guruku bernama ibu Sari dia selalu tersenyum');
  await say('perintah paragraf baru');
  await say('setiap pagi kami berjalan kaki tiga kilometer menuju sekolah melewati sawah dan sungai');
  await page.evaluate(() => window.__interim('kadang-kadang kami berhenti untuk'));
  await page.screenshot({ path: `${SHOTS}/id-desktop.png` });
  await page.evaluate(() => window.__interim(''));
  await say('perintah bab satu');
}

// Arabic
await page.click('[data-testid=lang-ar]');
await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('dir') === 'rtl');
await page.waitForFunction(() => typeof window.__say === 'function');
step('switching to Arabic flips the UI to RTL');

await say('أمر فصل جديد بعنوان الطفولة');
assert.match(await targetLabel(), /الطفولة/);
await say('وُلدتُ في قرية صغيرة عند سفح الجبل');
assert.deepEqual(await fragments(), ['وُلدتُ في قرية صغيرة عند سفح الجبل.']);
const dir = await page.locator('[data-testid=fragment] .frag-text').first().evaluate((el) => getComputedStyle(el).direction);
assert.equal(dir, 'rtl');
step('Arabic command creates a chapter; Arabic text renders RTL');

await say('أمر الفصل الأول');
assert.match(await targetLabel(), /الفصل 1/);
step('"أمر الفصل الأول" jumps to chapter 1');

if (SHOTS) {
  await say('أمر الفصل الثالث');
  await say('كانت أمي معلمة في مدرسة القرية');
  await say('أمر فقرة جديدة');
  await say('وكان أبي يزرع الأرز في الحقول القريبة من بيتنا');
  await page.screenshot({ path: `${SHOTS}/ar-desktop.png` });
  await say('أمر الفصل الأول');
}

// Move a fragment by hand to the Inbox
await page.locator('[data-testid=move-select]').first().selectOption('__inbox__');
await page.waitForTimeout(250);
assert.equal(await page.locator('.inbox-row .badge').innerText(), '1');
step('moving a fragment by hand to the Inbox');

await page.click('[data-testid=mic]');

// Export markdown
await page.click('[data-testid=open-export]');
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-md]')]);
const md = fs.readFileSync(await dl.path(), 'utf8');
assert.match(md, /^# /);
assert.match(md, /## Masa Sekolah\n\nHari pertama sekolah aku menangis\./);
assert.match(md, /## الطفولة\n\nوُلدتُ في قرية صغيرة عند سفح الجبل\./);
assert.ok(!md.includes('Aku lahir'), 'moved-to-inbox text is excluded by default');
step('Markdown export follows the outline');

// Reload: data persists
await page.reload();
await page.waitForSelector('[data-testid=section-view]');
assert.equal(await page.locator('.inbox-row .badge').innerText(), '1');
step('book persists across reload (IndexedDB)');

// Auto-saved file. Headless Chromium can't show the system "save as" dialog, so the picker is
// replaced by one that returns a real file in the browser's private file system (same API).
await page.addInitScript(() => {
  window.showSaveFilePicker = async (o) => (await navigator.storage.getDirectory()).getFileHandle(o.suggestedName, { create: true });
});
await page.reload();
await page.waitForSelector('[data-testid=section-view]');
await page.click('[data-testid=lang-id]');
await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('dir') === 'ltr');
const readFile = (name) =>
  page.evaluate(async (n) => (await (await (await navigator.storage.getDirectory()).getFileHandle(n)).getFile()).text(), name);
assert.match(await page.locator('[data-testid=save-chip]').innerText(), /Tersimpan/);
await page.click('[data-testid=save-chip]');
await page.click('[data-testid=file-choose]');
await page.waitForFunction(() => document.querySelector('[data-testid=file-state]')?.textContent?.includes('✓'));
const fileName = (await page.locator('[data-testid=file-link] .file-name').innerText()).replace('📄', '').trim();
let saved = JSON.parse(await readFile(fileName));
assert.equal(saved.app, 'suara-buku');
assert.ok(saved.fragments.some((f) => f.text.startsWith('Hari pertama sekolah')));
step(`linking a file writes the book to it (${fileName})`);

await page.click('.modal header .icon-btn');
await page.click('[data-testid=mic]');
await page.waitForFunction(() => typeof window.__say === 'function');
await say('kalimat baru yang harus ikut tersimpan');
await page.click('[data-testid=mic]');
await page.waitForFunction(
  async (n) => (await (await (await navigator.storage.getDirectory()).getFileHandle(n)).getFile()).text().then((x) => x.includes('Kalimat baru yang harus ikut tersimpan')),
  fileName,
  { timeout: 6000, polling: 300 },
);
step('a new change is written to the file automatically');

await page.reload();
await page.waitForSelector('[data-testid=section-view]');
await page.click('[data-testid=save-chip]');
await page.waitForFunction(() => document.querySelector('[data-testid=file-state]')?.textContent?.includes('✓'));
step('the file link survives a reload and keeps saving');

const [copy] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=copy-now]')]);
assert.equal(JSON.parse(fs.readFileSync(await copy.path(), 'utf8')).app, 'suara-buku');
await page.click('[data-testid=file-unlink]');
await page.waitForSelector('[data-testid=file-choose]');
if (SHOTS) await page.locator('.modal').screenshot({ path: `${SHOTS}/save-panel.png` });
await page.click('.modal header .icon-btn');
step('"save a copy now" downloads a backup; the file link can be removed');

if (SHOTS) {
  const m = await browser.newContext({ ...devices['iPhone 13'] });
  const mp = await m.newPage();
  await mp.goto(`${BASE}/?mock`);
  await mp.waitForSelector('[data-testid=section-view]');
  await mp.screenshot({ path: `${SHOTS}/mobile.png` });
  await m.close();
}

assert.deepEqual(errors, [], `page errors: ${errors.join('\n')}`);
step('no page errors');
await browser.close();
console.log('\nAll e2e checks passed.');
