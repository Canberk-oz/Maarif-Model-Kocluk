// Helpers for the live tests (tests/sync-live.mjs, tests/groups-live.mjs) against the real Supabase project.
// Accounts can only be created with a group invite, so a test first makes a throwaway "seed" user and group straight
// in the database (Management API; needs a token for api.supabase.com) and removes them at the end.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID, createHash } from 'node:crypto';

const cfg = readFileSync(new URL('../js/config.js', import.meta.url), 'utf8');
export const ref = (cfg.match(/https:\/\/([a-z0-9]+)\.supabase\.co/) || [])[1];
assert.ok(ref, 'js/config.js has no Supabase project');

// SQL through the Management API (curl goes through this machine's proxy)
export const sql = (query) => {
  const out = JSON.parse(execFileSync('curl', ['-s', '-X', 'POST', `https://api.supabase.com/v1/projects/${ref}/database/query`,
    '-H', 'Content-Type: application/json', '--data-binary', JSON.stringify({ query })]).toString());
  if (!Array.isArray(out)) throw new Error('SQL failed: ' + JSON.stringify(out));
  return out;
};
export const DOMAIN = 'calismakocu-test.dev';
export const testEmail = (kind = 'test') => `${kind}-${randomBytes(4).toString('hex')}@${DOMAIN}`;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const b64url = (b) => b.toString('base64url');

// a seed user and group; returns the invite code the app accepts (<group>.<secret>.<token>)
export function seedGroup() {
  const uid = randomUUID(), gid = randomUUID(), secret = b64url(randomBytes(16)), tok = b64url(randomBytes(9));
  sql(`insert into auth.users (instance_id, id, aud, role, email, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
       values ('00000000-0000-0000-0000-000000000000', '${uid}', 'authenticated', 'authenticated', '${testEmail('seed')}', now(), now(), '{}', '{}');
       insert into public.groups (id, owner, name_enc, join_hash) values ('${gid}', '${uid}', 'e1:seed', '${sha(sha(`${secret}:${tok}`))}');`);
  return { uid, gid, code: `${gid}.${secret}.${tok}`, remove: () => sql(`delete from auth.users where id = '${uid}'`) };
}

// what is left of test accounts (users, vault rows, groups, files)
export const leftovers = () => sql(`
  with u as (select id from auth.users where email like '%@${DOMAIN}')
  select (select count(*) from u) as users,
         (select count(*) from public.vault where user_id in (select id from u)) as rows,
         (select count(*) from public.groups where owner in (select id from u)) as groups,
         (select count(*) from storage.objects o where o.bucket_id = 'photos' and (o.owner_id in (select id::text from u)
            or o.owner_id not in (select id::text from auth.users))) as files`)[0];
