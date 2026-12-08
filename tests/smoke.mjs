// End-to-end smoke test in headless Chromium (phone viewport, served over local http).
// Run: node tests/smoke.mjs [screenshot-dir]
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { serve } from './serve.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
// SMOKE_URL lets the same test run against the published site
const local = process.env.SMOKE_URL ? null : await serve();
const url = process.env.SMOKE_URL || local.url + 'index.html';
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });

// a small valid PNG for the photo upload
function png(w = 40, h = 30) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w * 3 + 1) + 1 + x * 3] = 200;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const step = (msg) => console.log('ok -', msg);
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1, acceptDownloads: true, reducedMotion: 'reduce' });
const page = await ctx.newPage();
const problems = [];
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
page.on('pageerror', (e) => problems.push(e.message));
const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const sheet = () => page.locator('.sheet').last();
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('koc.v1')));
const go = async (route) => { await page.evaluate((r) => { location.hash = '#/' + r; }, route); await page.waitForTimeout(50); };

await page.clock.install({ time: new Date('2026-12-07T10:00:00') }); // a Monday
await page.goto(url + '#/program');

// 1. weekly program: add a block for Monday
await page.getByRole('button', { name: 'Pazartesi gününe ekle' }).click();
await sheet().getByRole('radio', { name: 'Mat', exact: true }).click();
await sheet().getByPlaceholder('Konu ara…').fill('fonksiyonların türevi');
await sheet().locator('.pick-item').first().click();
await sheet().getByPlaceholder('ör. 30').fill('20');
await shot('01-program-block-form');
await sheet().getByRole('button', { name: 'Ekle', exact: true }).click();
assert.equal((await state()).program['2026-12-07'].length, 1);
step('program block added');

// 2. today: complete the block with a quick log
await go('bugun');
await page.getByRole('button', { name: 'Yaptım' }).click();
assert.equal(await sheet().getByLabel('Çözülen').inputValue(), '20');
await sheet().getByLabel('Doğru').fill('15');
await sheet().getByLabel('Yanlış').fill('5');
await shot('02-quick-log');
await sheet().getByRole('button', { name: 'Kaydet' }).click();
let st = await state();
assert.equal(st.logs.length, 1);
assert.deepEqual([st.logs[0].solved, st.logs[0].correct, st.logs[0].wrong], [20, 15, 5]);
assert.equal(st.program['2026-12-07'][0].done, true);
await page.getByText('Bugünlük tamam!').waitFor();
assert.equal((await page.locator('.ring-text').textContent()).replace(/\s+/g, ' '), '20/ 20 soru');
assert.ok(await page.evaluate(() => document.fonts.check('16px Nunito')), 'Nunito loaded');
step('block completed with log 20/15/5; today\'s ring full');

// 3. add a wrong answer to the error notebook, with a photo
await page.getByRole('button', { name: '5 yanlışı deftere ekle' }).click();
await sheet().getByRole('radio', { name: 'İşlem hatası' }).click();
// a file that is not an image -> a clear message
await sheet().locator('input[type=file]').setInputFiles({ name: 'bozuk.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not an image') });
await sheet().getByText('Bu fotoğraf açılamadı (image/jpeg). Ekran görüntüsünü alıp onu eklemeyi dene.').waitFor();
await sheet().locator('input[type=file]').setInputFiles({ name: 'soru.png', mimeType: 'image/png', buffer: png() });
await sheet().locator('.photo-preview img').waitFor();
// a Samsung gallery HEIC, sent with no type and no extension: converted to JPEG
await sheet().locator('input[type=file]').setInputFiles({ name: 'image', mimeType: 'application/octet-stream', buffer: readFileSync(new URL('./fixtures/soru.heic', import.meta.url)) });
await page.waitForFunction(() => { const i = document.querySelector('.sheet .photo-preview img'); return i && i.naturalWidth === 1000; });
assert.match(await sheet().locator('.photo-preview img').getAttribute('src'), /^data:image\/(webp|jpeg)/);
await sheet().getByPlaceholder('Kitap, sayfa, soru no').fill('Test kitabı s.12 no.4');
await sheet().getByRole('radio', { name: '4', exact: true }).click();
await shot('03-error-form');
await sheet().getByRole('button', { name: 'Kaydet', exact: true }).click();
await page.getByText('Hata defterine eklendi').waitFor();
st = await state();
assert.equal(st.errors.length, 1);
assert.equal(st.errors[0].due, '2026-12-08');
assert.equal(st.errors[0].hasPhoto, true);
assert.equal(st.errors[0].difficulty, 4);
step('error saved with photo and difficulty 4 (bad file explained, HEIC converted), due tomorrow');

