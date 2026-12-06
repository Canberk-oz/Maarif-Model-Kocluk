// Unit tests for js/planner.js ("Hazırla"). Run: node tests/planner.test.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const P = require('../js/planner.js');
const ctx = { window: {} };
for (const f of ['../data/curriculum.js', '../data/exam.js']) vm.runInNewContext(readFileSync(new URL(f, import.meta.url), 'utf8'), ctx);
const curriculum = ctx.window.CURRICULUM, exam = ctx.window.EXAM;
const subjectOf = {}, topics = {};
for (const s of curriculum.subjects) for (const u of s.units) for (const t of u.topics) { subjectOf[t.id] = s.id; topics[t.id] = { ...t, grade: u.grade }; }
const findTopic = (sid, name) => Object.keys(topics).find((id) => subjectOf[id] === sid && topics[id].name === name);

const WEEK = '2026-12-07'; // Monday
const blank = () => ({ settings: { grade: 11 }, topics: {}, logs: [], program: {}, errors: [], denemeler: [] });
const run = (state, prefs = null, today = WEEK, week = WEEK) => P.generate({ state, prefs, week, today, curriculum, exam });
const sid = (b) => b.subject || subjectOf[b.topicId];
const par = findTopic('tur', 'Paragrafta Anlam');

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };

test('respects the minutes of each day; the mock exam takes its day', () => {
  const prefs = P.prefs(null);
  const { blocks } = run(blank());
  assert.ok(blocks.length > 10);
  for (let d = 0; d < 7; d++) {
    const day = blocks.filter((b) => b.day === d);
    if (day.some((b) => b.kind === 'deneme')) { assert.equal(day.length, 1, 'the mock exam takes the whole day'); continue; }
    const used = day.reduce((a, b) => a + b.minutes, 0);
    assert.ok(used <= prefs.minutes[d], `day ${d}: ${used} > ${prefs.minutes[d]}`);
  }
});

test('existing blocks are kept and their time subtracted', () => {
  const st = blank();
  st.program[WEEK] = [{ id: 'a', day: 0, kind: 'konu', topicId: findTopic('mat', 'Sayı Kümeleri ve İşlem Özellikleri'), minutes: 60 }, { id: 'b', day: 0, kind: 'soru', topicId: null }];
  const mon = run(st).blocks.filter((b) => b.day === 0).reduce((a, b) => a + b.minutes, 0);
  assert.ok(mon <= 120 - 60 - 45, `monday got ${mon}`);
  // the mat block already on Monday keeps new mat blocks off that day
  assert.ok(!run(st).blocks.some((b) => b.day === 0 && sid(b) === 'mat'));
});

test('past days of the current week are not planned', () => {
  const { blocks } = run(blank(), null, '2026-12-09'); // Wednesday
  assert.ok(blocks.length > 0);
  assert.ok(blocks.every((b) => b.day >= 2));
});

test('mock exam on its day; error re-solves on the days they fall due', () => {
  const st = blank();
  st.errors = [
    { id: 'e1', status: 'acik', due: '2026-12-05', topicId: null }, // overdue -> Monday
    { id: 'e2', status: 'acik', due: '2026-12-10', topicId: null },
    { id: 'e3', status: 'acik', due: '2026-12-10', topicId: null },
    { id: 'e4', status: 'bitti', due: null, topicId: null },
  ];
  const { blocks } = run(st);
  assert.deepEqual(blocks.filter((b) => b.kind === 'deneme').map((b) => b.day), [6]);
  assert.deepEqual(blocks.filter((b) => b.kind === 'hata').map((b) => [b.day, b.minutes]), [[0, 13], [3, 16]]);
});

test('mock exam every other week skips the week after one', () => {
  const st = blank();
  st.denemeler = [{ id: 'd', date: '2026-12-06', session: 'tyt', entries: {} }];
  assert.ok(!run(st, { deneme: { every: 2, day: 6, session: 'tyt' } }).blocks.some((b) => b.kind === 'deneme'));
  assert.ok(run(st, { deneme: { every: 1, day: 6, session: 'tyt' } }).blocks.some((b) => b.kind === 'deneme'));
  assert.ok(!run(st, { deneme: { every: 0, day: 6, session: 'tyt' } }).blocks.some((b) => b.kind === 'deneme'));
});

test('only enabled subjects; share follows the exam weights', () => {
  const { blocks } = run(blank(), { subjects: ['mat', 'fiz'], paragraf: true });
  assert.ok(blocks.filter((b) => b.kind !== 'deneme').every((b) => ['mat', 'fiz'].includes(sid(b))));
  const count = (s) => blocks.filter((b) => sid(b) === s).length;
  assert.ok(count('mat') > count('fiz') * 2, `mat ${count('mat')} fiz ${count('fiz')}`);
  assert.ok(!blocks.some((b) => b.topicId === par), 'no paragraph when Türkçe is off');
  const all = run(blank()).blocks;
  const c = (s) => all.filter((b) => sid(b) === s && b.topicId !== par).length;
  assert.ok(c('mat') >= c('fiz') && c('mat') >= c('kim') && c('mat') >= c('biy'));
});

