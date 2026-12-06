// The app opens without internet once it has been visited (service worker cache).
// Serves the repo over http (service workers do not run from file://), or uses SMOKE_URL.
// Run: node tests/offline.mjs
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');
const root = fileURLToPath(new URL('..', import.meta.url));
let server = null;
let url = process.env.SMOKE_URL;
if (!url) {
  const port = 8800 + Math.floor(Math.random() * 100);
  server = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1'], { cwd: root, stdio: 'ignore' });
  url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 50; i++) { try { await fetch(url); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
}
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.goto(url + '#/bugun');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  console.log('ok - service worker installed and controls the page');
  await page.evaluate(() => Store.update((s) => { s.logs.push({ id: 'off1', date: S.today(), topicId: Object.keys(U.topicIndex)[0], solved: 12, correct: 10, wrong: 2 }); }));

  await ctx.setOffline(true);
  await page.reload();
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  assert.match(await page.locator('.hero').textContent(), /12/);
  await page.goto(url + '#/istatistik');
  await page.locator('svg.heat').waitFor();
  console.log('ok - offline reload shows the app and its data');
  await ctx.setOffline(false);
  assert.deepEqual(problems, []);
  console.log('\noffline test passed');
} finally {
  await browser.close();
  if (server) server.kill();
}
