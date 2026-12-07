// Shared forms shown in bottom sheets: topic picker, quick log, error entry, program block.
(function () {
  'use strict';
  const h = U.h;
  const F = {};

  F.REASONS = [
    ['bilgi', 'Bilgi eksiği'],
    ['islem', 'İşlem hatası'],
    ['okuma', 'Soruyu yanlış okuma'],
    ['sure', 'Süre yetmedi'],
    ['baglam', 'Metni/grafiği yorumlayamama'],
  ];
  F.reasonLabel = (r) => (F.REASONS.find((x) => x[0] === r) || [, '—'])[1];
  F.KINDS = [
    ['soru', 'Soru çözümü'],
    ['konu', 'Konu çalışması'],
    ['tekrar', 'Karışık tekrar'],
    ['deneme', 'Deneme'],
    ['hata', 'Hata defteri'],
  ];
  F.KIND_ICON = { soru: 'pencil', konu: 'book', tekrar: 'loop', deneme: 'flag', hata: 'redo' };
  F.kindDot = (k) => U.h('span', { class: 'kind-dot', 'aria-hidden': 'true' }, U.icon(F.KIND_ICON[k] || 'pencil'));
  F.kindLabel = (k) => (F.KINDS.find((x) => x[0] === k) || [, k])[1];
  F.blockTitle = (b) => {
    if (b.topicId) return U.topicName(b.topicId);
    if (b.kind === 'tekrar') return b.subject && U.subjectById[b.subject] ? `Karışık sorular · ${U.subjectById[b.subject].name}` : 'Karışık sorular';
    return b.kind === 'hata' ? 'Bugünkü hata tekrarları' : b.kind === 'deneme' ? 'Deneme sınavı' : '';
  };

  // Topics used most recently (logs, errors, program), newest first.
  F.recentTopics = (subjects, n = 6) => {
    const st = Store.state;
    const seen = [];
    const items = [
      ...st.logs.map((l) => [l.date, l.topicId]),
      ...st.errors.map((e) => [e.created, e.topicId]),
      ...Object.values(st.program).flat().map((b) => [b.created || '', b.topicId]),
    ].filter((x) => x[1]).sort((a, b) => (a[0] < b[0] ? 1 : -1));
    for (const [, id] of items) {
      const x = U.topic(id);
      if (!x || seen.includes(id) || (subjects && !subjects.includes(x.s.id))) continue;
      seen.push(id);
      if (seen.length >= n) break;
    }
    return seen;
  };

  // ---- topic picker ----
  F.topicPicker = ({ value, subjects, onChange, optional }) => {
    const subs = subjects ? U.subjects.filter((s) => subjects.includes(s.id)) : U.subjects;
    let subj = value ? U.topic(value).s.id : subs.length === 1 ? subs[0].id : null;
    let grade = value ? U.topic(value).u.grade : null;
    let q = '';
    let open = !value;
    const box = h('div', { class: 'picker' });

    const select = (id) => { value = id; open = false; onChange(id); render(); };
    const topicBtn = (id) => h('button', { type: 'button', class: 'pick-item' + (id === value ? ' on' : ''), onclick: () => select(id) },
      h('span', { class: 'pick-name' }, U.topicName(id)), h('span', { class: 'pick-path' }, U.topicPath(id)));

    function list() {
      if (q.trim()) {
        const ids = U.searchTopics(q, subj ? [subj] : subjects, 40);
        return ids.length ? ids.map(topicBtn) : h('p', { class: 'muted' }, 'Bulunamadı.');
      }
      if (!subj) {
        const rec = F.recentTopics(subjects);
        return rec.length ? [h('div', { class: 'pick-head' }, 'Son kullanılanlar'), ...rec.map(topicBtn)] : h('p', { class: 'muted' }, 'Bir ders seç ya da ara.');
      }
      const s = U.subjectById[subj];
      const units = s.units.filter((u) => grade == null || u.grade === grade);
      return units.flatMap((u) => [h('div', { class: 'pick-head' }, `${U.gradeLabel(u)} · ${u.title}`), ...u.topics.map((t) => topicBtn(t.id))]);
    }

    function render() {
      const parts = [];
      if (value && !open) {
        parts.push(h('button', { type: 'button', class: 'picked', onclick: () => { open = true; render(); } },
          h('span', { class: 'pick-name' }, U.topicName(value)), h('span', { class: 'pick-path' }, U.topicPath(value)),
          h('span', { class: 'pick-change' }, 'Değiştir')));
      } else {
        if (subs.length > 1) {
          parts.push(U.chips([[null, 'Tümü'], ...subs.map((s) => [s.id, U.SUBJECT_SHORT[s.id] || s.name])], subj,
            (v) => { subj = v; grade = null; renderList(); renderGrades(); }, { scroll: true, label: 'Ders' }));
        }
        parts.push(gradeWrap);
        const input = h('input', { type: 'search', placeholder: 'Konu ara…', value: q, 'aria-label': 'Konu ara', oninput: (e) => { q = e.target.value; renderList(); } });
        parts.push(input);
        parts.push(listWrap);
        if (optional || value) parts.push(h('div', { class: 'row' },
          optional && h('button', { type: 'button', class: 'link', onclick: () => { value = null; open = false; onChange(null); render(); } }, 'Konu seçmeden devam et'),
          value && h('button', { type: 'button', class: 'link', onclick: () => { open = false; render(); } }, 'Vazgeç')));
      }
      box.replaceChildren(...parts);
      renderGrades(); renderList();
    }
    const gradeWrap = h('div');
    const listWrap = h('div', { class: 'pick-list' });
    function renderGrades() {
      if (!subj) { gradeWrap.replaceChildren(); return; }
      const grades = [...new Set(U.subjectById[subj].units.map((u) => u.grade))];
      gradeWrap.replaceChildren(grades.length > 1 ? U.chips([[null, 'Tüm sınıflar'], ...grades.map((g) => [g, `${g}. sınıf`])], grade,
        (v) => { grade = v; renderList(); }, { scroll: true, label: 'Sınıf' }) : '');
    }
    function renderList() { listWrap.replaceChildren(...[list()].flat()); }
    render();
    return box;
  };

  const field = (label, input, hint) => h('label', { class: 'field' }, h('span', { class: 'label' }, label), input, hint && h('span', { class: 'hint' }, hint));
  const err = (form, msg) => { let e = form.querySelector('.form-error'); if (!e) { e = h('p', { class: 'form-error', role: 'alert' }); form.prepend(e); } e.textContent = msg; };

  // ---- quick log ----
  F.openLog = ({ topicId = null, target = null, onSaved } = {}) => {
    U.sheet('Soru kaydı', (close) => {
      let topic = topicId;
      const solved = U.num({ value: target || '', placeholder: '0', 'aria-label': 'Çözülen' });
      const correct = U.num({ placeholder: '0', 'aria-label': 'Doğru' });
      const wrong = U.num({ placeholder: '0', 'aria-label': 'Yanlış' });
      const blank = h('span', { class: 'blank-info' });
      const minutes = U.num({ placeholder: 'dk' });
      const source = h('input', { type: 'text', placeholder: 'Kitap / yayın (isteğe bağlı)', maxlength: 80 });
      const upd = () => {
        const s = +solved.value || 0, c = +correct.value || 0, w = +wrong.value || 0;
        blank.textContent = s ? `Boş: ${Math.max(0, s - c - w)}` : '';
      };
      [solved, correct, wrong].forEach((i) => i.addEventListener('input', upd));
      upd();
      const form = h('form', { class: 'form', onsubmit: (e) => {
        e.preventDefault();
        const c = +correct.value || 0, w = +wrong.value || 0;
        const s = +solved.value || c + w;
        if (!topic) return err(form, 'Konu seç.');
        if (!s) return err(form, 'Çözdüğün soru sayısını yaz.');
        if (c + w > s) return err(form, 'Doğru + yanlış, çözülen sayıyı geçemez.');
        const log = { id: U.uid(), date: S.today(), topicId: topic, solved: s, correct: c, wrong: w };
        if (+minutes.value) log.minutes = +minutes.value;
        if (source.value.trim()) log.source = source.value.trim();
        Store.update((st) => st.logs.push(log));
        close();
        if (onSaved) onSaved(log);
        U.toast(`Kaydedildi: ${s} soru, ${c} doğru`, w ? { label: `${w} yanlışı deftere ekle`, run: () => F.openError({ topicId: topic, origin: 'log', source: log.source || '', count: w }) } : null);
      } },
      F.topicPicker({ value: topic, onChange: (id) => { topic = id; } }),
      h('div', { class: 'grid3' }, field('Çözülen', solved), field('Doğru', correct), field('Yanlış', wrong)),
      blank,
      h('details', { class: 'more' }, h('summary', {}, 'Süre ve kaynak'), h('div', { class: 'grid2' }, field('Süre (dk)', minutes), field('Kaynak', source))),
      h('button', { class: 'btn primary block', type: 'submit' }, 'Kaydet'));
      return form;
    });
  };

  // ---- error notebook entry (new or edit) ----
  F.openError = (opts = {}) => {
    const { existing, subjects, origin = 'manual', denemeId = null, count = 1, onSaved } = opts;
    let index = opts.index || 1;
    const title = existing ? 'Hatayı düzenle' : count > 1 ? `Hata ekle (${index}/${count})` : 'Hata ekle';
    U.sheet(title, (close) => {
      let topic = existing ? existing.topicId : opts.topicId || null;
      let reason = existing ? existing.reason : null;
      let photo = null; // data URL, or '' to delete
      const source = h('input', { type: 'text', maxlength: 100, placeholder: 'Kitap, sayfa, soru no', value: existing ? existing.source : opts.source || '' });
      const note = h('textarea', { rows: 2, maxlength: 400, placeholder: 'Neyi kaçırdım? Doğru yol neydi?' }, existing ? existing.note || '' : '');
      const preview = h('div', { class: 'photo-preview' });
      const showPreview = (url) => preview.replaceChildren(url ? h('div', { class: 'photo-wrap' }, h('img', { src: url, alt: 'Soru fotoğrafı' }),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Fotoğrafı kaldır', onclick: () => { photo = ''; showPreview(null); } }, '✕')) : '');
      if (existing && existing.hasPhoto) Store.getPhoto(existing.id).then((u) => { if (photo === null) showPreview(u); });
      const pid = 'photo-' + U.uid();
      let pending = null; // a photo being read/converted
      const photoBtnText = '📷 Fotoğraf çek / seç';
      const fileInput = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', id: pid, onchange: (e) => {
        const f = e.target.files[0]; if (!f) return;
        const status = (t) => { photoBtn.textContent = t; photoBtn.setAttribute('aria-busy', 'true'); photoBtn.classList.add('busy'); };
        pending = U.resizeImage(f, 1000, 0.75, status)
          .then((url) => { photo = url; showPreview(url); })
          .catch((x) => { preview.replaceChildren(h('p', { class: 'form-error', role: 'alert' }, x.message)); U.toast('Fotoğraf eklenemedi.'); })
          .finally(() => { pending = null; photoBtn.textContent = photoBtnText; photoBtn.removeAttribute('aria-busy'); photoBtn.classList.remove('busy'); e.target.value = ''; });
      } });
      const photoBtn = h('label', { for: pid, class: 'btn ghost', role: 'button', tabindex: 0, onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); fileInput.click(); } } }, photoBtnText);

      const save = async (next) => {
        if (pending) await pending; // wait for a photo that is still being converted
        if (!topic) return err(form, 'Konu seç.');
        if (!reason) return err(form, 'Yanlışın nedenini seç.');
        const today = S.today();
        const e = existing ? { ...existing } : { id: U.uid(), created: today, origin, ...S.newErrorSchedule(today) };
        if (denemeId) e.denemeId = denemeId;
        Object.assign(e, { topicId: topic, reason, source: source.value.trim(), note: note.value.trim() });
        if (photo) { await Store.putPhoto(e.id, photo); e.hasPhoto = true; }
        if (photo === '') { await Store.delPhoto(e.id); e.hasPhoto = false; }
        Store.update((st) => {
          if (existing) st.errors[st.errors.findIndex((x) => x.id === e.id)] = e;
          else st.errors.push(e);
          if (denemeId && !existing) { const d = st.denemeler.find((x) => x.id === denemeId); if (d) d.errorIds = [...(d.errorIds || []), e.id]; }
        });
        close();
        if (onSaved) onSaved(e);
        if (next) F.openError({ ...opts, topicId: topic, source: source.value.trim(), index: index + 1 });
        else U.toast(existing ? 'Güncellendi' : 'Hata defterine eklendi. Yarın tekrar soracağım.');
      };

      const form = h('form', { class: 'form', onsubmit: (ev) => { ev.preventDefault(); save(false); } },
        F.topicPicker({ value: topic, subjects, onChange: (id) => { topic = id; } }),
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Neden yanlış yaptım?'), U.chips(F.REASONS, reason, (v) => { reason = v; }, { label: 'Neden' })),
        field('Kaynak', source),
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Sorunun fotoğrafı'), fileInput,
          photoBtn, preview),
        field('Not', note),
        h('div', { class: 'row end' },
          !existing && index < count && h('button', { type: 'button', class: 'btn ghost', onclick: () => save(true) }, 'Kaydet, sonraki'),
          h('button', { class: 'btn primary', type: 'submit' }, 'Kaydet')));
      return form;
    });
  };

  // ---- program block (new or edit) ----
  F.openBlock = ({ week, day = 0, block = null, topicId = null } = {}) => {
    U.sheet(block ? 'Bloğu düzenle' : 'Programa ekle', (close) => {
      let kind = block ? block.kind : 'soru';
      let topic = block ? block.topicId : topicId;
      let d = block ? block.day : day;
      const target = U.num({ placeholder: 'ör. 30', value: block ? block.target || '' : '' });
      const minutes = U.num({ placeholder: 'ör. 45', value: block ? block.minutes || '' : '' });
      const note = h('input', { type: 'text', maxlength: 80, placeholder: 'ör. Palme Yayınları test 3', value: block ? block.note || '' : '' });
      const daySel = h('select', { 'aria-label': 'Gün', onchange: (e) => { d = +e.target.value; } },
        U.DAYS.map((name, i) => h('option', { value: i, selected: i === d ? true : null }, `${name} · ${U.fmtDate(S.addDays(week, i))}`)));
      const pickerWrap = h('div');
      const targetWrap = h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', { class: 'label' }, 'Hedef soru'), target), h('label', { class: 'field' }, h('span', { class: 'label' }, 'Süre (dk)'), minutes));
      const sync = () => {
        pickerWrap.replaceChildren((kind === 'deneme' || kind === 'hata') ? '' : F.topicPicker({ value: topic, optional: kind === 'tekrar', onChange: (id) => { topic = id; } }));
        target.closest('label').style.display = (kind === 'soru' || kind === 'tekrar') ? '' : 'none';
      };
      const form = h('form', { class: 'form', onsubmit: (e) => {
        e.preventDefault();
        const needsTopic = kind === 'soru' || kind === 'konu';
        if (needsTopic && !topic) return err(form, 'Konu seç.');
        const b = Object.assign(block ? { ...block } : { id: U.uid(), created: S.today() }, {
          day: d, kind, topicId: (kind === 'deneme' || kind === 'hata') ? null : topic,
          target: (kind === 'soru' || kind === 'tekrar') ? (+target.value || null) : null,
          minutes: +minutes.value || null, note: note.value.trim() || null,
        });
        Store.update((st) => {
          const list = (st.program[week] ||= []);
          const i = list.findIndex((x) => x.id === b.id);
          if (i >= 0) list[i] = b; else list.push(b);
        });
        close();
      } },
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'Gün'), daySel),
      h('div', { class: 'field' }, h('span', { class: 'label' }, 'Ne yapacağım?'), U.chips(F.KINDS, kind, (v) => { kind = v; sync(); }, { label: 'Tür' })),
      pickerWrap, targetWrap,
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'Not'), note),
      h('div', { class: 'row end' },
        block && h('button', { type: 'button', class: 'btn danger ghost', onclick: () => {
          Store.update((st) => { st.program[week] = st.program[week].filter((x) => x.id !== block.id); }); close();
        } }, 'Sil'),
        h('button', { class: 'btn primary', type: 'submit' }, block ? 'Kaydet' : 'Ekle')));
      sync();
      return form;
    });
  };

  // Mark a program block done (opens the right form when results are needed).
  F.completeBlock = (week, block) => {
    const mark = (patch) => Store.update((st) => { const b = (st.program[week] || []).find((x) => x.id === block.id); if (b) Object.assign(b, patch); });
    if (block.kind === 'soru' || (block.kind === 'tekrar' && block.topicId)) {
      F.openLog({ topicId: block.topicId, target: block.target, onSaved: (log) => mark({ done: true, doneLogId: log.id }) });
    } else if (block.kind === 'deneme') {
      App.openDeneme({ onSaved: () => mark({ done: true }) });
    } else if (block.kind === 'hata') {
      mark({ done: true }); location.hash = '#/hatalar';
    } else {
      mark({ done: true });
      U.toast('Tamamlandı', block.topicId ? { label: 'Soru da kaydet', run: () => F.openLog({ topicId: block.topicId }) } : null);
    }
  };
  F.undoBlock = (week, block) => Store.update((st) => {
    const b = (st.program[week] || []).find((x) => x.id === block.id);
    if (b) { b.done = false; delete b.doneLogId; }
  });

  window.F = F;
})();
