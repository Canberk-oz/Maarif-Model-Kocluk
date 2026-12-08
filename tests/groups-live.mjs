// Live group check against the real Supabase project, with three throwaway accounts that are deleted at the end.
// Needs a Management API token for api.supabase.com (tests/live-seed.mjs). Run: node tests/groups-live.mjs [screenshot-dir]
//   Ali (phone) runs the group, Bora (computer) and Cem (phone) join with the invite; Cem is removed again.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { serve } from './serve.mjs';
import { sql, seedGroup, testEmail, leftovers } from './live-seed.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const shots = process.argv[2];
if (shots) mkdirSync(shots, { recursive: true });
const step = (msg) => console.log('ok -', msg);
const site = await serve();
const browser = await chromium.launch();
const problems = [];
const devs = [];
const seed = seedGroup();
const cfg = await (await fetch(site.url + 'js/config.js')).text();
const API = cfg.match(/url: '([^']+)'/)[1], KEY = cfg.match(/key: '([^']+)'/)[1];

async function device(name, opts) {
  const ctx = await browser.newContext({ ...opts, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`${name}: ${m.text()}`); });
  await page.goto(site.url + 'index.html');
  await page.locator('.greet').waitFor();
  const d = { ctx, page, name, email: testEmail(), pass: randomBytes(12).toString('base64url') };
  devs.push(d);
  return d;
}
const sheet = (d) => d.page.locator('.sheet').last();
const shot = async (d, n) => { if (shots) await d.page.screenshot({ path: `${shots}/${n}.png` }); };
const openGroup = async (d) => { await d.page.goto(site.url + 'index.html#/grup'); await d.page.reload(); await d.page.locator('main h1').first().waitFor(); };
// sign up from an invite link, as a friend would
const signUp = async (d, code, nick) => {
  await d.page.goto(`${site.url}index.html#/grup?davet=${code}`);
  await d.page.getByRole('button', { name: 'Davetle hesap aç' }).click();
  const s = sheet(d);
  assert.equal(await s.getByLabel('Davet kodu').inputValue(), code);
  await s.getByLabel('E-posta').fill(d.email);
  await s.getByLabel('Parola', { exact: true }).fill(d.pass);
  await s.getByLabel('Parola (tekrar)').fill(d.pass);
  await s.getByLabel('Grupta görünecek adın').fill(nick);
  await s.locator('button[type=submit]').click();
  await d.page.getByText('Hesap oluşturuldu. Gruba katıldın.').waitFor({ timeout: 40000 });
  d.uid = await d.page.evaluate(() => Sync.uid());
};
const call = (d, path, opts) => d.page.evaluate(([p, o]) => Sync.authed(p, o).then((r) => ({ ok: true, r }), (e) => ({ ok: false, status: e.status, msg: e.message })), [path, opts]);
const until = async (fn, what, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await new Promise((r) => setTimeout(r, 500)); } throw new Error('timed out: ' + what); };

