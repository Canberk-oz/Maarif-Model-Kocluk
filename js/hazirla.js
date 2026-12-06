// "Hazırla" sheet: preferences -> draft week from js/planner.js -> add to the program.
(function () {
  'use strict';
  const h = U.h;

  F.openPlan = (week) => {
    const today = S.today();
    const title = week === S.weekStart(today) ? 'Bu haftayı hazırla' : `${U.fmtDate(week)} haftasını hazırla`;
    U.sheet(title, (close) => {
      const box = h('div', { class: 'plan' });
      let prefs = P.prefs(Store.state.settings.plan);
      let draft = null;

      const showPrefs = () => {
        const mins = prefs.minutes.map((m, i) => U.num({ value: m, step: 15, 'aria-label': `${U.DAYS[i]} dakika` }));
        let subjects = [...prefs.subjects];
        const subjWrap = h('div', { class: 'chips', role: 'group', 'aria-label': 'Dersler' });
        const renderSubj = () => subjWrap.replaceChildren(...U.subjects.map((s) => h('button', {
          type: 'button', class: 'chip' + (subjects.includes(s.id) ? ' on' : ''), 'aria-pressed': String(subjects.includes(s.id)),
          onclick: () => { subjects = subjects.includes(s.id) ? subjects.filter((x) => x !== s.id) : [...subjects, s.id]; renderSubj(); },
        }, U.SUBJECT_SHORT[s.id] || s.name)));
        renderSubj();
        let block = prefs.block;
        const dn = { ...prefs.deneme };
        const daySel = h('select', { 'aria-label': 'Deneme günü', onchange: (e) => { dn.day = +e.target.value; } },
          U.DAYS.map((name, i) => h('option', { value: i, selected: i === dn.day ? true : null }, name)));
        const par = h('input', { type: 'checkbox', checked: prefs.paragraf });
        const form = h('form', { class: 'form', onsubmit: (e) => {
          e.preventDefault();
          if (!subjects.length) return U.toast('En az bir ders seç.');
          prefs = P.prefs({ minutes: mins.map((x) => +x.value || 0), subjects: U.subjects.map((s) => s.id).filter((id) => subjects.includes(id)), block, deneme: dn, paragraf: par.checked });
          Store.update((st) => { st.settings.plan = prefs; st.settings.planUsed = true; });
          makeDraft();
        } },
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Her gün kaç dakika ayırabilirsin?'),
            h('div', { class: 'min-grid' }, mins.map((inp, i) => h('label', {}, h('span', { class: 'mini' }, U.DAYS_SHORT[i]), inp))),
            h('span', { class: 'hint' }, 'Okul, dershane ve dinlenme dışında gerçekten ayırabileceğin süre. 0 = o gün boş.')),
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Dersler'), subjWrap,
            h('span', { class: 'hint' }, 'Bloklar derslere TYT + AYT (SAY) soru sayısına göre dağıtılır.')),
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Blok süresi'), U.chips([[30, '30 dk'], [45, '45 dk'], [60, '60 dk']], block, (v) => { block = v; }, { label: 'Blok süresi' })),
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Deneme'),
            U.chips([[0, 'Yok'], [1, 'Her hafta'], [2, '2 haftada bir']], dn.every, (v) => { dn.every = v; }, { label: 'Deneme sıklığı' }),
            h('div', { class: 'row wrap' }, daySel, U.chips(window.EXAM.sessions.map((s) => [s.id, s.name]), dn.session, (v) => { dn.session = v; }, { label: 'Deneme türü' }))),
          h('label', { class: 'switch' }, par, h('span', {}, 'Her gün paragraf (20 soru, 25 dk)')),
          h('div', { class: 'row end' }, h('button', { class: 'btn primary', type: 'submit' }, 'Taslağı oluştur')));
        box.replaceChildren(form);
      };

      const makeDraft = () => {
        draft = P.generate({ state: Store.state, prefs, week, today, curriculum: window.CURRICULUM, exam: window.EXAM });
        showDraft();
      };

      const swap = (b) => {
        const sid = U.topic(b.topicId).s.id;
        const taken = new Set(draft.blocks.map((x) => x.topicId).filter(Boolean));
        const next = (draft.candidates[sid] || []).find((c) => !taken.has(c.topicId));
        if (!next) return U.toast('Bu derste başka aday konu yok.');
        b.topicId = next.topicId; b.why = next.why || 'Sıradaki konu';
        showDraft();
      };

      const showDraft = () => {
        const days = U.DAYS.map((name, i) => {
          const list = draft.blocks.filter((b) => b.day === i);
          if (!list.length) return null;
          const total = list.reduce((a, b) => a + (b.minutes || 0), 0);
          return h('div', { class: 'day' },
            h('div', { class: 'day-head' }, h('span', {}, h('b', {}, name), ' ', h('span', { class: 'meta' }, `${U.fmtDate(S.addDays(week, i))} · ${total} dk`))),
            list.map((b) => {
              const target = [b.target && `${b.target} soru`, b.minutes && `${b.minutes} dk`].filter(Boolean).join(' · ');
              const canSwap = b.kind === 'soru' && b.topicId && !/paragraf/i.test(b.why || '');
              return h('article', { class: 'card block-card draft kind-' + b.kind },
                h('div', { class: 'grow' },
                  h('div', { class: 'kicker' }, F.kindLabel(b.kind), target && ` · ${target}`),
                  h('div', { class: 'title' }, F.blockTitle(b)),
                  b.why && h('div', { class: 'why' }, b.why)),
                h('div', { class: 'draft-actions' },
                  canSwap && h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Başka konu', title: 'Başka konu', onclick: () => swap(b) }, '↻'),
                  h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Çıkar', title: 'Çıkar', onclick: () => { draft.blocks = draft.blocks.filter((x) => x !== b); showDraft(); } }, '✕')));
            }));
        }).filter(Boolean);
        const n = draft.blocks.length;
        box.replaceChildren(
          ...draft.notes.map((t) => h('p', { class: 'notice' }, t)),
          n ? h('p', { class: 'meta' }, 'Taslak. Her bloğun altında neden seçildiği yazıyor. ↻ ile başka konu, ✕ ile çıkar; eklendikten sonra programdan da düzenleyebilirsin.') : h('p', { class: 'empty' }, 'Eklenecek blok kalmadı.'),
          h('div', { class: 'days' }, days),
          h('div', { class: 'row end sticky-actions' },
            h('button', { class: 'btn ghost', type: 'button', onclick: showPrefs }, 'Ayarları değiştir'),
            h('button', { class: 'btn primary', type: 'button', disabled: n ? null : true, onclick: () => {
              Store.update((st) => {
                const list = (st.program[week] ||= []);
                for (const b of draft.blocks) {
                  list.push({ id: U.uid(), created: today, day: b.day, kind: b.kind, topicId: b.topicId || null, subject: b.subject || null,
                    target: b.target || null, minutes: b.minutes || null, note: b.note || null, why: b.why || null, auto: true });
                }
              });
              close();
              (App.ui.program ||= {}).week = week; // mutate: rendered buttons hold this object
              if (location.hash !== '#/program') location.hash = '#/program'; else App.render();
              U.toast(`${n} blok programa eklendi.`);
            } }, `Programa ekle (${n} blok)`)));
        const body = box.closest('.sheet-body');
        if (body) body.scrollTop = 0;
      };

      // returning users go straight to the draft; first time shows the preferences
      if (Store.state.settings.planUsed) makeDraft(); else showPrefs();
      return box;
    }, { wide: true, noAutofocus: true });
  };
})();