// 3b. fix a mistyped log: a log for yesterday, edited from the toast, then deleted from the history
await page.locator('#fab').click();
await sheet().getByPlaceholder('Konu ara…').fill('serbest düşme');
await sheet().locator('.pick-item').first().click();
await sheet().getByLabel('Çözülen').fill('10');
await sheet().getByLabel('Doğru').fill('6');
await sheet().getByText('Tarih, süre ve kaynak').click();
await sheet().getByLabel('Tarih').fill('2026-12-06');
await sheet().getByRole('button', { name: 'Kaydet' }).click();
await page.locator('.toast').getByRole('button', { name: 'Düzenle' }).click();
assert.equal(await sheet().getByLabel('Çözülen').inputValue(), '10');
await sheet().getByLabel('Çözülen').fill('12');
await shot('03b-log-edit');
await sheet().getByRole('button', { name: 'Kaydet' }).click();
await page.getByText('Kayıt güncellendi').waitFor();
st = await state();
assert.equal(st.logs.length, 2);
assert.deepEqual([st.logs[1].date, st.logs[1].solved, st.logs[1].correct], ['2026-12-06', 12, 6]);
assert.equal((await page.locator('.ring-text').textContent()).replace(/\s+/g, ' '), '20/ 20 soru'); // yesterday's log is not today's
await page.getByRole('button', { name: 'Geçmiş kayıtlar' }).click();
await sheet().getByRole('button', { name: /Serbest Düşme, 12 soru/ }).click();
await sheet().getByRole('button', { name: 'Sil' }).click();
await sheet().getByRole('button', { name: 'Sil' }).click();
await page.getByText('Kayıt silindi').waitFor();
// today's log opens from the finished block too, and deleting it un-ticks the block (then put back)
await page.locator('.block-card .result.link').click();
assert.equal(await sheet().getByLabel('Çözülen').inputValue(), '20');
await page.keyboard.press('Escape');
st = await state();
assert.equal(st.logs.length, 1);
assert.equal(st.program['2026-12-07'][0].done, true);
step('a log for yesterday: edited from the toast, deleted from "Geçmiş kayıtlar"; the block result opens its log');

// 4. next day: the error is due; solve it
await page.clock.setFixedTime(new Date('2026-12-08T09:00:00'));
await go('hatalar');
assert.equal(await page.locator('.nav .badge').textContent(), '1');
await page.locator('.error-card .thumb').waitFor();
assert.match(await page.locator('.error-card .thumb').getAttribute('src'), /^data:image\/(webp|jpeg)/);
await shot('04-errors-due');
await page.locator('.error-card .diff', { hasText: 'Zorluk 4/5' }).waitFor();
await page.getByRole('combobox', { name: 'Zorluk' }).selectOption('zor');
assert.equal(await page.locator('.error-card').count(), 1);
await page.getByRole('combobox', { name: 'Zorluk' }).selectOption('2');
assert.equal(await page.locator('.error-card').count(), 0);
await page.getByRole('combobox', { name: 'Zorluk' }).selectOption('');
await page.getByRole('button', { name: '✓ Çözdüm' }).click();
st = await state();
assert.equal(st.errors[0].due, '2026-12-11');
step('due error shows difficulty 4/5 and the difficulty filter works; re-solved, next due in 3 days');

