// Unit tests for js/stats.js. Run: node tests/stats.test.mjs
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const S = require('../js/stats.js');
const ctx = { window: {} };
vm.runInNewContext(readFileSync(new URL('../data/exam.js', import.meta.url), 'utf8'), ctx);
const EXAM = ctx.window.EXAM;

let n = 0;
const test = (name, fn) => { fn(); n++; console.log('ok -', name); };

test('dates: week starts on Monday', () => {
  assert.equal(S.weekStart('2026-12-06'), '2026-11-30'); // Sunday -> previous Monday
  assert.equal(S.weekStart('2026-11-30'), '2026-11-30');
  assert.equal(S.weekday('2026-12-06'), 6);
  assert.equal(S.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(S.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(S.diffDays('2026-12-06', '2028-06-17'), 559);
});

test('net: 4 wrong cancel 1 correct', () => {
  assert.equal(S.net(30, 8, 0.25), 28);
  assert.equal(S.net(0, 0, 0.25), 0);
  assert.equal(S.net(10, 3, 0.25), 9.25);
});

test('mock exam result with split sections and blanks', () => {
  const d = { session: 'tyt', entries: {
    'tyt-tur': { correct: 32, wrong: 4 }, 'tyt-mat': { correct: 25, wrong: 6 },
    'tyt-fen:fiz': { correct: 5, wrong: 1 }, 'tyt-fen:kim': { correct: 4, wrong: 2 }, 'tyt-fen:biy': { correct: 5, wrong: 0 },
  } };
  const r = S.denemeResult(d, EXAM);
  const fen = r.sections.find((s) => s.id === 'tyt-fen');
  assert.deepEqual([fen.correct, fen.wrong, fen.blank, fen.net], [14, 3, 3, 13.25]);
  const sos = r.sections.find((s) => s.id === 'tyt-sos');
  assert.deepEqual([sos.correct, sos.blank, sos.net], [0, 20, 0]);
  assert.equal(r.wrong, 13);
  assert.equal(r.net, S.net(71, 13, 0.25)); // 32 + 25 + 14 correct
});

test('branch exam counts only its section', () => {
  const r = S.denemeResult({ session: 'ayt', only: 'ayt-mat', entries: { 'ayt-mat': { correct: 20, wrong: 4 } } }, EXAM);
  assert.equal(r.sections.length, 1);
  assert.equal(r.net, 19);
});

test('error schedule: 1 -> 3 -> 7 days, failure restarts', () => {
  let e = { id: 'x', created: '2027-01-01', ...S.newErrorSchedule('2027-01-01') };
  assert.equal(e.due, '2027-01-02');
  assert.ok(S.isDue(e, '2027-01-02') && !S.isDue(e, '2027-01-01'));
  e = S.errorAttempt(e, true, '2027-01-02');
  assert.equal(e.due, '2027-01-05'); assert.equal(e.status, 'acik');
  e = S.errorAttempt(e, false, '2027-01-05');
  assert.deepEqual([e.step, e.streak, e.due], [0, 0, '2027-01-06']);
  e = S.errorAttempt(e, true, '2027-01-06'); // streak 1
  assert.equal(e.due, '2027-01-09');
  e = S.errorAttempt(e, true, '2027-01-09'); // streak 2, 8 days after creation -> done
  assert.equal(e.status, 'bitti'); assert.equal(e.due, null);
  assert.equal(e.attempts.length, 4);
});

test('error not closed by two quick successes before 7 days', () => {
  let e = { id: 'y', created: '2027-01-01', ...S.newErrorSchedule('2027-01-01') };
  e = S.errorAttempt(e, true, '2027-01-02');
  e = S.errorAttempt(e, true, '2027-01-05'); // only 4 days after creation
  assert.equal(e.status, 'acik');
  assert.equal(e.due, '2027-01-12'); // step 2 -> 7 days
  e = S.errorAttempt(e, true, '2027-01-12');
  assert.equal(e.status, 'bitti');
});

test('topic status thresholds', () => {
  const today = '2027-03-01';
  const mk = (logs, errors = []) => S.topicStats({ logs, errors }, today).t;
  assert.equal(S.topicStatus(undefined), 'yok');
  assert.equal(S.topicStatus(mk([{ topicId: 't', date: today, solved: 20, correct: 19, wrong: 1 }])), 'ogreniliyor'); // < 30 questions
  assert.equal(S.topicStatus(mk([{ topicId: 't', date: today, solved: 40, correct: 20, wrong: 20 }])), 'ogreniliyor'); // < 60%
  assert.equal(S.topicStatus(mk([{ topicId: 't', date: today, solved: 40, correct: 30, wrong: 10 }])), 'pekisiyor');
  const solid = [{ topicId: 't', date: today, solved: 60, correct: 54, wrong: 6 }];
  assert.equal(S.topicStatus(mk(solid)), 'saglam');
  assert.equal(S.topicStatus(mk(solid, [{ topicId: 't', status: 'acik', created: today, origin: 'log' }])), 'pekisiyor'); // open error
  const old = [{ topicId: 't', date: '2026-10-01', solved: 60, correct: 54, wrong: 6 }];
  assert.equal(S.topicStatus(mk(old)), 'pekisiyor'); // not recent
});

test('mock exam mistakes count as wrong answers on their topic', () => {
  const st = S.topicStats({ logs: [], errors: [{ topicId: 't', created: '2027-03-01', origin: 'deneme', status: 'acik' }] }, '2027-03-01').t;
  assert.deepEqual([st.solved, st.wrong, st.openErrors], [1, 1, 1]);
});

test('week summary: counts, subjects vs last week, errors, mock exams, status changes', () => {
  const W = '2027-03-01'; // Monday
  const sub = (id) => (id ? id.split('-')[0] : undefined);
  const state = {
    program: { [W]: [{ day: 0, kind: 'soru', target: 30, done: true }, { day: 2, kind: 'soru', target: 20 }, { day: 6, kind: 'deneme' }] },
    logs: [
      { topicId: 'mat-a', date: '2027-02-25', solved: 20, correct: 10, wrong: 10 }, // last week
      { topicId: 'mat-a', date: '2027-03-01', solved: 30, correct: 27, wrong: 3 },
      { topicId: 'fiz-b', date: '2027-03-03', solved: 10, correct: 5, wrong: 5, minutes: 20 },
      { topicId: 'mat-a', date: '2027-03-08', solved: 99, correct: 99, wrong: 0 }, // next week
    ],
    errors: [
      { id: 'e1', topicId: 'fiz-b', created: '2027-02-20', status: 'bitti', closed: '2027-03-04', attempts: [{ date: '2027-02-21', ok: true }, { date: '2027-03-04', ok: true }] },
      { id: 'e2', topicId: 'mat-a', created: '2027-03-02', status: 'acik', attempts: [{ date: '2027-03-03', ok: false }] },
      { id: 'e3', topicId: 'fiz-b', created: '2027-03-07', status: 'acik', origin: 'deneme', attempts: [] },
    ],
    denemeler: [
      { id: 'd1', date: '2027-02-21', session: 'tyt', entries: { 'tyt-mat': { correct: 20, wrong: 4 } } },
      { id: 'd2', date: '2027-03-07', session: 'tyt', name: 'X', entries: { 'tyt-mat': { correct: 24, wrong: 4 } } },
    ],
  };
  const w = S.weekSummary(state, W, EXAM, sub);
  assert.deepEqual(w.blocks, { planned: 3, done: 1 });
  assert.equal(w.target, 50);
  assert.deepEqual([w.solved, w.correct, w.accuracy, w.minutes, w.daysStudied], [40, 32, 80, 20, 2]);
  assert.deepEqual(w.perDay, [30, 0, 10, 0, 0, 0, 0]);
  assert.deepEqual(w.subjects.map((x) => [x.id, x.solved, x.prevSolved]), [['mat', 30, 20], ['fiz', 10, 0]]);
  assert.deepEqual(w.errors, { added: 2, solved: 1, failed: 1, closed: 1 });
  assert.deepEqual(w.denemeler.map((d) => [d.id, d.net, d.delta]), [['d2', 23, 4]]);
  // mat-a: 20 @50% before (Öğreniliyor) -> 50 @74% after (Pekişiyor), though an error is open
  assert.deepEqual(w.statusUp, [{ topicId: 'mat-a', from: 'ogreniliyor', to: 'pekisiyor' }]);
  assert.equal(w.started, 1); // fiz-b
  assert.deepEqual(w.topWrong, [{ topicId: 'fiz-b', wrong: 6 }, { topicId: 'mat-a', wrong: 3 }]);
  assert.equal(w.empty, false);
  assert.equal(S.weekSummary({ program: {}, logs: [], errors: [], denemeler: [] }, W, EXAM, sub).empty, true);
  // a weekly question goal replaces the sum of block targets
  const g = S.weekSummary({ ...state, goals: { [W]: 300 } }, W, EXAM, sub);
  assert.deepEqual([g.target, g.goal], [300, 300]);
});

test('stateAt: errors closed later count as open then', () => {
  const st = S.stateAt({ logs: [{ date: '2027-01-02' }, { date: '2027-01-05' }], errors: [{ created: '2027-01-01', status: 'bitti', closed: '2027-01-09' }, { created: '2027-01-06' }] }, '2027-01-05');
  assert.equal(st.logs.length, 1);
  assert.deepEqual(st.errors.map((e) => e.status), ['acik']);
});

test('mock exam with its own question counts (11th-grade AYT, 30 + 30)', () => {
  const counts = { 'ayt-mat': 30, 'ayt-fen:fiz': 10, 'ayt-fen:kim': 10, 'ayt-fen:biy': 10 };
  const d = { session: 'ayt', counts, entries: { 'ayt-mat': { correct: 20, wrong: 6 }, 'ayt-fen:fiz': { correct: 6, wrong: 2 }, 'ayt-fen:kim': { correct: 5, wrong: 1 } } };
  const r = S.denemeResult(d, EXAM);
  assert.equal(r.questions, 60);
  assert.deepEqual(r.sections.map((s) => [s.questions, s.blank]), [[30, 4], [30, 16]]);
  assert.equal(r.net, S.net(31, 9, 0.25));
  // without counts: the standard exam, exactly as before
  const std = S.denemeResult({ ...d, counts: undefined }, EXAM);
  assert.deepEqual([std.questions, std.sections[1].blank], [80, 26]);
  // a part may be left out of a short exam (0 questions)
  assert.equal(S.denemeResult({ ...d, counts: { ...counts, 'ayt-fen:biy': 0 } }, EXAM).questions, 50);
  // groups: a 60-question AYT is not compared with an 80-question one
  assert.notEqual(S.denemeGroup(d, EXAM), S.denemeGroup({ ...d, counts: undefined }, EXAM));
  assert.equal(S.denemeGroup(d, EXAM), S.denemeGroup({ ...d, entries: {} }, EXAM));
});

test('week summary compares a mock exam only with the same format', () => {
  const short = { 'ayt-mat': 30, 'ayt-fen:fiz': 10, 'ayt-fen:kim': 10, 'ayt-fen:biy': 10 };
  const st = { program: {}, logs: [], errors: [], denemeler: [
    { id: 'a', date: '2027-02-20', session: 'ayt', counts: short, entries: { 'ayt-mat': { correct: 10, wrong: 0 } } },
    { id: 'b', date: '2027-02-27', session: 'ayt', entries: { 'ayt-mat': { correct: 30, wrong: 0 } } }, // full AYT
    { id: 'c', date: '2027-03-02', session: 'ayt', counts: short, entries: { 'ayt-mat': { correct: 14, wrong: 0 } } },
  ] };
  const w = S.weekSummary(st, '2027-03-01', EXAM, () => undefined);
  assert.deepEqual(w.denemeler.map((d) => [d.id, d.delta]), [['c', 4]]);
});

console.log(`\n${n} tests passed`);
