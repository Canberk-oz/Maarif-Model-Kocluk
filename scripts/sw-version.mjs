// Sets sw.js VERSION from a hash of every cached file, so any change reaches phones.
// Run after changing any app file: node scripts/sw-version.mjs   (tests/sw-list.test.mjs checks it)
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../', import.meta.url);
export const shellList = (sw) => JSON.parse('[' + sw.match(/const SHELL = \[([\s\S]*?)\];/)[1].replace(/'/g, '"').replace(/,\s*$/, '') + ']');
export const shellHash = (sw) => {
  const h = createHash('sha256');
  for (const f of shellList(sw).filter((f) => f !== './')) h.update(f).update(readFileSync(new URL(f, root)));
  return h.digest('hex').slice(0, 10);
};
if (import.meta.url === `file://${process.argv[1]}`) {
  const path = new URL('sw.js', root);
  const sw = readFileSync(path, 'utf8');
  const next = sw.replace(/const VERSION = '[^']*';/, `const VERSION = 'koc-${shellHash(sw)}';`);
  writeFileSync(path, next);
  console.log(next.match(/const VERSION = '[^']*';/)[0]);
}
