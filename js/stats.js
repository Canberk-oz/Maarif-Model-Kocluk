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

  // Question count of one part of a section ('ayt-mat', or 'ayt-fen' + 'fiz'). A mock exam may have
  // its own counts (deneme.counts, same keys as entries), e.g. an 11th-grade AYT with 30 + 30 questions.
  S.partCount = (deneme, sec, part) => {
    const c = deneme.counts && deneme.counts[part ? `${sec.id}:${part}` : sec.id];
    if (c != null && c !== '' && +c >= 0) return +c;
    return part ? sec.split[part] : sec.questions;
  };

  // Entries of a mock exam: { 'tyt-mat': {correct, wrong}, 'tyt-fen:fiz': {correct, wrong}, ... }
  // Returns per-section {correct, wrong, blank, questions, net} and totals.
  S.denemeResult = (deneme, exam) => {
    const session = exam.sessions.find((s) => s.id === deneme.session);
    const sections = [];
    for (const sec of session ? session.sections : []) {
      if (deneme.only && deneme.only !== sec.id) continue;
      let correct = 0, wrong = 0, questions = 0;
      for (const part of sec.split ? Object.keys(sec.split) : [null]) {
        const e = (deneme.entries || {})[part ? `${sec.id}:${part}` : sec.id] || {};
        correct += +e.correct || 0; wrong += +e.wrong || 0;
        questions += S.partCount(deneme, sec, part);
      }
      const blank = Math.max(0, questions - correct - wrong);
      sections.push({ id: sec.id, name: sec.name, questions, correct, wrong, blank,
        net: S.net(correct, wrong, exam.wrongPenalty) });
    }
    const total = sections.reduce((a, s) => ({ correct: a.correct + s.correct, wrong: a.wrong + s.wrong, questions: a.questions + s.questions }), { correct: 0, wrong: 0, questions: 0 });
    return { sections, net: S.net(total.correct, total.wrong, exam.wrongPenalty), wrong: total.wrong, questions: total.questions };
  };
  // Exams are comparable only within the same session, scope and number of questions.
  S.denemeGroup = (deneme, exam) => `${deneme.session}|${deneme.only || ''}|${S.denemeResult(deneme, exam).questions}`;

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

  // ---- history ----
  // The data as it was at the start of a day: logs/errors before it; errors closed later count as open.
  S.stateAt = (state, iso) => ({
    ...state,
    logs: (state.logs || []).filter((l) => l.date < iso),
    errors: (state.errors || []).filter((e) => e.created < iso).map((e) => ({ ...e, status: e.status === 'bitti' && e.closed && e.closed < iso ? 'bitti' : 'acik' })),
  });
  S.STATUS_RANK = { yok: 0, ogreniliyor: 1, pekisiyor: 2, saglam: 3 };

  // Summary of one week (Monday weekISO). subjectOf(topicId) -> subject id.
  S.weekSummary = (state, week, exam, subjectOf) => {
    const end = S.addDays(week, 6);
    const inWeek = (d) => d && d >= week && d <= end;
    const prevWeek = S.addDays(week, -7);
    const inPrev = (d) => d && d >= prevWeek && d < week;
    const blocks = (state.program || {})[week] || [];
    const logs = (state.logs || []).filter((l) => inWeek(l.date));
    const sum = (xs, k) => xs.reduce((a, x) => a + (+x[k] || 0), 0);
    const out = {
      week, end,
      blocks: { planned: blocks.length, done: blocks.filter((b) => b.done).length },
      target: (state.goals || {})[week] || blocks.reduce((a, b) => a + (b.target || 0), 0),
      goal: (state.goals || {})[week] || null,
      solved: sum(logs, 'solved'), correct: sum(logs, 'correct'), wrong: sum(logs, 'wrong'), minutes: sum(logs, 'minutes'),
      perDay: Array.from({ length: 7 }, (_, i) => sum(logs.filter((l) => l.date === S.addDays(week, i)), 'solved')),
    };
    out.daysStudied = out.perDay.filter((x) => x > 0).length;
    out.accuracy = out.solved ? Math.round((100 * out.correct) / out.solved) : null;

    // per subject, with last week's numbers
    const subj = {};
    const add = (l, key) => {
      const id = subjectOf(l.topicId); if (!id) return;
      const x = (subj[id] ||= { id, solved: 0, correct: 0, prevSolved: 0, prevCorrect: 0 });
      if (key === 'now') { x.solved += +l.solved || 0; x.correct += +l.correct || 0; } else { x.prevSolved += +l.solved || 0; x.prevCorrect += +l.correct || 0; }
    };
    logs.forEach((l) => add(l, 'now'));
    (state.logs || []).filter((l) => inPrev(l.date)).forEach((l) => add(l, 'prev'));
    out.subjects = Object.values(subj).filter((x) => x.solved || x.prevSolved).sort((a, b) => b.solved - a.solved || b.prevSolved - a.prevSolved);

    // error notebook
    const errors = state.errors || [];
    const attempts = errors.flatMap((e) => (e.attempts || []).filter((a) => inWeek(a.date)));
    out.errors = {
      added: errors.filter((e) => inWeek(e.created)).length,
      solved: attempts.filter((a) => a.ok).length,
      failed: attempts.filter((a) => !a.ok).length,
      closed: errors.filter((e) => inWeek(e.closed)).length,
    };

    // mock exams of the week, each against the previous one of the same kind
    const all = [...(state.denemeler || [])].filter((d) => !d.only).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    out.denemeler = all.map((d, i) => ({ d, i })).filter(({ d }) => inWeek(d.date)).map(({ d, i }) => {
      const prev = all.slice(0, i).reverse().find((x) => S.denemeGroup(x, exam) === S.denemeGroup(d, exam));
      const net = S.denemeResult(d, exam).net;
      return { id: d.id, name: d.name, session: d.session, date: d.date, net, delta: prev ? +(net - S.denemeResult(prev, exam).net).toFixed(2) : null };
    });

    // topics whose status went up during the week
    const next = S.addDays(end, 1);
    const before = S.topicStats(S.stateAt(state, week), week);
    const after = S.topicStats(S.stateAt(state, next), next);
    const changes = Object.keys(after).map((id) => ({ topicId: id, from: S.topicStatus(before[id]), to: S.topicStatus(after[id]) }));
    out.started = changes.filter((x) => x.from === 'yok' && x.to !== 'yok').length;
    out.statusUp = changes.filter((x) => x.from !== 'yok' && S.STATUS_RANK[x.to] > S.STATUS_RANK[x.from])
      .sort((a, b) => S.STATUS_RANK[b.to] - S.STATUS_RANK[a.to]);

    // most wrong answers this week (logs + tagged mock-exam mistakes)
    const wrong = {};
    logs.forEach((l) => { if (l.topicId && l.wrong) wrong[l.topicId] = (wrong[l.topicId] || 0) + +l.wrong; });
    errors.filter((e) => e.origin === 'deneme' && e.topicId && inWeek(e.created)).forEach((e) => { wrong[e.topicId] = (wrong[e.topicId] || 0) + 1; });
    out.topWrong = Object.entries(wrong).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([topicId, n]) => ({ topicId, wrong: n }));
    out.empty = !out.blocks.planned && !logs.length && !out.errors.added && !attempts.length && !out.denemeler.length;
    return out;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = S;
  else root.S = S;
})(typeof window !== 'undefined' ? window : globalThis);