// 5. mock exam with mistakes tagged to topics
await go('denemeler');
await page.getByRole('button', { name: '+ Yeni deneme' }).click();
await sheet().getByPlaceholder('ör. 3D Yayınları TYT-4').fill('Deneme TYT-1');
await sheet().getByLabel('Türkçe doğru').fill('30');
await sheet().getByLabel('Türkçe yanlış').fill('6');
await sheet().getByLabel('Temel Matematik doğru').fill('20');
await sheet().getByLabel('Temel Matematik yanlış').fill('8');
await sheet().getByLabel('Fizik doğru').fill('5');
await sheet().getByLabel('Fizik yanlış').fill('2');
assert.match(await sheet().locator('.total-net').textContent(), /51/);
await shot('05-deneme-form');
await sheet().getByRole('button', { name: 'Kaydet ve yanlışları işle' }).click();
await sheet().getByText('Yanlışları konulara işle').first().waitFor().catch(() => {});
const matRow = sheet().locator('.tag-row', { hasText: 'Temel Matematik' });
await matRow.getByRole('button', { name: '+ İşle' }).click();
await sheet().getByPlaceholder('Konu ara…').fill('logaritmik fonksiyonlar');
await sheet().locator('.pick-item').first().click();
await sheet().getByRole('radio', { name: 'Bilgi eksiği' }).click();
await sheet().getByRole('button', { name: 'Kaydet', exact: true }).click();
await page.locator('.tag-row', { hasText: 'Temel Matematik' }).getByText('1/8 yanlış işlendi').waitFor();
await shot('06-deneme-tag');
await page.getByRole('button', { name: 'Şimdilik bu kadar' }).click();
st = await state();
assert.equal(st.denemeler.length, 1);
assert.equal(st.denemeler[0].errorIds.length, 1);
assert.match(await page.locator('.deneme-card .big-net').textContent(), /^51/);
await page.getByRole('heading', { name: 'Net kaybı nereden?' }).waitFor();
await shot('07-denemeler');
step('mock exam saved (51 net), one mistake tagged, loss panel shown');

// 5b. an 11th-grade AYT with its own question counts (30 math + 10/10/10 science)
await page.getByRole('button', { name: '+ Yeni deneme' }).click();
await sheet().getByRole('radio', { name: 'AYT (SAY)' }).click();
await sheet().getByLabel('Soru sayıları farklı').check();
await sheet().getByLabel('Matematik soru sayısı').fill('30');
for (const x of ['Fizik', 'Kimya', 'Biyoloji']) await sheet().getByLabel(`${x} soru sayısı`).fill('10');
await sheet().getByPlaceholder('ör. 3D Yayınları TYT-4').fill('11. sınıf AYT-1');
await sheet().getByLabel('Matematik doğru').fill('20');
await sheet().getByLabel('Matematik yanlış').fill('6');
await sheet().getByLabel('Fizik doğru').fill('11');
assert.match(await sheet().locator('[data-net="ayt-mat"]').textContent(), /Boş 4/);
assert.match(await sheet().locator('[data-legend="ayt-fen"]').textContent(), /30 soru/);
await sheet().getByRole('button', { name: 'Kaydet ve yanlışları işle' }).click();
await sheet().getByText('Fizik: doğru + yanlış 10 soruyu geçemez.').waitFor();
await sheet().getByLabel('Fizik doğru').fill('6');
await shot('05b-deneme-counts');
await sheet().getByRole('button', { name: 'Kaydet ve yanlışları işle' }).click();
await page.getByRole('button', { name: 'Şimdilik bu kadar' }).click();
st = await state();
const ayt = st.denemeler.find((d) => d.session === 'ayt');
assert.deepEqual(ayt.counts, { 'ayt-mat': 30, 'ayt-fen:fiz': 10, 'ayt-fen:kim': 10, 'ayt-fen:biy': 10 });
assert.deepEqual(st.settings.denemeCounts.ayt, ayt.counts);
await page.locator('figcaption', { hasText: 'AYT (SAY) · 60 soru net' }).waitFor();
assert.match(await page.locator('.deneme-card', { hasText: '11. sınıf AYT-1' }).textContent(), /60 soru/);
// the next AYT starts with the remembered counts
await page.getByRole('button', { name: '+ Yeni deneme' }).click();
await sheet().getByRole('radio', { name: 'AYT (SAY)' }).click();
assert.equal(await sheet().getByLabel('Matematik soru sayısı').inputValue(), '30');
await sheet().getByRole('button', { name: 'Kapat' }).click();
step('11th-grade AYT with 30 + 30 questions: blanks, limits, own chart, remembered');

