// Unit tests for js/merge.js (sync between devices). Run: node tests/merge.test.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const M = require('../js/merge.js');

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };

const state = () => ({
  schemaVersion: 3,
  settings: { examDate: '2028-06-17', grade: 11, theme: { color: 'okyanus', mode: 'koyu' }, lastBackup: '2026-12-01', plan: { minutes: [60] } },
  topics: { 'mat-11-1-1': { school: true } },
  logs: [{ id: 'b', date: '2026-12-07', topicId: 'mat-11-1-1', solved: 20, correct: 15, wrong: 5 }, { id: 'a', date: '2026-12-06', topicId: 'fiz-11-1-1', solved: 10, correct: 8, wrong: 2 }],
  program: { '2026-12-07': [{ id: 'x', day: 0, kind: 'soru', topicId: 'mat-11-1-1' }] },
  errors: [{ id: 'e1', topicId: 'mat-11-1-1', reason: 'kavram', hasPhoto: true, difficulty: 4 }],
  denemeler: [],
  reviews: { '2026-11-30': { note: 'iyi' } },
  goals: { '2026-12-07': 300 },
  groups: { 'g-1': { secret: 's', name: 'Sayısalcılar', me: 'Ali', at: '2026-12-01T10:00:00.000Z' } },
});

test('explode/implode round trip keeps the state, array order and device-only settings', () => {
  const st = state();
  const map = M.explode(st, { e1: 'h1' });
  assert.ok(map['log/a'] && map['week/2026-12-07'] && map['set/grade'] === 11 && map['photo/e1'] === 'h1');
  assert.equal(map['group/g-1'].name, 'Sayısalcılar');
  assert.equal(map['set/theme'], undefined);
  assert.equal(map['set/lastBackup'], undefined);
  const { state: back, photos } = M.implode(map, st);
  assert.deepEqual(back, st);
  assert.deepEqual(photos, { e1: 'h1' });
  // another device keeps its own theme
  const other = { schemaVersion: 3, settings: { theme: { color: 'lavanta', mode: 'acik' } }, logs: [], errors: [], denemeler: [] };
  const { state: there } = M.implode(map, other);
  assert.deepEqual(there.settings.theme, { color: 'lavanta', mode: 'acik' });
  assert.equal(there.settings.lastBackup, undefined);
  assert.deepEqual(there.logs.map((l) => l.id), ['a', 'b']); // new records in key order
});

test('track: first time u = 1; later changes and deletions get a new time', () => {
  const st = state();
  let { meta } = M.track({}, M.explode(st), 1000);
  assert.ok(Object.values(meta).every((m) => m.u === 1));
  st.logs[0].solved = 25;
  st.logs.pop();
  const t = M.track(meta, M.explode(st), 5000);
  assert.equal(t.changed, true);
  assert.equal(t.meta['log/b'].u, 5000);
  assert.deepEqual(t.meta['log/a'], { u: 5000, d: 1 });
  assert.equal(t.meta['set/grade'].u, 1);
  assert.equal(M.track(t.meta, M.explode(st), 6000).changed, false);
  // old tombstones are dropped after 180 days
  const later = M.track(t.meta, M.explode(st), 5000 + 181 * 864e5);
  assert.equal(later.meta['log/a'], undefined);
});

test('merge: the newer side wins per record, nothing else is lost', () => {
  const phone = state();
  let pm = M.track({}, M.explode(phone), 0).meta;
  // phone uploads first
  let r = M.merge(pm, M.explode(phone), {});
  assert.equal(r.remoteChanged, true);
  assert.equal(r.localChanged, false);
  const cloud = r.recs;

  // a new computer with only defaults logs in: the cloud copy wins the ties
  const pc = { schemaVersion: 3, settings: { examDate: '2028-06-20', grade: 11, theme: { color: 'yaprak', mode: 'acik' } }, topics: {}, logs: [], program: {}, errors: [], denemeler: [], reviews: {}, goals: {} };
  const pcm = M.track({}, M.explode(pc), 0).meta;
  r = M.merge(pcm, M.explode(pc), cloud);
  assert.equal(r.localChanged, true);
  assert.equal(r.remoteChanged, false);
  const { state: pcState } = M.implode(r.map, pc);
  assert.equal(pcState.settings.examDate, '2028-06-17');
  assert.equal(pcState.logs.length, 2);
  assert.deepEqual(pcState.settings.theme, { color: 'yaprak', mode: 'acik' });

  // both edit offline: phone edits log b, computer deletes log a and adds a goal
  const pcMap = { ...r.map };
  let pcMeta = r.meta;
  delete pcMap['log/a']; pcMap['goal/2026-12-14'] = 320;
  pcMeta = M.track(pcMeta, pcMap, 2000).meta;
  const phoneMap = M.explode(phone);
  phoneMap['log/b'] = { ...phoneMap['log/b'], solved: 30 };
  pm = M.track(pm, phoneMap, 3000).meta;

  const fromPc = M.merge(pcMeta, pcMap, cloud);
  assert.equal(fromPc.remoteChanged, true);
  const cloud2 = fromPc.recs;
  const fromPhone = M.merge(pm, phoneMap, cloud2);
  assert.equal(fromPhone.localChanged, true);
  assert.equal(fromPhone.remoteChanged, true);
  assert.equal(fromPhone.map['log/a'], undefined);
  assert.equal(fromPhone.map['goal/2026-12-14'], 320);
  assert.equal(fromPhone.map['log/b'].solved, 30);
  // and back on the computer
  const back = M.merge(fromPc.meta, fromPc.map, fromPhone.recs);
  assert.equal(back.map['log/b'].solved, 30);
  assert.equal(back.remoteChanged, false);
  assert.equal(M.merge(back.meta, back.map, fromPhone.recs).localChanged, false);
});

test('merge: the same record changed on both: the later change wins', () => {
  const meta = { 'log/b': { u: 5000, h: M.hash({ id: 'b', solved: 1 }) } };
  const map = { 'log/b': { id: 'b', solved: 1 } };
  const r1 = M.merge(meta, map, { 'log/b': { u: 4000, v: { id: 'b', solved: 2 } } });
  assert.equal(r1.map['log/b'].solved, 1);
  assert.equal(r1.remoteChanged, true);
  const r2 = M.merge(meta, map, { 'log/b': { u: 6000, v: { id: 'b', solved: 2 } } });
  assert.equal(r2.map['log/b'].solved, 2);
  assert.equal(r2.localChanged, true);
  // a tombstone for a record this device never had changes nothing here
  const r3 = M.merge({}, {}, { 'log/z': { u: 7000, d: 1 } });
  assert.equal(r3.localChanged, false);
  assert.deepEqual(r3.meta['log/z'], { u: 7000, d: 1 });
});

console.log(`\n${n} tests passed`);
