// Record-level merge for syncing between devices (see js/sync.js).
// Pure (no DOM), so it runs in Node for tests (tests/merge.test.mjs).
//
// The app state is split into small records with keys such as log/<id>, error/<id>, week/<monday>, set/<setting>.
// Each device keeps, per key, when it last changed (u, ms) and a hash of its content (h); a deleted record keeps
// a tombstone {u, d: 1}. When two devices meet, the newer u wins per key (a tie goes to the cloud copy).
(function (root) {
  'use strict';
  const M = {};

  M.LOCAL_SETTINGS = ['theme', 'lastBackup']; // stay per device
  const LISTS = [['log', 'logs'], ['error', 'errors'], ['deneme', 'denemeler']]; // arrays of records with an id
  const MAPS = [['week', 'program'], ['topic', 'topics'], ['review', 'reviews'], ['goal', 'goals'], ['group', 'groups']]; // objects keyed by id
  const TOMBSTONE_DAYS = 180;

  // 32-bit FNV-1a of a string, as base36
  M.hashStr = (s) => {
    let x = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 0x01000193); }
    return (x >>> 0).toString(36) + s.length.toString(36);
  };
  M.hash = (v) => M.hashStr(JSON.stringify(v === undefined ? null : v));

  // state (+ photo index {errorId: hash}) -> { key: value }
  M.explode = (state, photoIdx = {}) => {
    const out = {};
    for (const [p, k] of LISTS) for (const r of state[k] || []) if (r && r.id) out[`${p}/${r.id}`] = r;
    for (const [p, k] of MAPS) for (const [id, v] of Object.entries(state[k] || {})) out[`${p}/${id}`] = v;
    for (const [k, v] of Object.entries(state.settings || {})) if (!M.LOCAL_SETTINGS.includes(k) && v !== undefined) out[`set/${k}`] = v;
    for (const [id, h] of Object.entries(photoIdx || {})) out[`photo/${id}`] = h;
    return out;
  };

  // { key: value } -> { state, photos }; device-only settings and array order come from `base`
  M.implode = (map, base = {}) => {
    const state = { ...base, settings: {}, topics: {}, logs: [], program: {}, errors: [], denemeler: [], reviews: {}, goals: {}, groups: {} };
    const photos = {};
    for (const k of M.LOCAL_SETTINGS) if (base.settings && base.settings[k] !== undefined) state.settings[k] = base.settings[k];
    const keys = Object.keys(map).sort();
    for (const [p, k] of LISTS) {
      const seen = new Set();
      for (const r of (base[k] || [])) {
        const key = `${p}/${r && r.id}`;
        if (key in map && !seen.has(key)) { state[k].push(map[key]); seen.add(key); }
      }
      for (const key of keys) if (key.startsWith(p + '/') && !seen.has(key)) state[k].push(map[key]);
    }
    for (const key of keys) {
      const i = key.indexOf('/'), p = key.slice(0, i), id = key.slice(i + 1);
      const m = MAPS.find((x) => x[0] === p);
      if (m) state[m[1]][id] = map[key];
      else if (p === 'set') state.settings[id] = map[key];
      else if (p === 'photo') photos[id] = map[key];
    }
    return { state, photos };
  };

  // Update the change record `meta` ({ key: {u, h} | {u, d: 1} }) for the current records.
  // With an empty meta (first time) every record gets u = 1, so the cloud copy wins ties.
  M.track = (meta, map, now) => {
    const first = !meta || !Object.keys(meta).length;
    const out = {};
    let changed = false;
    for (const [k, v] of Object.entries(map)) {
      const h = M.hash(v), m = meta && meta[k];
      if (m && !m.d && m.h === h) out[k] = m;
      else { out[k] = { u: first ? 1 : Math.max(now, ((m && m.u) || 0) + 1), h }; changed = true; }
    }
    for (const [k, m] of Object.entries(meta || {})) {
      if (k in map) continue;
      if (m.d) { if (m.u > now - TOMBSTONE_DAYS * 864e5) out[k] = m; else changed = true; }
      else { out[k] = { u: Math.max(now, m.u + 1), d: 1 }; changed = true; }
    }
    return { meta: out, changed };
  };

  // Merge this device (meta + map) with the cloud records ({ key: {u, v} | {u, d: 1} }).
  // Returns the merged cloud records, the new local meta and map, and what changed on each side.
  M.merge = (meta, map, remote) => {
    const recs = {}, newMeta = {}, newMap = {};
    let localChanged = false, remoteChanged = false;
    const keys = new Set([...Object.keys(meta || {}), ...Object.keys(remote || {})]);
    for (const k of keys) {
      const L = meta && meta[k], R = remote && remote[k];
      let take; // 'L' or 'R'
      if (!R) take = 'L';
      else if (!L) take = 'R';
      else take = R.u >= L.u ? 'R' : 'L';
      if (take === 'L') {
        const rec = L.d ? { u: L.u, d: 1 } : { u: L.u, v: map[k] };
        recs[k] = rec;
        if (!R || R.u !== L.u || !!R.d !== !!L.d || (!L.d && M.hash(R.v) !== L.h)) remoteChanged = true;
        newMeta[k] = L;
        if (!L.d) newMap[k] = map[k];
      } else {
        recs[k] = R;
        if (R.d) newMeta[k] = { u: R.u, d: 1 };
        else { newMeta[k] = { u: R.u, h: M.hash(R.v) }; newMap[k] = R.v; }
        if (!L || L.u !== R.u || !!L.d !== !!R.d || (!R.d && newMeta[k].h !== L.h)) {
          // the local content only changes if the values differ (a tombstone for a record we never had is not a change)
          const had = !!L && !L.d, has = !R.d;
          if (had !== has || (has && newMeta[k].h !== (L && L.h))) localChanged = true;
        }
      }
    }
    return { recs, meta: newMeta, map: newMap, localChanged, remoteChanged };
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = M;
  else root.M = M;
})(typeof window !== 'undefined' ? window : globalThis);
