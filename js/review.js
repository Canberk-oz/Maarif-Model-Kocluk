// Weekly review sheet: what happened this week, a note to self, then plan the next one.
(function () {
  'use strict';
  const h = U.h;
  const subjectOf = (id) => { const x = id && U.topic(id); return x ? x.s.id : undefined; };
  const signed = (n, unit = '') => (n > 0 ? '+' : n < 0 ? '−' : '±') + U.fmtNet(Math.abs(n)) + unit;

  App.weekSummary = (week) => S.weekSummary(Store.state, week, window.EXAM, subjectOf);

  // the most recent finished-or-current week without a review note that has something in it
  App.pendingReview = () => {
    const today = S.today();
    const wd = S.weekday(today);
    const week = wd === 6 ? S.weekStart(today) : wd <= 1 ? S.addDays(S.weekStart(today), -7) : null;
    if (!week || (Store.state.reviews || {})[week]) return null;
    return App.weekSummary(week).empty ? null : week;
  };

  App.openReview = (week) => {
    const w = App.weekSummary(week);
    const st = Store.state;
    const prevNote = (st.reviews || {})[S.addDays(week, -7)];
    const saved = (st.reviews || {})[week];
    U.sheet(`Hafta özeti · ${U.fmtDate(week)} – ${U.fmtDate(w.end)}`, (close) => {
      const note = h('textarea', { rows: 3, maxlength: 400, placeholder: 'ör. Fizik bloklarını hep erteledim; bu hafta sabaha alacağım.', value: saved ? saved.note : '' });
      const save = () => {
        const text = note.value.trim();
        Store.update((s) => { s.reviews ||= {}; if (text) s.reviews[week] = { note: text, created: S.today() }; else delete s.reviews[week]; });
      };
      if (w.empty) return h('div', {}, h('p', { class: 'empty' }, 'Bu hafta için kayıt yok.'));
      const tile = (value, label) => h('div', {}, h('b', {}, value), h('span', {}, label));
      return h('div', { class: 'review stack' },
        prevNote && h('p', { class: 'notice' }, h('span', {}, h('b', {}, 'Geçen hafta kendine notun: '), prevNote.note)),
        h('div', { class: 'summary four' },
          tile(`${w.blocks.done}/${w.blocks.planned}`, 'blok tamam'),
          tile(`${w.solved}${w.target ? '/' + w.target : ''}`, 'soru / hedef'),
          tile(w.accuracy == null ? '—' : `%${w.accuracy}`, 'doğru'),
          tile(`${w.daysStudied}/7`, 'gün çalıştın')),
        w.goal && h('p', { class: 'goal-line' }, (() => {
          const next = P.suggestGoal(st, S.addDays(week, 7));
          return `Haftalık hedefin %${Math.round((100 * w.solved) / w.goal)}'i → gelecek hafta önerilen hedef ${next.goal} soru`;
        })()),

        h('section', { class: 'card' },
          h('h3', {}, 'Günlere göre çözülen soru'),
          Charts.columns({ label: 'Günlere göre çözülen soru', data: w.perDay.map((v, i) => ({ label: U.DAYS_SHORT[i], full: `${U.DAYS[i]} ${U.fmtDate(S.addDays(week, i))}`, value: v })),
            mark: [w.perDay.indexOf(Math.max(...w.perDay))] })),

        w.subjects.length > 0 && h('section', { class: 'card' },
          h('h3', {}, 'Derslere göre'),
          h('table', { class: 'num' },
            h('thead', {}, h('tr', {}, h('th', {}, 'Ders'), h('th', {}, 'Soru'), h('th', {}, 'Doğru'), h('th', {}, 'Geçen hafta'))),
            h('tbody', {}, w.subjects.map((x) => h('tr', {},
              h('td', {}, U.subjectById[x.id].name),
              h('td', {}, x.solved),
              h('td', {}, x.solved ? `%${Math.round((100 * x.correct) / x.solved)}` : '—'),
              h('td', { class: 'meta' }, x.prevSolved ? `${x.prevSolved} soru · %${Math.round((100 * x.prevCorrect) / x.prevSolved)}` : '—')))))),

        h('section', { class: 'card' },
          h('h3', {}, 'Hata defteri'),
          h('p', {}, `${w.errors.added} yeni hata · ${w.errors.solved} tekrar çözüldü · ${w.errors.failed} yine yapılamadı · ${w.errors.closed} kapandı`),
          w.errors.failed > w.errors.solved && h('p', { class: 'meta' }, 'Yapamadıkların çözdüklerinden çok: bu sorular yarın tekrar gelecek. Konu eksiği varsa önce konuya dön.')),

        w.denemeler.length > 0 && h('section', { class: 'card' },
          h('h3', {}, 'Denemeler'),
          h('ul', { class: 'loglist' }, w.denemeler.map((d) => h('li', {},
            h('span', { class: 'grow' }, `${d.name || d.session.toUpperCase()} · ${U.fmtDate(d.date)}`),
            h('b', {}, `${U.fmtNet(d.net)} net`),
            d.delta != null && h('span', { class: 'meta' }, ` ${signed(d.delta)}`))))),

        (w.statusUp.length > 0 || w.started > 0) && h('section', { class: 'card' },
          h('h3', {}, 'İlerleyen konular'),
          w.started > 0 && h('p', {}, `${w.started} yeni konuya başladın.`),
          w.statusUp.length > 0 && h('ul', { class: 'loglist' }, w.statusUp.slice(0, 8).map((x) => h('li', {},
            h('span', { class: 'grow' }, U.topicName(x.topicId)),
            h('span', { class: 'meta nowrap' }, `${S.STATUS[x.from]} → `, h('b', {}, S.STATUS[x.to])))))),

        w.topWrong.length > 0 && h('section', { class: 'card' },
          h('h3', {}, 'En çok yanlış'),
          h('ul', { class: 'loglist' }, w.topWrong.map((x) => h('li', {},
            h('button', { class: 'link grow', onclick: () => { close(); App.openTopic(x.topicId); } }, U.topicName(x.topicId)),
            h('span', { class: 'meta' }, `${x.wrong} yanlış`))))),

        h('label', { class: 'field' }, h('span', { class: 'label' }, 'Gelecek hafta neyi farklı yapacağım?'), note,
          h('span', { class: 'hint' }, 'Bir cümle yeter. Gelecek haftanın özetinde karşına çıkar.')),
        h('div', { class: 'row end sticky-actions' },
          h('button', { class: 'btn ghost', onclick: () => { save(); close(); U.toast('Not kaydedildi.'); } }, 'Kaydet'),
          h('button', { class: 'btn primary', onclick: () => { save(); close(); F.openPlan(S.addDays(week, 7)); } }, 'Gelecek haftayı hazırla')));
    }, { wide: true, noAutofocus: true });
  };
})();
