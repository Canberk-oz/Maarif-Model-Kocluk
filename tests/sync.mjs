// Sync between two devices (a phone and a computer) against a fake Supabase (tests/fake-supabase.mjs).
// Run: node tests/sync.mjs [screenshot-dir]
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { serve } from './serve.mjs';
import { fakeSupabase, addGroup } from './fake-supabase.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const step = (msg) => console.log('ok -', msg);

const site = await serve();
const fake = await fakeSupabase();
const browser = await chromium.launch();
const problems = [];

async function device(name, opts) {
  const ctx = await browser.newContext({ ...opts, reducedMotion: 'reduce' });
  await ctx.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.SYNC_CONFIG = { url: '${fake.url}', key: '${fake.key}' };` }));
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) problems.push(`${name}: ${m.text()}`); });
  await page.goto(site.url + 'index.html');
  await page.locator('.greet').waitFor();
  return { ctx, page, name };
}
const st = (d) => d.page.evaluate(() => Store.state);
const run = (d) => d.page.evaluate(() => Sync.run().then(() => null, (e) => e.message));
const sheet = (d) => d.page.locator('.sheet').last();
const shot = async (d, n) => { if (shots) await d.page.screenshot({ path: `${shots}/${n}.png` }); };
const login = async (d, email, pass, create = false, invite = '') => {
  await d.page.getByRole('button', { name: 'Ayarlar ve yedek' }).click();
  await sheet(d).getByRole('button', { name: create ? 'Davetle hesap aç' : 'Giriş yap' }).click();
  const s = sheet(d);
  if (create) await s.getByLabel('Davet kodu').fill(invite);
  await s.getByLabel('E-posta').fill(email);
  await s.getByLabel('Parola', { exact: true }).fill(pass);
  if (create) { await s.getByLabel('Parola (tekrar)').fill(pass); await s.getByLabel('Grupta görünecek adın').fill('Ali'); }
  await s.locator('button[type=submit]').click();
};
const INVITE = addGroup(fake.db);
const closeSheets = async (d) => { while (await d.page.locator('.sheet').count()) { await d.page.keyboard.press('Escape'); await d.page.waitForTimeout(50); } };
const PNG = 'data:image/jpeg;base64,' + Buffer.from('fake photo bytes '.repeat(50)).toString('base64');

// 1. the phone has data, makes an account and uploads it
const A = await device('phone', devices['Pixel 7']);
await A.page.evaluate(async (png) => {
  const today = S.today();
  await Store.putPhoto('e1', png);
  Store.update((s) => {
    s.logs.push({ id: 'l1', date: today, topicId: 'mat-11-1-1', solved: 20, correct: 15, wrong: 5 });
    s.errors.push({ id: 'e1', created: today, origin: 'manual', topicId: 'mat-11-1-1', reason: 'kavram', source: 'Kitap s.12', note: 'Türev kuralı', hasPhoto: true, difficulty: 4, ...S.newErrorSchedule(today) });
    s.settings.theme = { color: 'okyanus', mode: 'acik' };
    s.settings.examDate = '2028-06-18';
  });
}, PNG);
// no invite, a wrong one: refused before anything is sent / by the server
await login(A, 'ogrenci@example.com', 'gizli-parola-1', true, 'kod-yok');
await sheet(A).getByText('Davet kodu geçersiz').waitFor();
await sheet(A).getByLabel('Davet kodu').fill(INVITE.replace(/tok\w+$/, 'tokYANLIS123'));
await sheet(A).locator('button[type=submit]').click();
await sheet(A).getByText('Davet kodu geçersiz.').waitFor();
assert.deepEqual(fake.db.users, {});
await closeSheets(A);
await login(A, 'Ogrenci@Example.com', 'gizli-parola-1', true, `${site.url}#/grup?davet=${INVITE}`);
await A.page.getByText('Hesap oluşturuldu. Gruba katıldın.').waitFor();
await A.page.waitForFunction(() => Sync.session() && Sync.session().last && !Sync.running);
await sheet(A).getByText('ogrenci@example.com').waitFor();
await sheet(A).getByText(/Son eşitleme: (az önce|\d+ dk önce)/).waitFor();
await shot(A, '1-phone-account');
await closeSheets(A);
const user = Object.values(fake.db.users)[0];
assert.equal(user.email, 'ogrenci@example.com');
assert.notEqual(user.password, 'gizli-parola-1');
assert.match(user.password, /^[0-9a-f]{64}$/);
const row = fake.db.vault[user.id];
assert.ok(row && row.rev === 1 && row.data.startsWith('g1:'));
for (const plain of ['mat-11-1-1', 'Türev', 'Kitap', 'kavram', '2028-06-18']) assert.ok(!row.data.includes(plain), 'plain text in the cloud: ' + plain);
const files = Object.entries(fake.db.files);
assert.equal(files.length, 1);
assert.ok(files[0][0].startsWith(user.id + '/e1-'));
assert.ok(!files[0][1].toString('latin1').includes('data:image') && !files[0][1].toString('latin1').includes('fake photo'));
assert.equal(fake.db.members.length, 1);
assert.equal(await run(A), null); // the group record goes up with the next sync
assert.equal(Object.keys((await st(A)).groups).length, 1);
step('phone: account only with a valid invite (joined the group); the server got a derived password and only ciphertext');

// 2. a computer logs in and gets everything; its own theme stays
const B = await device('computer', { viewport: { width: 1280, height: 800 } });
await login(B, 'ogrenci@example.com', 'gizli-parola-1');
await B.page.getByText('Giriş yapıldı. Veriler eşitlendi.').waitFor();
let b = await st(B);
assert.equal(b.logs.length, 1);
assert.equal(b.errors[0].difficulty, 4);
assert.equal(b.settings.examDate, '2028-06-18');
assert.deepEqual(b.settings.theme, { color: 'yaprak', mode: 'acik' });
// the photo is not downloaded until it is shown
assert.equal(fake.db.photoReads, 0);
assert.deepEqual(await B.page.evaluate(() => [Object.keys(Store.localPhotoIdx()), Object.keys(Store.remotePhotoIdx())]), [[], ['e1']]);
await closeSheets(B);
await B.page.goto(site.url + 'index.html#/hatalar');
await B.page.getByRole('tab', { name: /Açık/ }).click();
await B.page.locator('.error-card .thumb[src^="data:image"]').waitFor();
assert.equal(fake.db.photoReads, 1);
assert.equal(await B.page.evaluate(() => Store.getPhoto('e1')), PNG);
assert.deepEqual(await B.page.evaluate(() => Object.keys(Store.remotePhotoIdx())), []);
await B.page.getByRole('button', { name: 'Gruba sor' }).waitFor(); // the group came with the account
await B.page.goto(site.url + 'index.html#/bugun');
await closeSheets(B);
await B.page.locator('.greet').waitFor();
await B.page.getByRole('button', { name: /Kaydı düzenle/ }).first().waitFor();
await shot(B, '2-computer-today');
assert.equal(await B.page.evaluate(() => getComputedStyle(document.getElementById('nav')).flexDirection), 'column'); // side rail
assert.equal(await B.page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
step('computer: logged in, data arrived, the photo only when shown, own theme kept');

// an idle sync only asks for the revision number
const reads = fake.db.dataReads;
assert.equal(await run(A), null); assert.equal(await run(B), null);
assert.equal(fake.db.dataReads, reads);
step('idle sync downloads nothing but the revision number');

// 3. edit on the computer -> phone; delete on the phone -> computer
await B.page.getByRole('button', { name: /Kaydı düzenle/ }).first().click();
await sheet(B).getByLabel('Çözülen').fill('30');
await sheet(B).getByLabel('Doğru').fill('24');
await sheet(B).getByRole('button', { name: 'Kaydet' }).click();
await B.page.getByText('Kayıt güncellendi').waitFor();
assert.equal(await run(B), null);
assert.equal(await run(A), null);
assert.equal((await st(A)).logs[0].solved, 30);
await A.page.locator('.ring-text b', { hasText: '30' }).waitFor();
await A.page.getByRole('button', { name: /Kaydı düzenle/ }).first().click();
await sheet(A).getByRole('button', { name: 'Sil' }).click();
await sheet(A).getByRole('button', { name: 'Sil' }).click();
await A.page.getByText('Kayıt silindi').waitFor();
await run(A); await run(B);
assert.equal((await st(B)).logs.length, 0);
step('a log edited on the computer shows on the phone; deleted on the phone, gone on the computer');

// 4. both offline, different changes: nothing is lost
await A.ctx.setOffline(true); await B.ctx.setOffline(true);
await A.page.evaluate(() => Store.update((s) => { s.goals['2026-12-14'] = 320; }));
await B.page.evaluate(() => Store.update((s) => { s.logs.push({ id: 'l2', date: S.today(), topicId: 'fiz-11-1-1', solved: 12, correct: 10, wrong: 2 }); }));
assert.match(await run(A), /fetch|network/i);
assert.equal(await A.page.evaluate(() => Sync.session().error), 'İnternet yok; bağlanınca eşitlenir.');
await A.ctx.setOffline(false); await B.ctx.setOffline(false);
await run(A); await run(B); await run(A);
for (const d of [A, B]) {
  const s = await st(d);
  assert.equal(s.goals['2026-12-14'], 320, d.name);
  assert.deepEqual(s.logs.map((l) => l.id), ['l2'], d.name);
}
step('offline on both devices: both changes kept after reconnecting');

// 5. the same thing changed on both: the later change wins
await A.page.evaluate(() => Store.update((s) => { s.settings.examDate = '2028-06-19'; }));
await B.page.waitForTimeout(5);
await B.page.evaluate(() => Store.update((s) => { s.settings.examDate = '2028-06-20'; }));
await run(A); await run(B); await run(A);
assert.equal((await st(A)).settings.examDate, '2028-06-20');
assert.equal((await st(B)).settings.examDate, '2028-06-20');
step('same setting changed on both: the later change wins everywhere');

// 6. a photo replaced and then the error deleted: old files are removed from the cloud
const PNG2 = PNG.replace('ZmFrZS', 'bmV3IH');
await B.page.evaluate(async (png) => { await Store.putPhoto('e1', png); Store.update(() => {}); }, PNG2);
await run(B); await run(A);
assert.equal(await A.page.evaluate(() => Store.getPhoto('e1')), PNG2);
await A.page.waitForTimeout(100);
assert.equal(Object.keys(fake.db.files).length, 1);
await A.page.evaluate(async () => { await Store.delPhoto('e1'); Store.update((s) => { s.errors = []; }); });
await run(A); await run(B);
assert.equal((await st(B)).errors.length, 0);
assert.equal(await B.page.evaluate(() => Store.getPhoto('e1')), undefined);
await B.page.waitForTimeout(100);
assert.equal(Object.keys(fake.db.files).length, 0);
step('photo replaced on one device arrives on the other; deleted error removes the photo everywhere');

// 7. expired session renews itself; a change is pushed by itself a few seconds later
for (const k of Object.keys(fake.db.tokens)) delete fake.db.tokens[k];
await A.page.evaluate(() => Store.update((s) => { s.goals['2026-12-21'] = 330; }));
await A.page.waitForFunction(() => !Sync.running && Sync.session().last && !Sync.session().error && JSON.parse(localStorage.getItem('koc.sync.meta'))['goal/2026-12-21'], null, { timeout: 10000 });
await A.page.waitForTimeout(4000);
await run(B);
assert.equal((await st(B)).goals['2026-12-21'], 330);
step('expired token refreshed; a change syncs by itself');

// 8. wrong password and an existing e-mail are explained; no data on that device
const C = await device('tablet', devices['iPad Mini']);
await login(C, 'ogrenci@example.com', 'yanlis-parola');
await sheet(C).getByText('E-posta ya da parola yanlış.').waitFor();
await closeSheets(C);
await login(C, 'ogrenci@example.com', 'baska-parola', true, INVITE);
await sheet(C).getByText('Bu e-posta ile zaten bir hesap var').waitFor();
await closeSheets(C);
assert.equal((await st(C)).logs.length, 0);
assert.equal(await C.page.evaluate(() => Sync.loggedIn()), false);
step('tablet: wrong password and taken e-mail are explained, nothing is loaded');

// 8b. photo space: over the limit a new photo stays on the device, the rest still syncs; "Yer aç" frees space
await A.page.evaluate(async (png) => {
  const today = S.today();
  await Store.putPhoto('e2', png);
  Store.update((s) => { s.errors.push({ id: 'e2', created: '2026-10-01', origin: 'manual', topicId: 'mat-11-1-1', reason: 'kavram', hasPhoto: true, ...S.newErrorSchedule('2026-10-01'), status: 'bitti', closed: '2026-10-22' }); });
}, PNG);
await run(A);
assert.equal(Object.keys(fake.db.files).length, 1);
fake.db.quota = Object.values(fake.db.files).reduce((a, b) => a + b.length, 0); // full
await A.page.evaluate(async (png) => {
  await Store.putPhoto('e3', png);
  Store.update((s) => { s.errors.push({ id: 'e3', created: S.today(), origin: 'manual', topicId: 'kim-11-1-1', reason: 'islem', hasPhoto: true, ...S.newErrorSchedule(S.today()) }); });
}, PNG2);
assert.equal(await run(A), null);
assert.equal(await A.page.evaluate(() => Sync.session().quota), true);
await run(B);
assert.deepEqual((await st(B)).errors.map((e) => e.id).sort(), ['e2', 'e3']);
assert.deepEqual(await B.page.evaluate(() => Object.keys(Store.photoIdx()).sort()), ['e2']);
await A.page.getByRole('button', { name: 'Ayarlar ve yedek' }).click();
await sheet(A).getByText('Fotoğraf alanın doldu').waitFor();
await shot(A, '3-photo-space');
await sheet(A).getByRole('button', { name: 'Yer aç' }).click();
await sheet(A).getByRole('checkbox').check();
await sheet(A).getByRole('button', { name: 'Seçilen 1 fotoğrafı sil' }).click();
await sheet(A).getByRole('button', { name: 'Sil' }).click();
await A.page.getByText('1 fotoğraf silindi.').waitFor();
await closeSheets(A);
await run(A);
assert.equal(await A.page.evaluate(() => Sync.session().quota), false);
assert.deepEqual(Object.keys(fake.db.files).map((p) => p.split('/')[1].split('-')[0]), ['e3']);
await run(B);
assert.deepEqual(await B.page.evaluate(() => Object.keys(Store.photoIdx()).sort()), ['e3']);
assert.equal((await st(B)).errors.find((e) => e.id === 'e2').hasPhoto, false);
fake.db.quota = Infinity;
step('photo space full: the new photo waits on the device; "Yer aç" deletes a finished question\'s photo, then it uploads');

// 9. log out keeps the data; deleting the account empties the cloud
await A.page.getByRole('button', { name: 'Ayarlar ve yedek' }).click();
await sheet(A).getByRole('button', { name: 'Çıkış yap', exact: true }).click();
await sheet(A).getByRole('button', { name: 'Çıkış yap', exact: true }).click();
await A.page.getByText('Çıkış yapıldı.').waitFor();
assert.equal((await st(A)).logs.length, 1);
assert.equal(await A.page.evaluate(() => localStorage.getItem('koc.sync')), null);
assert.equal(await A.page.evaluate(() => Store.getPhoto('e3')), PNG2);
await closeSheets(A);
await B.page.getByRole('button', { name: 'Ayarlar ve yedek' }).click();
await sheet(B).getByText('Başka seçenekler').click();
await sheet(B).getByRole('button', { name: 'Bulut hesabını sil' }).click();
await sheet(B).getByRole('button', { name: 'Devam' }).click();
await sheet(B).getByRole('button', { name: 'Hesabı sil' }).click();
await B.page.getByText('Bulut hesabı silindi.').waitFor();
assert.deepEqual(fake.db.vault, {});
assert.deepEqual(fake.db.users, {});
assert.deepEqual(fake.db.files, {});
assert.equal((await st(B)).logs.length, 1);
step('log out keeps the data here; deleting the account empties the cloud');

assert.deepEqual(problems, [], 'console errors: ' + problems.join('\n'));
step('no console errors');
await browser.close();
await site.close(); await fake.close();
console.log('\nsync test passed');