// 6. topic map reflects the logs
await go('konular');
await page.getByRole('radio', { name: 'Mat', exact: true }).click();
await page.getByRole('radio', { name: '12.', exact: true }).click();
const row = page.locator('.topic-row', { hasText: 'Fonksiyonların Türevi' });
assert.match(await row.textContent(), /20 · %75/);
assert.equal(await row.locator('.sdot').getAttribute('aria-label'), 'Öğreniliyor');
await shot('08-konular');
await row.click();
await sheet().getByText('20 soru · %75 doğru').waitFor();
await shot('09-topic-detail');
await sheet().getByRole('button', { name: 'Kapat' }).click();
step('topic map shows 20 questions, 75%, status Öğreniliyor');

// 6b. mark a whole unit as taught at school, then let "Hazırla" plan next week
const unit = page.locator('details.unit', { hasText: 'Fonksiyonların Türevi' });
await unit.getByLabel('Ünitenin tamamı okulda işlendi').check();
st = await state();
const unitTopics = Object.entries(st.topics).filter(([, v]) => v.school).length;
assert.ok(unitTopics >= 2, 'unit topics marked');
await go('program');
await page.getByRole('button', { name: 'Sonraki hafta' }).click();
await page.getByRole('button', { name: 'Hazırla', exact: true }).click();
// first time: "Hedefin ne?" per subject
await sheet().getByText('Hedefin ne?').waitFor();
const matAim = sheet().locator('.aim-card', { hasText: 'Matematik' });
await matAim.getByText(/Okul: 5\/15 konu/).waitFor(); // estimated from the date
await matAim.getByLabel('Okulun önüne geç').check();
await matAim.getByLabel('Matematik: 11. sınıfı bitirme tarihi').fill('2027-03-01');
await sheet().getByText('Pekiştirme ↔ önden gitme dengesi').waitFor();
await shot('10-hazirla-hedef');
await sheet().getByLabel('Pazartesi dakika').fill('90');
await sheet().getByRole('button', { name: 'Taslağı oluştur' }).click();
await sheet().getByText('Okulda işlendi, henüz soru çözülmedi').first().waitFor();
// pick a topic for this week, and set the question goal
await sheet().getByRole('button', { name: '+ Konu seç' }).click();
const picker = page.getByRole('dialog', { name: 'Bu hafta mutlaka olsun' });
await picker.getByLabel('Konu ara').fill('Manyetik Alan ve Manyetik Kuvvet');
await picker.locator('.pick-item').first().click();
await sheet().locator('.chip.pin', { hasText: 'Manyetik Alan' }).waitFor();
await sheet().getByLabel('Haftalık soru hedefi').fill('300');
await sheet().getByLabel('Haftalık soru hedefi').press('Tab');
await sheet().getByText('Senin hedefin').waitFor();
assert.match(await sheet().locator('.aims-sum').textContent(), /Matematik · Pekiştir \+ Önden git · Okul 5\/15 \(tahmin\).*1 Mar için haftada \d yeni konu/);
await shot('11-hazirla-draft');
const addBtn = sheet().getByRole('button', { name: /^Programa ekle \(\d+ blok\)$/ });
const nBefore = +(await addBtn.textContent()).match(/\d+/)[0];
await addBtn.click();
st = await state();
const next = st.program['2026-12-14'];
assert.equal(next.length, nBefore);
assert.ok(next.every((b) => b.auto && b.why));
assert.equal(st.settings.plan.minutes[0], 90);
assert.equal(st.settings.plan.aims.mat.onden, true);
assert.equal(st.settings.plan.aims.mat.until, '2027-03-01');
assert.equal(st.goals['2026-12-14'], 300);
assert.ok(next.filter((b) => b.day === 0).reduce((a, b) => a + b.minutes, 0) <= 90);
assert.ok(next.some((b) => b.kind === 'deneme' && b.day === 6));
const sumT = next.reduce((a, b) => a + (b.target || 0), 0);
assert.ok(Math.abs(sumT - 300) <= 30, `block targets ${sumT}`);
const grades = Object.fromEntries((await page.evaluate(() => window.CURRICULUM.subjects.flatMap((s) => s.units.flatMap((u) => u.topics.map((t) => [t.id, u.grade]))))));
assert.ok(next.every((b) => !b.topicId || grades[b.topicId] === 0 || grades[b.topicId] >= 11), 'no 9th/10th grade topic');
const pick = next.filter((b) => b.topicId === 'fiz-11-2-2');
assert.deepEqual(pick.map((b) => b.kind), ['konu', 'soru']);
assert.ok(pick[1].day > pick[0].day && /Senin seçimin/.test(pick[0].why));
const matKonu = next.filter((b) => b.kind === 'konu' && b.topicId.startsWith('mat-'));
assert.ok(matKonu.length >= 1, 'going ahead in maths');
for (const k of matKonu) {
  const q = next.find((b) => b.kind === 'soru' && b.topicId === k.topicId);
  assert.ok(q && q.day - k.day >= 1 && q.day - k.day <= 2, 'question block 1-2 days after the topic block');
}
await page.locator('.why').first().waitFor();
assert.match(await page.locator('.summary').first().textContent(), /0\/300soru \/ haftalık hedef/);
await shot('12-program-hazirla');
step(`Hazırla planned next week from the goals (${next.length} blocks, ${matKonu.length} new maths topic(s), goal 300)`);

