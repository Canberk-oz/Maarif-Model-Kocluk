// Bugün (Today) screen.
(function () {
  'use strict';
  const h = U.h;

  // A program block as a card (also used by the weekly program screen).
  Screens.blockCard = (week, b, { compact = false } = {}) => {
    const log = b.doneLogId && Store.state.logs.find((l) => l.id === b.doneLogId);
    const target = [b.target && `${b.target} soru`, b.minutes && `${b.minutes} dk`].filter(Boolean).join(' · ');
    return h('article', { class: 'card block-card kind-' + b.kind + (b.done ? ' done' : '') },
      h('div', { class: 'grow' },
        h('div', { class: 'kicker' }, F.kindLabel(b.kind), target && ` · ${target}`),
        h('div', { class: 'title' }, F.blockTitle(b)),
        b.topicId && !compact && h('div', { class: 'meta' }, U.topicPath(b.topicId)),
        b.note && h('div', { class: 'meta' }, b.note),
        b.why && !b.done && h('div', { class: 'why' }, b.why),
        log && h('div', { class: 'result' }, `${log.solved} soru · ${log.correct} doğru · ${log.wrong} yanlış`)),
      b.done
        ? h('button', { class: 'btn small ghost', 'aria-label': 'Tamamlandı, geri al', title: 'Geri al', onclick: () => F.undoBlock(week, b) }, '✓')
        : h('button', { class: 'btn small primary', onclick: () => F.completeBlock(week, b) }, 'Yaptım'));
  };

  Screens.bugun = () => {
    const st = Store.state;
    const today = S.today();
    const week = S.weekStart(today);
    const wd = S.weekday(today);
    const blocks = (st.program[week] || []).filter((b) => b.day === wd);
    const due = st.errors.filter((e) => S.isDue(e, today));
    const daysLeft = S.diffDays(today, st.settings.examDate);
    const weekBlocks = st.program[week] || [];
    const todayLogs = st.logs.filter((l) => l.date === today);
    const todaySolved = todayLogs.reduce((a, l) => a + l.solved, 0);
    const todayTarget = blocks.reduce((a, b) => a + (b.target || 0), 0);
    const goal = (st.goals || {})[week];
    const weekSolved = goal ? st.logs.filter((l) => l.date >= week && l.date <= S.addDays(week, 6)).reduce((a, l) => a + l.solved, 0) : 0;

    const reviewWeek = App.pendingReview();
    const hasData = st.logs.length + st.errors.length + st.denemeler.length > 0;
    const lastBackup = st.settings.lastBackup;
    const needBackup = !!hasData && (lastBackup ? S.diffDays(lastBackup, today) >= 7 : S.diffDays(st.settings.createdAt, today) >= 3);

    return h('section', {},
      h('div', { class: 'hero' },
        h('div', {}, h('div', { class: 'kicker' }, `${U.DAYS[wd]}, ${U.fmtDateLong(today)}`),
          h('h1', {}, daysLeft > 0 ? `YKS'ye ${daysLeft} gün` : 'Sınav günü geldi')),
        h('div', { class: 'hero-stats' },
          h('div', {}, h('b', {}, todayTarget ? `${todaySolved}/${todayTarget}` : todaySolved), h('span', {}, 'bugün soru')),
          goal && h('div', { class: 'goal-stat' }, h('b', {}, `${weekSolved}/${goal}`), h('span', {}, 'haftalık hedef')),
          h('div', {}, h('b', {}, `${weekBlocks.filter((b) => b.done).length}/${weekBlocks.length}`), h('span', {}, 'haftalık blok'))),
        hasData && h('a', { class: 'hero-link', href: '#/istatistik' }, 'İstatistik →')),

      needBackup && h('div', { class: 'notice' },
        h('span', {}, lastBackup ? `Son yedek ${U.fmtDate(lastBackup)}. Veriler yalnızca bu telefonda duruyor.` : 'Henüz yedek almadın. Veriler yalnızca bu telefonda duruyor.'),
        h('button', { class: 'btn small', onclick: () => Store.exportData() }, 'Yedek al')),

      reviewWeek && h('div', { class: 'notice' },
        h('span', {}, reviewWeek === week ? 'Hafta bitiyor: bu haftanın özetine bak, kendine bir not bırak.' : 'Geçen haftanın özeti hazır: ne oldu, neyi değiştireceksin?'),
        h('button', { class: 'btn small', onclick: () => App.openReview(reviewWeek) }, 'Özete bak')),

      h('h2', {}, 'Bugünün programı'),
      blocks.length
        ? h('div', { class: 'stack' }, blocks.map((b) => Screens.blockCard(week, b)))
        : h('div', { class: 'empty' }, h('p', {}, weekBlocks.length ? 'Bugün için blok yok.' : 'Bu hafta için program yok.'),
          h('div', { class: 'row center wrap' },
            weekBlocks.length
              ? h('a', { class: 'btn primary', href: '#/program' }, 'Programa git')
              : h('button', { class: 'btn primary', onclick: () => F.openPlan(week) }, 'Haftayı hazırla'),
            h('button', { class: 'btn ghost', onclick: () => F.openLog() }, 'Soru kaydet')),
          !weekBlocks.length && h('p', { class: 'meta' }, 'Hazırla; konu durumuna, açık hatalarına ve ayırdığın süreye göre bir taslak çıkarır. İstersen ', h('a', { href: '#/program' }, 'kendin kur'), '.')),

      h('h2', {}, 'Hata tekrarları', due.length ? ` (${due.length})` : ''),
      due.length
        ? h('div', { class: 'stack' }, due.slice(0, 5).map((e) => Screens.errorCard(e, { today })),
          due.length > 5 && h('a', { class: 'link', href: '#/hatalar' }, `Tümünü gör (${due.length})`))
        : h('p', { class: 'muted' }, st.errors.length ? 'Bugün tekrar edilecek soru yok.' : 'Yanlış yaptığın soruları hata defterine eklersen, unutmadan önce burada yeniden karşına çıkarırım.'),

      todayLogs.length > 0 && h('div', {},
        h('h2', {}, 'Bugünkü kayıtlar'),
        h('ul', { class: 'loglist' }, todayLogs.map((l) => h('li', {},
          h('span', { class: 'grow' }, U.topicName(l.topicId)),
          h('span', { class: 'meta' }, `${l.solved} soru · ${l.correct}D ${l.wrong}Y`))))));
  };
})();
