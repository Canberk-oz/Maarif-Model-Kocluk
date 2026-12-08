// App shell: router, header, bottom navigation, quick-log button, settings.
(function () {
  'use strict';
  const h = U.h;
  const App = (window.App = window.App || {});
  App.ui = {};
  window.Screens = window.Screens || {};

  const ROUTES = [
    ['bugun', 'Bugün', 'sun'],
    ['program', 'Program', 'calendar'],
    ['konular', 'Konular', 'book'],
    ['hatalar', 'Hatalar', 'notebook'],
    ['denemeler', 'Denemeler', 'trend'],
  ];
  const HIDDEN = [['istatistik', 'İstatistik'], ['grup', 'Grup']]; // reached from the header, not the bottom nav
  const ALL = [...ROUTES, ...HIDDEN];
  const current = () => {
    const r = (location.hash.match(/^#\/(\w+)/) || [])[1];
    return ALL.some((x) => x[0] === r) ? r : 'bugun';
  };

  App.render = () => {
    App.applyTheme(); // also after a backup is restored
    const route = current();
    const main = document.getElementById('main');
    const scroll = window.scrollY;
    const sameRoute = main.dataset.route === route;
    let view;
    try {
      view = Screens[route]();
    } catch (e) {
      console.error(e);
      view = h('p', { class: 'form-error' }, 'Bu ekran açılırken bir hata oluştu: ' + e.message);
    }
    main.replaceChildren(view);
    main.dataset.route = route;
    document.querySelector('.topbar').classList.toggle('on-band', route === 'bugun');
    if (sameRoute) window.scrollTo(0, scroll); else window.scrollTo(0, 0);
    document.querySelectorAll('.nav a').forEach((a) => a.setAttribute('aria-current', a.dataset.route === route ? 'page' : 'false'));
    document.getElementById('stats-btn').setAttribute('aria-current', route === 'istatistik' ? 'page' : 'false');
    document.getElementById('group-btn').setAttribute('aria-current', route === 'grup' ? 'page' : 'false');
    App.groupBadge();
    const due = Store.state.errors.filter((e) => S.isDue(e, S.today())).length;
    const badge = document.querySelector('.nav a[data-route="hatalar"] .badge');
    badge.textContent = due || ''; badge.hidden = !due;
    document.title = `${ALL.find((x) => x[0] === route)[1]} · Çalışma Koçu`;
  };

  // new questions and answers in groups since they were last opened (js/groups.js)
  App.groupBadge = () => {
    const b = document.querySelector('#group-btn .hbadge');
    if (!b) return;
    const n = window.Groups && Sync.loggedIn() ? Groups.news() : 0;
    b.textContent = n > 9 ? '9+' : n || ''; b.hidden = !n;
    document.getElementById('group-btn').setAttribute('aria-label', n ? `Grup: ${n} yeni` : 'Grup');
  };

  // ---- colour theme ----
  App.THEMES = [['yaprak', 'Yaprak'], ['okyanus', 'Okyanus'], ['lavanta', 'Lavanta'], ['seftali', 'Şeftali']];
  App.MODES = [['acik', 'Açık'], ['koyu', 'Koyu'], ['oto', 'Telefona göre']];
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  App.applyTheme = () => {
    const t = Store.state.settings.theme || {};
    const root = document.documentElement;
    const mode = t.mode || 'acik';
    root.dataset.color = t.color || 'yaprak';
    root.dataset.mode = mode === 'koyu' || (mode === 'oto' && darkQuery.matches) ? 'dark' : 'light';
    try { localStorage.setItem('koc.theme', JSON.stringify({ color: root.dataset.color, mode })); } catch (e) { /* private mode */ }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(root).getPropertyValue('--surface-2').trim();
  };
  darkQuery.addEventListener('change', App.applyTheme);

  const themePicker = () => {
    const box = h('div', { class: 'theme-pick' });
    const render = () => {
      const t = Store.state.settings.theme || {};
      const set = (patch) => { Store.update((s) => { s.settings.theme = { color: 'yaprak', mode: 'acik', ...s.settings.theme, ...patch }; }); App.applyTheme(); render(); };
      box.replaceChildren(
        h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Renk' }, App.THEMES.map(([id, name]) => h('button', {
          type: 'button', role: 'radio', class: 'swatch', 'data-swatch': id, 'aria-checked': String((t.color || 'yaprak') === id), onclick: () => set({ color: id }),
        }, h('span', { class: 'sw-dot', 'aria-hidden': 'true' }), h('span', {}, name)))),
        U.chips(App.MODES, t.mode || 'acik', (v) => set({ mode: v }), { label: 'Açık / koyu' }));
    };
    render();
    return box;
  };

  // ---- account and sync ----
  const ago = (iso) => {
    if (!iso) return 'henüz eşitlenmedi';
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (m < 1) return 'az önce';
    if (m < 60) return `${m} dk önce`;
    const d = new Date(iso);
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return S.toISO(d) === S.today() ? `bugün ${hm}` : `${U.fmtDate(S.toISO(d))} ${hm}`;
  };

  // create = a new account: only with an invite code from a group (checked by the server before the account exists)
  App.openLogin = (create = false, email = '', invite = '') => {
    U.sheet(create ? 'Hesap oluştur' : 'Giriş yap', (close) => {
      const mail = h('input', { type: 'email', autocomplete: 'username', required: true, value: email, placeholder: 'ornek@gmail.com' });
      const pass = h('input', { type: 'password', autocomplete: create ? 'new-password' : 'current-password', required: true, minlength: create ? 8 : null });
      const pass2 = create && h('input', { type: 'password', autocomplete: 'new-password', required: true });
      const code = create && h('input', { type: 'text', required: true, value: invite, autocomplete: 'off', spellcheck: 'false', placeholder: 'Davet bağlantısı ya da kodu' });
      const nick = create && h('input', { type: 'text', required: true, maxlength: 40, autocomplete: 'nickname', placeholder: 'Örn. Ayşe' });
      const btn = h('button', { class: 'btn primary block', type: 'submit' }, create ? 'Hesap oluştur' : 'Giriş yap');
      const form = h('form', { class: 'form', onsubmit: async (e) => {
        e.preventDefault();
        if (create && pass.value.length < 8) return showErr('Parola en az 8 karakter olsun.');
        if (create && pass.value !== pass2.value) return showErr('Parolalar aynı değil.');
        const inv = create ? await Groups.inviteFor(code.value) : null;
        if (create && !inv) return showErr('Davet kodu geçersiz: grubu kuran arkadaşından aldığın bağlantıyı ya da kodu eksiksiz yapıştır.');
        btn.disabled = true; btn.textContent = create ? 'Hesap oluşturuluyor…' : 'Giriş yapılıyor…';
        try {
          const r = await Sync.login(mail.value, pass.value, { create, invite: inv });
          let joined = '';
          if (create) {
            try { App.ui.group = await Groups.join(code.value, nick.value.trim()); joined = ' Gruba katıldın.'; }
            catch (x) { joined = ' Gruba katılamadın: ' + x.message; }
          }
          close();
          const s = Sync.session();
          U.toast((create ? 'Hesap oluşturuldu.' : 'Giriş yapıldı.') + joined + (s && s.error ? ' ' + s.error : r && r.localChanged ? ' Veriler eşitlendi.' : ''));
          if (create && /davet=/.test(location.hash)) location.hash = '#/grup';
        } catch (x) {
          showErr(x.message);
          btn.disabled = false; btn.textContent = create ? 'Hesap oluştur' : 'Giriş yap';
        }
      } },
      create && h('p', { class: 'meta' }, 'Hesap yalnızca bir gruptan aldığın davetle açılır. Davetin yoksa uygulamayı hesapsız kullanmaya devam edebilirsin.'),
      create && h('label', { class: 'field' }, h('span', { class: 'label' }, 'Davet kodu'), code),
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'E-posta'), mail),
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'Parola'), pass),
      create && h('label', { class: 'field' }, h('span', { class: 'label' }, 'Parola (tekrar)'), pass2),
      create && h('label', { class: 'field' }, h('span', { class: 'label' }, 'Grupta görünecek adın'), nick),
      create && h('p', { class: 'notice' }, h('span', {}, h('b', {}, 'Parolanı bir yere yaz. '),
        'Veriler bu parolayla şifrelenir; unutursan buluttaki kopya açılamaz ve parola sıfırlanamaz. Cihazlardaki veriler yine durur.')),
      btn);
      const showErr = (msg) => { let el = form.querySelector('.form-error'); if (!el) { el = h('p', { class: 'form-error', role: 'alert' }); form.prepend(el); } el.textContent = msg; };
      return form;
    });
  };

  // ---- photo space (150 MB per person) ----
  const mb = (b) => (b / 1048576).toLocaleString('tr-TR', { maximumFractionDigits: b < 10485760 ? 1 : 0 });
  App.openFreeSpace = () => {
    const list = Store.state.errors.filter((e) => e.status === 'bitti' && e.hasPhoto).sort((a, b) => ((a.closed || '') < (b.closed || '') ? -1 : 1));
    U.sheet('Yer aç', (close) => {
      if (!list.length) return h('p', { class: 'empty' }, 'Silinebilecek fotoğraf yok: yalnızca defterden çıkmış (iki kez doğru çözdüğün) soruların fotoğrafları burada listelenir.');
      const picked = new Set();
      const btn = h('button', { class: 'btn danger block', disabled: true }, 'Seçilenleri sil');
      const upd = () => { btn.disabled = !picked.size; btn.textContent = picked.size ? `Seçilen ${picked.size} fotoğrafı sil` : 'Seçilenleri sil'; };
      btn.addEventListener('click', async () => {
        if (!(await U.confirm(`${picked.size} fotoğraf silinsin mi? Hata kayıtları kalır, yalnızca fotoğrafları silinir.`, 'Sil', true))) return;
        for (const id of picked) await Store.delPhoto(id);
        Store.update((st) => { st.errors.forEach((e) => { if (picked.has(e.id)) e.hasPhoto = false; }); });
        close(); U.toast(`${picked.size} fotoğraf silindi.`);
      });
      return h('div', { class: 'form' },
        h('p', { class: 'meta' }, 'Defterden çıkmış soruların fotoğrafları, en eskisi üstte. Hata kayıtları silinmez.'),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn small ghost', onclick: (ev) => { list.forEach((e) => picked.add(e.id)); ev.target.closest('.form').querySelectorAll('input[type=checkbox]').forEach((c) => { c.checked = true; }); upd(); } }, 'Hepsini seç')),
        h('ul', { class: 'free-list' }, list.map((e) => {
          const img = h('img', { class: 'thumb', alt: '' });
          Store.getPhoto(e.id).then((u) => { if (u) img.src = u; });
          return h('li', {}, h('label', { class: 'row' },
            h('input', { type: 'checkbox', onchange: (ev) => { if (ev.target.checked) picked.add(e.id); else picked.delete(e.id); upd(); } }),
            img, h('span', { class: 'grow' }, h('b', {}, U.topicName(e.topicId)), h('span', { class: 'meta' }, ` · bitti ${U.fmtDate(e.closed)}`))));
        })),
        btn);
    });
  };
  const usageLine = () => {
    const box = h('div', { class: 'usage' }, h('p', { class: 'meta' }, 'Fotoğraf alanı hesaplanıyor…'));
    Sync.usage().then((b) => {
      const pct = Math.min(100, (100 * b) / Sync.QUOTA), s = Sync.session();
      box.replaceChildren(
        h('p', { class: 'meta' }, `Fotoğraf alanı: ${mb(b)} MB / ${mb(Sync.QUOTA)} MB`),
        h('span', { class: 'bar' + (pct >= 80 ? ' warn' : ''), role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(pct), 'aria-label': 'Fotoğraf alanı' }, h('span', { style: { width: pct + '%' } })),
        (pct >= 80 || (s && s.quota)) && h('p', { class: 'notice' }, h('span', {}, s && s.quota ? 'Fotoğraf alanın doldu: yeni fotoğraflar şimdilik yalnızca bu cihazda. ' : 'Fotoğraf alanın dolmak üzere. ',
          'Defterden çıkmış soruların fotoğraflarını silerek yer açabilirsin.')),
        h('button', { class: 'btn small ghost', onclick: App.openFreeSpace }, 'Yer aç'));
    }).catch(() => box.replaceChildren());
    return box;
  };

  const accountSection = () => {
    const box = h('div', { class: 'account' });
    let unsub = null, usage = null;
    const render = () => {
      if (box.dataset.drawn && !box.isConnected) { unsub(); return; }
      box.dataset.drawn = '1';
      if (!Sync.configured()) {
        box.replaceChildren(h('p', { class: 'meta' }, 'Hesapla eşitleme bu sitede henüz kurulmadı.'));
        return;
      }
      const s = Sync.session();
      if (!s) {
        box.replaceChildren(
          h('p', { class: 'meta' }, 'Giriş yaparsan veriler telefon, bilgisayar ve tablet arasında kendiliğinden eşitlenir. Veriler gönderilmeden önce parolanla şifrelenir; sunucu içeriğini okuyamaz.'),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn primary', onclick: () => App.openLogin(false) }, 'Giriş yap'),
            h('button', { class: 'btn ghost', onclick: () => App.openLogin(true) }, 'Davetle hesap aç')));
        return;
      }
      const line = Sync.running ? 'Eşitleniyor…' : s.error || `Son eşitleme: ${ago(s.last)}`;
      box.replaceChildren(
        h('p', { class: 'account-mail' }, h('b', {}, s.email)),
        h('p', { class: 'meta sync-line' + (s.error && !Sync.running ? ' warn' : '') }, line),
        usage || (usage = usageLine()),
        h('div', { class: 'row wrap' },
          s.needLogin
            ? h('button', { class: 'btn primary', onclick: () => App.openLogin(false, s.email) }, 'Tekrar giriş yap')
            : h('button', { class: 'btn primary', disabled: Sync.running ? true : null, onclick: () => Sync.run().catch(() => {}) }, 'Şimdi eşitle'),
          h('button', { class: 'btn ghost', onclick: async () => {
            const keep = await U.confirm('Çıkış yapılsın mı? Veriler bu cihazda kalır; buluttaki kopyan da durur.', 'Çıkış yap');
            if (keep) { await Sync.logout(); U.toast('Çıkış yapıldı.'); }
          } }, 'Çıkış yap')),
        h('details', { class: 'more' }, h('summary', {}, 'Başka seçenekler'),
          h('div', { class: 'stack' },
            h('button', { class: 'btn ghost', onclick: async () => {
              if (!(await U.confirm('Çıkış yapılsın ve bu cihazdaki veriler silinsin mi? Buluttaki kopya ve diğer cihazlar etkilenmez. (Ortak bilgisayarlar için)', 'Çıkış yap ve sil', true))) return;
              await Sync.logout({ wipe: true }); U.toast('Çıkış yapıldı, bu cihazdaki veriler silindi.');
            } }, 'Çıkış yap ve bu cihazdan sil'),
            h('button', { class: 'btn ghost danger', onclick: async () => {
              if (!(await U.confirm('Bulut hesabın ve buluttaki tüm verilerin silinsin mi? Cihazlardaki veriler kalır ama artık eşitlenmez.', 'Devam', true))) return;
              if (!(await U.confirm('Emin misin? Bu geri alınamaz.', 'Hesabı sil', true))) return;
              try { await Sync.deleteAccount(); U.toast('Bulut hesabı silindi.'); } catch (x) { U.toast('Silinemedi: ' + x.message); }
            } }, 'Bulut hesabını sil'))));
    };
    unsub = Sync.onStatus(render);
    render();
    return box;
  };

  App.openSettings = () => {
    U.sheet('Ayarlar', (close) => {
      const st = Store.state;
      const exam = h('input', { type: 'date', value: st.settings.examDate, onchange: (e) => { if (e.target.value) Store.update((s) => { s.settings.examDate = e.target.value; }); } });
      const grade = h('select', { onchange: (e) => Store.update((s) => { s.settings.grade = +e.target.value; }) },
        [9, 10, 11, 12].map((g) => h('option', { value: g, selected: st.settings.grade === g ? true : null }, `${g}. sınıf`)));
      const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'visually-hidden', id: 'import-in', onchange: async (e) => {
        const f = e.target.files[0]; if (!f) return;
        try {
          const data = Store.parseBackup(await f.text());
          const n = (data.state.logs || []).length;
          const everywhere = Sync.loggedIn() ? ' Hesabına bağlı diğer cihazlarda da aynısı olur.' : '';
          if (!(await U.confirm(`Yedek (${(data.exportedAt || '').slice(0, 10)}, ${n} soru kaydı) yüklensin mi? Bu cihazdaki mevcut veriler silinip yedekteki veriler gelecek.${everywhere}`, 'Yükle', true))) return;
          await Store.importData(data);
          close(); U.toast('Yedek geri yüklendi.');
        } catch (x) { U.toast('Yüklenemedi: ' + x.message); }
        e.target.value = '';
      } });
      return h('div', { class: 'form' },
        h('div', { class: 'field' }, h('span', { class: 'label' }, 'Görünüm'), themePicker()),
        h('h3', {}, 'Hesap ve eşitleme'),
        accountSection(),
        h('label', { class: 'field' }, h('span', { class: 'label' }, 'Sınav tarihi'), exam,
          h('span', { class: 'hint' }, `Sınava ${S.diffDays(S.today(), st.settings.examDate)} gün var. 2028 tarihi henüz açıklanmadı; açıklanınca buradan güncelle.`)),
        h('label', { class: 'field' }, h('span', { class: 'label' }, 'Sınıfım'), grade),
        h('h3', {}, 'Yedek'),
        h('p', { class: 'meta' }, `${Sync.loggedIn() ? 'Veriler hesabınla eşitleniyor; yine de ara sıra dosya yedeği almak iyi olur.' : 'Veriler yalnızca bu cihazda durur. Cihaz değişirse ya da tarayıcı verileri silinirse kaybolur.'} ${st.settings.lastBackup ? 'Son yedek: ' + U.fmtDateLong(st.settings.lastBackup) + '.' : 'Henüz yedek alınmadı.'}`),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn primary', onclick: () => Store.exportData() }, 'Yedek al (dosya indir)'),
          file, h('label', { for: 'import-in', class: 'btn ghost', role: 'button', tabindex: 0, onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); file.click(); } } }, 'Yedeği geri yükle')),
        h('h3', {}, 'Ana ekrana ekle'),
        installSection(),
        h('h3', {}, 'Sınav yapısı'),
        h('p', { class: 'meta' }, window.EXAM.statusNote, ' Konular: ', window.CURRICULUM.note),
        h('h3', {}, 'Tehlikeli bölge'),
        h('button', { class: 'btn danger ghost', onclick: async () => {
          if (!(await U.confirm(`Bütün kayıtların (soru, program, hata defteri, denemeler) silinecek${Sync.loggedIn() ? ', hesabına bağlı tüm cihazlarda' : ''}. Önce yedek almanı öneririm.`, 'Devam', true))) return;
          if (!(await U.confirm('Gerçekten her şey silinsin mi? Bu geri alınamaz.', 'Her şeyi sil', true))) return;
          await Store.resetAll(); close(); U.toast('Tüm veriler silindi.');
        } }, 'Tüm verileri sil'));
    }, { noAutofocus: true });
  };

  // ---- offline / install (PWA) ----
  App.installPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); App.installPrompt = e; });
  App.standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  App.isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  App.registerSW = () => {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return; // not from file://
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return; // first install: nothing to reload
      reloading = true; location.reload();
    });
    navigator.serviceWorker.register('sw.js').then((reg) => {
      const offer = (w) => U.toast('Uygulamanın yeni sürümü hazır.', { label: 'Yenile', run: () => w.postMessage('skipWaiting') });
      if (reg.waiting && hadController) offer(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
      });
    }).catch((e) => console.warn('service worker', e));
  };

  const installSection = () => {
    if (App.standalone()) return h('p', { class: 'meta' }, 'Uygulama olarak açık. İnternet olmadan da açılır.');
    const ios = App.isIOS();
    return h('div', {},
      h('p', { class: 'meta' }, 'Ana ekrana eklersen uygulama gibi tam ekran açılır ve internet olmadan da çalışır.'),
      App.installPrompt
        ? h('button', { class: 'btn ghost', onclick: async () => { App.installPrompt.prompt(); await App.installPrompt.userChoice.catch(() => {}); App.installPrompt = null; } }, 'Ana ekrana ekle')
        : h('p', { class: 'meta' }, ios
          ? 'iPhone/iPad: Safari\'de alttaki Paylaş düğmesi → "Ana Ekrana Ekle".'
          : 'Tarayıcı menüsünden (⋮) "Ana ekrana ekle" ya da "Uygulamayı yükle" seç.'),
      ios && h('p', { class: 'notice' }, h('span', {}, h('b', {}, 'Önemli: '), Sync.configured()
        ? 'iPhone/iPad\'de ana ekrandaki uygulama Safari\'deki verileri görmez. Ana ekrandaki uygulamada da hesabınla giriş yap; veriler gelir.'
        : 'iPhone\'da ana ekrandaki uygulama Safari\'deki verileri görmez. Önce burada "Yedek al", sonra ana ekrandaki uygulamayı açıp Ayarlar → "Yedeği geri yükle" ile aynı dosyayı yükle. Ondan sonra hep ana ekrandaki uygulamayı kullan.')));
  };

  App.start = () => {
    document.getElementById('nav').replaceChildren(...ROUTES.map(([id, label, icon]) =>
      h('a', { href: `#/${id}`, 'data-route': id }, h('span', { class: 'nav-icon', 'aria-hidden': 'true' }, U.icon(icon)), h('span', {}, label),
        id === 'hatalar' ? h('span', { class: 'badge', hidden: true, 'aria-label': 'bugün tekrar' }) : null)));
    document.getElementById('settings-btn').replaceChildren(U.icon('sliders'));
    document.getElementById('stats-btn').replaceChildren(U.icon('chart'));
    document.getElementById('group-btn').replaceChildren(U.icon('people'), h('span', { class: 'hbadge', hidden: true }));
    document.getElementById('fab').replaceChildren(U.icon('plus'));
    document.querySelector('.brand').prepend(U.icon('sprout'));
    document.getElementById('settings-btn').addEventListener('click', App.openSettings);
    document.getElementById('stats-btn').addEventListener('click', () => { location.hash = '#/istatistik'; });
    document.getElementById('group-btn').addEventListener('click', () => { location.hash = '#/grup'; });
    document.getElementById('fab').addEventListener('click', () => F.openLog());
    window.addEventListener('hashchange', App.render);
    Store.onChange(App.render);
    // re-render when the day changes while the app stays open
    let day = S.today();
    setInterval(() => { if (S.today() !== day) { day = S.today(); App.render(); } }, 60000);
    App.render();
    App.registerSW();
    Sync.start();
    Groups.start();
  };
  document.addEventListener('DOMContentLoaded', App.start);
})();