// 6c. weekly review of this week, with a note, leading into next week's plan
await page.getByRole('button', { name: 'Bu hafta' }).click();
await page.getByRole('button', { name: 'Haftanın özeti' }).click();
const tiles = await sheet().locator('.summary.four b').allTextContents();
assert.deepEqual(tiles, ['1/1', '20/20', '%75', '1/7']);
await sheet().locator('svg.chart .col').first().waitFor();
assert.match(await sheet().locator('.review').textContent(), /2 yeni hata · 1 tekrar çözüldü/);
await sheet().getByLabel('Gelecek hafta neyi farklı yapacağım?').fill('Fiziği sabaha al.');
await shot('13-review');
await sheet().getByRole('button', { name: 'Gelecek haftayı hazırla' }).click();
await page.getByRole('dialog', { name: '14 Ara haftasını hazırla' }).waitFor();
await sheet().getByRole('button', { name: 'Kapat' }).click();
st = await state();
assert.equal(st.reviews['2026-12-07'].note, 'Fiziği sabaha al.');
step('weekly review shows the week and saves a note');

// 6d. statistics screen (header button)
await page.getByRole('button', { name: 'İstatistik' }).click();
await page.getByRole('heading', { name: 'İstatistik', level: 1 }).waitFor();
assert.deepEqual(await page.locator('.summary.four b').allTextContents(), ['1', '1/30', '20', '%75']);
assert.equal(await page.locator('svg.heat rect').count(), 7 * 11 + 2); // 11 full weeks + Mon, Tue
await page.locator('svg.heat rect.h1').first().waitFor();
await page.locator('svg.chart .col').first().waitFor();
assert.match(await page.locator('section.card', { hasText: 'Derslere göre doğruluk' }).locator('.hbars').textContent(), /Mat.*20 soru.*%75/);
// goals: maths going ahead, 5 of 15 topics (school estimate), deadline 1 Mar
assert.match(await page.locator('section.card', { hasText: 'Hedefler' }).textContent(), /Mat1 Mar için haftada \d yeni konu gerekli.*5\/15/);
await shot('14-istatistik');
step('statistics: streak, heatmap, weekly columns, accuracy');

