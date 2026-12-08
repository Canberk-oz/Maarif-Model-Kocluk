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
  Sync.session = () => session && { email: session.email, last: session.last, error: session.error, needLogin: !!session.needLogin, quota: !!session.quota };
  Sync.uid = () => session && session.uid;
  Sync.QUOTA = 150 * 1024 * 1024; // photo space per person (supabase/groups.sql)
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

  Sync.authed = (path, opts) => authed(path, opts);
  Sync.bytes = { b64, unb64, hex, enc, dec };

  // ---- account ----
  const authError = (e, create) => {
    if (!e.status) return 'Sunucuya ulaşılamadı. İnternet bağlantını kontrol et.';
    if (e.code === 'user_already_exists' || /already registered/i.test(e.message)) return 'Bu e-posta ile zaten bir hesap var: "Giriş yap"ı kullan.';
    if (e.code === 'signup_disabled' || /signups not allowed/i.test(e.message)) return 'Yeni hesap açma kapalı (Supabase ayarı).';
    if (create && e.status === 403) return e.message; // the invite check (supabase/groups.sql) says why
    if (e.code === 'email_address_invalid' || /invalid.*email|email.*invalid/i.test(e.message)) return 'E-posta adresi geçersiz.';
    if (e.code === 'email_not_confirmed') return 'E-posta onayı bekleniyor: Supabase\'de "Confirm email" kapalı olmalı.';
    if (!create && (e.status === 400 || e.code === 'invalid_credentials')) return 'E-posta ya da parola yanlış.';
    if (e.status === 429) return 'Çok fazla deneme. Biraz sonra tekrar dene.';
    return 'Olmadı: ' + e.message;
  };

  // invite: '<group id>.<proof>' (js/groups.js), required to create an account
  Sync.login = async (email, password, { create = false, invite = null } = {}) => {
    if (!Sync.configured()) throw new Error('Eşitleme kurulmadı.');
    email = email.trim().toLowerCase();
    const { authPass, encKey } = await Sync.derive(email, password);
    let j;
    try {
      const body = { email, password: authPass };
      if (create && invite) body.data = { invite };
      j = await api(create ? '/auth/v1/signup' : '/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body });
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
    if (!wipe) { // keep the photos on this device: fetch those still only in the cloud (best effort)
      for (const id of Object.keys(Store.remotePhotoIdx())) await Store.getPhoto(id).catch(() => {});
    }
    for (const id of Object.keys(Store.remotePhotoIdx())) Store.setRemotePhoto(id, null);
    if (window.Groups) await Groups.forget();
    session = null; keyP = null;
    saveSession();
    localStorage.removeItem(META);
    if (wipe) await Store.resetAll();
    emit();
  };

  // remove storage files by path, 100 at a time
  Sync.removeFiles = async (paths) => {
    for (let i = 0; i < paths.length; i += 100) await authed('/storage/v1/object/photos', { method: 'DELETE', body: { prefixes: paths.slice(i, i + 100) } });
  };
  // bytes of photos this account uploaded (personal and group)
  Sync.usage = async () => +(await authed('/rest/v1/rpc/my_photo_bytes', { method: 'POST', body: {} })) || 0;

  Sync.deleteAccount = async () => {
    // own files everywhere, then the files of groups this account runs (they go with the group)
    const mine = ((await authed('/rest/v1/rpc/my_photo_names', { method: 'POST', body: {} })) || []).map((x) => (typeof x === 'string' ? x : x.my_photo_names));
    await Sync.removeFiles(mine);
    if (window.Groups) await Groups.removeOwnedFiles().catch(() => {});
    await authed('/rest/v1/rpc/delete_me', { method: 'POST', body: {} });
    Store.remotePhotoIdx && Object.keys(Store.remotePhotoIdx()).forEach((id) => Store.setRemotePhoto(id, null));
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
  const photoPath = (id, h) => `${session.uid}/${id}-${h}`;
  const photosOf = (recs, isRemote) => {
    const out = {};
    for (const [k, v] of Object.entries(recs)) if (k.startsWith('photo/') && (isRemote ? !v.d : true)) out[k.slice(6)] = isRemote ? v.v : v;
    return out;
  };
  // photos come down only when shown (js/store.js Store.getPhoto)
  Store.fetchRemote = async (id, h) => {
    if (!Sync.loggedIn()) return null;
    return dec.decode(await unseal(await authed(`/storage/v1/object/authenticated/photos/${photoPath(id, h)}`, { raw: true })));
  };
  const sameRecs = (a, b) => {
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    return ka.every((k) => b[k] && b[k].u === a[k].u && !!b[k].d === !!a[k].d);
  };
  const metaSig = () => M.hashStr(localStorage.getItem(META) || '');

  const runOnce = async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      trackNow();
      const startSaves = saves;
      // cheap check first: only the revision number
      const head = await authed('/rest/v1/vault?select=rev', {});
      const headRev = head && head[0] ? head[0].rev : 0;
      if (headRev === session.rev && metaSig() === session.sig && !session.retry) return { localChanged: false, remoteChanged: false, idle: true };

      const rows = headRev ? await authed('/rest/v1/vault?select=rev,data', {}) : [];
      const row = rows && rows[0];
      const remote = row ? (await unpackDoc(row.data)).recs || {} : {};
      const r = M.merge(load(META, {}), M.explode(Store.state, Store.photoIdx()), remote);

      // photos: a newer copy in the cloud is fetched when shown; drop what other devices deleted
      const want = photosOf(r.map, false), remotePhotos = photosOf(remote, true);
      const local = Store.localPhotoIdx(), cloudOnly = Store.remotePhotoIdx();
      for (const [id, h] of Object.entries(want)) {
        if (local[id] === h) { if (cloudOnly[id]) Store.setRemotePhoto(id, null); continue; }
        if (remotePhotos[id] === h && cloudOnly[id] !== h) { if (local[id]) await Store.delPhoto(id); Store.setRemotePhoto(id, h); }
      }
      for (const id of Object.keys(local)) if (!(id in want)) await Store.delPhoto(id);
      for (const id of Object.keys(cloudOnly)) if (!(id in want)) Store.setRemotePhoto(id, null);

      let rev = row ? row.rev : 0, quota = false;
      if (r.remoteChanged) {
        const failed = [];
        for (const [id, h] of Object.entries(want)) {
          if (remotePhotos[id] === h || Store.localPhotoIdx()[id] !== h) continue;
          const url = await Store.getPhoto(id);
          if (!url) continue;
          try {
            await authed('/storage/v1/object/photos/' + photoPath(id, h), { method: 'POST', body: await seal(enc.encode(url)), headers: { 'Content-Type': 'application/octet-stream', 'x-upsert': 'true' } });
          } catch (e) {
            if (!e.status || e.status === 401 || e.status >= 500) throw e;
            failed.push(id); // over the 150 MB (or the file limit): the photo stays on this device, the rest syncs
          }
        }
        // a photo that could not be uploaded is left out of the cloud copy for now (retried on the next change)
        for (const id of failed) { const k = 'photo/' + id; if (remote[k]) r.recs[k] = remote[k]; else delete r.recs[k]; }
        quota = failed.length > 0;
        if (!quota || !sameRecs(r.recs, remote)) {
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
          rev = row ? row.rev + 1 : 1;
          const stale = Object.entries(remotePhotos).filter(([id, h]) => want[id] !== h && !failed.includes(id)).map(([id, h]) => photoPath(id, h));
          if (stale.length && quota) { await Sync.removeFiles(stale).catch(() => {}); continue; } // space freed: try the waiting photos again
          if (stale.length) Sync.removeFiles(stale).catch(() => {});
        }
      }

      if (saves !== startSaves) continue; // the user changed something meanwhile: go again so nothing is overwritten
      applying = true;
      try {
        localStorage.setItem(META, JSON.stringify(r.meta));
        if (r.localChanged) Store.replaceState(M.implode(r.map, Store.state).state);
      } finally { applying = false; }
      Object.assign(session, { rev, sig: metaSig(), retry: false, quota });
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
    if (session && session.quota) { session.retry = true; saveSession(); } // try the photos that did not fit again
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(300); });
    window.addEventListener('online', () => schedule(300));
    setInterval(() => { if (document.visibilityState === 'visible') Sync.run().catch(() => {}); }, 120000);
    if (Sync.loggedIn()) Sync.run().catch(() => {});
  };
})();
