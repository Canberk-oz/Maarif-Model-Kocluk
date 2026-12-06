// İstatistik screen: consistency, weekly volume, accuracy by subject, coverage, error notebook.
(function () {
  'use strict';
  const h = U.h;
  const fmt = (n) => Math.round(n).toLocaleString('tr-TR');
  const subjectOf = (id) => { const x = id && U.topic(id); return x ? x.s.id : undefined; };
  const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  // meter list: one bar per row, each against its own whole
  const meters = (rows, max) => h('ul', { class: 'hbars' }, rows.map((r) => h('li', { title: r.title || '' },
    h('span', { class: 'hb-label' }, r.label, r.sub && h('span', { class: 'hb-sub' }, r.sub)),
    h('span', { class: 'hb-track', role: 'img', 'aria-label': `${r.label}: ${r.text}` }, h('span', { class: 'hb', style: { width: `${Math.max(0, Math.min(100, (100 * r.value) / (r.max || max || 1)))}%` } })),
    h('span', { class: 'hb-val' }, r.text))));

  Screens.istatistik = () => {
    const st = Store.state;
    const ui = (App.ui.stats ||= { range: 30 });
    const today = S.today();
    const perDay = {};
    st.logs.forEach((l) => { perDay[l.date] = (perDay[l.date] || 0) + (+l.solved || 0); });

    // headline numbers
    let streak = 0;
    for (let d = perDay[today] ? today : S.addDays(today, -1); perDay[d]; d = S.addDays(d, -1)) streak++;
    const last30 = Array.from({ length: 30 }, (_, i) => S.addDays(today, -i));
    const days30 = last30.filter((d) => perDay[d]).length;
    const total = st.logs.reduce((a, l) => a + (+l.solved || 0), 0);
    const correct = st.logs.reduce((a, l) => a + (+l.correct || 0), 0);

    if (!st.logs.length && !st.errors.length) {
      return h('section', {}, h('h1', {}, 'İstatistik'),
        h('p', { class: 'empty' }, 'Soru kaydettikçe burada düzenin, haftalık soru sayın, derslere göre doğruluğun ve müfredatın ne kadarına başladığın görünecek.'),
        h('div', { class: 'row center' }, h('button', { class: 'btn primary', onclick: () => F.openLog() }, 'Soru kaydet')));
    }

    // weekly volume, last 12 weeks, with the planned target
    const thisWeek = S.weekStart(today);
    const weeks = Array.from({ length: 12 }, (_, i) => S.addDays(thisWeek, -7 * (11 - i)));
    const weekData = weeks.map((w) => {
      let v = 0;
      for (let d = 0; d < 7; d++) v += perDay[S.addDays(w, d)] || 0;
      const target = (st.goals || {})[w] || (st.program[w] || []).reduce((a, b) => a + (b.target || 0), 0);
      return { label: U.fmtDate(w).split(' ')[0], full: `${U.fmtDate(w)} haftası`, value: v, target };
    });
    const maxIdx = weekData.reduce((m, d, i) => (d.value > weekData[m].value ? i : m), 0);

    // accuracy by subject
    const from = ui.range ? S.addDays(today, -ui.range + 1) : '';
    const bySubj = {};
    st.logs.filter((l) => l.date >= from).forEach((l) => {
      const id = subjectOf(l.topicId); if (!id) return;
      const x = (bySubj[id] ||= { solved: 0, correct: 0 });
      x.solved += +l.solved || 0; x.correct += +l.correct || 0;
    });
    const accRows = U.subjects.filter((s) => bySubj[s.id] && bySubj[s.id].solved).map((s) => {
      const x = bySubj[s.id]; const acc = Math.round((100 * x.correct) / x.solved);
      return { label: U.SUBJECT_SHORT[s.id] || s.name, sub: `${fmt(x.solved)} soru`, value: acc, text: `%${acc}` };
    });

    // coverage of the curriculum by status
    const tstats = S.topicStats(st, today);
    const coverage = U.subjects.map((s) => {
      const c = { yok: 0, ogreniliyor: 0, pekisiyor: 0, saglam: 0 };
      let n = 0;
      s.units.forEach((u) => u.topics.forEach((t) => { c[S.topicStatus(tstats[t.id])]++; n++; }));
      return { s, c, n };
    });

    // error notebook
    const open = st.errors.filter((e) => e.status === 'acik').length;
    const closed = st.errors.filter((e) => e.status === 'bitti');
    const closeDays = closed.filter((e) => e.closed).map((e) => S.diffDays(e.created, e.closed));
    const reasons = F.REASONS.map(([k, l]) => ({ label: l, value: st.errors.filter((e) => e.reason === k).length })).filter((r) => r.value).sort((a, b) => b.value - a.value);
    const maxReason = reasons.length ? reasons[0].value : 1;

    // time, only if minutes were logged
    const minutesIn = (a, b) => st.logs.filter((l) => l.date >= a && l.date <= b).reduce((x, l) => x + (+l.minutes || 0), 0);
    const minWeek = minutesIn(thisWeek, today), min4 = minutesIn(S.addDays(thisWeek, -21), today);
    // goals: going ahead of school, per subject
    const prefs = P.prefs(st.settings.plan);
    const grade = st.settings.grade || 11;
    const aheads = U.subjects.filter((s) => prefs.subjects.includes(s.id)).map((s) => {
      const aim = P.aim(prefs, s.id, today);
      if (!aim.onden) return null;
      const p = P.aheadProgress({ state: st, subject: s, grade, aim, today });
      return p.total ? { s, aim, p } : null;
    }).filter(Boolean);
    const hm = (m) => (m >= 60 ? `${Math.floor(m / 60)} sa ${m % 60 ? (m % 60) + ' dk' : ''}` : `${m} dk`);

    return h('section', { class: 'insights' },
      h('h1', {}, 'İstatistik'),
      h('div', { class: 'summary four' },
        h('div', {}, h('b', {}, streak), h('span', {}, 'gün üst üste')),
        h('div', {}, h('b', {}, `${days30}/30`), h('span', {}, 'gün (son 30)')),
        h('div', {}, h('b', {}, fmt(total)), h('span', {}, 'toplam soru')),
        h('div', {}, h('b', {}, total ? `%${Math.round((100 * correct) / total)}` : '—'), h('span', {}, 'doğru'))),

      h('section', { class: 'card' },
        h('h2', {}, 'Düzen'),
        h('p', { class: 'meta' }, 'Son 12 hafta, her gün çözdüğün soru. Uzun aralar yerine az ama her gün çalışmak kalıcılığı artırır.'),
        Charts.heatmap({ perDay, today })),

      h('section', { class: 'card' },
        h('h2', {}, 'Haftalık soru'),
        h('p', { class: 'meta' }, 'Son 12 hafta. Çizgi, o haftanın soru hedefi.'),
        Charts.columns({ label: 'Haftalık çözülen soru', data: weekData, mark: [...new Set([maxIdx, weekData.length - 1])] })),

      aheads.length > 0 && h('section', { class: 'card' },
        h('h2', {}, 'Hedefler'),
        h('p', { class: 'meta' }, `Okulun önüne geçtiğin dersler: ${grade}. sınıf konularından okulda işlenen ya da senin başladığın.`),
        meters(aheads.map(({ s, aim, p }) => {
          const late = aim.until && (!p.finish || p.finish > aim.until);
          return {
            label: U.SUBJECT_SHORT[s.id] || s.name,
            sub: p.left
              ? `${aim.until ? `${P.fmtDay(aim.until)} için haftada ${p.needPerWeek} yeni konu gerekli · ` : ''}son 4 hafta: haftada ${U.fmtNet(p.rate)}${p.finish ? ` · bu hızla ${U.fmtDate(p.finish)}` : ''}${late ? ' · geride' : ''}`
              : `${grade}. sınıf tamam`,
            value: p.done, max: p.total, text: `${p.done}/${p.total}`,
          };
        }))),

      h('section', { class: 'card' },
        h('div', { class: 'row between wrap' }, h('h2', {}, 'Derslere göre doğruluk'),
          U.chips([[30, 'Son 30 gün'], [0, 'Tümü']], ui.range, (v) => { ui.range = v; App.render(); }, { label: 'Aralık' })),
        accRows.length ? meters(accRows, 100) : h('p', { class: 'muted' }, 'Bu aralıkta kayıt yok.')),

      h('section', { class: 'card' },
        h('h2', {}, 'Müfredat'),
        h('p', { class: 'meta' }, 'Konu durumları kaydettiğin sorulara göre hesaplanır.'),
        h('div', { class: 'legend' }, ['saglam', 'pekisiyor', 'ogreniliyor', 'yok'].map((k) => h('span', {}, h('span', { class: 'sdot s-' + k }), ' ' + S.STATUS[k]))),
        h('ul', { class: 'coverage' }, coverage.map(({ s, c, n }) => h('li', {},
          h('button', { class: 'link', onclick: () => { (App.ui.topics ||= { subject: s.id, grade: null, exam: 'all', open: {} }).subject = s.id; App.ui.topics.grade = null; location.hash = '#/konular'; } }, U.SUBJECT_SHORT[s.id] || s.name),
          Screens.statusBar(c, n),
          h('span', { class: 'meta nowrap' }, `${n - c.yok}/${n}`))))),

      h('section', { class: 'card' },
        h('h2', {}, 'Hata defteri'),
        h('div', { class: 'summary' },
          h('div', {}, h('b', {}, open), h('span', {}, 'açık')),
          h('div', {}, h('b', {}, closed.length), h('span', {}, 'bitti')),
          h('div', {}, h('b', {}, closeDays.length ? `${Math.round(median(closeDays))} gün` : '—'), h('span', {}, 'kapanma süresi (ortanca)'))),
        reasons.length > 0 && h('h3', {}, 'Hataların nedeni'),
        reasons.length > 0 && meters(reasons.map((r) => ({ ...r, text: String(r.value) })), maxReason)),

      min4 > 0 && h('section', { class: 'card' },
        h('h2', {}, 'Süre'),
        h('p', {}, `Bu hafta ${hm(minWeek)} · son 4 hafta ${hm(min4)}`),
        h('p', { class: 'meta' }, 'Yalnızca süre girdiğin kayıtlar sayılır.')));
  };
})();
