// "Hazırla": builds a draft weekly program from the user's goals and own data.
// Pure (no DOM), so it runs in Node for tests (tests/planner.test.mjs).
//
// Per subject the user sets aims (settings.plan.aims[subject]):
//   pekistir  consolidate what the school has covered (up to the "school frontier")
//   onden     get ahead of school: the next topics, each as a topic-study block then a question block
//             (optionally with a deadline: finish this grade by `until`)
//   onceki    close the gaps of earlier grades
// Topics picked for the week ("Bu hafta mutlaka olsun") come first.
(function (root) {
  'use strict';
  const S = root.S || (typeof require !== 'undefined' ? require('./stats.js') : null);
  const P = {};

  P.DEFAULT_PREFS = {
    minutes: [120, 120, 120, 120, 120, 240, 180], // Monday..Sunday
    subjects: ['mat', 'tur', 'fiz', 'kim', 'biy'],
    block: 45,
    deneme: { every: 1, day: 6, session: 'tyt' }, // every: 0 none, 1 weekly, 2 every other week
    paragraf: true,
    aims: {}, // subjectId -> { pekistir, onden, onceki, until }
    split: null, // share of consolidation vs going ahead, 0-100; null = suggested
  };
  P.prefs = (p) => {
    const d = P.DEFAULT_PREFS;
    p = p || {};
    return {
      minutes: Array.isArray(p.minutes) && p.minutes.length === 7 ? p.minutes.map((m) => Math.max(0, +m || 0)) : [...d.minutes],
      subjects: Array.isArray(p.subjects) ? [...p.subjects] : [...d.subjects],
      block: +p.block > 0 ? +p.block : d.block,
      deneme: { ...d.deneme, ...(p.deneme || {}) },
      paragraf: p.paragraf ?? d.paragraf,
      aims: JSON.parse(JSON.stringify(p.aims || {})),
      split: p.split == null || p.split === '' ? null : Math.max(0, Math.min(100, +p.split)),
    };
  };

  // the school year: mid-September to mid-June
  P.schoolYear = (today) => {
    const y = +today.slice(0, 4), m = +today.slice(5, 7);
    const y0 = m >= 8 ? y : y - 1;
    return { start: `${y0}-09-15`, end: `${y0 + 1}-06-15` };
  };
  P.defaultUntil = (today) => `${P.schoolYear(today).end.slice(0, 4)}-04-01`;
  P.aim = (prefs, sid, today) => ({ pekistir: true, onden: false, onceki: false, until: P.defaultUntil(today), ...((prefs.aims || {})[sid] || {}) });

  // questions per 45 minutes when the user has not logged their own pace yet
  P.RATE45 = { mat: 20, fiz: 15, kim: 18, biy: 25, tur: 30, tar: 25, ink: 25, cog: 25, fel: 25, din: 25 };
  P.PARAGRAF = { name: 'Paragrafta Anlam', target: 20, minutes: 25 };
  P.HATA = (n) => Math.min(30, 10 + 3 * n);
  const DENEME_EXTRA = 30; // time to go through the mistakes after a mock exam

  // weight of each subject in the exam (questions across the sessions of the score type)
  P.subjectWeights = (exam) => {
    const w = {};
    for (const ses of exam.sessions) for (const sec of ses.sections) {
      if (sec.split) for (const [k, n] of Object.entries(sec.split)) w[k] = (w[k] || 0) + n;
      else if (sec.subjects.length === 1) w[sec.subjects[0]] = (w[sec.subjects[0]] || 0) + sec.questions;
    }
    return w;
  };

  // largest-remainder split of n slots by weight, at least one each when possible
  P.allocate = (n, weights) => {
    const ids = Object.keys(weights);
    const out = Object.fromEntries(ids.map((id) => [id, 0]));
    if (!n || !ids.length) return out;
    const total = ids.reduce((a, id) => a + weights[id], 0) || 1;
    const share = ids.map((id) => ({ id, x: (n * weights[id]) / total }));
    share.forEach((s) => { out[s.id] = Math.floor(s.x); });
    let rest = n - share.reduce((a, s) => a + Math.floor(s.x), 0);
    share.sort((a, b) => (b.x % 1) - (a.x % 1) || weights[b.id] - weights[a.id]);
    for (let i = 0; rest > 0; i = (i + 1) % share.length, rest--) out[share[i].id]++;
    if (n >= ids.length) {
      for (const id of ids) {
        if (out[id]) continue;
        const big = ids.reduce((m, x) => (out[x] > out[m] ? x : m), ids[0]);
        out[big]--; out[id]++;
      }
    }
    return out;
  };

  const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  P.fmtDay = (iso) => `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]}`;
  const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const round5 = (x) => Math.max(5, Math.round(x / 5) * 5);
  const round10 = (x) => Math.max(10, Math.round(x / 10) * 10);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // target questions for a block: the user's own median pace if they logged minutes at least 3 times
  P.target = (state, subjectId, minutes, topicSubject) => {
    const rates = (state.logs || []).filter((l) => l.minutes > 0 && l.solved > 0 && topicSubject(l.topicId) === subjectId).map((l) => l.solved / l.minutes);
    const perMin = rates.length >= 3 ? median(rates) : (P.RATE45[subjectId] || 20) / 45;
    return round5(perMin * minutes);
  };

  const isSchool = (state, id) => !!(state.topics && state.topics[id] && state.topics[id].school);

  // Where the school is in this grade: the last topic marked "Okulda işlendi", or, with none
  // marked, an estimate from how much of the school year has passed.
  P.frontier = ({ state, subject, grade, today }) => {
    const topics = subject.units.filter((u) => u.grade === grade).flatMap((u) => u.topics.map((t) => ({ t, u })));
    let count = 0, marked = false;
    topics.forEach((x, i) => { if (isSchool(state, x.t.id)) { count = i + 1; marked = true; } });
    if (!marked) {
      const { start, end } = P.schoolYear(today);
      count = Math.round(clamp(S.diffDays(start, today) / S.diffDays(start, end), 0, 1) * topics.length);
    }
    const at = count ? topics[count - 1] : null;
    return { topics, count, total: topics.length, marked, unit: at ? at.u : null };
  };

  // spaced review of settled topics: "Pekişiyor" after 2 weeks, "Sağlam" after a month without study
  P.REVIEW = { pekisiyor: 14, saglam: 30 };
  P.reviewInfo = (st, today) => {
    const status = S.topicStatus(st);
    const days = P.REVIEW[status];
    if (!days || !st || !st.last) return null;
    const next = S.addDays(st.last, days);
    return { next, due: next <= today, since: S.diffDays(st.last, today) };
  };

  // the reasons a started/covered topic deserves time, with a score
  const rate = (st, today) => {
    const status = S.topicStatus(st);
    const since = st && st.last ? S.diffDays(st.last, today) : null;
    let score = 0;
    const why = [];
    if (status === 'ogreniliyor') { score += 4; const acc = S.accuracy(st); why.push(acc < 60 ? `%${acc} doğru` : `Henüz ${st.solved} soru`); }
    else if (status === 'pekisiyor' && since >= 14) { score += 3; why.push(`${since} gündür çalışılmadı`); }
    else if (status === 'saglam' && since >= 30) { score += 1; why.push(`${since} gündür çalışılmadı`); }
    if (st && st.openErrors) { score += Math.min(6, 2 * st.openErrors); why.push(`${st.openErrors} açık hata`); }
    return { status, score, why };
  };

  // P.pools(...) -> { pek, onden, onceki, frontier, needPerWeek, remaining }
  P.pools = ({ state, subject, aim, today, week, grade, stats, exclude = [] }) => {
    const recent = S.addDays(today, -30);
    const denemeWrong = {};
    for (const e of state.errors || []) if (e.origin === 'deneme' && e.topicId && e.created >= recent) denemeWrong[e.topicId] = (denemeWrong[e.topicId] || 0) + 1;
    const started = (id) => !!(stats[id] && stats[id].solved);
    const fr = P.frontier({ state, subject, grade, today });
    const covered = new Set(fr.topics.slice(0, fr.count).map((x) => x.t.id));
    const graded = subject.units.some((u) => u.grade);
    let order = 0;
    const pek = [], onceki = [], onden = [], review = [];
    for (const u of subject.units) for (const t of u.topics) {
      order++;
      if (exclude.includes(t.id)) continue;
      const st = stats[t.id];
      const r = rate(st, today);
      if (denemeWrong[t.id]) { r.score += Math.min(6, 2 * denemeWrong[t.id]); r.why.push(`Denemede ${denemeWrong[t.id]} yanlış`); }
      const item = (score, why) => ({ topicId: t.id, score, why: why.join(' · '), status: r.status, order });
      const rv = P.reviewInfo(st, today);
      if (rv && rv.due) { review.push({ topicId: t.id, since: rv.since, over: S.diffDays(rv.next, today), why: [`Tekrar zamanı: ${rv.since} gün önce çalıştın`, ...r.why.filter((x) => !/gündür/.test(x))].join(' · '), order }); continue; }
      if (!graded) { // Türkçe: every topic, weakest first
        if (!started(t.id)) pek.push(item(r.score + 1, ['Henüz başlanmadı', ...r.why]));
        else pek.push(item(r.score, r.why));
      } else if (u.grade === grade || u.grade === grade + 1) {
        const cov = covered.has(t.id) || isSchool(state, t.id);
        if (cov && !started(t.id)) {
          pek.push(item(r.score + (fr.marked || isSchool(state, t.id) ? 5 : 4), [fr.marked || isSchool(state, t.id) ? 'Okulda işlendi, henüz soru çözülmedi' : 'Muhtemelen okulda işlendi (işaretlersen kesinleşir)', ...r.why]));
        } else if (started(t.id)) {
          pek.push(item(r.score, [...(cov ? [] : ['Kendin başladığın konu']), ...r.why]));
        }
      } else if (u.grade < grade) {
        if (r.status === 'saglam') continue;
        const tag = `${u.grade}. sınıf eksiği`;
        onceki.push(item(started(t.id) ? r.score : 1, [tag, ...(started(t.id) ? r.why : ['başlanmadı'])]));
      }
    }
    // ahead: the unstarted topics after the frontier, then the next grade, in curriculum order
    if (graded) {
      for (const x of fr.topics.slice(fr.count)) if (!started(x.t.id) && !isSchool(state, x.t.id) && !exclude.includes(x.t.id)) onden.push({ topicId: x.t.id, grade });
      for (const u of subject.units.filter((v) => v.grade === grade + 1)) for (const t of u.topics) if (!started(t.id) && !isSchool(state, t.id) && !exclude.includes(t.id)) onden.push({ topicId: t.id, grade: grade + 1 });
    }
    const byScore = (a, b) => b.score - a.score || a.order - b.order;
    pek.sort(byScore); onceki.sort(byScore);
    review.sort((a, b) => b.over - a.over || a.order - b.order);
    // deadline pace: unstarted topics left in this grade / weeks until the target date
    const remaining = fr.topics.filter((x) => !started(x.t.id) && !covered.has(x.t.id) && !isSchool(state, x.t.id)).length;
    let needPerWeek = 0, weeksLeft = null;
    if (aim.onden && aim.until && remaining) {
      weeksLeft = Math.ceil(S.diffDays(week, aim.until) / 7);
      needPerWeek = weeksLeft > 0 ? Math.ceil(remaining / weeksLeft) : remaining;
    }
    return { pek, onceki, onden, review, frontier: fr, remaining, needPerWeek, weeksLeft };
  };

  // progress toward "finish this grade by `until`": topics covered by school or started, and the
  // pace of the last 4 weeks (topics of this grade first solved then)
  P.aheadProgress = ({ state, subject, grade, aim, today }) => {
    const fr = P.frontier({ state, subject, grade, today });
    const first = {};
    for (const l of state.logs || []) if (l.topicId && +l.solved > 0 && (!first[l.topicId] || l.date < first[l.topicId])) first[l.topicId] = l.date;
    const ids = fr.topics.map((x) => x.t.id);
    const done = ids.filter((id, i) => i < fr.count || first[id]).length;
    const since = S.addDays(today, -28);
    const rate = ids.filter((id) => first[id] && first[id] >= since).length / 4;
    const left = fr.total - done;
    const weeksLeft = aim.until ? Math.ceil(S.diffDays(today, aim.until) / 7) : null;
    return {
      total: fr.total, done, left, rate, frontier: fr,
      needPerWeek: weeksLeft > 0 ? Math.ceil(left / weeksLeft) : left ? left : 0,
      finish: !left ? today : rate ? S.addDays(today, Math.ceil((7 * left) / rate)) : null,
    };
  };

  // suggested share of consolidation (vs going ahead): more when the covered topics are still weak
  P.suggestSplit = (frontier, stats) => {
    const covered = frontier.topics.slice(0, frontier.count);
    if (!covered.length) return { split: 35, weak: 0, covered: 0 };
    const weak = covered.filter((x) => ['yok', 'ogreniliyor'].includes(S.topicStatus(stats[x.t.id]))).length;
    return { split: Math.round(clamp(35 + (50 * weak) / covered.length, 35, 85) / 5) * 5, weak, covered: covered.length };
  };

  // weekly question goal: +10% after a week at >= 90%, same at 60-90%, lower below
  P.solvedIn = (state, week) => {
    const end = S.addDays(week, 6);
    return (state.logs || []).filter((l) => l.date >= week && l.date <= end).reduce((a, l) => a + (+l.solved || 0), 0);
  };
  P.suggestGoal = (state, week, baseline) => {
    const prevW = S.addDays(week, -7);
    const g = state.goals && state.goals[prevW];
    if (g) {
      const s = P.solvedIn(state, prevW);
      const pct = Math.round((100 * s) / g);
      if (s >= 0.9 * g) return { goal: round10(g * 1.1), why: `Geçen hafta ${s}/${g} (%${pct}) → %10 artırıldı` };
      if (s >= 0.6 * g) return { goal: g, why: `Geçen hafta ${s}/${g} (%${pct}) → aynı kaldı` };
      return { goal: round10(Math.max(s, g * 0.6)), why: `Geçen hafta ${s}/${g} (%${pct}) → düşürüldü` };
    }
    const last = [P.solvedIn(state, prevW), P.solvedIn(state, S.addDays(week, -14))].filter((x) => x > 0);
    if (last.length) {
      const avg = Math.round(last.reduce((a, b) => a + b, 0) / last.length);
      return { goal: round10(avg * 1.1), why: `Son haftalarda ortalama ${avg} soru → %10 fazlası` };
    }
    return { goal: baseline ? round10(baseline) : null, why: 'Ayırdığın süreye ve hızına göre' };
  };

  // P.generate({ state, prefs, week, today, curriculum, exam, goal?, pinned? }) ->
  //   { blocks, notes, candidates, summaries, goal, goalWhy, ahead }
  P.generate = ({ state, prefs, week, today, curriculum, exam, goal = null, pinned = [] }) => {
    prefs = P.prefs(prefs);
    const subjects = curriculum.subjects;
    const subjectOf = {};
    for (const s of subjects) for (const u of s.units) for (const t of u.topics) subjectOf[t.id] = s.id;
    const topicSubject = (id) => subjectOf[id];
    const grade = (state.settings && state.settings.grade) || 11;
    const notes = [];
    const blocks = [];
    const existing = (state.program && state.program[week]) || [];

    // 1. time per day
    const firstDay = today > week ? Math.min(7, S.diffDays(week, today)) : 0; // past days of this week are not planned
    const cap = prefs.minutes.map((m, i) => (i < firstDay ? 0 : m));
    const prev = (state.program && state.program[S.addDays(week, -7)]) || [];
    if (prev.length >= 3) {
      const ratio = prev.filter((b) => b.done).length / prev.length;
      if (ratio < 0.6) {
        const scale = Math.min(1, ratio + 0.15);
        for (let i = 0; i < 7; i++) cap[i] = Math.round(cap[i] * scale);
        notes.push(`Geçen hafta blokların %${Math.round(ratio * 100)}'ini yaptın; bu hafta süreyi %${Math.round(scale * 100)}'e indirdim. Az ama tamamlanan bir program daha çok işe yarar.`);
      }
    }
    const presence = Array.from({ length: 7 }, () => new Set());
    for (const b of existing) {
      cap[b.day] -= b.minutes || prefs.block;
      const sid = b.subject || topicSubject(b.topicId);
      if (sid) presence[b.day].add(sid);
    }
    const push = (b) => { blocks.push(b); cap[b.day] -= b.minutes; const sid = b.subject || topicSubject(b.topicId); if (sid) presence[b.day].add(sid); };

    // mock exam
    const dn = prefs.deneme;
    const ses = exam.sessions.find((s) => s.id === dn.session) || exam.sessions[0];
    if (dn.every > 0 && dn.day >= firstDay && !existing.some((b) => b.kind === 'deneme')) {
      const prevStart = S.addDays(week, -7), prevEnd = S.addDays(week, -1);
      const hadLastWeek = (state.denemeler || []).some((d) => d.date >= prevStart && d.date <= prevEnd) || prev.some((b) => b.kind === 'deneme');
      if (dn.every === 1 || !hadLastWeek) {
        blocks.push({ day: dn.day, kind: 'deneme', topicId: null, target: null, minutes: ses.minutes, note: `${ses.name} denemesi, sonra yanlışları konulara işle`, why: dn.every === 1 ? 'Haftalık deneme' : 'İki haftada bir deneme' });
        cap[dn.day] -= ses.minutes + DENEME_EXTRA;
      }
    }

    // error re-solves on the days they fall due (overdue ones on the first planned day)
    if (!existing.some((b) => b.kind === 'hata')) {
      const open = (state.errors || []).filter((e) => e.status === 'acik' && e.due);
      for (let i = firstDay; i < 7; i++) {
        const date = S.addDays(week, i);
        const n = open.filter((e) => (i === firstDay ? e.due <= date : e.due === date)).length;
        if (n && cap[i] > 0) {
          blocks.push({ day: i, kind: 'hata', topicId: null, target: null, minutes: P.HATA(n), why: `${n} soru tekrar zamanında` });
          cap[i] -= P.HATA(n);
        }
      }
    }

    // daily paragraph
    const enabled = prefs.subjects.filter((id) => subjects.some((s) => s.id === id));
    const turSubj = subjects.find((s) => s.id === 'tur');
    const parTopic = turSubj && turSubj.units.flatMap((u) => u.topics).find((t) => t.name === P.PARAGRAF.name);
    let parMinutes = 0;
    if (prefs.paragraf && parTopic) { // also when Türkçe itself is not among the subjects
      for (let i = firstDay; i < 7; i++) {
        if (cap[i] >= P.PARAGRAF.minutes && !existing.some((b) => b.day === i && b.topicId === parTopic.id)) {
          push({ day: i, kind: 'soru', topicId: parTopic.id, target: P.PARAGRAF.target, minutes: P.PARAGRAF.minutes, why: 'Her gün paragraf', fixed: true });
          parMinutes += P.PARAGRAF.minutes;
        }
      }
    }

    // 2. pools per subject, slots and subject share
    const stats = S.topicStats(state, today);
    const pins = pinned.filter((id) => topicSubject(id));
    const pools = {};
    const summaries = [];
    for (const id of enabled) {
      const subject = subjects.find((s) => s.id === id);
      const aim = P.aim(prefs, id, today);
      const exclude = [...pins, ...(prefs.paragraf && parTopic ? [parTopic.id] : [])];
      pools[id] = { ...P.pools({ state, subject, aim, today, week, grade, stats, exclude }), aim, subject };
    }
    const usable = (id) => {
      const p = pools[id];
      return pins.some((t) => topicSubject(t) === id) || p.review.length || (p.aim.pekistir && p.pek.length) || (p.aim.onden && p.onden.length) || (p.aim.onceki && p.onceki.length);
    };
    for (const id of enabled) if (!usable(id)) notes.push(`${pools[id].subject.name}: bu hedeflerle planlanacak konu yok. Hedeflerini değiştir ya da okulda işlenen üniteleri işaretle.`);
    const active = enabled.filter(usable);
    const slotsPerDay = cap.map((c) => Math.max(0, Math.floor(c / prefs.block)));
    const totalSlots = active.length ? slotsPerDay.reduce((a, b) => a + b, 0) : 0;
    const allW = P.subjectWeights(exam);
    const weights = {};
    for (const id of active) weights[id] = Math.max(allW[id] || 0, 2);
    if (weights.tur && parMinutes) weights.tur = Math.max(1, weights.tur - Math.round((weights.tur * parMinutes) / Math.max(1, totalSlots * prefs.block + parMinutes)));
    const share = P.allocate(totalSlots, weights);

    // 3. blocks per subject
    const picks = {}; // subjectId -> blocks without a day (pairs carry a `pair` key)
    let pairNo = 0;
    for (const id of active) {
      const { pek, onceki, onden, review, aim, frontier, needPerWeek, remaining, weeksLeft, subject } = pools[id];
      const target = P.target(state, id, prefs.block, topicSubject);
      const B = prefs.block;
      const out = [];
      let left = share[id] || 0;
      const pair = (topicId, whyKonu, whySoru) => {
        const key = 'p' + (++pairNo);
        out.push({ kind: 'konu', topicId, target: null, minutes: B, why: whyKonu, pair: key, first: true });
        out.push({ kind: 'soru', topicId, target, minutes: B, why: whySoru, pair: key });
      };
      // the topics picked for this week
      for (const t of pins.filter((x) => topicSubject(x) === id)) {
        if (left <= 0) break;
        if (!(stats[t] && stats[t].solved) && left >= 2) { pair(t, 'Senin seçimin · yeni konu: önce konuyu çalış', 'Senin seçimin · konu çalışmasından sonra soru'); left -= 2; }
        else { out.push({ kind: 'soru', topicId: t, target, minutes: B, why: 'Senin seçimin' }); left--; }
      }
      // settled topics due for review: one block a week per subject (two with plenty of time)
      for (const r of review.slice(0, left >= 8 ? 2 : left >= 2 ? 1 : 0)) {
        out.push({ kind: 'soru', topicId: r.topicId, target, minutes: B, why: r.why });
        left--;
      }
      // shares between the aims
      const pekOn = aim.pekistir && pek.length > 0;
      const ondenOn = aim.onden && onden.length > 0;
      const oncekiOn = aim.onceki && onceki.length > 0;
      let oncekiSlots = oncekiOn ? (pekOn || ondenOn ? Math.max(left >= 3 ? 1 : 0, Math.round(left * 0.2)) : left) : 0;
      const po = left - oncekiSlots;
      const sug = P.suggestSplit(frontier, stats);
      const split = prefs.split ?? sug.split;
      let ondenSlots = ondenOn ? (pekOn ? Math.round(po * (1 - split / 100)) : po) : 0;
      if (ondenOn && ondenSlots < needPerWeek * 2) ondenSlots = Math.max(ondenSlots, Math.min(needPerWeek * 2, po - (pekOn && po >= 3 ? 1 : 0)));
      ondenSlots -= ondenSlots % 2;
      const pairs = Math.min(ondenSlots / 2, onden.length);
      ondenSlots = pairs * 2;
      let pekSlots = po - ondenSlots;
      if (!pekOn && oncekiOn) { oncekiSlots += pekSlots; pekSlots = 0; }
      // pekiştir (and its leftovers) with interleaved review
      const pickFrom = (list, n, reviewable) => {
        const used = {}; // a topic at most twice a week, counting the blocks already in the program
        for (const b of existing) if (b.topicId) used[b.topicId] = (used[b.topicId] || 0) + 1;
        let k = 0;
        for (let slot = 0; slot < n; slot++) {
          if (reviewable && slot % 4 === 3) { out.push({ kind: 'tekrar', topicId: null, subject: id, target, minutes: B, why: 'Karışık tekrar: oturmuş konuları karışık sırayla çöz' }); continue; }
          let c = null;
          for (let tries = 0; tries < list.length && !c; tries++) { const x = list[k % list.length]; k++; if ((used[x.topicId] || 0) < 2) c = x; }
          if (!c) { out.push({ kind: 'tekrar', topicId: null, subject: id, target, minutes: B, why: 'Planlanacak başka konu kalmadı: karışık soru çöz' }); continue; }
          used[c.topicId] = (used[c.topicId] || 0) + 1;
          out.push({ kind: 'soru', topicId: c.topicId, target, minutes: B, why: c.why || 'Sıradaki konu' });
        }
      };
      onden.slice(0, pairs).forEach((x) => pair(x.topicId,
        `Yeni konu (okulun önünde${x.grade > grade ? `, ${x.grade}. sınıf` : ''}): önce konuyu çalış`,
        'Yeni konunun soruları: konu çalışmasından sonra'));
      // without "pekiştir", spare slots go to the topics already started (or mixed questions)
      const pekList = pekOn ? pek : pek.filter((c) => c.status !== 'yok');
      if (pekSlots) pickFrom(pekList, pekSlots, pekList.some((c) => c.status === 'pekisiyor' || c.status === 'saglam'));
      if (oncekiSlots) pickFrom(onceki, oncekiSlots, false);
      picks[id] = out;

      // summary for the draft header
      const startedInGrade = frontier.topics.filter((x) => stats[x.t.id] && stats[x.t.id].solved).length;
      const s = { id, name: subject.name, aim, graded: frontier.total > 0, frontier, startedInGrade, pairs, needPerWeek, remaining, weeksLeft,
        split: pekOn && ondenOn ? split : null, splitWhy: pekOn && ondenOn && prefs.split == null ? `Okulda işlenen ${sug.covered} konunun ${sug.weak}'i henüz pekişmedi → %${split} pekiştirme` : null };
      if (ondenOn && aim.until && remaining) {
        s.finish = pairs ? S.addDays(week, 7 * Math.ceil(remaining / pairs)) : null;
        if (weeksLeft <= 0) notes.push(`${subject.name}: ${grade}. sınıfı bitirme hedef tarihin geçti; ${remaining} konu kaldı.`);
        else if (pairs < needPerWeek) notes.push(`${subject.name}: ${P.fmtDay(aim.until)} hedefi için haftada ${needPerWeek} yeni konu gerekiyor, bu hafta ${pairs} tanesine yer var. Süreyi artır ya da tarihi ileri al.`);
      }
      summaries.push(s);
    }

    // 4. place: new-topic pairs first (konu, then soru 1-2 days later), then the rest spread out
    const free = [...slotsPerDay];
    const placed = [];
    const take = (d, sid) => { free[d]--; presence[d].add(sid); };
    const pairList = [];
    for (const id of active) for (const b of picks[id]) if (b.pair && b.first) pairList.push([id, b, picks[id].find((x) => x.pair === b.pair && !x.first)]);
    // interleave subjects so each gets early days
    pairList.sort((a, b) => picks[a[0]].indexOf(a[1]) - picks[b[0]].indexOf(b[1]));
    for (const [sid, konu, soru] of pairList) {
      let spot = null;
      for (const level of [0, 1, 2, 3]) {
        for (let d = 0; d < 7 && !spot; d++) {
          if (!free[d] || (level < 2 && presence[d].has(sid))) continue;
          const later = level < 3 ? [d + 1, d + 2, ...(level >= 1 ? [3, 4, 5, 6].map((x) => d + x) : [])] : [d];
          for (const e of later) {
            if (e > 6 || !free[e] || (e === d && free[d] < 2)) continue;
            if (level === 0 && presence[e].has(sid)) continue;
            spot = [d, e]; break;
          }
        }
        if (spot) break;
      }
      if (!spot) continue;
      take(spot[0], sid); take(spot[1], sid);
      placed.push({ sid, b: konu, day: spot[0], fixedDay: true }, { sid, b: soru, day: spot[1], fixedDay: true });
    }
    const order = [];
    const left = Object.fromEntries(Object.entries(picks).map(([id, l]) => [id, l.filter((b) => !b.pair)]));
    for (;;) {
      const ids = Object.keys(left).filter((id) => left[id].length).sort((a, b) => left[b].length - left[a].length || enabled.indexOf(a) - enabled.indexOf(b));
      if (!ids.length) break;
      order.push([ids[0], left[ids[0]].shift()]);
    }
    for (const [sid, b] of order) {
      let best = -1;
      for (const strict of [true, false]) {
        for (let i = 0; i < 7; i++) {
          if (!free[i] || (strict && presence[i].has(sid))) continue;
          if (best < 0 || free[i] > free[best]) best = i;
        }
        if (best >= 0) break;
      }
      if (best < 0) break;
      take(best, sid);
      placed.push({ sid, b, day: best });
    }
    // within a subject, the higher-priority topic gets the earlier day
    for (const sid of Object.keys(picks)) {
      const ps = placed.filter((x) => x.sid === sid && x.fixedDay && x.b.first);
      const slots = ps.map((x) => [x.day, placed.find((y) => y.b.pair === x.b.pair && !y.b.first).day]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      ps.forEach((x, i) => { x.day = slots[i][0]; placed.find((y) => y.b.pair === x.b.pair && !y.b.first).day = slots[i][1]; });
      const mine = placed.filter((x) => x.sid === sid && !x.fixedDay);
      const days = mine.map((x) => x.day).sort((a, b) => a - b);
      mine.forEach((x, i) => { x.day = days[i]; });
    }
    for (const x of placed) { const b = { ...x.b, day: x.day }; delete b.first; blocks.push(b); }

    // 5. weekly question goal, spread over the question blocks by pace
    const flexible = blocks.filter((b) => (b.kind === 'soru' || b.kind === 'tekrar') && !b.fixed);
    const fixedQ = blocks.filter((b) => b.fixed).reduce((a, b) => a + (b.target || 0), 0) + existing.reduce((a, b) => a + (b.target || 0), 0);
    const paceQ = flexible.reduce((a, b) => a + (b.target || 0), 0);
    let goalWhy;
    if (goal == null) {
      const set = state.goals && state.goals[week];
      const sug = set ? { goal: set, why: 'Bu haftanın hedefi' } : P.suggestGoal(state, week, fixedQ + paceQ);
      goal = sug.goal; goalWhy = sug.why;
    } else goalWhy = 'Senin hedefin';
    if (goal && paceQ) {
      const scale = Math.max(0, goal - fixedQ) / paceQ;
      flexible.forEach((b) => { b.target = round5(b.target * scale); });
      if (scale > 1.4) notes.push(`Haftalık ${goal} soru hedefi ayırdığın süreye sığmıyor: hızınla bu bloklarda yaklaşık ${fixedQ + paceQ} soru çözülür. Süreyi artır ya da hedefi düşür.`);
    }
    blocks.forEach((b) => { delete b.fixed; });

    // stable order inside a day: deneme, hata, paragraf, new topic before its questions, then the rest
    const rank = (b) => (b.kind === 'deneme' ? 0 : b.kind === 'hata' ? 1 : parTopic && b.topicId === parTopic.id ? 2 : b.kind === 'konu' ? 3 : 4);
    blocks.forEach((b, i) => { b._i = i; });
    blocks.sort((a, b) => a.day - b.day || rank(a) - rank(b) || a._i - b._i);
    blocks.forEach((b) => { delete b._i; });

    if (!totalSlots && !blocks.length) notes.push('Bu hafta için ayırdığın sürede yer kalmadı.');
    const candidates = Object.fromEntries(active.map((id) => {
      const { pek, onceki, aim } = pools[id];
      return [id, [...(aim.pekistir ? pek : pek.filter((c) => c.status !== 'yok')), ...(aim.onceki ? onceki : [])]];
    }));
    return { blocks, notes, candidates, summaries, goal, goalWhy };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = P;
  else root.P = P;
})(typeof window !== 'undefined' ? window : globalThis);
