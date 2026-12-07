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
  // a topic already planned twice this week is not planned again
  const t = 'mat-11-1-1';
  st.program[WEEK].push({ id: 'c', day: 1, kind: 'soru', topicId: t, minutes: 45 }, { id: 'd', day: 2, kind: 'soru', topicId: t, minutes: 45 });
  assert.ok(!run(st).blocks.some((b) => b.topicId === t));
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
  assert.ok(blocks.filter((b) => b.kind !== 'deneme' && b.topicId !== par).every((b) => ['mat', 'fiz'].includes(sid(b))));
  // the daily paragraph comes even when Türkçe is off
  assert.deepEqual(blocks.filter((b) => b.topicId === par).map((b) => b.day), [0, 1, 2, 3, 4, 5]);
  assert.ok(!run(blank(), { subjects: ['mat'], paragraf: false }).blocks.some((b) => b.topicId === par));
  const count = (s) => blocks.filter((b) => sid(b) === s).length;
  assert.ok(count('mat') > count('fiz') * 2, `mat ${count('mat')} fiz ${count('fiz')}`);
  const all = run(blank()).blocks;
  const c = (s) => all.filter((b) => sid(b) === s && b.topicId !== par).length;
  assert.ok(c('mat') >= c('fiz') && c('mat') >= c('kim') && c('mat') >= c('biy'));
});

test('school-marked unstarted topics and topics with open errors come first; no earlier years by default', () => {
  const st = blank();
  const t11 = findTopic('mat', 'Çokgenlerle İlgili Problemler');
  const t9 = findTopic('mat', 'Mutlak Değer Fonksiyonu ve Nitel Özellikleri');
  st.topics[t11] = { school: true };
  st.errors = [1, 2, 3].map((i) => ({ id: 'e' + i, status: 'acik', due: '2026-12-20', topicId: t11, created: '2026-12-01' }));
  st.errors.push(...[1, 2, 3].map((i) => ({ id: 'f' + i, status: 'acik', due: '2026-12-20', topicId: t9, created: '2026-12-01' })));
  const r = run(st);
  const cands = r.candidates.mat;
  assert.equal(cands[0].topicId, t11);
  assert.match(cands[0].why, /Okulda işlendi/);
  assert.match(cands[0].why, /3 açık hata/);
  // marked up to Çokgenler: units 1-2 count as covered, nothing after it, no 9th/10th grade
  assert.ok(cands.every((c) => topics[c.topicId].grade === 11 && c.topicId <= 'mat-11-2-5'), cands.map((c) => c.topicId).join());
  for (const b of r.blocks.filter((x) => x.topicId)) assert.ok(topics[b.topicId].grade >= 11 || subjectOf[b.topicId] === 'tur', b.topicId);
  assert.equal(r.blocks.filter((b) => sid(b) === 'mat')[0].topicId, t11);
});

test('school frontier: marked, or estimated from the date', () => {
  const mat = curriculum.subjects.find((s) => s.id === 'mat');
  const st = blank();
  let f = P.frontier({ state: st, subject: mat, grade: 11, today: '2026-12-07' });
  assert.equal(f.marked, false);
  assert.equal(f.count, 5); // ~30% of the school year has passed, 15 topics
  assert.equal(P.frontier({ state: st, subject: mat, grade: 11, today: '2026-09-01' }).count, 0);
  assert.equal(P.frontier({ state: st, subject: mat, grade: 11, today: '2027-07-01' }).count, 15);
  st.topics['mat-11-1-2'] = { school: true };
  f = P.frontier({ state: st, subject: mat, grade: 11, today: '2026-12-07' });
  assert.deepEqual([f.marked, f.count], [true, 2]);
  assert.match(run(blank()).candidates.mat[0].why, /Muhtemelen okulda işlendi/);
});

