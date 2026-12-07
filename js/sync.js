// Sync between devices through the user's own Supabase project (js/config.js, supabase/setup.sql).
// Everything is encrypted here before it leaves the device (AES-GCM with a key made from the password),
// so the server only stores unreadable bytes. The password itself is never sent: the server gets a value
// derived from it. Records are merged per item (js/merge.js), so offline changes on two devices both survive.
(function () {
  'use strict';
  const SESSION = 'koc.sync';
  const META = 'koc.sync.meta';
  const cfg = () => window.SYNC_CONFIG || {};
  const Sync = { running: false, listeners: [], ITER: 600000 };
  window.Sync = Sync;

  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  let session = load(SESSION, null); // { email, uid, key, access, refresh, exp, last, error, needLogin }
  const saveSession = () => { if (session) localStorage.setItem(SESSION, JSON.stringify(session)); else localStorage.removeItem(SESSION); };
  const emit = () => Sync.listeners.slice().forEach((f) => f());

  Sync.configured = () => !!(cfg().url && cfg().key);
  Sync.loggedIn = () => !!(Sync.configured() && session && session.refresh && session.key);
  Sync.session = () => session && { email: session.email, last: session.last, error: session.error, needLogin: !!session.needLogin };
  Sync.onStatus = (fn) => { Sync.listeners.push(fn); return () => { Sync.listeners = Sync.listeners.filter((x) => x !== fn); }; };

  // ---- crypto ----
  const enc = new TextEncoder(), dec = new TextDecoder();
  const b64 = (buf) => {
    const b = new Uint8Array(buf); let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');

  // password -> { authPass (sent to the server instead of the password), encKey (never leaves the device) }
  Sync.derive = async (email, password) => {
    const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const master = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('calismakocu:' + email), iterations: Sync.ITER }, base, 256);
    const hk = await crypto.subtle.importKey('raw', master, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return {
      authPass: hex(await crypto.subtle.sign('HMAC', hk, enc.encode('auth'))),
      encKey: b64(await crypto.subtle.sign('HMAC', hk, enc.encode('enc'))),
    };
  };
  let keyP = null;
  const aesKey = () => (keyP ||= crypto.subtle.importKey('raw', unb64(session.key), 'AES-GCM', false, ['encrypt', 'decrypt']));
  const seal = async (bytes) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(), bytes));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
    return out;
  };
  const unseal = async (bytes) => {
    try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, await aesKey(), bytes.subarray(12))); }
    catch (e) { const x = new Error('Buluttaki veriler bu parolayla açılamadı.'); x.crypto = true; throw x; }
  };
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  const packDoc = async (obj) => {
    let b = enc.encode(JSON.stringify(obj)), tag = 'p1';
    if (typeof CompressionStream !== 'undefined') { b = await pipe(b, new CompressionStream('gzip')); tag = 'g1'; }
    return tag + ':' + b64(await seal(b));
  };
  const unpackDoc = async (s) => {
    let b = await unseal(unb64(s.slice(3)));
    if (s.startsWith('g1:')) b = await pipe(b, new DecompressionStream('gzip'));
    return JSON.parse(dec.decode(b));
  };

  // ---- HTTP ----
  const api = async (path, { method = 'GET', body, auth = true, headers = {}, raw = false } = {}) => {
    const h = { apikey: cfg().key, ...headers };
    if (auth) h.Authorization = 'Bearer ' + session.access;
    if (body !== undefined && !(body instanceof Uint8Array)) { h['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
    const res = await fetch(cfg().url.replace(/\/+$/, '') + path, { method, headers: h, body, cache: 'no-store' });
    if (!res.ok) {
      let j = null; try { j = await res.json(); } catch (e) { /* not JSON */ }
      const x = new Error((j && (j.msg || j.message || j.error_description || j.error)) || res.statusText || String(res.status));
      x.status = res.status; x.code = j && (j.error_code || j.code || j.error);
      throw x;
    }
    if (raw) return new Uint8Array(await res.arrayBuffer());
    const t = await res.text();
    return t ? JSON.parse(t) : null;
  };
  const setTokens = (j) => {
    Object.assign(session, { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, needLogin: false });
    if (j.user && j.user.id) session.uid = j.user.id;
    saveSession();
  };
  const refresh = async () => {
    try {
      setTokens(await api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', auth: false, body: { refresh_token: session.refresh } }));
    } catch (e) {
      if (e.status && e.status < 500) { session.needLogin = true; saveSession(); const x = new Error('Oturumun kapandı: tekrar giriş yap.'); x.login = true; throw x; }
      throw e;
    }
  };
  const authed = async (path, opts) => {
    if (!session.exp || Date.now() > session.exp - 60000) await refresh();
    try { return await api(path, opts); } catch (e) {
      if (e.status !== 401) throw e;
      await refresh();
      return api(path, opts);
    }
  };

  // ---- account ----
  const authError = (e, create) => {
    if (!e.status) return 'Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.';
    if (e.code === 'user_already_exists' || /already registered/i.test(e.message)) return 'Bu e-posta ile zaten bir hesap var: "Giriş yap"ı kullan.';
    if (e.code === 'signup_disabled' || /signups not allowed/i.test(e.message)) return 'Yeni hesap açma kapalı (Supabase ayarı).';
    if (e.code === 'email_address_invalid' || /invalid.*email|email.*invalid/i.test(e.message)) return 'E-posta adresi geçersiz.';
    if (e.code === 'email_not_confirmed') return 'E-posta onayı bekleniyor: Supabase\'de "Confirm email" kapalı olmalı.';
    if (!create && (e.status === 400 || e.code === 'invalid_credentials')) return 'E-posta ya da parola yanlış.';
    if (e.status === 429) return 'Çok fazla deneme. Biraz sonra tekrar dene.';
    return 'Olmadı: ' + e.message;
  };

  Sync.login = async (email, password, { create = false } = {}) => {
    if (!Sync.configured()) throw new Error('Eşitleme kurulmadı.');
    email = email.trim().toLowerCase();
    const { authPass, encKey } = await Sync.derive(email, password);
    let j;
    try {
      j = await api(create ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email, password: authPass } });
    } catch (e) { throw new Error(authError(e, create)); }
    if (!j || !j.access_token) throw new Error('Hesap açıldı ama oturum başlamadı: Supabase\'de "Confirm email" kapalı olmalı.');
    const fresh = !session || session.email !== email;
    session = { ...(fresh ? {} : session), email, key: encKey, error: null };
    keyP = null;
    setTokens(j);
    if (fresh) localStorage.removeItem(META); // start tracking: data already here counts as old (the cloud wins ties)
    trackNow();
    emit();
    try { return await Sync.run(); } catch (e) { return null; /* shown in the status line */ }
  };

  Sync.logout = async ({ wipe = false } = {}) => {
    session = null; keyP = null;
    saveSession();
    localStorage.removeItem(META);
    if (wipe) await Store.resetAll();
    emit();
  };

  Sync.deleteAccount = async () => {
    const uid = session.uid;
    const files = (await authed('/storage/v1/object/list/photos', { method: 'POST', body: { prefix: uid, limit: 1000, offset: 0 } })) || [];
    if (files.length) await authed('/storage/v1/object/photos', { method: 'DELETE', body: { prefixes: files.map((f) => `${uid}/${f.name}`) } });
    await authed('/rest/v1/rpc/delete_me', { method: 'POST', body: {} });
    await Sync.logout();
  };

  // ---- change tracking ----
  let applying = false, saves = 0;
  const trackNow = () => {
    if (!Sync.loggedIn() || applying) return false;
    const t = M.track(load(META, {}), M.explode(Store.state, Store.photoIdx()), Date.now());
    if (t.changed || localStorage.getItem(META) == null) localStorage.setItem(META, JSON.stringify(t.meta));
    return t.changed;
  };
  Store.saveHooks.push(() => { saves++; if (trackNow()) schedule(3000); });

  // ---- one sync round ----
  const photoPath = (id, h) => `/storage/v1/object/photos/${session.uid}/${id}-${h}`;
  const photosOf = (recs, isRemote) => {
    const out = {};
    for (const [k, v] of Object.entries(recs)) if (k.startsWith('photo/') && (isRemote ? !v.d : true)) out[k.slice(6)] = isRemote ? v.v : v;
    return out;
  };

  const runOnce = async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      trackNow();
      const startSaves = saves;
      const rows = await authed('/rest/v1/vault?select=rev,data', {});
      const row = rows && rows[0];
      const remote = row ? (await unpackDoc(row.data)).recs || {} : {};
      const r = M.merge(load(META, {}), M.explode(Store.state, Store.photoIdx()), remote);

      // photos: fetch what is new from other devices, drop what they deleted
      const want = photosOf(r.map, false), remotePhotos = photosOf(remote, true), have = Store.photoIdx();
      for (const [id, h] of Object.entries(want)) {
        if (have[id] === h) continue;
        const url = dec.decode(await unseal(await authed(`/storage/v1/object/authenticated/photos/${session.uid}/${id}-${h}`, { raw: true })));
        await Store.putPhoto(id, url);
      }
      for (const id of Object.keys(have)) if (!(id in want)) await Store.delPhoto(id);

      if (r.remoteChanged) {
        for (const [id, h] of Object.entries(want)) {
          if (remotePhotos[id] === h) continue;
          const url = await Store.getPhoto(id);
          if (url) await authed(photoPath(id, h), { method: 'POST', body: await seal(enc.encode(url)), headers: { 'Content-Type': 'application/octet-stream', 'x-upsert': 'true' } });
        }
        const data = await packDoc({ v: 1, recs: r.recs });
        let ok = true;
        if (row) {
          const res = await authed(`/rest/v1/vault?rev=eq.${row.rev}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: { rev: row.rev + 1, data, updated_at: new Date(Date.now()).toISOString() } });
          ok = Array.isArray(res) && res.length > 0;
        } else {
          try { await authed('/rest/v1/vault', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: { rev: 1, data } }); }
          catch (e) { if (e.status === 409) ok = false; else throw e; }
        }
        if (!ok) continue; // another device saved in between: merge again
        const stale = Object.entries(remotePhotos).filter(([id, h]) => want[id] !== h).map(([id, h]) => `${session.uid}/${id}-${h}`);
        if (stale.length) authed('/storage/v1/object/photos', { method: 'DELETE', body: { prefixes: stale } }).catch(() => {});
      }

      if (saves !== startSaves) continue; // the user changed something meanwhile: go again so nothing is overwritten
      applying = true;
      try {
        localStorage.setItem(META, JSON.stringify(r.meta));
        if (r.localChanged) Store.replaceState(M.implode(r.map, Store.state).state);
      } finally { applying = false; }
      return r;
    }
    throw new Error('Eşitleme tamamlanamadı; birazdan yeniden denenecek.');
  };

  let running = null, timer = null;
  const schedule = (ms) => { clearTimeout(timer); timer = setTimeout(() => Sync.run().catch(() => {}), ms); };
  Sync.run = () => {
    if (!Sync.loggedIn()) return Promise.resolve(null);
    if (running) return running.catch(() => {}).then(() => Sync.run());
    Sync.running = true; emit();
    running = (async () => {
      try {
        const r = await runOnce();
        if (session) { session.error = null; session.last = new Date(Date.now()).toISOString(); }
        return r;
      } catch (e) {
        if (session) session.error = !e.status && !e.login && !e.crypto && e instanceof TypeError ? 'İnternet yok; bağlanınca eşitlenir.' : e.message;
        throw e;
      } finally {
        running = null; Sync.running = false;
        saveSession(); emit();
      }
    })();
    return running;
  };

  Sync.start = () => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(300); });
    window.addEventListener('online', () => schedule(300));
    setInterval(() => { if (document.visibilityState === 'visible') Sync.run().catch(() => {}); }, 120000);
    if (Sync.loggedIn()) Sync.run().catch(() => {});
  };
})();
