// Denemeler (mock exams) screen, entry form, mistake tagging and the trend chart.
(function () {
  'use strict';
  const h = U.h;
  const E = window.EXAM;
  const sessionOf = (id) => E.sessions.find((s) => s.id === id);
  const partSubjects = (sec, part) => (part ? (part === 'tar' ? ['tar', 'ink'] : [part]) : sec.subjects);
  const typeLabel = (d) => (d.only ? `Branş · ${sectionById(d.only).name}` : sessionOf(d.session).name);
  const sectionById = (id) => E.sessions.flatMap((s) => s.sections).find((x) => x.id === id);

  // ---- entry form ----
  App.openDeneme = ({ existing = null, onSaved } = {}) => {
    U.sheet(existing ? 'Denemeyi düzenle' : 'Yeni deneme', (close) => {
      let session = existing ? existing.session : 'tyt';
      let only = existing ? existing.only || '' : '';
      const entries = JSON.parse(JSON.stringify(existing ? existing.entries : {}));
      // own question counts (e.g. 11th-grade AYT, 30 + 30); remembered per session
      const remembered = () => (Store.state.settings.denemeCounts || {})[session];
      let counts = {}, custom = false;
      const loadCounts = () => {
        const src = existing && existing.session === session ? existing.counts : remembered();
        counts = { ...(src || {}) }; custom = !!src;
      };
      loadCounts();
      const name = h('input', { type: 'text', maxlength: 60, placeholder: 'ör. 3D Yayınları TYT-4', value: existing ? existing.name : '' });
      const date = h('input', { type: 'date', value: existing ? existing.date : S.today(), max: S.today() });
      const onlyWrap = h('div');
      const customWrap = h('div');
      const secWrap = h('div', { class: 'stack' });
      const totalEl = h('div', { class: 'total-net' });
      const current = () => ({ session, only: only || null, entries, counts: custom ? counts : null });

      const recalc = () => {
        const r = S.denemeResult(current(), E);
        r.sections.forEach((s) => {
          const el = secWrap.querySelector(`[data-net="${s.id}"]`); if (el) el.textContent = `Net ${U.fmtNet(s.net)} · Boş ${s.blank}`;
          const lg = secWrap.querySelector(`[data-legend="${s.id}"]`); if (lg) lg.textContent = `${s.name} (${s.questions} soru)`;
        });
        totalEl.textContent = `Toplam net: ${U.fmtNet(r.net)}${custom ? ` · ${r.questions} soru` : ''}`;
      };
      const renderSections = () => {
        const sess = sessionOf(session);
        onlyWrap.replaceChildren(h('label', { class: 'field' }, h('span', { class: 'label' }, 'Kapsam'),
          h('select', { onchange: (e) => { only = e.target.value; renderSections(); } },
            h('option', { value: '' }, `Tam ${sess.name} denemesi`),
            sess.sections.map((s) => h('option', { value: s.id, selected: only === s.id ? true : null }, `Branş: ${s.name}`)))));
        customWrap.replaceChildren(h('label', { class: 'switch' },
          h('input', { type: 'checkbox', checked: custom, onchange: (e) => { custom = e.target.checked; renderSections(); } }),
          h('span', {}, 'Soru sayıları farklı (ör. 11. sınıf denemesi)')));
        const rows = [];
        for (const sec of sess.sections) {
          if (only && only !== sec.id) continue;
          const parts = sec.split ? Object.keys(sec.split) : [null];
          rows.push(h('fieldset', { class: 'sec' },
            h('legend', { 'data-legend': sec.id }, sec.name),
            parts.map((part) => {
              const key = part ? `${sec.id}:${part}` : sec.id;
              const label = part ? U.subjectById[part].name : sec.name;
              const e = (entries[key] ||= {});
              const q = S.partCount(current(), sec, part);
              const inp = (k, l) => U.num({ value: e[k] ?? '', placeholder: '0', 'aria-label': `${label} ${l}`,
                oninput: (ev) => { e[k] = ev.target.value === '' ? '' : +ev.target.value; recalc(); } });
              return h('div', { class: 'dy-row' },
                part && h('span', { class: 'dy-name' }, custom ? label : `${label} (${q} soru)`),
                custom && h('label', {}, h('span', { class: 'mini' }, 'Soru'), U.num({ value: q, 'aria-label': `${label} soru sayısı`,
                  oninput: (ev) => { counts[key] = ev.target.value === '' ? '' : +ev.target.value; recalc(); } })),
                h('label', {}, h('span', { class: 'mini' }, 'D'), inp('correct', 'doğru')),
                h('label', {}, h('span', { class: 'mini' }, 'Y'), inp('wrong', 'yanlış')));
            }),
            h('div', { class: 'meta', 'data-net': sec.id })));
        }
        secWrap.replaceChildren(...rows);
        recalc();
      };

      const form = h('form', { class: 'form', onsubmit: (ev) => {
        ev.preventDefault();
        const sess = sessionOf(session);
        const fail = (msg) => { const p = form.querySelector('.form-error') || h('p', { class: 'form-error', role: 'alert' }); p.textContent = msg; form.prepend(p); };
        // the counts of this exam: only those in scope, only those that differ from the standard
        const own = {};
        const inScope = sess.sections.filter((sec) => !only || only === sec.id);
        for (const sec of inScope) {
          for (const part of sec.split ? Object.keys(sec.split) : [null]) {
            const key = part ? `${sec.id}:${part}` : sec.id;
            const q = S.partCount(current(), sec, part);
            const std = part ? sec.split[part] : sec.questions;
            if (custom && q !== std) own[key] = q;
            const e = entries[key] || {};
            if ((+e.correct || 0) + (+e.wrong || 0) > q) return fail(`${part ? U.subjectById[part].name : sec.name}: doğru + yanlış ${q} soruyu geçemez.`);
          }
        }
        if (custom && !S.denemeResult(current(), E).questions) return fail('Soru sayısı 0 olamaz.');
        // keep only the entries of the chosen scope
        const clean = {};
        for (const [k, v] of Object.entries(entries)) {
          const secId = k.split(':')[0];
          if (!inScope.some((s) => s.id === secId)) continue;
          clean[k] = { correct: +v.correct || 0, wrong: +v.wrong || 0 };
        }
        const d = Object.assign(existing ? { ...existing } : { id: U.uid(), errorIds: [] },
          { session, only: only || null, name: name.value.trim(), date: date.value || S.today(), entries: clean });
        if (Object.keys(own).length) d.counts = own; else delete d.counts;
        Store.update((st) => {
          const i = st.denemeler.findIndex((x) => x.id === d.id);
          if (i >= 0) st.denemeler[i] = d; else st.denemeler.push(d);
          // remember the counts for the next exam of this session
          const mem = (st.settings.denemeCounts ||= {});
          if (custom && Object.keys(own).length) mem[session] = { ...(only ? mem[session] : {}), ...own };
          else if (!only) delete mem[session];
        });
        close();
        if (onSaved) onSaved(d);
        if (!existing && S.denemeResult(d, E).wrong > 0) App.tagDeneme(d.id);
      } },
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Oturum'),
          U.chips(E.sessions.map((s) => [s.id, s.name]), session, (v) => { session = v; only = ''; loadCounts(); renderSections(); }, { label: 'Oturum' })),
        onlyWrap,
        h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', { class: 'label' }, 'Deneme adı'), name), h('label', { class: 'field' }, h('span', { class: 'label' }, 'Tarih'), date)),
        customWrap,
        secWrap, totalEl,
        h('p', { class: 'meta' }, `Net = doğru − yanlış × ${E.wrongPenalty}. Standart soru sayıları son uygulanan YKS yapısına göre; 2028 için ÖSYM henüz açıklamadı. Denemen daha kısaysa "Soru sayıları farklı"yı aç: uygulama bir sonraki deneme için hatırlar.`),
        h('button', { class: 'btn primary block', type: 'submit' }, existing ? 'Kaydet' : 'Kaydet ve yanlışları işle'));
      renderSections();
      return form;
    });
  };

  // ---- tag the wrong answers of a mock exam to topics ----
  App.tagDeneme = (id) => {
    const render = (close) => {
      const st = Store.state;
      const d = st.denemeler.find((x) => x.id === id);
      if (!d) { close(); return h('div'); }
      const errs = st.errors.filter((e) => e.denemeId === id);
      const sess = sessionOf(d.session);
      const rows = [];
      let total = 0;
      for (const sec of sess.sections) {
        if (d.only && d.only !== sec.id) continue;
        const parts = sec.split ? Object.keys(sec.split) : [null];
        for (const part of parts) {
          const wrong = (d.entries[part ? `${sec.id}:${part}` : sec.id] || {}).wrong || 0;
          if (!wrong) continue;
          const subs = partSubjects(sec, part);
          const done = errs.filter((e) => U.topic(e.topicId) && subs.includes(U.topic(e.topicId).s.id)).length;
          total += wrong;
          rows.push(h('div', { class: 'tag-row' },
            h('div', { class: 'grow' }, h('b', {}, part ? U.subjectById[part].name : sec.name), h('div', { class: 'meta' }, `${Math.min(done, wrong)}/${wrong} yanlış işlendi`)),
            h('div', { class: 'mini-bar' }, h('span', { style: { width: `${Math.min(100, (100 * done) / wrong)}%` } })),
            done < wrong
              ? h('button', { class: 'btn small primary', onclick: () => F.openError({ subjects: subs, origin: 'deneme', denemeId: id,
                source: `${d.name || typeLabel(d)} · ${U.fmtDate(d.date)}`, count: wrong - done }) }, '+ İşle')
              : h('span', { class: 'ok-mark', 'aria-label': 'Tamam' }, '✓')));
        }
      }
      return h('div', { class: 'stack' },
        h('p', {}, 'Her yanlışı konusuna ve nedenine bağla. Böylece hangi konunun ve hangi hatanın sana net kaybettirdiğini görürsün; sorular hata defterine girer ve tekrar karşına çıkar.'),
        rows.length ? rows : h('p', { class: 'muted' }, 'Bu denemede yanlış yok.'),
        h('p', { class: 'meta' }, `Toplam ${Math.min(errs.length, total)}/${total} yanlış işlendi. İstediğin zaman devam edebilirsin.`),
        h('button', { class: 'btn ghost block', onclick: close }, 'Şimdilik bu kadar'));
    };
    let unsub = null;
    const s = U.sheet('Yanlışları konulara işle', render, { noAutofocus: true, onClose: () => unsub && unsub() });
    unsub = Store.onChange(() => { if (document.body.contains(s.el)) s.content.replaceChildren(render(s.close)); });
  };

  // ---- trend chart: one series (net over time), one per exam type ----
  const trendChart = (title, points, max) => {
    const W = 320, H = 140, pl = 30, pr = 34, pt = 12, pb = 22;
    const ys = points.map((p) => p.net);
    const lo = Math.max(0, Math.floor(Math.min(...ys) / 10) * 10 - (points.length === 1 ? 10 : 0));
    const hi = Math.min(max, Math.ceil(Math.max(...ys) / 10) * 10 + (points.length === 1 ? 10 : 0)) || 10;
    const x = (i) => pl + (points.length === 1 ? (W - pl - pr) / 2 : (i * (W - pl - pr)) / (points.length - 1));
    const y = (v) => pt + (H - pt - pb) * (1 - (v - lo) / (hi - lo || 1));
    const ns = 'http://www.w3.org/2000/svg';
    const s = (tag, attrs, ...kids) => { const el = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); kids.forEach((k) => el.append(k)); return el; };
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img',
      'aria-label': `${title} net gelişimi: ` + points.map((p) => `${U.fmtDate(p.date)} ${U.fmtNet(p.net)}`).join(', ') });
    for (const g of [lo, (lo + hi) / 2, hi]) {
      svg.append(s('line', { x1: pl, x2: W - pr, y1: y(g), y2: y(g), class: 'grid' }));
      svg.append(s('text', { x: pl - 6, y: y(g) + 4, class: 'axis', 'text-anchor': 'end' }, String(Math.round(g))));
    }
    svg.append(s('text', { x: x(0), y: H - 6, class: 'axis', 'text-anchor': points.length === 1 ? 'middle' : 'start' }, U.fmtDate(points[0].date)));
    if (points.length > 1) svg.append(s('text', { x: x(points.length - 1), y: H - 6, class: 'axis', 'text-anchor': 'end' }, U.fmtDate(points[points.length - 1].date)));
    if (points.length > 1) svg.append(s('polyline', { points: points.map((p, i) => `${x(i)},${y(p.net)}`).join(' '), class: 'line' }));
    const tip = h('div', { class: 'chart-tip', hidden: true });
    points.forEach((p, i) => {
      svg.append(s('circle', { cx: x(i), cy: y(p.net), r: 4, class: 'pt' }));
      const hit = s('circle', { cx: x(i), cy: y(p.net), r: 14, class: 'hit', tabindex: 0 });
      const show = () => { tip.hidden = false; tip.textContent = `${U.fmtDate(p.date)} · ${p.name || title}: ${U.fmtNet(p.net)} net`; };
      hit.addEventListener('pointerenter', show); hit.addEventListener('click', show); hit.addEventListener('focus', show);
      hit.addEventListener('pointerleave', () => { tip.hidden = true; }); hit.addEventListener('blur', () => { tip.hidden = true; });
      svg.append(hit);
    });
    const last = points[points.length - 1];
    svg.append(s('text', { x: x(points.length - 1) + 8, y: y(last.net) + 4, class: 'label' }, U.fmtNet(last.net)));
    return h('figure', { class: 'card chart-card' },
      h('figcaption', {}, h('b', {}, `${title} net`), h('span', { class: 'meta' }, ` · ${points.length} deneme`)),
      svg, tip,
      h('details', { class: 'more' }, h('summary', {}, 'Tablo'),
        h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Tarih'), h('th', {}, 'Deneme'), h('th', {}, 'Net'))),
          h('tbody', {}, points.map((p) => h('tr', {}, h('td', {}, U.fmtDate(p.date)), h('td', {}, p.name || '—'), h('td', {}, U.fmtNet(p.net))))))));
  };

  Screens.denemeler = () => {
    const st = Store.state;
    const list = [...st.denemeler].sort((a, b) => (a.date < b.date ? 1 : -1));
    // one chart per session and number of questions: a 60-question AYT is not compared with a full one
    const charts = E.sessions.flatMap((sess) => {
      const std = sess.sections.reduce((a, s) => a + s.questions, 0);
      const full = st.denemeler.filter((d) => d.session === sess.id && !d.only).sort((a, b) => (a.date < b.date ? -1 : 1));
      const formats = [...new Set(full.map((d) => S.denemeResult(d, E).questions))].sort((a, b) => b - a);
      return formats.map((q) => {
        const pts = full.filter((d) => S.denemeResult(d, E).questions === q).map((d) => ({ date: d.date, name: d.name, net: S.denemeResult(d, E).net }));
        return trendChart(q === std ? sess.name : `${sess.name} · ${q} soru`, pts, q);
      });
    });

    // where are the nets lost? (tagged mock-exam mistakes)
    const derrs = st.errors.filter((e) => e.origin === 'deneme');
    const byReason = F.REASONS.map(([k, l]) => [l, derrs.filter((e) => e.reason === k).length]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
    const byTopic = {};
    derrs.forEach((e) => { byTopic[e.topicId] = (byTopic[e.topicId] || 0) + 1; });
    const topTopics = Object.entries(byTopic).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const maxR = byReason.length ? byReason[0][1] : 1;
    const totalWrong = st.denemeler.reduce((a, d) => a + S.denemeResult(d, E).wrong, 0);

    const lossPanel = derrs.length ? h('div', { class: 'card' },
      h('h2', {}, 'Net kaybı nereden?'),
      h('p', { class: 'meta' }, `İşlenen ${derrs.length} deneme yanlışına göre (toplam ${totalWrong} yanlış). Her yanlış ${E.wrongPenalty} net daha götürür.`),
      h('h3', {}, 'Nedene göre'),
      h('ul', { class: 'hbars' }, byReason.map(([l, n]) => h('li', {}, h('span', { class: 'hb-label' }, l),
        h('span', { class: 'hb-track' }, h('span', { class: 'hb', style: { width: `${(100 * n) / maxR}%` } })), h('span', { class: 'hb-val' }, n)))),
      h('h3', {}, 'En çok yanlış yapılan konular'),
      h('ol', { class: 'toplist' }, topTopics.map(([id, n]) => h('li', {},
        h('button', { class: 'link', onclick: () => App.openTopic(id) }, U.topicName(id)),
        h('span', { class: 'meta' }, ` ${U.subjectById[U.topic(id).s.id].name} · ${n} yanlış`))))) : null;

    const cards = list.map((d) => {
      const r = S.denemeResult(d, E);
      const tagged = (d.errorIds || []).length;
      return h('article', { class: 'card deneme-card' },
        h('div', { class: 'row between' },
          h('div', {}, h('div', { class: 'kicker' }, `${typeLabel(d)}${d.counts ? ` · ${r.questions} soru` : ''} · ${U.fmtDate(d.date)}`), h('div', { class: 'title' }, d.name || 'Deneme')),
          h('div', { class: 'big-net' }, U.fmtNet(r.net), h('span', {}, 'net'))),
        h('div', { class: 'sec-nets' }, r.sections.map((s) => h('span', {}, `${s.name} ${U.fmtNet(s.net)}`))),
        h('div', { class: 'row wrap' },
          r.wrong > 0 && h('button', { class: 'btn small ' + (tagged < r.wrong ? 'primary' : 'ghost'), onclick: () => App.tagDeneme(d.id) },
            tagged < r.wrong ? `Yanlışları işle (${tagged}/${r.wrong})` : `Yanlışlar işlendi (${r.wrong})`),
          h('button', { class: 'btn small ghost', onclick: () => App.openDeneme({ existing: d }) }, 'Düzenle'),
          h('button', { class: 'btn small ghost danger', onclick: async () => {
            if (!(await U.confirm('Deneme silinsin mi? Hata defterine eklenen sorular kalır.', 'Sil', true))) return;
            Store.update((s) => { s.denemeler = s.denemeler.filter((x) => x.id !== d.id); });
          } }, 'Sil')));
    });

    return h('section', {},
      h('div', { class: 'row between' }, h('h1', {}, 'Denemeler'), h('button', { class: 'btn primary', onclick: () => App.openDeneme() }, '+ Yeni deneme')),
      list.length ? null : h('p', { class: 'empty' }, 'Henüz deneme yok. Deneme sonrası netlerini gir ve yanlışlarını konulara işle: asıl gelişme analizde.'),
      charts.length ? h('div', { class: 'charts' }, charts) : null,
      lossPanel,
      list.length ? h('h2', {}, 'Tüm denemeler') : null,
      h('div', { class: 'stack' }, cards));
  };
})();