test('school-marked unstarted topics and topics with open errors come first', () => {
  const st = blank();
  const t11 = findTopic('mat', 'Çokgenlerle İlgili Problemler');
  const t9 = findTopic('mat', 'Mutlak Değer Fonksiyonu ve Nitel Özellikleri');
  st.topics[t11] = { school: true };
  st.errors = [1, 2, 3].map((i) => ({ id: 'e' + i, status: 'acik', due: '2026-12-20', topicId: t9, created: '2026-12-01' }));
  const cands = run(st).candidates.mat;
  assert.equal(cands[0].topicId, t9);
  assert.match(cands[0].why, /3 açık hata/);
  assert.equal(cands[1].topicId, t11);
  assert.match(cands[1].why, /Okulda işlendi/);
  // a 12th-grade topic that is not marked is never a candidate; an 11th-grade one only when marked
  assert.ok(!cands.some((c) => topics[c.topicId].grade >= 11 && c.topicId !== t11));
  const mat = run(st).blocks.filter((b) => sid(b) === 'mat');
  assert.equal(mat[0].topicId, t9);
  assert.equal(mat[1].topicId, t11);
});

test('weak and stale topics get their reasons', () => {
  const st = blank();
  const weak = findTopic('fiz', 'Fizik Bilimi');
  const stale = findTopic('fiz', 'Fizik Biliminin Alt Dalları');
  st.logs = [
    { id: 'l1', date: '2026-12-01', topicId: weak, solved: 40, correct: 20, wrong: 20 },
    { id: 'l2', date: '2026-11-10', topicId: stale, solved: 40, correct: 30, wrong: 10 },
  ];
  const c = run(st).candidates.fiz;
  assert.equal(c.find((x) => x.topicId === weak).why, '%50 doğru');
  assert.equal(c.find((x) => x.topicId === stale).why, '27 gündür çalışılmadı');
  assert.deepEqual(c.slice(0, 2).map((x) => x.topicId), [weak, stale]);
});

test('a subject at most once a day when avoidable; a topic at most twice a week', () => {
  const { blocks } = run(blank());
  for (let d = 0; d < 7; d++) {
    const s = blocks.filter((b) => b.day === d && b.topicId !== par && b.kind !== 'deneme' && b.kind !== 'hata').map(sid);
    assert.equal(new Set(s).size, s.length, `day ${d}: ${s}`);
  }
  const small = blank();
  small.topics[findTopic('kim', 'Günlük Hayatta Kimya')] = { school: true };
  const many = run(small, { subjects: ['kim'], minutes: [300, 300, 300, 300, 300, 300, 300], deneme: { every: 0 } }).blocks;
  const per = {};
  many.filter((b) => b.topicId).forEach((b) => { per[b.topicId] = (per[b.topicId] || 0) + 1; });
  assert.ok(Object.values(per).every((x) => x <= 2));
});

test('targets follow the user\'s own pace when logged', () => {
  const st = blank();
  const t = findTopic('biy', 'Biyolojinin Önemi');
  st.logs = [1, 2, 3].map((i) => ({ id: 'l' + i, date: '2026-12-0' + i, topicId: t, solved: 30, correct: 25, wrong: 5, minutes: 30 }));
  const b = run(st).blocks.find((x) => sid(x) === 'biy');
  assert.equal(b.target, 45); // 1 question/minute * 45 min
  assert.equal(run(blank()).blocks.find((x) => sid(x) === 'fiz').target, 15);
});

test('a weak week scales the next one down', () => {
  const st = blank();
  st.program['2026-11-30'] = [1, 2, 3, 4, 5].map((i) => ({ id: 'p' + i, day: 0, kind: 'konu', done: i <= 2 }));
  const r = run(st);
  assert.match(r.notes[0], /%40/);
  const total = (bs) => bs.reduce((a, b) => a + b.minutes, 0);
  assert.ok(total(r.blocks) < total(run(blank()).blocks) * 0.7);
});

test('deterministic', () => {
  const st = blank();
  st.topics[findTopic('mat', 'Çokgenlerle İlgili Problemler')] = { school: true };
  assert.deepEqual(run(st), run(st));
});

test('allocate: largest remainder, at least one each', () => {
  assert.deepEqual(P.allocate(10, { a: 80, b: 20 }), { a: 8, b: 2 });
  assert.deepEqual(P.allocate(3, { a: 80, b: 1, c: 1 }), { a: 1, b: 1, c: 1 });
  assert.deepEqual(P.allocate(0, { a: 1 }), { a: 0 });
  const w = P.subjectWeights(exam);
  assert.deepEqual([w.mat, w.tur, w.fiz, w.kim, w.biy], [80, 40, 21, 20, 19]);
});

console.log(`\n${n} tests passed`);
