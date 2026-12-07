// Live sync check against the real Supabase project in js/config.js, with a throwaway account that deletes
// itself at the end ("Bulut hesabını sil"). Run: node tests/sync-live.mjs
// Optional: SUPABASE_CHECK=1 also checks the database through the Management API (needs a token for api.supabase.com).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { serve } from './serve.mjs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const step = (msg) => console.log('ok -', msg);
const cfg = readFileSync(new URL('../js/config.js', import.meta.url), 'utf8');
const ref = (cfg.match(/https:\/\/([a-z0-9]+)\.supabase\.co/) || [])[1];
assert.ok(ref, 'js/config.js has no Supabase project');

// SQL through the Management API (curl goes through this machine's proxy)
const sql = (query) => JSON.parse(execFileSync('curl', ['-s', '-X', 'POST', `https://api.supabase.com/v1/projects/${ref}/database/query`,
  '-H', 'Content-Type: application/json', '--data-binary', JSON.stringify({ query })]).toString());
const check = process.env.SUPABASE_CHECK === '1';

const site = await serve();
const browser = await chromium.launch();
const problems = [];
const email = `test-${randomBytes(4).toString('hex')}@calismakocu-test.dev`;
const pass = randomBytes(12).toString('base64url');

async function device(name, opts) {
  const ctx = await browser.newContext({ ...opts, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name}: ${m.text()}`); });
  await page.goto(site.url + 'index.html');
  await page.locator('.greet').waitFor();
  devs.push(page);
  return { ctx, page, name };
}
const sheet = (d) => d.page.locator('.sheet').last();
const st = (d) => d.page.evaluate(() => Store.state);
const run = (d) => d.page.evaluate(() => Sync.run().then(() => null, (e) => e.message));
const login = async (d, create) => {
  await d.page.getByRole('button', { name: 'Ayarlar ve yedek' }).click();
  await sheet(d).getByRole('button', { name: create ? 'Hesap oluştur' : 'Giriş yap' }).click();
  await sheet(d).getByLabel('E-posta').fill(email);
  await sheet(d).getByLabel('Parola', { exact: true }).fill(pass);
  if (create) await sheet(d).getByLabel('Parola (tekrar)').fill(pass);
  await sheet(d).locator('button[type=submit]').click();
};
const PNG = 'data:image/jpeg;base64,' + Buffer.from('live photo bytes '.repeat(40)).toString('base64');
let uid = null;
const devs = [];

try {
  const A = await device('phone', devices['Pixel 7']);
  await A.page.evaluate(async (png) => {
    const today = S.today();
    await Store.putPhoto('e1', png);
    Store.update((s) => {
      s.logs.push({ id: 'l1', date: today, topicId: 'mat-11-1-1', solved: 20, correct: 15, wrong: 5 });
      s.errors.push({ id: 'e1', created: today, origin: 'manual', topicId: 'mat-11-1-1', reason: 'islem', source: 'Canlı test kitabı', hasPhoto: true, difficulty: 3, ...S.newErrorSchedule(today) });
    });
  }, PNG);
  await login(A, true);
  await A.page.getByText(/Hesap oluşturuldu\./).waitFor({ timeout: 30000 });
  assert.equal(await A.page.evaluate(() => Sync.session().error), null, 'sync error on the phone');
  uid = await A.page.evaluate(() => JSON.parse(localStorage.getItem('koc.sync')).uid);
  step(`phone: test account created and data uploaded (${email})`);

  if (check) {
    const [row] = sql(`select rev, left(data, 3) as tag, length(data) as len, position('Canlı' in data) as plain from public.vault where user_id = '${uid}'`);
    assert.ok(row && row.rev >= 1 && row.tag === 'g1:' && row.plain === 0, JSON.stringify(row));
    const files = sql(`select name from storage.objects where bucket_id = 'photos' and name like '${uid}/%'`);
    assert.equal(files.length, 1);
    step('database: one encrypted row and one photo file for the account');
  }

  const B = await device('computer', { viewport: { width: 1280, height: 800 } });
  await login(B, false);
  await B.page.getByText('Giriş yapıldı. Veriler eşitlendi.').waitFor({ timeout: 30000 });
  let b = await st(B);
  assert.equal(b.logs.length, 1);
  assert.equal(b.errors[0].difficulty, 3);
  assert.equal(await B.page.evaluate(() => Store.getPhoto('e1')), PNG);
  step('computer: logged in, data and photo arrived from the real server');

  await B.page.evaluate(() => Store.update((s) => { s.logs[0].solved = 25; }));
  assert.equal(await run(B), null);
  assert.equal(await run(A), null);
  assert.equal((await st(A)).logs[0].solved, 25);
  step('an edit on the computer reached the phone');

  await B.page.keyboard.press('Escape').catch(() => {});
  await B.page.getByRole('button', { name: 'Ayarlar ve yedek' }).click().catch(() => {});
  await sheet(B).getByText('Başka seçenekler').click();
  await sheet(B).getByRole('button', { name: 'Bulut hesabını sil' }).click();
  await sheet(B).getByRole('button', { name: 'Devam' }).click();
  await sheet(B).getByRole('button', { name: 'Hesabı sil' }).click();
  await B.page.getByText('Bulut hesabı silindi.').waitFor({ timeout: 30000 });
  step('test account deleted from the app');
  assert.deepEqual(problems, [], 'console errors: ' + problems.join('\n'));
} catch (e) {
  console.error('FAILED:', e.message.split('\n')[0]);
  // remove the test account even after a failure, through any device still logged in
  for (const p of devs) {
    const done = await p.evaluate(() => (Sync.loggedIn() ? Sync.deleteAccount().then(() => 'deleted', (x) => 'not deleted: ' + x.message) : null)).catch(() => null);
    if (done) { console.error('cleanup:', done); break; }
  }
  process.exitCode = 1;
} finally {
  if (check && uid) {
    const left = sql(`select (select count(*) from auth.users where id = '${uid}') as users, (select count(*) from public.vault where user_id = '${uid}') as rows,
      (select count(*) from storage.objects where bucket_id = 'photos' and name like '${uid}/%') as files`)[0];
    console.log('left in the database for the test account:', left);
    assert.deepEqual([+left.users, +left.rows, +left.files], [0, 0, 0]);
    step('nothing of the test account is left in the database');
  }
  await browser.close();
  await site.close();
}
if (!process.exitCode) console.log('\nlive sync test passed');
