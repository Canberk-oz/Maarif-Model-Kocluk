// Hata defteri (error notebook) screen and the shared error card.
(function () {
  'use strict';
  const h = U.h;
  window.Screens = window.Screens || {};

  // load a photo thumbnail lazily from IndexedDB
  const thumb = (e, cls = 'thumb') => {
    if (!e.hasPhoto) return null;
    const img = h('img', { class: cls, alt: 'Soru fotoğrafı', loading: 'lazy' });
    Store.getPhoto(e.id).then((url) => { if (url) img.src = url; });
    img.addEventListener('click', () => U.sheet('Soru', h('img', { class: 'photo-full', src: img.src, alt: 'Soru fotoğrafı' }), { wide: true }));
    return img;
  };

  App.attemptError = (id, ok) => {
    const today = S.today();
    let updated;
    Store.update((st) => {
      const i = st.errors.findIndex((x) => x.id === id);
      updated = S.errorAttempt(st.errors[i], ok, today);
      st.errors[i] = updated;
    });
    if (!ok) U.toast('Yarın tekrar soracağım.');
    else if (updated.status === 'bitti') U.toast('Bu soru defterden çıktı. 🎉');
    else U.toast(`Güzel. Sonraki tekrar: ${U.fmtDate(updated.due)}`);
  };

  Screens.errorCard = (e, { today = S.today() } = {}) => {
    const due = S.isDue(e, today);
    const dots = S.STEPS.map((_, i) => h('span', { class: 'dot' + (i < e.step || e.status === 'bitti' ? ' on' : '') }));
    return h('article', { class: 'card error-card' + (due ? ' due' : '') },
      thumb(e),
      h('div', { class: 'grow' },
        h('div', { class: 'title' }, U.topicName(e.topicId)),
        h('div', { class: 'meta' }, U.topicPath(e.topicId)),
        h('div', { class: 'meta' }, [e.source, `Eklendi ${U.fmtDate(e.created)}`].filter(Boolean).join(' · ')),
        h('div', { class: 'row wrap' },
          h('span', { class: 'tag reason-' + e.reason }, F.reasonLabel(e.reason)),
          e.origin === 'deneme' && h('span', { class: 'tag' }, 'Deneme'),
          e.difficulty && F.difficultyPips(e.difficulty),
          h('span', { class: 'steps', title: 'Tekrar aşaması' }, dots),
          e.status === 'acik' ? h('span', { class: 'meta' }, due ? 'Bugün tekrar' : `Tekrar: ${U.fmtDate(e.due)}`)
            : h('span', { class: 'meta' }, `Bitti ${U.fmtDate(e.closed)}`)),
        e.note && h('p', { class: 'note' }, e.note),
        h('div', { class: 'row wrap' },
          due && h('button', { class: 'btn small ok', onclick: () => App.attemptError(e.id, true) }, '✓ Çözdüm'),
          due && h('button', { class: 'btn small ghost', onclick: () => App.attemptError(e.id, false) }, '✗ Yine yapamadım'),
          h('button', { class: 'btn small ghost', onclick: () => F.openError({ existing: e }) }, 'Düzenle'),
          e.status === 'acik' && Sync.loggedIn() && Groups.ids().length > 0 && h('button', { class: 'btn small ghost', onclick: async () => {
            const photo = e.hasPhoto ? await Store.getPhoto(e.id) : null;
            Groups.openAsk({ topicId: e.topicId, text: [e.note, e.source].filter(Boolean).join('\n'), photo });
          } }, 'Gruba sor'),
          h('button', { class: 'btn small ghost danger', onclick: async () => {
            if (!(await U.confirm('Bu hata kaydı silinsin mi?', 'Sil', true))) return;
            if (e.hasPhoto) await Store.delPhoto(e.id);
            Store.update((st) => {
              st.errors = st.errors.filter((x) => x.id !== e.id);
              st.denemeler.forEach((d) => { if (d.errorIds) d.errorIds = d.errorIds.filter((x) => x !== e.id); });
            });
          } }, 'Sil'))));
  };

  Screens.hatalar = () => {
    const ui = (App.ui.errors ||= { tab: 'bugun', subject: '', reason: '' });
    ui.difficulty ||= '';
    const today = S.today();
    const all = Store.state.errors;
    const groups = {
      bugun: all.filter((e) => S.isDue(e, today)),
      acik: all.filter((e) => e.status === 'acik'),
      bitti: all.filter((e) => e.status === 'bitti'),
    };
    let list = groups[ui.tab]
      .filter((e) => !ui.subject || (U.topic(e.topicId) && U.topic(e.topicId).s.id === ui.subject))
      .filter((e) => !ui.reason || e.reason === ui.reason)
      .filter((e) => !ui.difficulty || (ui.difficulty === 'zor' ? e.difficulty >= 4 : e.difficulty === +ui.difficulty));
    list = ui.tab === 'bitti' ? list.sort((a, b) => (a.closed < b.closed ? 1 : -1)) : list.sort((a, b) => (a.due < b.due ? -1 : 1));

    const usedSubjects = [...new Set(all.map((e) => U.topic(e.topicId) && U.topic(e.topicId).s.id).filter(Boolean))];
    const tabs = h('div', { class: 'tabs', role: 'tablist' }, [['bugun', 'Bugün'], ['acik', 'Açık'], ['bitti', 'Bitti']].map(([k, label]) =>
      h('button', { role: 'tab', 'aria-selected': String(ui.tab === k), class: 'tab' + (ui.tab === k ? ' on' : ''), onclick: () => { ui.tab = k; App.render(); } },
        `${label} (${groups[k].length})`)));
    const filters = h('div', { class: 'row wrap filters' },
      h('select', { 'aria-label': 'Ders', onchange: (e) => { ui.subject = e.target.value; App.render(); } },
        h('option', { value: '' }, 'Tüm dersler'), usedSubjects.map((id) => h('option', { value: id, selected: ui.subject === id ? true : null }, U.subjectById[id].name))),
      h('select', { 'aria-label': 'Neden', onchange: (e) => { ui.reason = e.target.value; App.render(); } },
        h('option', { value: '' }, 'Tüm nedenler'), F.REASONS.map(([k, l]) => h('option', { value: k, selected: ui.reason === k ? true : null }, l))),
      all.some((e) => e.difficulty) && h('select', { 'aria-label': 'Zorluk', onchange: (e) => { ui.difficulty = e.target.value; App.render(); } },
        [['', 'Tüm zorluklar'], ['zor', 'Zor (4-5)'], ...F.DIFFICULTY.map((d) => [String(d), `Zorluk ${d}`])].map(([k, l]) => h('option', { value: k, selected: ui.difficulty === k ? true : null }, l))));

    const empty = {
      bugun: all.length ? 'Bugün tekrar edilecek soru yok.' : 'Yanlış yaptığın soruları ekle; unutmadan önce yeniden karşına çıkarırım.',
      acik: 'Açık hata yok.',
      bitti: 'İki kez üst üste doğru çözdüğün sorular buraya gelir.',
    }[ui.tab];

    return h('section', {},
      h('div', { class: 'row between' }, h('h1', {}, 'Hata defteri'), h('button', { class: 'btn primary', onclick: () => F.openError() }, '+ Hata ekle')),
      tabs, all.length ? filters : null,
      list.length ? h('div', { class: 'stack' }, list.map((e) => Screens.errorCard(e, { today }))) : h('p', { class: 'empty' }, empty));
  };
})();
