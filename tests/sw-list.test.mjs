// Checks that the service worker caches every file the page loads, and that its
// VERSION matches the files (so an update is never stuck behind the old cache).
// Run: node tests/sw-list.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { shellList, shellHash } from '../scripts/sw-version.mjs';

const root = new URL('../', import.meta.url);
const html = readFileSync(new URL('index.html', root), 'utf8');
const sw = readFileSync(new URL('sw.js', root), 'utf8');
const list = shellList(sw);
const linked = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
const manifest = JSON.parse(readFileSync(new URL('manifest.webmanifest', root), 'utf8'));
const needed = [...new Set([...linked, ...manifest.icons.map((i) => i.src)])];

for (const f of needed) assert.ok(list.includes(f), `${f} is loaded by the page but missing from SHELL in sw.js`);
for (const f of list) if (f !== './') assert.ok(existsSync(new URL(f, root)), `${f} is in SHELL but does not exist`);
console.log(`ok - ${needed.length} linked files are all cached (${list.length} in SHELL)`);
assert.equal(sw.match(/const VERSION = '([^']*)'/)[1], `koc-${shellHash(sw)}`, 'files changed: run node scripts/sw-version.mjs');
console.log('ok - VERSION matches the cached files');
