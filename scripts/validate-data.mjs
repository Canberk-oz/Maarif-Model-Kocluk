// Checks data/curriculum.js: schema, unique ids, sources, outcome numbering.
// Usage: node scripts/validate-data.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const file = fileURLToPath(new URL('../data/curriculum.js', import.meta.url));
const ctx = { window: {} };
vm.runInNewContext(readFileSync(file, 'utf8'), ctx);
const C = ctx.window.CURRICULUM;
const errors = [];
const err = (m) => errors.push(m);
const ids = new Set();
const uniq = (id, where) => { if (ids.has(id)) err(`duplicate id ${id} (${where})`); ids.add(id); };

if (!C || !Array.isArray(C.subjects)) throw new Error('CURRICULUM.subjects missing');
let topics = 0, outcomes = 0;
for (const s of C.subjects) {
  uniq(s.id, 'subject');
  if (!s.name) err(`subject ${s.id}: no name`);
  if (!s.source?.url?.startsWith('https://mufredat.meb.gov.tr/')) err(`subject ${s.id}: source must be an official MEB program URL`);
  if (!s.units?.length) err(`subject ${s.id}: no units`);
  for (const u of s.units) {
    uniq(u.id, 'unit');
    if (!(u.grade === 0 || (u.grade >= 9 && u.grade <= 12))) err(`unit ${u.id}: bad grade ${u.grade}`);
    if (!u.title) err(`unit ${u.id}: no title`);
    if (!u.topics?.length) err(`unit ${u.id}: no topics`);
    if (!u.exam || !('tyt' in u.exam) || !('ayt' in u.exam)) err(`unit ${u.id}: exam tags missing`);
    const nums = (u.outcomes || []).map((o) => +o.code.split('.').pop());
    nums.forEach((n, i) => { if (n !== i + 1) err(`unit ${u.id}: outcome numbering gap at ${u.outcomes[i].code}`); });
    for (const o of u.outcomes || []) {
      if (!/^[A-ZÇĞİÖŞÜ]{2,5}\.\d{1,2}\.\d+\.\d+$/.test(o.code)) err(`unit ${u.id}: bad outcome code ${o.code}`);
      if (!o.code.includes(`.${u.grade}.`)) err(`unit ${u.id}: outcome ${o.code} from another grade`);
      if (!o.text || o.text.length < 10) err(`unit ${u.id}: outcome ${o.code} has no text`);
      outcomes++;
    }
    for (const t of u.topics) {
      uniq(t.id, 'topic');
      if (!t.name || t.name.length < 3 || t.name.length > 140) err(`topic ${t.id}: bad name "${t.name}"`);
      if (/\s{2,}|^[^\p{L}\p{N}]/u.test(t.name)) err(`topic ${t.id}: messy name "${t.name}"`);
      topics++;
    }
  }
}
if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\n${errors.length} problem(s)`);
  process.exit(1);
}
console.log(`ok: ${C.subjects.length} subjects, ${topics} topics, ${outcomes} outcomes`);
