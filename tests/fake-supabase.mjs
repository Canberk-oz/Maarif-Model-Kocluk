// A tiny in-memory stand-in for the parts of Supabase the app uses (auth with the invite check, the vault table,
// photo storage with the per-person quota, joining a group), with the same per-user rules as supabase/setup.sql and
// supabase/groups.sql. Groups beyond joining are tested against the real project (tests/groups-live.mjs).
// For tests only: tests/sync.mjs.
import { createServer } from 'node:http';
import { randomUUID, createHash } from 'node:crypto';

const sha = (s) => createHash('sha256').update(s).digest('hex');
// a group the test can invite people to: returns the invite code the app understands (<id>.<secret>.<token>)
export function addGroup(db, nameEnc = 'e1:not-readable') {
  const id = randomUUID(), secret = randomUUID().replace(/-/g, ''), tok = 'tok12345678';
  db.groups[id] = { id, owner: null, name_enc: nameEnc, join_hash: sha(sha(`${secret}:${tok}`)) };
  return `${id}.${secret}.${tok}`;
}

export async function fakeSupabase({ key = 'test-anon-key', tokenSeconds = 3600 } = {}) {
  const db = { users: {}, tokens: {}, refresh: {}, vault: {}, files: {}, owners: {}, groups: {}, members: [], signups: true, quota: Infinity, dataReads: 0, photoReads: 0 };
  const validInvite = (code) => { const [g, proof] = String(code || '').split('.'); return !!(db.groups[g] && proof && sha(proof) === db.groups[g].join_hash); };
  const used = (uid) => Object.entries(db.files).filter(([p]) => db.owners[p] === uid).reduce((a, [, b]) => a + b.length, 0);
  const send = (res, status, body, type = 'application/json') => {
    res.writeHead(status, { 'content-type': type, 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' });
    res.end(body === undefined ? '' : type === 'application/json' ? JSON.stringify(body) : body);
  };
  const readBody = (req) => new Promise((r) => { const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => r(Buffer.concat(parts))); });
  const session = (u) => {
    const access = randomUUID(), refresh = randomUUID();
    db.tokens[access] = { uid: u.id, exp: Date.now() + tokenSeconds * 1000 };
    db.refresh[refresh] = u.id;
    return { access_token: access, refresh_token: refresh, expires_in: tokenSeconds, token_type: 'bearer', user: { id: u.id, email: u.email } };
  };

  const server = createServer(async (req, res) => {
    if (req.method === 'OPTIONS') return send(res, 204);
    if (req.headers.apikey !== key) return send(res, 401, { message: 'Invalid API key' });
    const url = new URL(req.url, 'http://x');
    const raw = await readBody(req);
    const json = () => (raw.length ? JSON.parse(raw.toString()) : {});
    const path = url.pathname;

    if (path === '/auth/v1/signup') {
      const { email, password, data } = json();
      if (!data || !data.invite) return send(res, 403, { code: 403, error_code: 'unknown', msg: 'Hesap açmak için davet kodu gerekli.' });
      if (!validInvite(data.invite)) return send(res, 403, { code: 403, error_code: 'unknown', msg: 'Davet kodu geçersiz.' });
      if (!db.signups) return send(res, 422, { code: 422, error_code: 'signup_disabled', msg: 'Signups not allowed for this instance' });
      if (Object.values(db.users).some((u) => u.email === email)) return send(res, 422, { code: 422, error_code: 'user_already_exists', msg: 'User already registered' });
      const u = { id: randomUUID(), email, password };
      db.users[u.id] = u;
      return send(res, 200, session(u));
    }
    if (path === '/auth/v1/token') {
      const grant = url.searchParams.get('grant_type'), b = json();
      if (grant === 'password') {
        const u = Object.values(db.users).find((x) => x.email === b.email && x.password === b.password);
        return u ? send(res, 200, session(u)) : send(res, 400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      }
      if (grant === 'refresh_token') {
        const uid = db.refresh[b.refresh_token];
        if (!uid || !db.users[uid]) return send(res, 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' });
        delete db.refresh[b.refresh_token];
        return send(res, 200, session(db.users[uid]));
      }
    }

    // everything below needs a valid user token
    const tok = db.tokens[(req.headers.authorization || '').replace(/^Bearer /, '')];
    if (!tok || tok.exp < Date.now()) return send(res, 401, { code: 'PGRST303', message: 'JWT expired' });
    const uid = tok.uid;
    db.requests = (db.requests || 0) + 1;

    if (path === '/rest/v1/vault') {
      const row = db.vault[uid];
      if (req.method === 'GET') {
        const withData = (url.searchParams.get('select') || '').includes('data');
        if (withData && row) db.dataReads++;
        return send(res, 200, row ? [withData ? { rev: row.rev, data: row.data } : { rev: row.rev }] : []);
      }
      if (req.method === 'POST') {
        if (row) return send(res, 409, { code: '23505', message: 'duplicate key value violates unique constraint "vault_pkey"' });
        const b = json();
        db.vault[uid] = { rev: b.rev, data: b.data };
        return send(res, 201, req.headers.prefer === 'return=representation' ? [db.vault[uid]] : undefined);
      }
      if (req.method === 'PATCH') {
        const rev = Number((url.searchParams.get('rev') || '').replace('eq.', ''));
        if (!row || row.rev !== rev) return send(res, 200, []);
        Object.assign(row, json());
        return send(res, 200, [row]);
      }
    }
    if (path === '/rest/v1/rpc/delete_me' && req.method === 'POST') {
      delete db.vault[uid]; delete db.users[uid];
      db.members = db.members.filter((m) => m.user_id !== uid);
      return send(res, 200, undefined);
    }
    if (path === '/rest/v1/rpc/my_photo_bytes') return send(res, 200, used(uid));
    if (path === '/rest/v1/rpc/my_photo_names') return send(res, 200, Object.keys(db.files).filter((p) => db.owners[p] === uid));
    if (path === '/rest/v1/rpc/join_group') {
      const b = json(), g = db.groups[b.p_group];
      if (!g || sha(b.p_proof) !== g.join_hash) return send(res, 200, false);
      if (!db.members.some((m) => m.group_id === g.id && m.user_id === uid)) db.members.push({ group_id: g.id, user_id: uid, name_enc: b.p_member_name_enc });
      return send(res, 200, true);
    }
    const member = (g) => db.members.some((m) => m.group_id === g && m.user_id === uid);
    if (path === '/rest/v1/groups' && req.method === 'GET') {
      const g = db.groups[(url.searchParams.get('id') || '').replace('eq.', '')];
      return send(res, 200, g && member(g.id) ? [{ owner: g.owner, name_enc: g.name_enc }] : []);
    }
    if (/^\/rest\/v1\/(questions|answers|challenges|challenge_done)$/.test(path) && req.method === 'GET') return send(res, 200, []);
    const own = (p) => p.startsWith(uid + '/');
    if (path === '/storage/v1/object/list/photos' && req.method === 'POST') {
      const { prefix } = json();
      if (prefix !== uid) return send(res, 200, []);
      return send(res, 200, Object.keys(db.files).filter(own).map((p) => ({ name: p.slice(uid.length + 1) })));
    }
    if (path === '/storage/v1/object/photos' && req.method === 'DELETE') {
      for (const p of json().prefixes || []) if (own(p)) { delete db.files[p]; delete db.owners[p]; }
      return send(res, 200, []);
    }
    let m = path.match(/^\/storage\/v1\/object\/photos\/(.+)$/);
    if (m && req.method === 'POST') {
      const p = decodeURIComponent(m[1]);
      if (!own(p)) return send(res, 403, { message: 'new row violates row-level security policy' });
      if (db.files[p] && req.headers['x-upsert'] !== 'true') return send(res, 409, { message: 'The resource already exists' });
      if (used(uid) >= db.quota) return send(res, 400, { statusCode: '403', error: 'Unauthorized', message: 'new row violates row-level security policy' });
      db.files[p] = raw; db.owners[p] = uid;
      return send(res, 200, { Key: 'photos/' + p });
    }
    m = path.match(/^\/storage\/v1\/object\/authenticated\/photos\/(.+)$/);
    if (m && req.method === 'GET') {
      const p = decodeURIComponent(m[1]);
      if (!own(p) || !db.files[p]) return send(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' });
      db.photoReads++;
      return send(res, 200, db.files[p], 'application/octet-stream');
    }
    send(res, 404, { message: 'not found: ' + req.method + ' ' + path });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, key, db, close: () => new Promise((r) => server.close(r)) };
}