test('going ahead: next topics as konu -> soru pairs, soru 1-2 days later, into grade 12', () => {
  const st = blank();
  st.topics['mat-11-3-6'] = { school: true }; // school at 13/15
  const prefs = { subjects: ['mat'], paragraf: false, deneme: { every: 0 }, aims: { mat: { pekistir: true, onden: true, until: null } }, split: 50 };
  const r = run(st, prefs);
  const konu = r.blocks.filter((b) => b.kind === 'konu');
  assert.deepEqual(konu.map((b) => b.topicId).slice(0, 3), ['mat-11-3-7', 'mat-11-3-8', 'mat-12-1-1']);
  for (const k of konu) {
    const s = r.blocks.find((b) => b.kind === 'soru' && b.topicId === k.topicId);
    assert.ok(s, 'question block for ' + k.topicId);
    assert.ok(s.day - k.day >= 1 && s.day - k.day <= 2, `${k.topicId}: ${k.day} -> ${s.day}`);
    assert.equal(k.target, null);
  }
  assert.match(konu[2].why, /12\. sınıf/);
  const all = r.blocks.length; // about half of the slots go ahead
  assert.ok(Math.abs(konu.length * 2 - all / 2) <= 2, `${konu.length} pairs of ${all}`);
  // late in the week both halves of a pair can share the last day, konu first
  const late = run(st, prefs, '2026-12-13').blocks;
  assert.ok(late.every((b) => b.day === 6));
  const k = late.findIndex((b) => b.kind === 'konu');
  if (k >= 0) assert.ok(late.findIndex((b) => b.kind === 'soru' && b.topicId === late[k].topicId) > k);
});

test('deadline pace raises the new topics per week, or says it does not fit', () => {
  const st = blank();
  const aims = (until) => ({ mat: { pekistir: true, onden: true, until } });
  const base = { subjects: ['mat'], paragraf: false, deneme: { every: 0 }, split: 85 };
  const relaxed = run(st, { ...base, aims: aims('2027-06-01') });
  const tight = run(st, { ...base, aims: aims('2027-01-04') }); // 10 topics left, 4 weeks
  const pairs = (r) => r.blocks.filter((b) => b.kind === 'konu').length;
  assert.equal(tight.summaries[0].needPerWeek, 3);
  assert.equal(pairs(tight), 3);
  assert.ok(pairs(relaxed) < pairs(tight), `${pairs(relaxed)} vs ${pairs(tight)}`);
  const short = run(st, { ...base, minutes: [45, 45, 45, 0, 0, 0, 0], aims: aims('2027-01-04') });
  assert.ok(short.notes.some((t) => /haftada 3 yeni konu gerekiyor/.test(t)), short.notes.join('\n'));
  assert.ok(tight.summaries[0].finish);
});

test('picked topics come first; a new one as a pair', () => {
  const pick = 'fiz-12-1-1';
  const m = findTopic('mat', 'İki Nicel Değişkenli Veriler');
  const r = P.generate({ state: blank(), prefs: null, week: WEEK, today: WEEK, curriculum, exam, pinned: [pick, m] });
  const fiz = r.blocks.filter((b) => b.topicId === pick);
  assert.deepEqual(fiz.map((b) => b.kind), ['konu', 'soru']);
  assert.match(fiz[0].why, /Senin seçimin/);
  assert.ok(r.blocks.some((b) => b.topicId === m && /Senin seçimin/.test(b.why)));
});

test('split: suggested from weak school topics, or the user value', () => {
  const mat = curriculum.subjects.find((s) => s.id === 'mat');
  const f = P.frontier({ state: blank(), subject: mat, grade: 11, today: WEEK });
  assert.equal(P.suggestSplit(f, {}).split, 85); // all 5 still unstarted
  const stats = Object.fromEntries(f.topics.slice(0, 5).map((x) => [x.t.id, { solved: 100, correct: 90, wrong: 10, last: WEEK, count: 5 }]));
  assert.ok(P.suggestSplit(f, stats).split < 85);
  const prefs = (split) => ({ subjects: ['mat'], paragraf: false, deneme: { every: 0 }, split, aims: { mat: { pekistir: true, onden: true, until: null } } });
  const k = (split) => run(blank(), prefs(split)).blocks.filter((b) => b.kind === 'konu').length;
  assert.ok(k(20) > k(80), `${k(20)} vs ${k(80)}`);
});

test('earlier years only when asked, about a fifth', () => {
  const r = run(blank(), { subjects: ['mat'], paragraf: false, deneme: { every: 0 }, aims: { mat: { pekistir: true, onceki: true } } });
  const old = r.blocks.filter((b) => b.topicId && topics[b.topicId].grade < 11);
  assert.ok(old.length >= 1 && old.length <= Math.ceil(r.blocks.length * 0.25), `${old.length} of ${r.blocks.length}`);
  assert.match(old[0].why, /9\. sınıf eksiği/);
});

