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
  // photo index in localStorage { errorId: hash }, so sync knows which photos changed without reading them all
  const IDX = 'koc.photoIdx';
  Store.photoIdx = () => { try { return JSON.parse(localStorage.getItem(IDX) || '{}'); } catch (e) { return {}; } };
  const setIdx = (fn) => { const i = Store.photoIdx(); fn(i); localStorage.setItem(IDX, JSON.stringify(i)); };
  Store.putPhoto = async (id, dataUrl) => { await tx('readwrite', (s) => s.put(dataUrl, id)); setIdx((i) => { i[id] = M.hashStr(dataUrl); }); };
  Store.getPhoto = (id) => tx('readonly', (s) => s.get(id));
  Store.delPhoto = async (id) => { await tx('readwrite', (s) => s.delete(id)); setIdx((i) => { delete i[id]; }); };
  Store.clearPhotos = async () => { await tx('readwrite', (s) => s.clear()); localStorage.setItem(IDX, '{}'); };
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