// 7. backup: export -> delete everything -> import -> identical
await go('bugun');
await shot('10-today');
const before = await state();
await page.getByRole('button', { name: 'Ayarlar ve yedek' }).click();
const [download] = await Promise.all([page.waitForEvent('download'), sheet().getByRole('button', { name: 'Yedek al (dosya indir)' }).click()]);
const backupPath = await download.path();
const backup = JSON.parse(readFileSync(backupPath, 'utf8'));
assert.equal(Object.keys(backup.photos).length, 1);
await sheet().getByRole('button', { name: 'Tüm verileri sil' }).click();
await sheet().getByRole('button', { name: 'Devam' }).click();
await sheet().getByRole('button', { name: 'Her şeyi sil' }).click();
await page.getByText('Tüm veriler silindi.').waitFor();
st = await state();
assert.equal(st.logs.length + st.errors.length + st.denemeler.length, 0);
assert.equal(await page.evaluate(async () => Object.keys(await Store.allPhotos()).length), 0);
await page.getByRole('button', { name: 'Ayarlar ve yedek' }).click();
await sheet().locator('#import-in').setInputFiles(backupPath);
await sheet().getByRole('button', { name: 'Yükle', exact: true }).click();
await page.getByText('Yedek geri yüklendi.').waitFor();
const after = await state();
assert.deepEqual({ ...after, settings: { ...after.settings, lastBackup: null } }, { ...before, settings: { ...before.settings, lastBackup: null } });
assert.equal(await page.evaluate(async () => Object.keys(await Store.allPhotos()).length), 1);
step('export, delete all, import: state and photo restored');

// 8. themes: light by default (even on a dark phone), colour and mode are kept after a reload
const theme = () => page.evaluate(() => [document.documentElement.dataset.color, document.documentElement.dataset.mode, document.querySelector('meta[name="theme-color"]').content]);
await page.emulateMedia({ colorScheme: 'dark' });
assert.deepEqual((await theme()).slice(0, 2), ['yaprak', 'light']);
await page.getByRole('button', { name: 'Ayarlar ve yedek' }).click();
await sheet().getByRole('radio', { name: 'Okyanus' }).click();
await sheet().getByRole('radio', { name: 'Koyu' }).click();
assert.deepEqual(await theme(), ['okyanus', 'dark', '#181d24']);
await page.reload();
await page.locator('.greet').waitFor();
assert.deepEqual(await theme(), ['okyanus', 'dark', '#181d24']);
await page.getByRole('button', { name: 'Ayarlar ve yedek' }).click();
await sheet().getByRole('radio', { name: 'Telefona göre' }).click();
assert.equal((await theme())[1], 'dark');
await page.emulateMedia({ colorScheme: 'light' });
await page.waitForFunction(() => document.documentElement.dataset.mode === 'light', null, { timeout: 3000 });
st = await state();
assert.deepEqual(st.settings.theme, { color: 'okyanus', mode: 'oto' });
step('themes: light by default, Okyanus + Koyu kept after reload, "Telefona göre" follows the phone');

assert.deepEqual(problems, [], 'console errors: ' + problems.join('\n'));
step('no console errors');
await browser.close();
if (local) await local.close();
console.log('\nsmoke test passed');
