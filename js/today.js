// Bugün (Today) screen: a greeting band with today's ring and the week, the next block, then the rest.
(function () {
  'use strict';
  const h = U.h;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };

  // A program block as a card (also used by the weekly program screen).
  Screens.blockCard = (week, b, { compact = false, big = false, quiet = false } = {}) => {
    const log = b.doneLogId && Store.state.logs.find((l) => l.id === b.doneLogId);
    const target = [b.target && `${b.target} soru`, b.minutes && `${b.minutes} dk`].filter(Boolean).join(' · ');
    return h('article', { class: 'card block-card kind-' + b.kind + (b.done ? ' done' : '') + (big ? ' big' : '') },
      F.kindDot(b.kind),
      h('div', { class: 'grow' },
        h('div', { class: 'kicker' }, F.kindLabel(b.kind), target && ` · ${target}`),
        h('div', { class: 'title' }, F.blockTitle(b)),
        b.topicId && big && h('div', { class: 'meta' }, U.topicPath(b.topicId)),
        b.note && h('div', { class: 'meta' }, b.note),
        b.why && !b.done && !quiet && h('div', { class: 'why' }, b.why),
        log && h('button', { type: 'button', class: 'result link', title: 'Kaydı düzenle', onclick: () => F.openLog({ existing: log }) },
          `${log.solved} soru · ${log.correct} doğru · ${log.wrong} yanlış`, U.icon('pencil'))),
      b.done
        ? h('button', { class: 'btn small ghost done-btn', 'aria-label': 'Tamamlandı, geri al', title: 'Geri al', onclick: () => F.undoBlock(week, b) }, U.icon('check'))
        : h('button', { class: 'btn primary' + (big ? '' : ' small'), onclick: () => F.completeBlock(week, b) }, 'Yaptım'));
  };

  // today's questions as a ring; animates once per session
  let ringShown = false;
  const ring = (value, target) => {
    const R = 64, C = 2 * Math.PI * R;
    const frac = target ? Math.min(1, value / target) : value ? 1 : 0;
    const el = svg('svg', { viewBox: '0 0 160 160', class: 'ring', role: 'img', 'aria-label': target ? `Bugün ${value} / ${target} soru` : `Bugün ${value} soru` });
    el.append(svg('circle', { cx: 80, cy: 80, r: R, class: 'ring-track' }));
    const fill = svg('circle', { cx: 80, cy: 80, r: R, class: 'ring-fill' + (ringShown ? '' : ' grow'), 'stroke-dasharray': C.toFixed(1), 'stroke-dashoffset': (C * (1 - frac)).toFixed(1), transform: 'rotate(-90 80 80)' });
    fill.style.setProperty('--c', C.toFixed(1));
    el.append(fill);
    ringShown = true;
    return h('div', { class: 'ring-box' }, el,
      h('div', { class: 'ring-text' }, h('b', {}, value), h('span', {}, target ? `/ ${target} soru` : 'soru bugün')));
  };

  const greeting = () => {
    const hr = new Date(Date.now()).getHours();
    return hr < 5 ? 'İyi geceler' : hr < 12 ? 'Günaydın' : hr < 18 ? 'İyi günler' : 'İyi akşamlar';
  };

  Screens.bugun = () => {
    const st = Store.state;
    const today = S.today();
    const week = S.weekStart(today);
    const wd = S.weekday(today);
    const weekBlocks = st.program[week] || [];
    const blocks = weekBlocks.filter((b) => b.day === wd);
    const due = st.errors.filter((e) => S.isDue(e, today));
    const weekLogs = st.logs.filter((l) => l.date >= week && l.date <= S.addDays(week, 6));
    const perDay = Array.from({ length: 7 }, (_, i) => weekLogs.filter((l) => l.date === S.addDays(week, i)).reduce((a, l) => a + l.solved, 0));
    const todayLogs = st.logs.filter((l) => l.date === today);
    const todaySolved = perDay[wd];
    const todayTarget = blocks.reduce((a, b) => a + (b.target || 0), 0);
    const goal = (st.goals || {})[week];
    const weekSolved = perDay.reduce((a, b) => a + b, 0);
    const open = blocks.filter((b) => !b.done);

    const reviewWeek = App.pendingReview();
    const hasData = st.logs.length + st.errors.length + st.denemeler.length > 0;
    const lastBackup = st.settings.lastBackup;
    const needBackup = !!hasData && !Sync.loggedIn() && S.diffDays(lastBackup || st.settings.createdAt, today) >= 7;

    const weekStrip = h('ol', { class: 'week-strip', 'aria-label': 'Bu hafta çalıştığın günler' }, U.DAYS_SHORT.map((d, i) =>
      h('li', { class: (perDay[i] ? 'on' : '') + (i === wd ? ' today' : '') + (i > wd ? ' later' : ''), title: `${U.DAYS[i]}: ${perDay[i]} soru` },
        h('span', { class: 'leaf' }, perDay[i] ? U.icon('check') : null), h('span', { class: 'dname' }, d))));
    const weekLine = goal
      ? h('div', { class: 'goal-bar' }, h('div', { class: 'row between' }, h('span', {}, 'Haftalık hedef'), h('b', {}, `${weekSolved}/${goal}`)),
        h('span', { class: 'bar', role: 'img', 'aria-label': `Haftalık hedef ${weekSolved} / ${goal}` }, h('span', { style: { width: `${Math.min(100, (100 * weekSolved) / goal)}%` } })))
      : h('div', { class: 'goal-bar' }, h('div', { class: 'row between' }, h('span', {}, 'Bu hafta'), h('b', {}, `${weekSolved} soru`)));

    const rowLink = (text, action, icon = 'arrow', cls = '') => h('button', { class: 'row-link ' + cls, onclick: action },
      h('span', { class: 'grow' }, text), U.icon(icon));

    let plan;
    if (blocks.length) {
      const [next, ...rest] = open;
      plan = h('div', { class: 'stack' },
        next ? Screens.blockCard(week, next, { big: true })
          : h('div', { class: 'done-card' }, U.icon('sprout'), h('div', {}, h('b', {}, 'Bugünlük tamam!'),
            h('span', {}, `${blocks.length} blok · ${todaySolved} soru. Yarın görüşürüz.`))),
        rest.map((b) => Screens.blockCard(week, b, { compact: true, quiet: true })),
        blocks.filter((b) => b.done).map((b) => Screens.blockCard(week, b, { compact: true, quiet: true })));
    } else if (weekBlocks.length) {
      plan = h('div', { class: 'empty' }, h('p', {}, 'Bugün için blok yok. Dinlen ya da serbest çalış.'),
        h('div', { class: 'row center wrap' }, h('a', { class: 'btn', href: '#/program' }, 'Programa git'), h('button', { class: 'btn primary', onclick: () => F.openLog() }, 'Soru kaydet')));
    } else {
      plan = h('div', { class: 'empty start' },
        h('div', { class: 'sprout-art', 'aria-hidden': 'true' }, U.icon('sprout')),
        h('p', { class: 'title' }, 'Haftanı birlikte hazırlayalım'),
        h('div', { class: 'row center wrap' },
          h('button', { class: 'btn primary', onclick: () => F.openPlan(week) }, 'Haftayı hazırla'),
          h('button', { class: 'btn', onclick: () => F.openLog() }, 'Soru kaydet')));
    }

    return h('section', { class: 'today' },
      h('div', { class: 'greet' },
        h('div', { class: 'kicker' }, `${U.DAYS[wd]}, ${U.fmtDateLong(today)}`),
        h('h1', {}, greeting()),
        h('div', { class: 'greet-body' }, ring(todaySolved, todayTarget), h('div', { class: 'greet-side' }, weekStrip, weekLine))),

      reviewWeek && rowLink(reviewWeek === week ? 'Haftanın özeti hazır' : 'Geçen haftanın özeti hazır', () => App.openReview(reviewWeek), 'arrow', 'soft'),
      needBackup && rowLink(lastBackup ? `Son yedek ${U.fmtDate(lastBackup)} · yedek al` : 'Verilerin yalnızca bu telefonda · yedek al', () => Store.exportData(), 'arrow', 'soft'),

      h('h2', {}, open.length && blocks.length ? 'Sıradaki' : 'Bugün'),
      plan,

      due.length > 0 && h('h2', {}, 'Hata tekrarı'),
      due.length > 0 && rowLink(h('span', {}, h('b', {}, `${due.length} soru`), ' tekrar bekliyor'), () => { (App.ui.errors ||= { tab: 'bugun', subject: '', reason: '' }).tab = 'bugun'; location.hash = '#/hatalar'; }, 'arrow', 'due'),

      todayLogs.length > 0 && h('h2', {}, 'Bugünkü kayıtlar'),
      todayLogs.length > 0 && h('ul', { class: 'loglist' }, todayLogs.map((l) => F.logRow(l))),
      st.logs.length > todayLogs.length && h('button', { class: 'link history-link', onclick: () => F.openLogHistory() }, 'Geçmiş kayıtlar'));
  };
})();
