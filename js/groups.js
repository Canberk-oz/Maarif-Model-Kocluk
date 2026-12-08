// Friend groups (#/grup): a shared weekly goal where others only see "tamamladı ✓", and questions you could not
// solve, answered by friends with text and/or a photo. Tables and rules: supabase/groups.sql.
//
// Everything a group shares is encrypted with a key made from the group's secret, which travels only inside the
// invite code (<group id>.<secret>.<token>) and the members' own encrypted vaults; the server cannot read it.
// The server only checks the join proof sha256(secret:token) against the hash it stores.
(function () {
  'use strict';
  const h = U.h;
  window.Screens = window.Screens || {};
  const Groups = (window.Groups = {});

  // ---- crypto ----
  const B = () => Sync.bytes;
  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
  const b64url = (u8) => B().b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64url = (s) => B().unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const sha = async (str) => B().hex(await crypto.subtle.digest('SHA-256', B().enc.encode(str)));
  const keys = {};
  const keyFor = (secret) => (keys[secret] ||= (async () => {
    const base = await crypto.subtle.importKey('raw', unb64url(secret), 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: B().enc.encode('group-key') },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  })());
  const sealBytes = async (secret, bytes) => {
    const iv = rand(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(secret), bytes));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
    return out;
  };
  const openBytes = async (secret, bytes) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, await keyFor(secret), bytes.subarray(12)));
  const encObj = async (secret, obj) => 'e1:' + B().b64(await sealBytes(secret, B().enc.encode(JSON.stringify(obj))));
  const decObj = async (secret, s) => {
    try { return JSON.parse(B().dec.decode(await openBytes(secret, B().unb64(String(s).slice(3))))); } catch (e) { return null; }
  };
  const proofOf = (secret, tok) => sha(`${secret}:${tok}`);

  // ---- invite codes ----
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  Groups.parseCode = (text) => {
    let s = String(text || '').trim();
    const m = s.match(/davet=([^&\s]+)/); if (m) s = decodeURIComponent(m[1]);
    const [gid, secret, tok] = s.split('.');
    if (!UUID.test(gid || '') || !/^[\w-]{20,}$/.test(secret || '') || !/^[\w-]{8,}$/.test(tok || '')) return null;
    return { gid: gid.toLowerCase(), secret, tok };
  };
  Groups.codeOf = (gid) => { const g = rec(gid); return g && g.tok ? `${gid}.${g.secret}.${g.tok}` : null; };
  Groups.linkOf = (gid) => `${location.origin}${location.pathname}#/grup?davet=${Groups.codeOf(gid)}`;
  // sent with a sign-up: the server checks it before the account is created (never the secret itself)
  Groups.inviteFor = async (text) => { const c = Groups.parseCode(text); return c ? `${c.gid}.${await proofOf(c.secret, c.tok)}` : null; };

  // ---- server ----
  const api = (path, opts) => Sync.authed(path, opts);
  const rpc = (name, body) => api('/rest/v1/rpc/' + name, { method: 'POST', body });
  const rec = (gid) => (Store.state.groups || {})[gid];
  Groups.ids = () => Object.keys(Store.state.groups || {}).sort((a, b) => ((rec(a).at || '') < (rec(b).at || '') ? -1 : 1));
  const friendly = (e) => (!e.status ? 'İnternet yok; bağlanınca tekrar dene.' : e.status === 401 ? 'Oturumun kapandı: tekrar giriş yap.' : 'Olmadı: ' + e.message);

  Groups.create = async (name, me) => {
    const secret = b64url(rand(16)), tok = b64url(rand(9));
    const gid = await rpc('create_group', { p_name_enc: await encObj(secret, { name }), p_join_hash: await sha(await proofOf(secret, tok)), p_member_name_enc: await encObj(secret, { name: me }) });
    Store.update((st) => { (st.groups ||= {})[gid] = { secret, tok, name, me, owner: true, at: new Date().toISOString() }; st.settings.nick = me; });
    return gid;
  };
  Groups.join = async (code, me) => {
    const c = Groups.parseCode(code);
    if (!c) throw new Error('Davet kodu geçersiz: kodu ya da bağlantıyı eksiksiz yapıştır.');
    const ok = await rpc('join_group', { p_group: c.gid, p_proof: await proofOf(c.secret, c.tok), p_member_name_enc: await encObj(c.secret, { name: me }) });
    if (!ok) throw new Error('Bu davet kodu geçersiz ya da yenilenmiş. Grubu kurandan yeni kod iste.');
    const rows = await api(`/rest/v1/groups?id=eq.${c.gid}&select=name_enc`, {});
    const info = rows && rows[0] ? await decObj(c.secret, rows[0].name_enc) : null;
    Store.update((st) => { (st.groups ||= {})[c.gid] = { secret: c.secret, name: (info && info.name) || 'Grup', me, at: new Date().toISOString() }; st.settings.nick = me; });
    cache[c.gid] = null;
    return c.gid;
  };
  Groups.newCode = async (gid) => {
    const tok = b64url(rand(9));
    await api(`/rest/v1/groups?id=eq.${gid}`, { method: 'PATCH', body: { join_hash: await sha(await proofOf(rec(gid).secret, tok)) } });
    Store.update((st) => { st.groups[gid].tok = tok; });
  };
  const drop = (gid) => { delete cache[gid]; Store.update((st) => { delete st.groups[gid]; }); };
  Groups.leave = async (gid) => { await api(`/rest/v1/group_members?group_id=eq.${gid}&user_id=eq.${Sync.uid()}`, { method: 'DELETE' }); drop(gid); };
  Groups.removeMember = (gid, uid) => api(`/rest/v1/group_members?group_id=eq.${gid}&user_id=eq.${uid}`, { method: 'DELETE' });
  const groupFiles = async (gid) => ((await rpc('group_photo_names', { p_group: gid })) || []).map((x) => (typeof x === 'string' ? x : x.group_photo_names));
  Groups.deleteGroup = async (gid) => {
    await Sync.removeFiles(await groupFiles(gid));
    await api(`/rest/v1/groups?id=eq.${gid}`, { method: 'DELETE' });
    drop(gid);
  };
  Groups.removeOwnedFiles = async () => { for (const gid of Groups.ids()) if (rec(gid).owner) await Sync.removeFiles(await groupFiles(gid)); };

  // ---- photos (encrypted with the group key; kept on the device once seen) ----
  const PHOTOS = 'koc-group-photos';
  const cacheUrl = (path) => 'https://group-photo.invalid/' + path;
  Groups.forget = async () => {
    for (const k of Object.keys(cache)) delete cache[k];
    if (window.caches) await caches.delete(PHOTOS).catch(() => {});
    localStorage.removeItem(SEEN); localStorage.removeItem(STATE);
    App.groupBadge();
  };
  Groups.photo = async (gid, path) => {
    const c = window.caches ? await caches.open(PHOTOS).catch(() => null) : null;
    const hit = c && await c.match(cacheUrl(path));
    if (hit) return hit.text();
    const bytes = await api('/storage/v1/object/authenticated/photos/' + path, { raw: true });
    const url = B().dec.decode(await openBytes(rec(gid).secret, bytes));
    if (c) c.put(cacheUrl(path), new Response(url)).catch(() => {});
    return url;
  };
  const upload = async (gid, path, dataUrl) => {
    try {
      await api('/storage/v1/object/photos/' + path, { method: 'POST', body: await sealBytes(rec(gid).secret, B().enc.encode(dataUrl)), headers: { 'Content-Type': 'application/octet-stream' } });
    } catch (e) {
      if (e.status && e.status < 500 && e.status !== 401) throw new Error('Fotoğraf yüklenemedi: fotoğraf alanın (150 MB) dolmuş olabilir. Ayarlar → Hesap → "Yer aç".');
      throw e;
    }
    if (window.caches) caches.open(PHOTOS).then((c) => c.put(cacheUrl(path), new Response(dataUrl))).catch(() => {});
  };
  const fileTag = () => B().hex(rand(6));

  // ---- loading a group ----
  const cache = {}; // gid -> { at, group, members, challenge, done, questions } (decrypted)
  const weekStart = () => S.weekStart(S.today());
  const expired = (q) => { const now = Date.now(); return (q.status === 'closed' && q.closed_at && now - Date.parse(q.closed_at) > 30 * 864e5) || now - Date.parse(q.created_at) > 60 * 864e5; };

  Groups.load = async (gid) => {
    const g = rec(gid), s = g.secret, week = weekStart();
    const [grp, members, ch, qs, as] = await Promise.all([
      api(`/rest/v1/groups?id=eq.${gid}&select=owner,name_enc`, {}),
      api(`/rest/v1/group_members?group_id=eq.${gid}&select=user_id,name_enc,joined_at&order=joined_at`, {}),
      api(`/rest/v1/challenges?group_id=eq.${gid}&week=eq.${week}&select=id,target`, {}),
      api(`/rest/v1/questions?group_id=eq.${gid}&select=*&order=created_at.desc&limit=200`, {}),
      api(`/rest/v1/answers?group_id=eq.${gid}&select=*&order=created_at&limit=1000`, {}),
    ]);
    if (!grp || !grp.length) return { gone: true };
    const challenge = ch && ch[0] ? ch[0] : null;
    const done = challenge ? await api(`/rest/v1/challenge_done?challenge_id=eq.${challenge.id}&select=user_id,done_at&order=done_at`, {}) : [];
    const names = {};
    for (const m of members) names[m.user_id] = ((await decObj(s, m.name_enc)) || {}).name || 'Üye';
    const answers = {};
    for (const a of as) (answers[a.question_id] ||= []).push({ ...a, body: (await decObj(s, a.body_enc)) || {} });
    const questions = [];
    for (const q of qs) questions.push({ ...q, body: (await decObj(s, q.body_enc)) || {}, answers: answers[q.id] || [] });
    const info = await decObj(s, grp[0].name_enc);
    if (info && info.name && info.name !== g.name) Store.update((st) => { st.groups[gid].name = info.name; });
    const data = { at: Date.now(), owner: grp[0].owner, names, members: members.map((m) => m.user_id), challenge, done: done.map((d) => d.user_id), questions };
    remember(gid, data);
    cleanup(gid, questions).catch(() => {});
    return data;
  };

  // expired photos: anyone in the group removes the files, then the server marks them gone
  const cleanup = async (gid, questions) => {
    for (const q of questions) {
      if (!expired(q)) continue;
      const paths = [q.photo, ...q.answers.map((a) => a.photo)].filter(Boolean);
      if (!paths.length) continue;
      await Sync.removeFiles(paths);
      await rpc('mark_photo_gone', { p_question: q.id });
    }
  };

  // ---- light status for the header badge and the goal (no question text is downloaded) ----
  const SEEN = 'koc.groupSeen', STATE = 'koc.groupState';
  const readJ = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch (e) { return {}; } };
  const writeJ = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  // state per group: { week, cid, target, mine (done by me), news }
  const remember = (gid, data) => {
    const st = readJ(STATE), me = Sync.uid();
    const latest = data.questions.reduce((m, q) => [q.created_at, ...q.answers.map((a) => a.created_at)].reduce((x, t) => (t > x ? t : x), m), '');
    const seen = readJ(SEEN); seen[gid] = latest > (seen[gid] || '') ? latest : seen[gid] || new Date().toISOString(); writeJ(SEEN, seen);
    st[gid] = { week: weekStart(), cid: data.challenge && data.challenge.id, target: data.challenge && data.challenge.target, mine: data.done.includes(me), news: 0 };
    writeJ(STATE, st);
    App.groupBadge();
    Groups.checkGoal();
  };
  Groups.news = () => Object.values(readJ(STATE)).reduce((a, x) => a + (x.news || 0), 0);
  Groups.poll = async () => {
    if (!Sync.loggedIn() || !Groups.ids().length) return;
    const me = Sync.uid(), week = weekStart();
    for (const gid of Groups.ids()) {
      const seenAt = readJ(SEEN)[gid];
      const since = encodeURIComponent(seenAt || new Date(0).toISOString());
      const [qs, as, ch] = await Promise.all([
        api(`/rest/v1/questions?group_id=eq.${gid}&author=neq.${me}&created_at=gt.${since}&select=id`, {}),
        api(`/rest/v1/answers?group_id=eq.${gid}&author=neq.${me}&created_at=gt.${since}&select=id`, {}),
        api(`/rest/v1/challenges?group_id=eq.${gid}&week=eq.${week}&select=id,target`, {}),
      ]);
      const c = ch && ch[0];
      const prev = readJ(STATE)[gid] || {};
      const mine = c ? (prev.cid === c.id && prev.mine) || !!((await api(`/rest/v1/challenge_done?challenge_id=eq.${c.id}&user_id=eq.${me}&select=user_id`, {})) || []).length : false;
      const st = readJ(STATE); // fresh: the group may have been opened meanwhile
      const news = readJ(SEEN)[gid] === seenAt ? qs.length + as.length : (st[gid] || {}).news || 0;
      st[gid] = { ...(st[gid] || {}), week, cid: c && c.id, target: c && c.target, mine: mine || (st[gid] && st[gid].cid === (c && c.id) && st[gid].mine) || false, news };
      writeJ(STATE, st);
    }
    App.groupBadge();
    Groups.checkGoal();
  };

  // questions solved this week (only ever compared with the target on this device)
  Groups.weekCount = () => {
    const w = weekStart(), end = S.addDays(w, 6);
    return Store.state.logs.filter((l) => l.date >= w && l.date <= end).reduce((a, l) => a + (+l.solved || 0), 0);
  };
  let checking = false;
  Groups.checkGoal = async () => {
    if (checking || !Sync.loggedIn()) return;
    checking = true;
    try {
      const st = readJ(STATE), n = Groups.weekCount(), week = weekStart();
      for (const [gid, x] of Object.entries(st)) {
        if (!rec(gid) || x.week !== week || !x.cid || x.mine || n < x.target) continue;
        try { await api('/rest/v1/challenge_done', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: { challenge_id: x.cid, group_id: gid } }); }
        catch (e) { if (e.status !== 409) throw e; }
        x.mine = true; writeJ(STATE, st);
        if (cache[gid]) cache[gid].stale = true;
        U.toast(`Grubun haftalık hedefini tamamladın ✓ (${rec(gid).name})`);
      }
    } catch (e) { /* tried again on the next change */ } finally { checking = false; }
  };

  // ---- shared bits of UI ----
  const err = (form, msg) => { let el = form.querySelector('.form-error'); if (!el) { el = h('p', { class: 'form-error', role: 'alert' }); form.prepend(el); } el.textContent = msg; };
  const busy = (btn, on, text) => { btn.disabled = on; if (text) btn.textContent = text; };
  const reload = (gid) => { if (cache[gid]) cache[gid].stale = true; App.render(); };

  // a photo field like the one in the error form; get() -> data URL or null
  const photoField = (initial = null) => {
    let photo = initial, pending = null;
    const preview = h('div', { class: 'photo-preview' });
    const show = (url) => preview.replaceChildren(url ? h('div', { class: 'photo-wrap' }, h('img', { src: url, alt: 'Fotoğraf' }),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Fotoğrafı kaldır', onclick: () => { photo = null; show(null); } }, '✕')) : '');
    show(initial);
    const pid = 'gphoto-' + U.uid(), text = '📷 Fotoğraf çek / seç';
    const input = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', id: pid, onchange: (e) => {
      const f = e.target.files[0]; if (!f) return;
      btn.textContent = 'Fotoğraf hazırlanıyor…';
      pending = U.resizeImage(f, 1000, 0.6, (t) => { btn.textContent = t; }).then((u) => { photo = u; show(u); })
        .catch((x) => preview.replaceChildren(h('p', { class: 'form-error', role: 'alert' }, x.message)))
        .finally(() => { pending = null; btn.textContent = text; e.target.value = ''; });
    } });
    const btn = h('label', { for: pid, class: 'btn ghost', role: 'button', tabindex: 0, onkeydown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); input.click(); } } }, text);
    return { el: h('div', { class: 'field' }, h('div', { class: 'row wrap' }, input, btn), preview), get: async () => { if (pending) await pending; return photo; } };
  };

  const groupImg = (gid, path, gone) => {
    if (gone) return h('p', { class: 'meta' }, 'Fotoğrafın süresi doldu.');
    if (!path) return null;
    const img = h('img', { class: 'gphoto', alt: 'Soru fotoğrafı' });
    Groups.photo(gid, path).then((u) => { img.src = u; }).catch(() => img.replaceWith(h('p', { class: 'meta' }, 'Fotoğraf yüklenemedi.')));
    img.addEventListener('click', () => img.src && U.sheet('Fotoğraf', h('img', { class: 'photo-full', src: img.src, alt: 'Fotoğraf' }), { wide: true }));
    return img;
  };

  const when = (iso) => { const d = S.toISO(new Date(iso)); return d === S.today() ? 'bugün' : d === S.addDays(S.today(), -1) ? 'dün' : U.fmtDate(d); };

  // ---- ask (also from an error card: Gruba sor) ----
  Groups.openAsk = ({ gid = null, topicId = null, text = '', photo = null } = {}) => {
    const ids = Groups.ids();
    if (!ids.length) { location.hash = '#/grup'; return; }
    U.sheet('Gruba sor', (close) => {
      let target = gid || (ids.length === 1 ? ids[0] : null), topic = topicId;
      const note = h('textarea', { rows: 3, maxlength: 1500, placeholder: 'Nerede takıldın? (isteğe bağlı)' }, text);
      const pf = photoField(photo);
      const btn = h('button', { class: 'btn primary block', type: 'submit' }, 'Gönder');
      const form = h('form', { class: 'form', onsubmit: async (e) => {
        e.preventDefault();
        if (!target) return err(form, 'Grup seç.');
        const p = await pf.get();
        if (!p && !note.value.trim()) return err(form, 'Bir fotoğraf ya da açıklama ekle.');
        busy(btn, true, 'Gönderiliyor…');
        const qid = crypto.randomUUID();
        let path = null;
        try {
          if (p) { path = `g/${target}/q/${qid}_${fileTag()}`; await upload(target, path, p); }
          const body = await encObj(rec(target).secret, { text: note.value.trim(), topic });
          await api('/rest/v1/questions', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: { id: qid, group_id: target, body_enc: body, photo: path } });
          close(); U.toast('Soru gruba gönderildi.');
          reload(target);
        } catch (x) {
          if (path) Sync.removeFiles([path]).catch(() => {});
          err(form, x.status ? friendly(x) : x.message.startsWith('Fotoğraf') ? x.message : friendly(x)); busy(btn, false, 'Gönder');
        }
      } },
      ids.length > 1 && h('div', { class: 'field' }, h('span', { class: 'label' }, 'Grup'), U.chips(ids.map((id) => [id, rec(id).name]), target, (v) => { target = v; }, { label: 'Grup' })),
      F.topicPicker({ value: topic, optional: true, onChange: (id) => { topic = id; } }),
      pf.el,
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'Açıklama'), note),
      h('p', { class: 'hint' }, 'Grup üyeleri görür. Fotoğraflar "Anladım" dedikten 30 gün sonra (en geç 60 gün sonra) silinir; yazılar kalır.'),
      btn);
      return form;
    });
  };

  const openAnswer = (gid, q) => {
    U.sheet('Cevapla', (close) => {
      const note = h('textarea', { rows: 4, maxlength: 3000, placeholder: 'Çözüm yolu' });
      const pf = photoField();
      const btn = h('button', { class: 'btn primary block', type: 'submit' }, 'Gönder');
      const form = h('form', { class: 'form', onsubmit: async (e) => {
        e.preventDefault();
        const p = await pf.get();
        if (!p && !note.value.trim()) return err(form, 'Çözümü yaz ya da fotoğrafını ekle.');
        busy(btn, true, 'Gönderiliyor…');
        const aid = crypto.randomUUID();
        let path = null;
        try {
          if (p) { path = `g/${gid}/a/${q.id}/${aid}_${fileTag()}`; await upload(gid, path, p); }
          await api('/rest/v1/answers', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: { id: aid, question_id: q.id, group_id: gid, body_enc: await encObj(rec(gid).secret, { text: note.value.trim() }), photo: path } });
          close(); U.toast('Cevabın gönderildi.');
          reload(gid);
        } catch (x) {
          if (path) Sync.removeFiles([path]).catch(() => {});
          err(form, x.status ? friendly(x) : x.message); busy(btn, false, 'Gönder');
        }
      } },
      pf.el, h('label', { class: 'field' }, h('span', { class: 'label' }, 'Çözüm'), note), btn);
      return form;
    });
  };

  const questionCard = (gid, d, q) => {
    const me = Sync.uid(), mine = q.author === me, owner = d.owner === me, open = q.status === 'open';
    const run = async (fn, ok) => { try { await fn(); if (ok) U.toast(ok); reload(gid); } catch (x) { U.toast(friendly(x)); } };
    const topic = q.body.topic && U.topic(q.body.topic);
    return h('article', { class: 'card gq' + (open ? '' : ' closed') },
      h('div', { class: 'row between' },
        h('div', {}, h('b', {}, d.names[q.author] || 'Eski üye'), h('span', { class: 'meta' }, ' · ' + when(q.created_at))),
        !open && h('span', { class: 'tag' }, 'Anladı ✓')),
      topic && h('div', { class: 'meta' }, `${U.topicName(q.body.topic)} · ${topic.s.name}`),
      groupImg(gid, q.photo, q.photo_gone),
      q.body.text && h('p', { class: 'note' }, q.body.text),
      q.answers.length ? h('ul', { class: 'answers' }, q.answers.map((a) => h('li', {},
        h('div', { class: 'row between' }, h('span', {}, h('b', {}, d.names[a.author] || 'Eski üye'), h('span', { class: 'meta' }, ' · ' + when(a.created_at))),
          (a.author === me || owner) && h('button', { class: 'link small', onclick: async () => {
            if (!(await U.confirm('Bu cevap silinsin mi?', 'Sil', true))) return;
            run(async () => { if (a.photo) await Sync.removeFiles([a.photo]); await api(`/rest/v1/answers?id=eq.${a.id}`, { method: 'DELETE' }); });
          } }, 'Sil')),
        groupImg(gid, a.photo, a.photo_gone),
        a.body.text && h('p', { class: 'note' }, a.body.text)))) : open && h('p', { class: 'meta' }, mine ? 'Henüz cevap yok.' : 'Henüz cevap yok. İlk sen cevapla!'),
      h('div', { class: 'row wrap' },
        open && !mine && h('button', { class: 'btn small primary', onclick: () => openAnswer(gid, q) }, 'Cevapla'),
        open && mine && h('button', { class: 'btn small ok', onclick: () => run(() => api(`/rest/v1/questions?id=eq.${q.id}`, { method: 'PATCH', body: { status: 'closed', closed_at: new Date().toISOString() } }), 'Harika! Soru çözülenlere taşındı.') }, 'Anladım ✓'),
        open && mine && h('button', { class: 'btn small ghost', onclick: () => openAnswer(gid, q) }, 'Not ekle'),
        (mine || owner) && h('button', { class: 'btn small ghost danger', onclick: async () => {
          if (!(await U.confirm('Bu soru ve cevapları silinsin mi?', 'Sil', true))) return;
          run(async () => {
            await Sync.removeFiles([q.photo, ...q.answers.map((a) => a.photo)].filter(Boolean));
            await api(`/rest/v1/questions?id=eq.${q.id}`, { method: 'DELETE' });
          }, 'Soru silindi.');
        } }, 'Sil')));
  };

  const goalCard = (gid, d) => {
    const me = Sync.uid(), owner = d.owner === me, c = d.challenge;
    const n = Groups.weekCount();
    const doneNames = d.done.map((u) => d.names[u]).filter(Boolean);
    const setGoal = () => U.sheet('Haftalık ortak hedef', (close) => {
      const inp = U.num({ min: 1, max: 10000, value: c ? c.target : 300 });
      const form = h('form', { class: 'form', onsubmit: async (e) => {
        e.preventDefault();
        const t = Math.round(+inp.value);
        if (!(t >= 1 && t <= 10000)) return err(form, '1 ile 10000 arasında bir sayı yaz.');
        try {
          if (c) await api(`/rest/v1/challenges?id=eq.${c.id}`, { method: 'PATCH', body: { target: t } });
          else await api('/rest/v1/challenges', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: { group_id: gid, week: weekStart(), target: t } });
          close(); U.toast('Hedef kaydedildi.'); reload(gid);
        } catch (x) { err(form, friendly(x)); }
      } },
      h('label', { class: 'field' }, h('span', { class: 'label' }, 'Bu hafta herkes kaç soru çözsün?'), inp),
      h('p', { class: 'hint' }, 'Herkes kendi sayısını yalnızca kendisi görür. Hedefe ulaşan "tamamladı ✓" olarak görünür; kimse kimsenin sayısını görmez.'),
      h('button', { class: 'btn primary block', type: 'submit' }, 'Kaydet'));
      return form;
    });
    return h('section', { class: 'card goal' },
      h('div', { class: 'row between' }, h('h2', {}, 'Bu haftanın hedefi'), owner && h('button', { class: 'btn small ghost', onclick: setGoal }, c ? 'Değiştir' : 'Hedef koy')),
      c ? [
        h('p', { class: 'goal-num' }, `${c.target} soru`),
        h('div', { class: 'mine' },
          h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': c.target, 'aria-valuenow': Math.min(n, c.target), 'aria-label': 'Senin ilerlemen' },
            h('span', { style: { width: Math.min(100, (100 * n) / c.target) + '%' } })),
          h('p', { class: 'meta' }, n >= c.target ? 'Tamamladın ✓' : `Sen: ${n} / ${c.target} · bunu yalnızca sen görürsün`)),
        h('p', {}, h('b', {}, 'Tamamlayanlar: '), doneNames.length ? doneNames.map((x) => x + ' ✓').join(', ') : 'henüz kimse'),
      ] : h('p', { class: 'meta' }, owner ? 'Bu hafta için hedef koymadın.' : 'Bu hafta için hedef konmadı.'));
  };

  const membersCard = (gid, d) => {
    const me = Sync.uid(), owner = d.owner === me, code = Groups.codeOf(gid);
    const share = async () => {
      const link = Groups.linkOf(gid), text = `Çalışma Koçu grubuma katıl: ${link}`;
      if (navigator.share) { try { await navigator.share({ title: 'Çalışma Koçu', text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
      try { await navigator.clipboard.writeText(link); U.toast('Davet bağlantısı kopyalandı.'); } catch (e) { U.toast('Kopyalanamadı: kodu seçip kopyala.'); }
    };
    return h('section', { class: 'card' },
      h('h2', {}, `Üyeler (${d.members.length})`),
      h('ul', { class: 'members' }, d.members.map((u) => h('li', { class: 'row between' },
        h('span', {}, d.names[u], u === me ? ' (sen)' : '', u === d.owner ? h('span', { class: 'tag' }, 'kurucu') : ''),
        owner && u !== me && h('button', { class: 'link small', onclick: async () => {
          if (!(await U.confirm(`${d.names[u]} gruptan çıkarılsın mı?`, 'Çıkar', true))) return;
          try { await Groups.removeMember(gid, u); reload(gid); } catch (x) { U.toast(friendly(x)); }
        } }, 'Çıkar')))),
      owner && code && h('div', { class: 'invite' },
        h('span', { class: 'label' }, 'Davet'),
        h('p', { class: 'hint' }, 'Bu bağlantıyı yalnızca gruba katılacak arkadaşlarına gönder. Hesabı olmayanlar bu kodla hesap açabilir.'),
        h('input', { class: 'code', readonly: true, value: code, 'aria-label': 'Grubun davet kodu', onfocus: (e) => e.target.select() }),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn small primary', onclick: share }, 'Paylaş / kopyala'),
          h('button', { class: 'btn small ghost', onclick: async () => {
            if (!(await U.confirm('Yeni kod oluşturulsun mu? Eski kodla artık kimse katılamaz; üyeler grupta kalır.', 'Yeni kod'))) return;
            try { await Groups.newCode(gid); U.toast('Yeni davet kodu hazır.'); } catch (x) { U.toast(friendly(x)); }
          } }, 'Yeni kod'))),
      h('div', { class: 'row wrap' }, owner
        ? h('button', { class: 'btn small ghost danger', onclick: async () => {
          if (!(await U.confirm('Grup herkes için silinsin mi? Sorular, cevaplar ve fotoğraflar silinir.', 'Devam', true))) return;
          if (!(await U.confirm('Emin misin? Bu geri alınamaz.', 'Grubu sil', true))) return;
          try { await Groups.deleteGroup(gid); U.toast('Grup silindi.'); } catch (x) { U.toast(friendly(x)); }
        } }, 'Grubu sil')
        : h('button', { class: 'btn small ghost danger', onclick: async () => {
          if (!(await U.confirm('Gruptan çıkılsın mı? Yeniden katılmak için davet kodu gerekir.', 'Çık', true))) return;
          try { await Groups.leave(gid); U.toast('Gruptan çıktın.'); } catch (x) { U.toast(friendly(x)); }
        } }, 'Gruptan çık')));
  };

  // create / join forms
  const nameInput = (value) => h('input', { type: 'text', maxlength: 40, required: true, value: value || '', placeholder: 'Örn. Ayşe', autocomplete: 'nickname' });
  const myName = () => Store.state.settings.nick || '';
  const createForm = () => {
    const name = h('input', { type: 'text', maxlength: 40, required: true, placeholder: 'Örn. Sayısalcılar' }), me = nameInput(myName());
    const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Grup kur');
    const form = h('form', { class: 'form card', onsubmit: async (e) => {
      e.preventDefault();
      busy(btn, true, 'Kuruluyor…');
      try { App.ui.group = await Groups.create(name.value.trim(), me.value.trim()); U.toast('Grup kuruldu. Üyeler bölümünden davet gönder.'); }
      catch (x) { err(form, /too many/.test(x.message) ? 'En fazla 10 grup kurabilirsin.' : friendly(x)); busy(btn, false, 'Grup kur'); }
    } },
    h('h2', {}, 'Grup kur'),
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'Grubun adı'), name),
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'Grupta görünecek adın'), me),
    btn);
    return form;
  };
  const joinForm = (code = '') => {
    const inp = h('input', { type: 'text', required: true, value: code, placeholder: 'Davet bağlantısı ya da kodu', autocomplete: 'off', spellcheck: 'false' }), me = nameInput(myName());
    const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Katıl');
    const form = h('form', { class: 'form card', onsubmit: async (e) => {
      e.preventDefault();
      busy(btn, true, 'Katılınıyor…');
      try {
        App.ui.group = await Groups.join(inp.value, me.value.trim());
        if (/davet=/.test(location.hash)) history.replaceState(null, '', '#/grup');
        U.toast('Gruba katıldın.'); App.render();
      } catch (x) { err(form, x.status ? (/full/.test(x.message) ? 'Grup dolu (en fazla 50 kişi).' : friendly(x)) : x.message); busy(btn, false, 'Katıl'); }
    } },
    h('h2', {}, 'Davet koduyla katıl'),
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'Davet kodu'), inp),
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'Grupta görünecek adın'), me),
    btn);
    return form;
  };

  // ---- screen ----
  const inviteInHash = () => { const m = location.hash.match(/davet=([^&]+)/); return m ? decodeURIComponent(m[1]) : ''; };
  const loading = {};
  Screens.grup = () => {
    const code = inviteInHash();
    const head = h('div', { class: 'row between' }, h('h1', {}, 'Grup'));
    if (!Sync.configured()) return h('section', {}, head, h('p', { class: 'empty' }, 'Gruplar için hesapla eşitleme gerekiyor.'));
    if (!Sync.loggedIn()) {
      return h('section', {}, head,
        h('div', { class: 'card stack' },
          h('p', {}, code ? 'Bir gruba davet edildin. Katılmak için hesabınla giriş yap ya da bu davetle hesap aç.' : 'Arkadaşlarınla grup kurmak için hesabınla giriş yap.'),
          h('p', { class: 'meta' }, 'Grupta kimse kimsenin ilerlemesini görmez: yalnızca ortak hedefi tamamlayanların yanında ✓ çıkar. Takıldığın soruları sorabilir, arkadaşlarının sorularını cevaplayabilirsin.'),
          h('div', { class: 'row wrap' },
            code && h('button', { class: 'btn primary', onclick: () => App.openLogin(true, '', code) }, 'Davetle hesap aç'),
            h('button', { class: code ? 'btn ghost' : 'btn primary', onclick: () => App.openLogin(false) }, 'Giriş yap'),
            !code && h('button', { class: 'btn ghost', onclick: () => App.openLogin(true) }, 'Davet koduyla hesap aç'))));
    }
    const ids = Groups.ids();
    if (code && !ids.includes((Groups.parseCode(code) || {}).gid)) return h('section', {}, head, joinForm(code));
    if (!ids.length) {
      return h('section', {}, head,
        h('p', { class: 'meta' }, 'Grupta kimse kimsenin ilerlemesini görmez: yalnızca ortak hedefi tamamlayanların yanında ✓ çıkar. Takıldığın soruları sorup arkadaşlarının sorularını cevaplayabilirsin.'),
        createForm(), joinForm());
    }
    if (!ids.includes(App.ui.group)) App.ui.group = ids[0];
    const gid = App.ui.group, g = rec(gid), d = cache[gid];
    if ((!d || d.stale || Date.now() - d.at > 60000) && !loading[gid]) {
      loading[gid] = Groups.load(gid).then((x) => {
        if (x.gone) { U.toast(`"${g.name}" grubu artık yok ya da gruptan çıkarıldın.`); drop(gid); return; }
        cache[gid] = x;
        if (current() === 'grup') App.render();
      }).catch((x) => { if (cache[gid]) cache[gid].error = friendly(x); else cache[gid] = { error: friendly(x), at: Date.now() }; if (current() === 'grup') App.render(); })
        .finally(() => { delete loading[gid]; });
    }
    const picker = ids.length > 1 && U.chips(ids.map((id) => [id, rec(id).name]), gid, (v) => { App.ui.group = v; App.render(); }, { label: 'Grup', scroll: true });
    const more = h('details', { class: 'more' }, h('summary', {}, 'Başka bir grup kur ya da katıl'), createForm(), joinForm());
    if (!d || !d.questions) {
      return h('section', {}, h('div', { class: 'row between' }, h('h1', {}, g.name)), picker,
        d && d.error ? h('div', {}, h('p', { class: 'form-error' }, d.error), h('button', { class: 'btn ghost', onclick: () => { delete cache[gid]; App.render(); } }, 'Tekrar dene'))
          : h('p', { class: 'meta', 'aria-busy': 'true' }, 'Yükleniyor…'),
        more);
    }
    const open = d.questions.filter((q) => q.status === 'open'), closed = d.questions.filter((q) => q.status !== 'open');
    const closedBox = h('details', { class: 'more', ontoggle: (e) => { if (e.target.open && !list.childElementCount) list.replaceChildren(...closed.map((q) => questionCard(gid, d, q))); } },
      h('summary', {}, `Çözülenler (${closed.length})`));
    const list = h('div', { class: 'stack' }); closedBox.append(list);
    return h('section', { class: 'group' },
      h('div', { class: 'row between' }, h('h1', {}, g.name), h('button', { class: 'btn primary', onclick: () => Groups.openAsk({ gid }) }, '+ Soru sor')),
      picker,
      d.error && h('p', { class: 'form-error' }, d.error),
      goalCard(gid, d),
      h('h2', {}, `Sorular${open.length ? ` (${open.length})` : ''}`),
      open.length ? h('div', { class: 'stack' }, open.map((q) => questionCard(gid, d, q)))
        : h('p', { class: 'empty' }, 'Açık soru yok. Takıldığın bir soruyu sor ya da hata defterinden "Gruba sor"a dokun.'),
      closed.length ? closedBox : null,
      membersCard(gid, d),
      more);
  };
  const current = () => (location.hash.match(/^#\/(\w+)/) || [])[1];

  // badge and goal checks in the background
  Groups.start = () => {
    let t = null;
    const later = () => { clearTimeout(t); t = setTimeout(() => Groups.poll().catch(() => {}), 1500); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') later(); });
    setInterval(() => { if (document.visibilityState === 'visible') Groups.poll().catch(() => {}); }, 5 * 60000);
    Store.onChange(() => { if (Groups.ids().length) Groups.checkGoal(); });
    let was = Sync.loggedIn();
    Sync.onStatus(() => { const now = Sync.loggedIn(); if (now && !was) later(); was = now; if (!now) App.groupBadge(); });
    later();
  };
})();