try {
  // 1. no account without a valid invite
  for (const [data, msg] of [[undefined, 'Hesap açmak için davet kodu gerekli.'], [{ invite: seed.gid + '.wrong' }, 'Davet kodu geçersiz.']]) {
    const res = await fetch(API + '/auth/v1/signup', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: testEmail(), password: randomBytes(16).toString('hex'), data }) });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).msg, msg);
  }
  assert.equal(+leftovers().users, 1); // only the seed
  step('sign-up without an invite or with a wrong one is refused by the server');

  // 2. Ali signs up with the seed invite; the seed group disappears; Ali makes a group
  const A = await device('ali-phone', devices['Pixel 7']);
  await signUp(A, seed.code, 'Ali');
  await A.page.getByRole('heading', { name: 'Üyeler (1)' }).waitFor({ timeout: 20000 });
  seed.remove();
  await openGroup(A);
  await A.page.getByText('grubu artık yok').waitFor();
  const createForm = A.page.locator('form', { has: A.page.getByRole('heading', { name: 'Grup kur' }) });
  await createForm.getByLabel('Grubun adı').fill('Test grubu');
  assert.equal(await createForm.getByLabel('Grupta görünecek adın').inputValue(), 'Ali');
  await createForm.getByRole('button', { name: 'Grup kur' }).click();
  await A.page.getByRole('heading', { name: 'Test grubu' }).waitFor({ timeout: 20000 });
  await A.page.getByRole('heading', { name: 'Üyeler (1)' }).waitFor({ timeout: 20000 });
  const code = await A.page.getByLabel('Grubun davet kodu').inputValue();
  const gid = code.split('.')[0];
  const [g] = sql(`select name_enc, join_hash from public.groups where id = '${gid}'`);
  assert.ok(g.name_enc.startsWith('e1:') && !g.name_enc.includes('Test') && !code.includes(g.join_hash));
  step('Ali: account with the invite, the old group gone, own group made; the server cannot read its name');

  // 3. Bora (computer) and Cem (phone) join with the link
  const B = await device('bora-computer', { viewport: { width: 1280, height: 860 } });
  await signUp(B, code, 'Bora');
  await B.page.getByRole('heading', { name: 'Test grubu' }).waitFor({ timeout: 20000 });
  const C = await device('cem-phone', devices['Pixel 7']);
  await signUp(C, code, 'Cem');
  await openGroup(A);
  await A.page.getByRole('heading', { name: 'Üyeler (3)' }).waitFor({ timeout: 20000 });
  step('Bora and Cem joined from the invite link');

  // 4. the goal: only the owner sets it; done shows as ✓ with no numbers
  await A.page.getByRole('button', { name: 'Hedef koy' }).click();
  await sheet(A).getByLabel('Bu hafta herkes kaç soru çözsün?').fill('5');
  await sheet(A).getByRole('button', { name: 'Kaydet' }).click();
  await A.page.getByText('5 soru').waitFor({ timeout: 20000 });
  await A.page.getByText('Sen: 0 / 5').waitFor();
  const week = await A.page.evaluate(() => S.weekStart(S.today()));
  const bad = await call(B, '/rest/v1/challenges', { method: 'POST', body: { group_id: gid, week: S_addDays(week), target: 1 } });
  assert.equal(bad.ok, false);
  await openGroup(B);
  await B.page.getByText('Tamamlayanlar: henüz kimse').waitFor({ timeout: 20000 });
  await B.page.evaluate(() => Store.update((s) => { s.logs.push({ id: 'gl1', date: S.today(), topicId: 'mat-11-1-1', solved: 6, correct: 5, wrong: 1 }); }));
  await B.page.getByText('Grubun haftalık hedefini tamamladın ✓').waitFor({ timeout: 20000 });
  const done = sql(`select * from public.challenge_done where group_id = '${gid}'`);
  assert.equal(done.length, 1);
  assert.deepEqual(Object.keys(done[0]).sort(), ['challenge_id', 'done_at', 'group_id', 'user_id']);
  await openGroup(A);
  await A.page.getByText('Tamamlayanlar: Bora ✓').waitFor({ timeout: 20000 });
  assert.doesNotMatch(await A.page.locator('.goal').textContent(), /\b6\b/);
  await shot(A, 'group-phone');
  assert.ok(await A.page.evaluate(() => { const i = document.querySelector('.invite .code'), c = i.closest('.card'); return i.getBoundingClientRect().right <= c.getBoundingClientRect().right + 0.5 && document.documentElement.scrollWidth === innerWidth; }), 'invite field fits on the phone');
  step('goal: only Ali can set it; Bora reached it and shows as "Bora ✓", no numbers anywhere');

  // 5. Bora asks from the error notebook with a photo; Ali answers with a photo; Bora: Anladım
  const photo = await B.page.screenshot({ clip: { x: 0, y: 0, width: 600, height: 400 } });
  const answerPhoto = await A.page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 300 } });
  await B.page.evaluate(async (b64) => {
    const url = await U.resizeImage(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'q.png', { type: 'image/png' }));
    await Store.putPhoto('ge1', url);
    Store.update((s) => { s.errors.push({ id: 'ge1', created: S.today(), origin: 'manual', topicId: 'fiz-11-1-1', reason: 'kavram', note: 'Gizli not: vektör', hasPhoto: true, ...S.newErrorSchedule(S.today()) }); });
  }, photo.toString('base64'));
  await B.page.goto(site.url + 'index.html#/hatalar');
  await B.page.getByRole('tab', { name: /Açık/ }).click();
  await B.page.getByRole('button', { name: 'Gruba sor' }).click();
  await sheet(B).locator('.photo-preview img').waitFor();
  assert.equal(await sheet(B).getByLabel('Açıklama').inputValue(), 'Gizli not: vektör');
  await sheet(B).getByRole('button', { name: 'Gönder' }).click();
  await B.page.getByText('Soru gruba gönderildi.').waitFor({ timeout: 20000 });
  const [q] = sql(`select id, body_enc, photo from public.questions where group_id = '${gid}'`);
  assert.ok(q.body_enc.startsWith('e1:') && !q.body_enc.includes('vektör') && q.photo.startsWith(`g/${gid}/q/${q.id}_`));
  const raw = await B.page.evaluate((p) => Sync.authed('/storage/v1/object/authenticated/photos/' + p, { raw: true }).then((b) => new TextDecoder('latin1').decode(b.slice(0, 4000))), q.photo);
  assert.ok(!raw.includes('data:image') && !raw.includes('WEBP'));
  step('Bora asked from the error notebook with the photo; text and photo are ciphertext on the server');

  await openGroup(A);
  await A.page.getByText('Gizli not: vektör').waitFor({ timeout: 20000 });
  await A.page.locator('.gq img.gphoto[src^="data:image"]').waitFor({ timeout: 20000 });
  await A.page.getByRole('button', { name: 'Cevapla' }).click();
  await sheet(A).locator('input[type=file]').setInputFiles({ name: 'cevap.png', mimeType: 'image/png', buffer: answerPhoto });
  await sheet(A).locator('.photo-preview img').waitFor();
  await sheet(A).getByLabel('Çözüm').fill('Bileşenlere ayır, sonra topla.');
  await sheet(A).getByRole('button', { name: 'Gönder' }).click();
  await A.page.getByText('Cevabın gönderildi.').waitFor({ timeout: 20000 });
  await B.page.evaluate(() => Groups.poll());
  assert.equal(await B.page.locator('#group-btn .hbadge').textContent(), '1');
  await openGroup(B);
  await B.page.getByText('Bileşenlere ayır, sonra topla.').waitFor({ timeout: 20000 });
  await until(async () => (await B.page.locator('.answers img.gphoto[src^="data:image"]').count()) === 1, 'answer photo');
  await until(() => B.page.locator('#group-btn .hbadge').isHidden(), 'badge cleared after opening the group');
  await shot(B, 'group-computer');
  await B.page.getByRole('button', { name: 'Anladım ✓' }).click();
  await B.page.getByText('Harika! Soru çözülenlere taşındı.').waitFor({ timeout: 20000 });
  await B.page.getByText('Çözülenler (1)').waitFor({ timeout: 20000 });
  assert.equal(+sql(`select count(*) from storage.objects where bucket_id = 'photos' and name like 'g/${gid}/%'`)[0].count, 2);
  step('Ali answered with text and a photo; Bora saw the badge, the answer, and marked "Anladım"');

  // 6. Cem is removed and can read nothing any more
  await openGroup(A);
  await A.page.locator('.members li', { hasText: 'Cem' }).getByRole('button', { name: 'Çıkar' }).click();
  await sheet(A).getByRole('button', { name: 'Çıkar' }).click();
  await A.page.getByRole('heading', { name: 'Üyeler (2)' }).waitFor({ timeout: 20000 });
  for (const t of ['groups?id=eq.', 'questions?group_id=eq.', 'answers?group_id=eq.', 'challenge_done?group_id=eq.', 'group_members?group_id=eq.']) {
    const r = await call(C, `/rest/v1/${t}${gid}&select=*`, {});
    assert.deepEqual(r.r, [], t);
  }
  const img = await call(C, '/storage/v1/object/authenticated/photos/' + q.photo, { raw: true });
  assert.equal(img.ok, false);
  const ask = await call(C, '/rest/v1/questions', { method: 'POST', body: { group_id: gid, body_enc: 'e1:x' } });
  assert.equal(ask.ok, false);
  await openGroup(C);
  await C.page.getByText('gruptan çıkarıldın').waitFor({ timeout: 20000 });
  step('Cem removed: cannot read the group, its questions, answers, members or photos, nor ask');

  // 7. photos expire 30 days after "Anladım": the next visit removes the files, the text stays
  sql(`update public.questions set closed_at = now() - interval '31 days' where id = '${q.id}'`);
  await openGroup(A);
  await until(() => +sql(`select count(*) from storage.objects where bucket_id = 'photos' and name like 'g/${gid}/%'`)[0].count === 0, 'expired files removed');
  const [after] = sql(`select photo, photo_gone from public.questions where id = '${q.id}'`);
  assert.deepEqual([after.photo, after.photo_gone], [null, true]);
  await openGroup(A);
  await A.page.getByText('Çözülenler (1)').click();
  await A.page.getByText('Fotoğrafın süresi doldu.').first().waitFor({ timeout: 20000 });
  await A.page.getByText('Gizli not: vektör').waitFor();
  step('expired photos removed from storage; the question and answer text stay');

  // 8. Ali deletes the group; everyone deletes their account
  await A.page.getByRole('button', { name: 'Grubu sil' }).click();
  await sheet(A).getByRole('button', { name: 'Devam' }).click();
  await sheet(A).getByRole('button', { name: 'Grubu sil' }).click();
  await A.page.getByText('Grup silindi.').waitFor({ timeout: 20000 });
  assert.equal(+sql(`select count(*) from public.groups where id = '${gid}'`)[0].count, 0);
  for (const d of devs) assert.equal(await d.page.evaluate(() => Sync.deleteAccount().then(() => 'ok', (e) => e.message)), 'ok', d.name);
  step('group deleted; all three accounts deleted from the app');
  assert.deepEqual(problems, [], 'console errors: ' + problems.join('\n'));
} catch (e) {
  console.error('FAILED:', e.message.split('\n').slice(0, 3).join('\n'));
  for (const d of devs) {
    const r = await d.page.evaluate(() => (Sync.loggedIn() ? Sync.deleteAccount().then(() => 'deleted', (x) => 'not deleted: ' + x.message) : null)).catch(() => null);
    if (r) console.error(`cleanup ${d.name}:`, r);
  }
  process.exitCode = 1;
} finally {
  try { seed.remove(); } catch (e) { console.error('seed cleanup:', e.message); }
  const left = leftovers();
  console.log('left of test accounts in the database:', left);
  if ([left.users, left.rows, left.groups, left.files].some((x) => +x)) process.exitCode = 1;
  else step('nothing of the test accounts is left in the database');
  await browser.close();
  await site.close();
}
if (!process.exitCode) console.log('\nlive group test passed');

function S_addDays(iso) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 7); return d.toISOString().slice(0, 10); }
