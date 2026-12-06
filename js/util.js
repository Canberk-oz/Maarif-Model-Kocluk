// DOM helpers, formatting and the curriculum index.
(function () {
  'use strict';
  const U = {};

  // h('div', {class: 'x', onclick: fn}, child, 'text', [more])
  U.h = function (tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    const add = (c) => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    children.forEach(add);
    return el;
  };
  const h = U.h;

  U.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---- formatting ----
  const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  U.DAYS = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'];
  U.DAYS_SHORT = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
  U.fmtDate = (iso) => { if (!iso) return ''; const d = S.parse(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
  U.fmtDateLong = (iso) => { const d = S.parse(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
  U.fmtNet = (n) => (Math.round(n * 100) / 100).toLocaleString('tr-TR');
  U.trLower = (s) => s.replace(/I/g, 'ı').replace(/İ/g, 'i').toLocaleLowerCase('tr-TR');
  U.fold = (s) => U.trLower(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i');

  // ---- curriculum index ----
  const C = window.CURRICULUM;
  U.subjects = C.subjects;
  U.subjectById = Object.fromEntries(C.subjects.map((s) => [s.id, s]));
  U.topicIndex = {};
  for (const s of C.subjects) for (const u of s.units) for (const t of u.topics) U.topicIndex[t.id] = { t, u, s };
  U.topic = (id) => U.topicIndex[id];
  U.gradeLabel = (u) => (u.grade ? `${u.grade}. sınıf` : 'TYT');
  U.topicPath = (id) => { const x = U.topic(id); return x ? `${x.s.name} · ${U.gradeLabel(x.u)} · ${x.u.title}` : ''; };
  U.topicName = (id) => { const x = U.topic(id); return x ? x.t.name : '(silinmiş konu)'; };
  U.searchTopics = (q, subjectIds, limit = 60) => {
    const f = U.fold(q.trim());
    const out = [];
    for (const [id, x] of Object.entries(U.topicIndex)) {
      if (subjectIds && !subjectIds.includes(x.s.id)) continue;
      const hay = U.fold(`${x.t.name} ${x.t.group || ''} ${x.t.detail || ''} ${x.u.title} ${x.s.name}`);
      if (!f || f.split(/\s+/).every((w) => hay.includes(w))) out.push(id);
      if (out.length >= limit) break;
    }
    return out;
  };
  U.SUBJECT_SHORT = { tur: 'Türkçe', mat: 'Mat', fiz: 'Fizik', kim: 'Kimya', biy: 'Biyo', tar: 'Tarih', ink: 'İnkılap', cog: 'Coğ', fel: 'Felsefe', din: 'Din' };

  // ---- images ----
  // Photos are shrunk to a ~1000 px JPEG. HEIC (Samsung "high efficiency" photos, which Android
  // browsers cannot open) is converted first with vendor/heic2any.min.js, loaded only when needed.
  const HEIC_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'];
  U.isHeic = async (file) => {
    if (/image\/hei[cf]/i.test(file.type || '') || /\.hei[cf]$/i.test(file.name || '')) return true;
    const head = String.fromCharCode(...new Uint8Array(await file.slice(0, 32).arrayBuffer()));
    return head.slice(4, 8) === 'ftyp' && HEIC_BRANDS.some((b) => head.slice(8).includes(b));
  };
  const decodeImage = async (blob) => {
    if (window.createImageBitmap) { try { return await createImageBitmap(blob); } catch (e) { /* try <img> */ } }
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(blob);
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  };
  let heicLib = null;
  const loadHeic = () => (heicLib ||= new Promise((resolve, reject) => {
    const sc = document.createElement('script');
    sc.src = 'vendor/heic2any.min.js';
    sc.onload = () => resolve(window.heic2any);
    sc.onerror = () => { heicLib = null; sc.remove(); reject(new Error('load')); };
    document.head.append(sc);
  }));
  U.HEIC_TIP = 'Kalıcı çözüm: Kamera → Ayarlar → Gelişmiş seçenekler → "Yüksek verimli resimler" kapalı olursa fotoğraflar JPEG kaydedilir.';
  // U.resizeImage(file, max, quality, onStatus) -> JPEG data URL; throws an Error with a message for the user
  U.resizeImage = async (file, max = 1000, quality = 0.75, onStatus) => {
    let img;
    try {
      img = await decodeImage(file);
    } catch (e) {
      const heic = await U.isHeic(file).catch(() => false);
      if (!heic) throw new Error(`Bu fotoğraf açılamadı${file.type ? ` (${file.type})` : ''}. Ekran görüntüsünü alıp onu eklemeyi dene.`);
      if (onStatus) onStatus('Fotoğraf dönüştürülüyor…');
      let lib;
      try { lib = await loadHeic(); } catch (x) { throw new Error('HEIC dönüştürücü yüklenemedi; bir kez internete bağlıyken dene. ' + U.HEIC_TIP); }
      try {
        let jpeg = await lib({ blob: file, toType: 'image/jpeg', quality: 0.9 });
        if (Array.isArray(jpeg)) jpeg = jpeg[0];
        img = await decodeImage(jpeg);
      } catch (x) {
        console.warn('heic', x);
        throw new Error('Bu HEIC fotoğraf dönüştürülemedi. Ekran görüntüsünü alıp onu ekleyebilirsin. ' + U.HEIC_TIP);
      }
    }
    const w = img.width, hgt = img.height;
    const scale = Math.min(1, max / Math.max(w, hgt));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(hgt * scale));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    if (img.close) img.close();
    return c.toDataURL('image/jpeg', quality);
  };

  // ---- toast ----
  U.toast = (msg, action) => {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const t = h('div', { class: 'toast', role: 'status' }, h('span', {}, msg),
      action && h('button', { class: 'link', onclick: () => { t.remove(); action.run(); } }, action.label));
    document.body.append(t);
    setTimeout(() => t.remove(), action ? 7000 : 3000);
  };

  // ---- bottom sheet ----
  // U.sheet(title, body) -> { close, el }. body may be a function(close) returning a node.
  U.sheet = (title, body, opts = {}) => {
    const prevFocus = document.activeElement;
    const overlay = h('div', { class: 'sheet-overlay' });
    const panel = h('div', { class: 'sheet' + (opts.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    const close = () => {
      overlay.remove(); document.removeEventListener('keydown', onKey);
      document.body.classList.toggle('noscroll', !!document.querySelector('.sheet-overlay'));
      if (opts.onClose) opts.onClose();
      if (prevFocus && prevFocus.focus) prevFocus.focus();
    };
    const onKey = (e) => { if (e.key === 'Escape' && overlay === [...document.querySelectorAll('.sheet-overlay')].pop()) close(); };
    panel.append(h('div', { class: 'sheet-head' }, h('h2', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'Kapat', onclick: close }, '✕')));
    const content = h('div', { class: 'sheet-body' });
    content.append(typeof body === 'function' ? body(close) : body);
    panel.append(content);
    overlay.append(panel);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', onKey);
    document.body.append(overlay);
    document.body.classList.add('noscroll');
    const first = panel.querySelector('input:not([type=hidden]), select, textarea');
    if (first && !opts.noAutofocus && window.matchMedia('(pointer: fine)').matches) first.focus();
    return { close, el: panel, content };
  };

  U.confirm = (msg, okLabel = 'Evet', danger = false) => new Promise((resolve) => {
    let done = false;
    const s = U.sheet('Emin misin?', (close) => h('div', {},
      h('p', {}, msg),
      h('div', { class: 'row end' },
        h('button', { class: 'btn ghost', onclick: () => { done = true; resolve(false); close(); } }, 'Vazgeç'),
        h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => { done = true; resolve(true); close(); } }, okLabel))),
    { onClose: () => { if (!done) resolve(false); } });
    return s;
  });

  // number input that selects its content on focus
  U.num = (attrs) => h('input', Object.assign({ type: 'number', inputmode: 'numeric', min: 0, step: 1, onfocus: (e) => e.target.select() }, attrs));
  U.chips = (options, value, onChange, opts = {}) => {
    const wrap = h('div', { class: 'chips' + (opts.scroll ? ' scroll' : ''), role: 'radiogroup', 'aria-label': opts.label || '' });
    const render = () => {
      wrap.replaceChildren(...options.map(([v, label]) => h('button', {
        type: 'button', class: 'chip' + (v === value ? ' on' : ''), role: 'radio', 'aria-checked': String(v === value),
        onclick: () => { value = v; render(); onChange(v); },
      }, label)));
    };
    render();
    return wrap;
  };

  window.U = U;
})();