test('weekly goal: suggestion rules', () => {
  const st = blank();
  const log = (date, solved) => ({ id: date + solved, date, topicId: 'mat-11-1-1', solved, correct: solved, wrong: 0 });
  assert.equal(P.suggestGoal(st, WEEK, 333).goal, 330);
  st.logs = [log('2026-11-24', 200), log('2026-12-01', 300)];
  assert.equal(P.suggestGoal(st, WEEK, 333).goal, 280); // avg 250 * 1.1
  st.goals = { '2026-11-30': 300 };
  assert.deepEqual([P.suggestGoal(st, WEEK).goal, P.suggestGoal(st, WEEK).why], [330, 'Geçen hafta 300/300 (%100) → %10 artırıldı']);
  st.logs = [log('2026-12-01', 200)];
  assert.equal(P.suggestGoal(st, WEEK).goal, 300);
  st.logs = [log('2026-12-01', 100)];
  assert.equal(P.suggestGoal(st, WEEK).goal, 180);
});

test('weekly goal is spread over the question blocks, keeping the pace ratios', () => {
  const r = P.generate({ state: blank(), prefs: null, week: WEEK, today: WEEK, curriculum, exam, goal: 600 });
  const sum = r.blocks.reduce((a, b) => a + (b.target || 0), 0);
  assert.ok(Math.abs(sum - 600) <= 30, `sum ${sum}`);
  assert.equal(r.goal, 600);
  assert.ok(r.blocks.filter((b) => b.topicId === par).every((b) => b.target === 20));
  const t = (s) => r.blocks.find((b) => sid(b) === s && b.kind === 'soru').target;
  assert.ok(t('biy') > t('fiz'));
  const big = P.generate({ state: blank(), prefs: null, week: WEEK, today: WEEK, curriculum, exam, goal: 3000 });
  assert.ok(big.notes.some((x) => /sığmıyor/.test(x)));
  const st = blank(); st.goals = { [WEEK]: 400 };
  assert.equal(run(st).goal, 400);
});

test('settled topics come back for review: Pekişiyor after 2 weeks, Sağlam after a month', () => {
  const st = blank();
  const log = (id, date, topicId, solved, correct) => ({ id, date, topicId, solved, correct, wrong: solved - correct });
  st.logs = [
    log('a', '2026-11-02', 'mat-9-1-1', 60, 55), // Sağlam, 35 days ago -> due (even though earlier years are off)
    log('b', '2026-11-27', 'mat-11-1-1', 40, 30), // Pekişiyor, 10 days ago -> not yet
    log('c', '2026-11-20', 'fiz-11-1-1', 40, 30), // Pekişiyor, 17 days ago -> due
  ];
  const mat = curriculum.subjects.find((s) => s.id === 'mat');
  const stats = { 'mat-11-1-1': { solved: 40, correct: 30, wrong: 10, recentSolved: 40, recentCorrect: 30, openErrors: 0, last: '2026-11-27' } };
  assert.deepEqual(P.reviewInfo(stats['mat-11-1-1'], WEEK), { next: '2026-12-11', due: false, since: 10 });
  const r = run(st);
  const rev = r.blocks.filter((b) => /Tekrar zamanı/.test(b.why || ''));
  assert.deepEqual(rev.map((b) => b.topicId).sort(), ['fiz-11-1-1', 'mat-9-1-1']);
  assert.match(rev.find((b) => b.topicId === 'mat-9-1-1').why, /35 gün önce çalıştın/);
  assert.ok(!r.blocks.some((b) => b.topicId === 'mat-11-1-1' && /Tekrar zamanı/.test(b.why || '')));
  assert.ok(mat);
});

test('weak and stale topics get their reasons', () => {
  const st = blank();
  const weak = findTopic('fiz', 'Serbest Düşme');
  const stale = findTopic('fiz', 'Newton\'ın Hareket Yasaları');
  st.logs = [
    { id: 'l1', date: '2026-12-01', topicId: weak, solved: 40, correct: 20, wrong: 20 },
    { id: 'l2', date: '2026-11-10', topicId: stale, solved: 40, correct: 30, wrong: 10 },
  ];
  const c = run(st).candidates.fiz;
  assert.match(c.find((x) => x.topicId === weak).why, /%50 doğru/);
  assert.match(run(st).blocks.find((b) => b.topicId === stale).why, /Tekrar zamanı: 27 gün önce çalıştın/);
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
  many.filter((b) => b.topicId && b.topicId !== par).forEach((b) => { per[b.topicId] = (per[b.topicId] || 0) + 1; });
  assert.ok(Object.values(per).every((x) => x <= 2));
});

test('targets follow the user\'s own pace when logged', () => {
  const st = blank();
  const t = findTopic('biy', 'Biyolojinin Önemi');
  st.logs = [1, 2, 3].map((i) => ({ id: 'l' + i, date: '2026-11-0' + i, topicId: t, solved: 30, correct: 25, wrong: 5, minutes: 30 }));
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
