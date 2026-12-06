// Pure functions: dates, nets, error re-solve schedule, topic status.
// No DOM access, so they run in Node for tests (tests/stats.test.mjs).
(function (root) {
  'use strict';
  const S = {};

  // ---- dates (local calendar days as 'YYYY-MM-DD') ----
  const pad = (n) => String(n).padStart(2, '0');
  S.toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  S.parse = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
  S.today = () => S.toISO(new Date());
  S.addDays = (iso, n) => { const d = S.parse(iso); d.setDate(d.getDate() + n); return S.toISO(d); };
  S.diffDays = (a, b) => Math.round((S.parse(b) - S.parse(a)) / 86400000); // b - a
  S.weekday = (iso) => (S.parse(iso).getDay() + 6) % 7; // Monday = 0
  S.weekStart = (iso) => S.addDays(iso, -S.weekday(iso));

  // ---- exam ----
  S.net = (correct, wrong, penalty) => +(correct - wrong * (penalty ?? 0.25)).toFixed(2);

  // Entries of a mock exam: { 'tyt-mat': {correct, wrong}, 'tyt-fen:fiz': {correct, wrong}, ... }
  // Returns per-section {correct, wrong, blank, questions, net} and totals.
  S.denemeResult = (deneme, exam) => {
    const session = exam.sessions.find((s) => s.id === deneme.session);
    const sections = [];
    for (const sec of session ? session.sections : []) {
      if (deneme.only && deneme.only !== sec.id) continue;
      let correct = 0, wrong = 0;
      const keys = sec.split ? Object.keys(sec.split).map((k) => `${sec.id}:${k}`) : [sec.id];
      for (const k of keys) {
        const e = (deneme.entries || {})[k] || {};
        correct += +e.correct || 0; wrong += +e.wrong || 0;
      }
      const blank = Math.max(0, sec.questions - correct - wrong);
      sections.push({ id: sec.id, name: sec.name, questions: sec.questions, correct, wrong, blank,
        net: S.net(correct, wrong, exam.wrongPenalty) });
    }
    const total = sections.reduce((a, s) => ({ correct: a.correct + s.correct, wrong: a.wrong + s.wrong }), { correct: 0, wrong: 0 });
    return { sections, net: S.net(total.correct, total.wrong, exam.wrongPenalty), wrong: total.wrong };
  };

  // ---- error notebook: spaced re-solve ----
  // Due 1 -> 3 -> 7 -> 21 days after each success; a failure restarts at 1 day.
  // Done after two consecutive successes, the last at least 7 days after creation.
  S.STEPS = [1, 3, 7, 21];
  S.newErrorSchedule = (createdISO) => ({ step: 0, streak: 0, due: S.addDays(createdISO, S.STEPS[0]), status: 'acik', attempts: [] });
  S.errorAttempt = (err, ok, todayISO) => {
    const e = { ...err, attempts: [...(err.attempts || []), { date: todayISO, ok }] };
    if (ok) {
      e.streak = (err.streak || 0) + 1;
      e.step = Math.min((err.step || 0) + 1, S.STEPS.length - 1);
      if (e.streak >= 2 && S.diffDays(err.created, todayISO) >= 7) {
        e.status = 'bitti'; e.due = null; e.closed = todayISO;
      } else {
        e.due = S.addDays(todayISO, S.STEPS[e.step]);
      }
    } else {
      e.streak = 0; e.step = 0; e.due = S.addDays(todayISO, S.STEPS[0]);
    }
    return e;
  };
  S.isDue = (err, todayISO) => err.status === 'acik' && err.due && err.due <= todayISO;

  // ---- topic statistics and status ----
  S.RECENT_DAYS = 60;
  S.topicStats = (state, todayISO) => {
    const out = {};
    const get = (id) => (out[id] ||= { solved: 0, correct: 0, wrong: 0, recentSolved: 0, recentCorrect: 0, openErrors: 0, last: null });
    const recentFrom = S.addDays(todayISO, -S.RECENT_DAYS);
    const add = (id, date, solved, correct, wrong) => {
      const t = get(id);
      t.solved += solved; t.correct += correct; t.wrong += wrong;
      if (date >= recentFrom) { t.recentSolved += solved; t.recentCorrect += correct; }
      if (!t.last || date > t.last) t.last = date;
    };
    for (const l of state.logs || []) if (l.topicId) add(l.topicId, l.date, +l.solved || 0, +l.correct || 0, +l.wrong || 0);
    for (const e of state.errors || []) {
      if (!e.topicId) continue;
      // mock-exam mistakes are not in the logs: count them as a wrong answer on their topic
      if (e.origin === 'deneme') add(e.topicId, e.created, 1, 0, 1);
      if (e.status === 'acik') get(e.topicId).openErrors++;
    }
    return out;
  };
  S.STATUS = {
    yok: 'Başlanmadı', ogreniliyor: 'Öğreniliyor', pekisiyor: 'Pekişiyor', saglam: 'Sağlam',
  };
  S.topicStatus = (st) => {
    if (!st || st.solved === 0) return 'yok';
    const acc = st.correct / st.solved;
    if (st.solved < 30 || acc < 0.6) return 'ogreniliyor';
    const recentAcc = st.recentSolved ? st.recentCorrect / st.recentSolved : 0;
    if (st.recentSolved >= 50 && recentAcc >= 0.8 && st.openErrors === 0) return 'saglam';
    return 'pekisiyor';
  };
  S.accuracy = (st) => (st && st.solved ? Math.round((100 * st.correct) / st.solved) : null);

  if (typeof module !== 'undefined' && module.exports) module.exports = S;
  else root.S = S;
})(typeof window !== 'undefined' ? window : globalThis);
