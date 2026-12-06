// "Hazırla" sheet: goals and time ("Hedefin ne?") -> draft week from js/planner.js -> add to the program.
(function () {
  'use strict';
  const h = U.h;

  const switchEl = (checked, label, onchange, hint) => h('label', { class: 'switch' },
    h('input', { type: 'checkbox', checked: checked ? true : null, onchange: (e) => onchange(e.target.checked) }),
    h('span', {}, label, hint && h('span', { class: 'hint' }, hint)));

  // where the school is in a subject, in words
  const frontierText = (fr) => {
    if (!fr.total) return '';
    const where = fr.count ? `${fr.count}/${fr.total} konu (${fr.unit.title})` : 'henüz başlamadı';
    return `Okul: ${where}${fr.marked ? '' : ' · tarihe göre tahmin'}`;
  };

  F.openPlan = (week) => {
    const today = S.today();
    const title = week === S.weekStart(today) ? 'Bu haftayı hazırla' : `${U.fmtDate(week)} haftasını hazırla`;
    U.sheet(title, (close) => {
      const box = h('div', { class: 'plan' });
      const st = Store.state;
      const grade = st.settings.grade || 11;
      let prefs = P.prefs(st.settings.plan);
      let draft = null;
      let goal = null; // null: suggested
      let pinned = [];

      const goTopics = (sid) => {
        close();
        const ui = (App.ui.topics ||= { subject: sid, grade: null, exam: 'all', open: {} });
        ui.subject = sid; ui.grade = grade;
        location.hash = '#/konular';
        U.toast('Okulda işlenen üniteleri işaretle, sonra Hazırla\'yı yeniden aç.');
      };

      // ---- step 1: goals and time ----
      const showPrefs = () => {
        const mins = prefs.minutes.map((m, i) => U.num({ value: m, step: 15, 'aria-label': `${U.DAYS[i]} dakika` }));
        let subjects = [...prefs.subjects];
        const aims = {};
        for (const s of U.subjects) aims[s.id] = P.aim(prefs, s.id, today);
        let split = prefs.split;

        const aimsBox = h('div', { class: 'aims' });
        const splitBox = h('div', { class: 'field' });
        const renderAims = () => {
          aimsBox.replaceChildren(...U.subjects.filter((s) => subjects.includes(s.id)).map((s) => {
            const a = aims[s.id];
            const fr = P.frontier({ state: st, subject: s, grade, today });
            if (!fr.total) {
              return h('div', { class: 'aim-card' }, h('div', { class: 'aim-head' }, h('b', {}, s.name)),
                h('p', { class: 'meta' }, s.units.some((u) => u.grade) ? `${grade}. sınıfta bu dersin konusu yok; çalıştığın konular pekiştirilir.` : 'Sınıf ayrımı yok: tüm konular, zayıftan güçlüye.'));
            }
            const until = h('input', { type: 'date', value: a.until || '', min: today, 'aria-label': `${s.name}: ${grade}. sınıfı bitirme tarihi`, onchange: (e) => { a.until = e.target.value || null; } });
            return h('div', { class: 'aim-card' },
              h('div', { class: 'aim-head' }, h('b', {}, s.name),
                h('span', { class: 'meta' }, frontierText(fr), ' · ', h('button', { type: 'button', class: 'link', onclick: () => goTopics(s.id) }, fr.marked ? 'düzelt' : 'işaretle'))),
              switchEl(a.pekistir, 'Okuldakini pekiştir', (v) => { a.pekistir = v; }, 'Okulda işlenen konuların soruları, zayıftan güçlüye'),
              switchEl(a.onden, 'Okulun önüne geç', (v) => { a.onden = v; renderAims(); }, 'Sıradaki konuları kendin çalış: önce konu, 1-2 gün sonra soru'),
              a.onden && h('label', { class: 'aim-until' }, h('span', {}, `${grade}. sınıfı bitir, sonra ${grade + 1}'ye geç:`), until,
                a.until && h('button', { type: 'button', class: 'link', onclick: () => { a.until = null; renderAims(); } }, 'tarih yok')),
              switchEl(a.onceki, 'Önceki yılların eksiklerini kapat', (v) => { a.onceki = v; }, `${grade - 2}-${grade - 1}. sınıfın oturmamış konuları, zamanın ~%20'si`));
          }));
          renderSplit();
        };
        const renderSplit = () => {
          const any = subjects.some((id) => aims[id] && aims[id].onden && aims[id].pekistir);
          if (!any) { splitBox.replaceChildren(); splitBox.hidden = true; return; }
          splitBox.hidden = false;
          const out = h('output', {}, split == null ? '' : `%${split} pekiştir · %${100 - split} önden`);
          const range = h('input', { type: 'range', min: 0, max: 100, step: 5, value: split ?? 60, 'aria-label': 'Pekiştirme payı',
            oninput: (e) => { split = +e.target.value; out.textContent = `%${split} pekiştir · %${100 - split} önden`; } });
          splitBox.replaceChildren(
            h('span', { class: 'label' }, 'Pekiştirme ↔ önden gitme dengesi'),
            switchEl(split == null, 'Önerilen', (v) => { split = v ? null : 60; renderSplit(); },
              'Okulda işlenen konuların ne kadarı henüz pekişmediyse o kadar çok pekiştirme (%35-85)'),
            split != null && h('div', { class: 'split-row' }, range, out));
        };

        const subjWrap = h('div', { class: 'chips', role: 'group', 'aria-label': 'Dersler' });
        const renderSubj = () => subjWrap.replaceChildren(...U.subjects.map((s) => h('button', {
          type: 'button', class: 'chip' + (subjects.includes(s.id) ? ' on' : ''), 'aria-pressed': String(subjects.includes(s.id)),
          onclick: () => { subjects = subjects.includes(s.id) ? subjects.filter((x) => x !== s.id) : [...subjects, s.id]; renderSubj(); renderAims(); },
        }, U.SUBJECT_SHORT[s.id] || s.name)));
        renderSubj();
        renderAims();
        let block = prefs.block;
        const dn = { ...prefs.deneme };
        const daySel = h('select', { 'aria-label': 'Deneme günü', onchange: (e) => { dn.day = +e.target.value; } },
          U.DAYS.map((name, i) => h('option', { value: i, selected: i === dn.day ? true : null }, name)));
        const par = h('input', { type: 'checkbox', checked: prefs.paragraf });
        const form = h('form', { class: 'form', onsubmit: (e) => {
          e.preventDefault();
          if (!subjects.length) return U.toast('En az bir ders seç.');
          prefs = P.prefs({ minutes: mins.map((x) => +x.value || 0), subjects: U.subjects.map((s) => s.id).filter((id) => subjects.includes(id)), block, deneme: dn, paragraf: par.checked, aims, split });
          Store.update((s) => { s.settings.plan = prefs; s.settings.planUsed = true; s.settings.planGoalsAsked = true; });
          makeDraft();
        } },
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Dersler'), subjWrap,
            h('span', { class: 'hint' }, 'Zaman derslere TYT + AYT (SAY) soru sayısına göre dağıtılır.')),
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Hedefin ne?'),
            h('span', { class: 'hint' }, 'Her ders için ne istediğini seç. Taslak buna göre kurulur; her bloğun altında nedeni yazar.'),
            aimsBox),
          splitBox,
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Her gün kaç dakika ayırabilirsin?'),
            h('div', { class: 'min-grid' }, mins.map((inp, i) => h('label', {}, h('span', { class: 'mini' }, U.DAYS_SHORT[i]), inp))),
            h('span', { class: 'hint' }, 'Okul, dershane ve dinlenme dışında gerçekten ayırabileceğin süre. 0 = o gün boş.')),
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Blok süresi'), U.chips([[30, '30 dk'], [45, '45 dk'], [60, '60 dk']], block, (v) => { block = v; }, { label: 'Blok süresi' })),
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'Deneme'),
            U.chips([[0, 'Yok'], [1, 'Her hafta'], [2, '2 haftada bir']], dn.every, (v) => { dn.every = v; }, { label: 'Deneme sıklığı' }),
            h('div', { class: 'row wrap' }, h('span', { class: 'mini' }, 'Gün'), daySel),
            h('div', { class: 'row wrap' }, h('span', { class: 'mini' }, 'Deneme türü'), U.chips(window.EXAM.sessions.map((s) => [s.id, s.name]), dn.session, (v) => { dn.session = v; }, { label: 'Deneme türü' })),
            h('span', { class: 'hint' }, 'Yalnızca programdaki denemenin türü; çalışılacak konuları değiştirmez.')),
          h('label', { class: 'switch' }, par, h('span', {}, 'Her gün paragraf (20 soru, 25 dk)')),
          h('div', { class: 'row end' }, h('button', { class: 'btn primary', type: 'submit' }, 'Taslağı oluştur')));
        box.replaceChildren(form);
        const body = box.closest('.sheet-body');
        if (body) body.scrollTop = 0;
      };

      const makeDraft = () => {
        draft = P.generate({ state: Store.state, prefs, week, today, curriculum: window.CURRICULUM, exam: window.EXAM, goal, pinned });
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

      const pickTopic = () => {
        U.sheet('Bu hafta mutlaka olsun', (closePick) => h('div', {},
          h('p', { class: 'meta' }, 'Seçtiğin konu taslağa önce girer. Henüz başlamadığın bir konuysa önce konu çalışması, sonra soru bloğu olur.'),
          F.topicPicker({ subjects: prefs.subjects, onChange: (id) => {
            if (!pinned.includes(id)) pinned.push(id);
            closePick();
            makeDraft();
          } })), { wide: true });
      };

      // one line per subject: aims, where school is, how far the student got, deadline pace
      const summaryLine = (s) => {
        const a = s.aim;
        const aims = [a.pekistir && 'Pekiştir', a.onden && 'Önden git', a.onceki && 'Önceki yıllar'].filter(Boolean).join(' + ') || '—';
        const parts = [aims];
        if (s.graded) parts.push(`Okul ${s.frontier.count}/${s.frontier.total}${s.frontier.marked ? '' : ' (tahmin)'}`, `sen ${s.startedInGrade}/${s.frontier.total}`);
        let pace = null;
        if (a.onden && a.until && s.remaining) {
          const ok = s.pairs >= s.needPerWeek;
          pace = h('span', { class: ok ? 'ok' : 'warn' }, `${P.fmtDay(a.until)} için haftada ${s.needPerWeek} yeni konu ${ok ? '✓' : `✗ (bu hafta ${s.pairs})`}`,
            s.finish ? ` · bu hızla ${U.fmtDate(s.finish)}` : '');
        } else if (a.onden && s.pairs) pace = h('span', {}, `bu hafta ${s.pairs} yeni konu`);
        return h('li', {}, h('b', {}, s.name), ' · ', parts.join(' · '), pace && ' · ', pace,
          s.splitWhy && h('div', { class: 'meta' }, s.splitWhy));
      };

      const showDraft = () => {
        const days = U.DAYS.map((name, i) => {
          const list = draft.blocks.filter((b) => b.day === i);
          if (!list.length) return null;
          const total = list.reduce((a, b) => a + (b.minutes || 0), 0);
          const qs = list.reduce((a, b) => a + (b.target || 0), 0);
          return h('div', { class: 'day' },
            h('div', { class: 'day-head' }, h('span', {}, h('b', {}, name), ' ', h('span', { class: 'meta' }, `${U.fmtDate(S.addDays(week, i))} · ${total} dk${qs ? ` · ${qs} soru` : ''}`))),
            list.map((b) => {
              const target = [b.target && `${b.target} soru`, b.minutes && `${b.minutes} dk`].filter(Boolean).join(' · ');
              const canSwap = b.kind === 'soru' && b.topicId && !b.pair && !/paragraf|seçimin/i.test(b.why || '');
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
        const planned = draft.blocks.reduce((a, b) => a + (b.target || 0), 0) + ((Store.state.program[week] || []).reduce((a, b) => a + (b.target || 0), 0));
        const goalInp = U.num({ value: draft.goal || '', step: 10, 'aria-label': 'Haftalık soru hedefi', class: 'goal-input',
          onchange: (e) => { const v = +e.target.value; goal = v > 0 ? Math.round(v) : null; makeDraft(); } });
        box.replaceChildren(
          h('section', { class: 'plan-head' },
            h('div', { class: 'goal-row' },
              h('label', { class: 'field' }, h('span', { class: 'label' }, 'Haftalık soru hedefi'), goalInp),
              h('div', { class: 'meta' }, draft.goalWhy, planned ? ` · programda ${planned} soru` : '')),
            h('div', { class: 'field' }, h('span', { class: 'label' }, 'Bu hafta mutlaka olsun'),
              h('div', { class: 'chips wrap' },
                pinned.map((id) => h('span', { class: 'chip on pin' }, U.topicName(id),
                  h('button', { type: 'button', class: 'pin-x', 'aria-label': `${U.topicName(id)} çıkar`, onclick: () => { pinned = pinned.filter((x) => x !== id); makeDraft(); } }, '✕'))),
                h('button', { type: 'button', class: 'chip', onclick: pickTopic }, '+ Konu seç'))),
            draft.summaries.length > 0 && h('details', { class: 'more aims-sum', open: true },
              h('summary', {}, 'Hedeflerin'),
              h('ul', { class: 'loglist' }, draft.summaries.map(summaryLine)))),
          ...draft.notes.map((t) => h('p', { class: 'notice' }, t)),
          n ? h('p', { class: 'meta' }, 'Taslak. Her bloğun altında neden seçildiği yazıyor. ↻ ile başka konu, ✕ ile çıkar; eklendikten sonra programdan da düzenleyebilirsin.') : h('p', { class: 'empty' }, 'Eklenecek blok kalmadı.'),
          h('div', { class: 'days' }, days),
          h('div', { class: 'row end sticky-actions' },
            h('button', { class: 'btn ghost', type: 'button', onclick: showPrefs }, 'Hedefleri değiştir'),
            h('button', { class: 'btn primary', type: 'button', disabled: n ? null : true, onclick: () => {
              Store.update((s) => {
                const list = (s.program[week] ||= []);
                for (const b of draft.blocks) {
                  list.push({ id: U.uid(), created: today, day: b.day, kind: b.kind, topicId: b.topicId || null, subject: b.subject || null,
                    target: b.target || null, minutes: b.minutes || null, note: b.note || null, why: b.why || null, auto: true });
                }
                if (draft.goal) (s.goals ||= {})[week] = draft.goal;
              });
              close();
              (App.ui.program ||= {}).week = week; // mutate: rendered buttons hold this object
              if (location.hash !== '#/program') location.hash = '#/program'; else App.render();
              U.toast(`${n} blok programa eklendi${draft.goal ? ` · hedef ${draft.goal} soru` : ''}.`);
            } }, `Programa ekle (${n} blok)`)));
        const body = box.closest('.sheet-body');
        if (body) body.scrollTop = 0;
      };

      // the first time (and once after goals were added) ask "Hedefin ne?"; then straight to the draft
      if (st.settings.planGoalsAsked) makeDraft(); else showPrefs();
      return box;
    }, { wide: true, noAutofocus: true });
  };
})();
