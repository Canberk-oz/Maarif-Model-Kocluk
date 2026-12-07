// Konular (topic map) screen and topic detail sheet.
(function () {
  'use strict';
  const h = U.h;
  const STATUS_ORDER = ['saglam', 'pekisiyor', 'ogreniliyor', 'yok'];

  const statusDot = (status) => h('span', { class: 'sdot s-' + status, title: S.STATUS[status], 'aria-label': S.STATUS[status] });

  App.openTopic = (id) => {
    const x = U.topic(id); if (!x) return;
    const render = (close) => {
      const st = Store.state;
      const stats = S.topicStats(st, S.today())[id];
      const status = S.topicStatus(stats);
      const acc = S.accuracy(stats);
      const logs = st.logs.filter((l) => l.topicId === id).sort((a, b) => (a.date < b.date ? 1 : -1));
      const errs = st.errors.filter((e) => e.topicId === id && e.status === 'acik');
      const school = !!(st.topics[id] && st.topics[id].school);
      return h('div', { class: 'stack' },
        h('div', { class: 'meta' }, U.topicPath(id)),
        x.t.group && h('div', { class: 'meta' }, x.t.group),
        x.t.detail && h('p', { class: 'note' }, x.t.detail),
        x.t.sub && h('p', { class: 'note' }, x.t.sub.join(' · ')),
        h('div', { class: 'row wrap' },
          h('span', { class: 'status-pill s-' + status }, S.STATUS[status]),
          h('span', { class: 'meta' }, stats ? `${stats.solved} soru · %${acc} doğru · ${stats.openErrors} açık hata` : 'Henüz soru kaydı yok')),
        (() => { const rv = P.reviewInfo(stats, S.today()); return rv && h('div', { class: 'meta' }, rv.due ? 'Tekrar zamanı geldi: Hazırla bu hafta ekler.' : `Sonraki tekrar: ${U.fmtDate(rv.next)}`); })(),
        h('label', { class: 'switch' },
          h('input', { type: 'checkbox', checked: school, onchange: (e) => { Store.update((s) => { s.topics[id] = { ...(s.topics[id] || {}), school: e.target.checked }; }); } }),
          h('span', {}, 'Okulda işlendi')),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn primary', onclick: () => { close(); F.openLog({ topicId: id }); } }, 'Soru kaydet'),
          h('button', { class: 'btn ghost', onclick: () => { close(); F.openBlock({ week: S.weekStart(S.today()), day: S.weekday(S.today()), topicId: id }); } }, 'Programa ekle'),
          h('button', { class: 'btn ghost', onclick: () => { close(); F.openError({ topicId: id }); } }, 'Hata ekle')),
        logs.length > 0 && h('div', {},
          h('h3', {}, 'Kayıtlar'),
          h('ul', { class: 'loglist' }, logs.slice(0, 15).map((l) => h('li', {},
            h('span', { class: 'meta' }, U.fmtDate(l.date)),
            h('span', { class: 'grow' }, `${l.solved} soru · ${l.correct}D ${l.wrong}Y${l.source ? ' · ' + l.source : ''}`),
            h('button', { class: 'icon-btn', 'aria-label': 'Kaydı sil', onclick: async () => {
              if (!(await U.confirm(`${U.fmtDate(l.date)} tarihli ${l.solved} soruluk kayıt silinsin mi?`, 'Sil', true))) return;
              Store.update((s) => {
                s.logs = s.logs.filter((y) => y.id !== l.id);
                Object.values(s.program).flat().forEach((b) => { if (b.doneLogId === l.id) { b.done = false; delete b.doneLogId; } });
              });
              close(); App.openTopic(id);
            } }, '✕'))))),
        errs.length > 0 && h('div', {}, h('h3', {}, `Açık hatalar (${errs.length})`), h('div', { class: 'stack' }, errs.map((e) => Screens.errorCard(e)))),
        x.u.outcomes.length > 0 && h('details', { class: 'more' },
          h('summary', {}, `Ünitenin öğrenme çıktıları (${x.u.outcomes.length})`),
          h('ul', { class: 'outcomes' }, x.u.outcomes.map((o) => h('li', {}, h('code', {}, o.code), ' ', o.text))),
          h('p', { class: 'meta' }, 'Kaynak: ', h('a', { href: x.s.source.url, target: '_blank', rel: 'noopener' }, x.s.source.title))));
    };
    let unsub = null;
    const s = U.sheet(x.t.name, (close) => render(close), { noAutofocus: true, onClose: () => unsub && unsub() });
    // re-render inside the sheet when data changes while it is open
    unsub = Store.onChange(() => { if (document.body.contains(s.el)) s.content.replaceChildren(render(s.close)); });
  };

  // stacked status bar for a set of topics (counts by status, total)
  Screens.statusBar = (c, n) => h('div', { class: 'sbar', role: 'img', 'aria-label': STATUS_ORDER.map((k) => `${S.STATUS[k]} ${c[k]}`).join(', ') },
    STATUS_ORDER.map((k) => c[k] ? h('span', { class: 's-' + k, style: { width: `${(100 * c[k]) / n}%` } }) : null));

  Screens.konular = () => {
    const ui = (App.ui.topics ||= { subject: 'mat', grade: null, exam: 'all', open: {} });
    const st = Store.state;
    const stats = S.topicStats(st, S.today());
    const subj = U.subjectById[ui.subject];
    const units = subj.units.filter((u) => (ui.grade == null || u.grade === ui.grade)
      && (ui.exam === 'all' || (ui.exam === 'tyt' ? !!u.exam.tyt : u.exam.ayt)));
    const grades = [...new Set(subj.units.map((u) => u.grade))];

    // overall counts for the subject (with filters)
    const counts = { yok: 0, ogreniliyor: 0, pekisiyor: 0, saglam: 0 };
    units.forEach((u) => u.topics.forEach((t) => counts[S.topicStatus(stats[t.id])]++));
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    const bar = Screens.statusBar;

    const unitEls = units.map((u) => {
      const c = { yok: 0, ogreniliyor: 0, pekisiyor: 0, saglam: 0 };
      u.topics.forEach((t) => c[S.topicStatus(stats[t.id])]++);
      const isOpen = ui.open[u.id] ?? (units.length <= 3 || ui.grade != null);
      let group = null;
      const rows = [];
      for (const t of u.topics) {
        if (t.group && t.group !== group) { group = t.group; rows.push(h('li', { class: 'group' }, group)); }
        const tsx = stats[t.id];
        const status = S.topicStatus(tsx);
        rows.push(h('li', {}, h('button', { class: 'topic-row', onclick: () => App.openTopic(t.id) },
          statusDot(status),
          h('span', { class: 'grow' }, t.name),
          st.topics[t.id] && st.topics[t.id].school && h('span', { class: 'school', title: 'Okulda işlendi', 'aria-label': 'Okulda işlendi' }, '🏫'),
          h('span', { class: 'meta nowrap' }, tsx && tsx.solved ? `${tsx.solved} · %${S.accuracy(tsx)}` : ''),
          tsx && tsx.openErrors ? h('span', { class: 'err-count', title: 'Açık hata' }, tsx.openErrors) : null)));
      }
      const det = h('details', { class: 'unit', open: isOpen ? true : null, ontoggle: (e) => { ui.open[u.id] = e.target.open; } },
        h('summary', {},
          h('div', { class: 'grow' },
            h('div', { class: 'kicker' }, `${U.gradeLabel(u)}${u.grade ? ` · ${u.no}. ${u.kind}` : ''} · ${u.exam.tyt === 'muhtemel' ? 'TYT' : u.exam.tyt ? 'TYT?' : ''}${u.exam.ayt ? (u.exam.tyt ? ' · ' : '') + 'AYT' : ''}`),
            h('div', { class: 'title' }, u.title),
            h('div', { class: 'unit-bar' }, bar(c, u.topics.length), h('span', { class: 'meta nowrap' }, `${u.topics.length - c.yok}/${u.topics.length} başlandı`)))),
        h('label', { class: 'switch unit-school' },
          h('input', { type: 'checkbox', checked: u.topics.every((t) => st.topics[t.id] && st.topics[t.id].school), onchange: (e) => {
            const on = e.target.checked;
            Store.update((s) => { u.topics.forEach((t) => { s.topics[t.id] = { ...(s.topics[t.id] || {}), school: on }; }); });
          } }),
          h('span', {}, 'Ünitenin tamamı okulda işlendi')),
        h('ul', { class: 'topics' }, rows));
      return det;
    });

    return h('section', {},
      h('h1', {}, 'Konular'),
      U.chips(U.subjects.map((s) => [s.id, U.SUBJECT_SHORT[s.id] || s.name]), ui.subject, (v) => { ui.subject = v; ui.grade = null; App.render(); }, { scroll: true, label: 'Ders' }),
      h('div', { class: 'row wrap' },
        grades.length > 1 && U.chips([[null, 'Tüm sınıflar'], ...grades.map((g) => [g, `${g}.`])], ui.grade, (v) => { ui.grade = v; App.render(); }, { label: 'Sınıf' }),
        U.chips([['all', 'Hepsi'], ['tyt', 'TYT'], ['ayt', 'AYT']], ui.exam, (v) => { ui.exam = v; App.render(); }, { label: 'Sınav' })),
      h('div', { class: 'subject-summary' },
        total ? bar(counts, total) : null,
        h('div', { class: 'legend' }, STATUS_ORDER.map((k) => h('span', {}, statusDot(k), ` ${S.STATUS[k]} ${counts[k]}`)))),
      h('details', { class: 'more meta' }, h('summary', {}, 'Durum nasıl hesaplanıyor?'),
        h('p', {}, 'Kendi tahminine göre değil, kaydettiğin sorulara göre: en az 30 soru ve %60 doğrudan sonra "Pekişiyor"; son 60 günde 50+ soru, %80+ doğru ve açık hatası yoksa "Sağlam". Deneme yanlışları da sayılır.'),
        h('p', {}, 'TYT/AYT kapsamı 2028 için ÖSYM\'ce henüz açıklanmadı; "TYT?" belirsiz demek.')),
      units.length ? h('div', { class: 'units' }, unitEls) : h('p', { class: 'empty' }, 'Bu filtrede konu yok.'),
      h('p', { class: 'meta' }, 'Kaynak: ', h('a', { href: subj.source.url, target: '_blank', rel: 'noopener' }, subj.source.title)));
  };
})();
