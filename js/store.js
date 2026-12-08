// App state in localStorage (koc.v1), photos in IndexedDB, backup export/import.
(function () {
  'use strict';
  const KEY = 'koc.v1';
  const SCHEMA = 3; // 2: settings.plan (Hazırla preferences), reviews; 3: goals, plan aims

  const defaults = () => ({
    schemaVersion: SCHEMA,
    settings: { examDate: window.EXAM.estimatedDate, grade: 11, lastBackup: null, createdAt: S.today(), plan: P.prefs(null), denemeCounts: {}, theme: { color: 'yaprak', mode: 'acik' } },
    topics: {},
    logs: [],
    program: {},
    errors: [],
    denemeler: [],
    reviews: {}, // weekISO -> { note, created }
    goals: {}, // weekISO -> weekly question goal
    groups: {}, // group id -> { secret, tok (owner), name, me } (js/groups.js)
  });

  function migrate(st) {
    // future schema changes go here, keyed on st.schemaVersion
    const d = defaults();
    for (const k of Object.keys(d)) if (st[k] == null) st[k] = d[k];
    st.settings = Object.assign(d.settings, st.settings);
    st.settings.plan = P.prefs(st.settings.plan); // fills aims / split added in schema 3
    st.schemaVersion = SCHEMA;
    return st;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? migrate(JSON.parse(raw)) : defaults();
    } catch (e) {
      console.error(e);
      alert('Kayıtlı veriler okunamadı. Yedeğin varsa Ayarlar > Yedeği geri yükle ile geri alabilirsin.');
      return defaults();
    }
  }

  const Store = { state: load(), listeners: [], saveHooks: [] };

  Store.save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(Store.state));
    } catch (e) {
      console.error(e);
      alert('Kaydedilemedi: telefonun tarayıcı depolaması dolu olabilir. Ayarlar\'dan yedek alıp eski kayıtları silebilirsin.');
      return;
    }
    Store.saveHooks.forEach((f) => { try { f(); } catch (e) { console.error(e); } });
  };
  // Store.update(st => { ...mutate... })  -> saves and re-renders
  Store.update = (fn) => {
    fn(Store.state);
    Store.save();
    Store.listeners.forEach((l) => l());
  };
  // replace the whole state (sync): saves and re-renders
  Store.replaceState = (st) => { Store.state = migrate(st); Store.update(() => {}); };
  Store.onChange = (fn) => {
    Store.listeners.push(fn);
    return () => { Store.listeners = Store.listeners.filter((x) => x !== fn); };
  };

  // ask the browser not to evict our data (best effort)
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // ---- photos (IndexedDB: db 'koc-photos', store 'photos', key = error id, value = data URL) ----
  let dbp = null;
  const db = () => (dbp ||= new Promise((resolve, reject) => {
    const req = indexedDB.open('koc-photos', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('photos');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
  const tx = async (mode, fn) => {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction('photos', mode);
      const r = fn(t.objectStore('photos'));
      t.oncomplete = () => resolve(r && r.result);
      t.onerror = () => reject(t.error);
    });
  };
  // photo index in localStorage { errorId: hash }, so sync knows which photos changed without reading them all.
  // Photos that exist in the cloud but were not downloaded yet are in a second index (REMOTE); they are fetched
  // when first shown (Store.fetchRemote is set by js/sync.js).
  const IDX = 'koc.photoIdx', REMOTE = 'koc.photoRemote';
  const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch (e) { return {}; } };
  const setIdx = (k, fn) => { const i = read(k); fn(i); localStorage.setItem(k, JSON.stringify(i)); };
  Store.localPhotoIdx = () => read(IDX);
  Store.remotePhotoIdx = () => read(REMOTE);
  Store.photoIdx = () => ({ ...read(REMOTE), ...read(IDX) });
  Store.setRemotePhoto = (id, hash) => setIdx(REMOTE, (i) => { if (hash) i[id] = hash; else delete i[id]; });
  Store.fetchRemote = null;
  Store.putPhoto = async (id, dataUrl) => {
    await tx('readwrite', (s) => s.put(dataUrl, id));
    setIdx(IDX, (i) => { i[id] = M.hashStr(dataUrl); });
    Store.setRemotePhoto(id, null);
  };
  const fetching = {};
  Store.getPhoto = async (id) => {
    const url = await tx('readonly', (s) => s.get(id));
    if (url != null) return url;
    const h = read(REMOTE)[id];
    if (!h || !Store.fetchRemote) return url;
    fetching[id] ||= Store.fetchRemote(id, h).then(async (u) => {
      if (u && read(REMOTE)[id] === h) { await Store.putPhoto(id, u); return u; }
      return null;
    }).catch(() => null).finally(() => { delete fetching[id]; });
    return fetching[id];
  };
  Store.delPhoto = async (id) => { await tx('readwrite', (s) => s.delete(id)); setIdx(IDX, (i) => { delete i[id]; }); Store.setRemotePhoto(id, null); };
  Store.clearPhotos = async () => { await tx('readwrite', (s) => s.clear()); localStorage.setItem(IDX, '{}'); localStorage.setItem(REMOTE, '{}'); };
  Store.allPhotos = async () => {
    const d = await db();
    return new Promise((resolve, reject) => {
      const out = {};
      const req = d.transaction('photos').objectStore('photos').openCursor();
      req.onsuccess = () => { const c = req.result; if (c) { out[c.key] = c.value; c.continue(); } else resolve(out); };
      req.onerror = () => reject(req.error);
    });
  };

  // ---- backup ----
  Store.exportData = async () => {
    for (const id of Object.keys(read(REMOTE))) await Store.getPhoto(id); // download photos not on this device yet
    const photos = await Store.allPhotos();
    Store.update((st) => { st.settings.lastBackup = S.today(); });
    const blob = new Blob([JSON.stringify({ app: 'maarif-koc', version: SCHEMA, exportedAt: new Date().toISOString(), state: Store.state, photos })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `calisma-kocu-yedek-${S.today()}.json`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  Store.parseBackup = (text) => {
    const data = JSON.parse(text);
    if (data.app !== 'maarif-koc' || !data.state) throw new Error('Bu dosya bu uygulamanın yedeği değil.');
    return data;
  };
  Store.importData = async (data) => {
    await Store.clearPhotos();
    for (const [id, url] of Object.entries(data.photos || {})) await Store.putPhoto(id, url);
    Store.state = migrate(data.state);
    Store.update(() => {});
  };
  Store.resetAll = async () => {
    await Store.clearPhotos();
    Store.state = defaults();
    Store.update(() => {});
  };

  // photos saved before the index existed
  if (localStorage.getItem(IDX) == null) Store.allPhotos().then((all) => {
    const i = {}; for (const [id, url] of Object.entries(all)) i[id] = M.hashStr(url);
    localStorage.setItem(IDX, JSON.stringify(i));
  }).catch(() => {});

  window.Store = Store;
})();
