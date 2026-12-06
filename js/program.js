// Haftalık program (weekly program) screen.
(function () {
  'use strict';
  const h = U.h;

  Screens.program = () => {
    const st = Store.state;
    const ui = (App.ui.program ||= { week: S.weekStart(S.today()) });
    const week = ui.week;
    const today = S.today();
    const blocks = st.program[week] || [];
    const prevWeek = S.addDays(week, -7);
    const prevBlocks = st.program[prevWeek] || [];

    const copyPrev = () => Store.update((s) => {
      s.program[week] = [...(s.program[week] || []), ...prevBlocks.map((b) => ({ id: U.uid(), created: today, day: b.day, kind: b.kind, topicId: b.topicId, subject: b.subject || null, target: b.target, minutes: b.minutes, note: b.note }))];
    });

    const days = U.DAYS.map((name, i) => {
      const date = S.addDays(week, i);
      const list = blocks.filter((b) => b.day === i);
      return h('div', { class: 'day' + (date === today ? ' today' : '') },
        h('div', { class: 'day-head' },
          h('span', {}, h('b', {}, name), ' ', h('span', { class: 'meta' }, U.fmtDate(date))),
          h('button', { class: 'btn small ghost', 'aria-label': `${name} gününe ekle`, onclick: () => F.openBlock({ week, day: i }) }, '+ Ekle')),
        list.map((b) => h('div', { class: 'block-row' },
          Screens.blockCard(week, b, { compact: true }),
          h('button', { class: 'icon-btn', 'aria-label': 'Düzenle', title: 'Düzenle / taşı', onclick: () => F.openBlock({ week, block: b }) }, '✎'))));
    });

    const planned = blocks.length, done = blocks.filter((b) => b.done).length;
    const goal = (st.goals || {})[week];
    const targetQ = goal || blocks.reduce((a, b) => a + (b.target || 0), 0);
    const weekEnd = S.addDays(week, 6);
    const solved = st.logs.filter((l) => l.date >= week && l.date <= weekEnd).reduce((a, l) => a + l.solved, 0);

    return h('section', {},
      h('div', { class: 'row between' },
        h('button', { class: 'icon-btn', 'aria-label': 'Önceki hafta', onclick: () => { ui.week = prevWeek; App.render(); } }, '‹'),
        h('div', { class: 'center' }, h('h1', {}, 'Haftalık program'), h('div', { class: 'meta' }, `${U.fmtDate(week)} – ${U.fmtDate(weekEnd)}`,
          week !== S.weekStart(today) && h('button', { class: 'link', onclick: () => { ui.week = S.weekStart(today); App.render(); } }, ' · Bu hafta'))),
        h('button', { class: 'icon-btn', 'aria-label': 'Sonraki hafta', onclick: () => { ui.week = S.addDays(week, 7); App.render(); } }, '›')),
      h('div', { class: 'summary' },
        h('div', {}, h('b', {}, `${done}/${planned}`), h('span', {}, 'blok tamam')),
        h('div', {}, h('b', {}, `${solved}${targetQ ? '/' + targetQ : ''}`), h('span', {}, goal ? 'soru / haftalık hedef' : 'soru (yapılan/hedef)'))),
      !blocks.length && h('div', { class: 'empty' },
        h('p', {}, 'Bu hafta boş. "Hazırla" konu durumuna, açık hatalarına ve ayırdığın süreye göre bir taslak çıkarır; ya da her güne kendin ekle.'),
        h('div', { class: 'row center wrap' },
          h('button', { class: 'btn primary', onclick: () => F.openPlan(week) }, 'Hazırla'),
          prevBlocks.length > 0 && h('button', { class: 'btn ghost', onclick: copyPrev }, `Geçen haftayı kopyala (${prevBlocks.length} blok)`))),
      (blocks.length > 0 || solved > 0) && h('div', { class: 'row end wrap' },
        week <= today && h('button', { class: 'btn small ghost', onclick: () => App.openReview(week) }, 'Haftanın özeti'),
        blocks.length > 0 && week >= S.weekStart(today) && h('button', { class: 'btn small ghost', onclick: () => F.openPlan(week) }, 'Hazırla: boş zamanları doldur')),
      h('div', { class: 'days' }, days),
      blocks.length > 0 && prevBlocks.length > 0 && h('button', { class: 'link', onclick: copyPrev }, 'Geçen haftanın bloklarını da ekle'));
  };
})();
