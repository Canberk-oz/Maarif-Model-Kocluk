// "Hazırla": builds a draft weekly program from the user's own data.
// Pure (no DOM), so it runs in Node for tests (tests/planner.test.mjs).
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
    };
  };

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
    // every subject gets at least one slot when there are enough, taken from the biggest
    if (n >= ids.length) {
      for (const id of ids) {
        if (out[id]) continue;
        const big = ids.reduce((m, x) => (out[x] > out[m] ? x : m), ids[0]);
        out[big]--; out[id]++;
      }
    }
    return out;
  };

  const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const round5 = (x) => Math.max(5, Math.round(x / 5) * 5);

  // target questions for a block: the user's own median pace if they logged minutes at least 3 times
  P.target = (state, subjectId, minutes, topicSubject) => {
    const rates = (state.logs || []).filter((l) => l.minutes > 0 && l.solved > 0 && topicSubject(l.topicId) === subjectId).map((l) => l.solved / l.minutes);
    const perMin = rates.length >= 3 ? median(rates) : (P.RATE45[subjectId] || 20) / 45;
    return round5(perMin * minutes);
  };

  // Ranked candidate topics of a subject with the reasons behind the rank.
  P.candidates = ({ state, subject, today, grade, stats, exclude }) => {
    const recent = S.addDays(today, -30);
    const denemeWrong = {};
    for (const e of state.errors || []) if (e.origin === 'deneme' && e.topicId && e.created >= recent) denemeWrong[e.topicId] = (denemeWrong[e.topicId] || 0) + 1;
    const out = [];
    let order = 0;
    for (const u of subject.units) for (const t of u.topics) {
      order++;
      if (exclude && exclude.includes(t.id)) continue;
      const school = !!(state.topics && state.topics[t.id] && state.topics[t.id].school);
      const st = stats[t.id];
      const status = S.topicStatus(st);
      const earlier = !u.grade || u.grade < grade;
      if (!school && !earlier && status === 'yok' && !(st && st.openErrors)) continue;
      let score = 0;
      const why = [];
      const since = st && st.last ? S.diffDays(st.last, today) : null;
      if (status === 'yok') {
        if (school) { score += 5; why.push('Okulda işlendi, henüz soru çözülmedi'); }
        else { score += 1; why.push(u.grade ? 'Önceki sınıf konusu, başlanmadı' : 'Henüz başlanmadı'); }
      } else if (status === 'ogreniliyor') {
        score += 4;
        const acc = S.accuracy(st);
        why.push(acc < 60 ? `%${acc} doğru` : `Henüz ${st.solved} soru`);
      } else if (status === 'pekisiyor' && since >= 14) { score += 3; why.push(`${since} gündür çalışılmadı`); }
      else if (status === 'saglam' && since >= 30) { score += 1; why.push(`${since} gündür çalışılmadı`); }
      if (st && st.openErrors) { score += Math.min(6, 2 * st.openErrors); why.push(`${st.openErrors} açık hata`); }
      if (denemeWrong[t.id]) { score += Math.min(6, 2 * denemeWrong[t.id]); why.push(`Denemede ${denemeWrong[t.id]} yanlış`); }
      out.push({ topicId: t.id, score, why: why.join(' · '), status, order });
    }
    out.sort((a, b) => b.score - a.score || a.order - b.order);
    return out;
  };

  // P.generate({ state, prefs, week, today, curriculum, exam }) ->
  //   { blocks: [{ day, kind, topicId, subject, target, minutes, why, note }], notes: [...], candidates: { subjectId: [...] } }
  P.generate = ({ state, prefs, week, today, curriculum, exam }) => {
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
    // adaptive load: last week's completion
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
    if (prefs.paragraf && parTopic && enabled.includes('tur')) {
      for (let i = firstDay; i < 7; i++) {
        if (cap[i] >= P.PARAGRAF.minutes && !existing.some((b) => b.day === i && b.topicId === parTopic.id)) {
          push({ day: i, kind: 'soru', topicId: parTopic.id, target: P.PARAGRAF.target, minutes: P.PARAGRAF.minutes, why: 'Her gün paragraf: okuma hızı düzenli çalışmayla gelir' });
          parMinutes += P.PARAGRAF.minutes;
        }
      }
    }

    // 2. candidate topics, slots and subject share
    const stats = S.topicStats(state, today);
    const candidates = {};
    for (const id of enabled) {
      const subject = subjects.find((s) => s.id === id);
      candidates[id] = P.candidates({ state, subject, today, grade, stats, exclude: prefs.paragraf && parTopic ? [parTopic.id] : [] });
      if (!candidates[id].length) notes.push(`${subject.name}: planlanacak konu yok. Okulda işlenen üniteleri Konular ekranında işaretle.`);
    }
    const active = enabled.filter((id) => candidates[id].length);
    const slotsPerDay = cap.map((c) => Math.max(0, Math.floor(c / prefs.block)));
    const totalSlots = active.length ? slotsPerDay.reduce((a, b) => a + b, 0) : 0;
    const allW = P.subjectWeights(exam);
    const weights = {};
    for (const id of active) weights[id] = Math.max(allW[id] || 0, 2);
    // the daily paragraph already covers part of Türkçe's share
    if (weights.tur && parMinutes) weights.tur = Math.max(1, weights.tur - Math.round((weights.tur * parMinutes) / Math.max(1, totalSlots * prefs.block + parMinutes)));
    const share = P.allocate(totalSlots, weights);

    // 3. topics per subject
    const picks = {}; // subjectId -> [block without day]
    for (const id of active) {
      const list = candidates[id];
      const n = share[id] || 0;
      const reviewable = list.some((c) => c.status === 'pekisiyor' || c.status === 'saglam');
      const target = P.target(state, id, prefs.block, topicSubject);
      const out = [];
      const used = {};
      let k = 0;
      for (let slot = 0; slot < n; slot++) {
        if (reviewable && slot % 4 === 3) {
          out.push({ kind: 'tekrar', topicId: null, subject: id, target, minutes: prefs.block, why: 'Karışık tekrar: oturmuş konuları karışık sırayla çöz' });
          continue;
        }
        let c = null;
        for (let tries = 0; tries < list.length && !c; tries++) {
          const x = list[k % list.length];
          k++;
          if ((used[x.topicId] || 0) < 2) c = x;
        }
        if (!c) {
          out.push({ kind: 'tekrar', topicId: null, subject: id, target, minutes: prefs.block, why: 'Planlanacak başka konu kalmadı: karışık soru çöz' });
          continue;
        }
        used[c.topicId] = (used[c.topicId] || 0) + 1;
        out.push({ kind: 'soru', topicId: c.topicId, target, minutes: prefs.block, why: c.why || 'Sıradaki konu' });
      }
      picks[id] = out;
    }

    // 4. spread over the days: biggest subject first, a subject at most once a day when possible
    const free = [...slotsPerDay];
    const order = [];
    const left = Object.fromEntries(Object.entries(picks).map(([id, l]) => [id, [...l]]));
    for (;;) {
      const ids = Object.keys(left).filter((id) => left[id].length).sort((a, b) => left[b].length - left[a].length || enabled.indexOf(a) - enabled.indexOf(b));
      if (!ids.length) break;
      order.push([ids[0], left[ids[0]].shift()]);
    }
    const placed = [];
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
      free[best]--;
      presence[best].add(sid);
      placed.push({ sid, b, day: best });
    }
    // within a subject, the higher-priority topic gets the earlier day
    for (const sid of Object.keys(picks)) {
      const mine = placed.filter((x) => x.sid === sid);
      const days = mine.map((x) => x.day).sort((a, b) => a - b);
      mine.forEach((x, i) => blocks.push({ ...x.b, day: days[i] }));
    }

    // stable order inside a day: deneme, hata, paragraf, then the rest as placed
    const rank = (b) => (b.kind === 'deneme' ? 0 : b.kind === 'hata' ? 1 : parTopic && b.topicId === parTopic.id ? 2 : 3);
    blocks.forEach((b, i) => { b._i = i; });
    blocks.sort((a, b) => a.day - b.day || rank(a) - rank(b) || a._i - b._i);
    blocks.forEach((b) => { delete b._i; });

    if (!Object.values(state.topics || {}).some((t) => t.school)) {
      notes.push('İpucu: Konular ekranında okulda işlenen üniteleri işaretlersen program okuldaki konularına göre gelir. Şimdilik önceki sınıfların konularından seçtim.');
    }
    if (!totalSlots && !blocks.length) notes.push('Bu hafta için ayırdığın sürede yer kalmadı.');
    return { blocks, notes, candidates };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = P;
  else root.P = P;
})(typeof window !== 'undefined' ? window : globalThis);
