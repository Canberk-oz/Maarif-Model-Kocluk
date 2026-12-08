-- Çalışma Koçu: friend groups, invite-only sign-up and a per-person photo quota.
-- Run after setup.sql (SQL Editor → paste → Run). Running it again is harmless.
--
-- Privacy: group names, member names, questions and answers are encrypted on the devices with a key made
-- from the invite secret, which never reaches the server. The server only stores
--   proof     = sha256(secret + ':join')   (sent when joining; cannot be turned back into the secret)
--   join_hash = sha256(proof)              (stored in groups)
-- Goals store only "done", never a number of questions.

-- ---------- tables ----------
create table if not exists public.groups (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name_enc text not null check (length(name_enc) < 2000),
  join_hash text not null check (length(join_hash) = 64),
  created_at timestamptz not null default now()
);
create table if not exists public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name_enc text not null check (length(name_enc) < 2000),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  week date not null,
  target int not null check (target between 1 and 10000),
  created_at timestamptz not null default now(),
  unique (group_id, week)
);
create table if not exists public.challenge_done (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  done_at timestamptz not null default now(),
  primary key (challenge_id, user_id)
);
create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups (id) on delete cascade,
  author uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body_enc text not null check (length(body_enc) < 20000),
  photo text check (photo is null or length(photo) < 300),   -- storage path of the encrypted photo
  photo_gone boolean not null default false,                -- the photo expired
  status text not null default 'open' check (status in ('open', 'closed')),
  closed_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions (id) on delete cascade,
  group_id uuid not null references public.groups (id) on delete cascade,
  author uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body_enc text not null check (length(body_enc) < 20000),
  photo text check (photo is null or length(photo) < 300),
  photo_gone boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists questions_group on public.questions (group_id, created_at desc);
create index if not exists answers_question on public.answers (question_id, created_at);
create index if not exists group_members_user on public.group_members (user_id);

-- ---------- helpers (security definer, so policies don't recurse) ----------
create or replace function public.is_member(g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members m where m.group_id = g and m.user_id = auth.uid());
$$;
create or replace function public.is_owner(g uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.groups x where x.id = g and x.owner = auth.uid());
$$;
create or replace function public.photo_expired(q uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.questions x where x.id = q and
    ((x.status = 'closed' and x.closed_at < now() - interval '30 days') or x.created_at < now() - interval '60 days'));
$$;
-- bytes of photos uploaded by a user (personal and group)
create or replace function public.photo_bytes(u uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint from storage.objects o
  where o.bucket_id = 'photos' and o.owner_id = u::text;
$$;
create or replace function public.my_photo_bytes() returns bigint
language sql stable security definer set search_path = '' as $$ select public.photo_bytes(auth.uid()); $$;
create or replace function public.uuid_or_null(t text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin return t::uuid; exception when others then return null; end;
$$;

-- ---------- row rules ----------
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_done enable row level security;
alter table public.questions enable row level security;
alter table public.answers enable row level security;

drop policy if exists "groups: members read" on public.groups;
drop policy if exists "groups: owner changes" on public.groups;
drop policy if exists "groups: owner deletes" on public.groups;
create policy "groups: members read" on public.groups for select to authenticated using (public.is_member(id));
create policy "groups: owner changes" on public.groups for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "groups: owner deletes" on public.groups for delete to authenticated using (owner = (select auth.uid()));

drop policy if exists "members: members read" on public.group_members;
drop policy if exists "members: own name" on public.group_members;
drop policy if exists "members: leave or remove" on public.group_members;
create policy "members: members read" on public.group_members for select to authenticated using (public.is_member(group_id));
create policy "members: own name" on public.group_members for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "members: leave or remove" on public.group_members for delete to authenticated
  using (user_id = (select auth.uid()) or public.is_owner(group_id));

drop policy if exists "challenges: members read" on public.challenges;
drop policy if exists "challenges: owner writes" on public.challenges;
create policy "challenges: members read" on public.challenges for select to authenticated using (public.is_member(group_id));
create policy "challenges: owner writes" on public.challenges for all to authenticated using (public.is_owner(group_id)) with check (public.is_owner(group_id));

drop policy if exists "done: members read" on public.challenge_done;
drop policy if exists "done: own row" on public.challenge_done;
drop policy if exists "done: own delete" on public.challenge_done;
create policy "done: members read" on public.challenge_done for select to authenticated using (public.is_member(group_id));
create policy "done: own row" on public.challenge_done for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_member(group_id)
    and exists (select 1 from public.challenges c where c.id = challenge_id and c.group_id = challenge_done.group_id));
create policy "done: own delete" on public.challenge_done for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "questions: members read" on public.questions;
drop policy if exists "questions: members ask" on public.questions;
drop policy if exists "questions: author updates" on public.questions;
drop policy if exists "questions: author deletes" on public.questions;
create policy "questions: members read" on public.questions for select to authenticated using (public.is_member(group_id));
create policy "questions: members ask" on public.questions for insert to authenticated
  with check (author = (select auth.uid()) and public.is_member(group_id));
create policy "questions: author updates" on public.questions for update to authenticated
  using (author = (select auth.uid())) with check (author = (select auth.uid()));
create policy "questions: author deletes" on public.questions for delete to authenticated
  using (author = (select auth.uid()) or public.is_owner(group_id));

drop policy if exists "answers: members read" on public.answers;
drop policy if exists "answers: members answer" on public.answers;
drop policy if exists "answers: author deletes" on public.answers;
create policy "answers: members read" on public.answers for select to authenticated using (public.is_member(group_id));
create policy "answers: members answer" on public.answers for insert to authenticated
  with check (author = (select auth.uid()) and public.is_member(group_id)
    and exists (select 1 from public.questions q where q.id = question_id and q.group_id = answers.group_id and q.status = 'open'));
create policy "answers: author deletes" on public.answers for delete to authenticated
  using (author = (select auth.uid()) or public.is_owner(group_id));

revoke all on public.groups, public.group_members, public.challenges, public.challenge_done, public.questions, public.answers from anon, authenticated;
-- updates are limited to columns, so a row can't be moved to another group
grant select, delete on public.groups to authenticated;
grant update (name_enc, join_hash) on public.groups to authenticated;
grant select, delete on public.group_members to authenticated;
grant update (name_enc) on public.group_members to authenticated;
grant select, insert, update, delete on public.challenges to authenticated;
grant select, insert, delete on public.challenge_done to authenticated;
grant select, insert, delete on public.questions to authenticated;
grant update (body_enc, status, closed_at) on public.questions to authenticated;
grant select, insert, delete on public.answers to authenticated;

-- ---------- functions the app calls ----------
create or replace function public.create_group(p_name_enc text, p_join_hash text, p_member_name_enc text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if (select count(*) from public.groups where owner = auth.uid()) >= 10 then raise exception 'too many groups'; end if;
  insert into public.groups (owner, name_enc, join_hash) values (auth.uid(), p_name_enc, p_join_hash) returning id into g;
  insert into public.group_members (group_id, user_id, name_enc) values (g, auth.uid(), p_member_name_enc);
  return g;
end;
$$;

create or replace function public.join_group(p_group uuid, p_proof text, p_member_name_enc text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from public.groups g where g.id = p_group
                 and g.join_hash = encode(extensions.digest(p_proof, 'sha256'), 'hex')) then
    return false;
  end if;
  if (select count(*) from public.group_members where group_id = p_group) >= 50 then raise exception 'group is full'; end if;
  insert into public.group_members (group_id, user_id, name_enc) values (p_group, auth.uid(), p_member_name_enc)
  on conflict (group_id, user_id) do update set name_enc = excluded.name_enc;
  return true;
end;
$$;

-- a member removes an expired group photo (after deleting the file); anyone in the group may, once it has expired
create or replace function public.mark_photo_gone(p_question uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  select group_id into g from public.questions where id = p_question;
  if g is null or not public.is_member(g) or not public.photo_expired(p_question) then return; end if;
  update public.questions set photo = null, photo_gone = true where id = p_question and photo is not null;
  update public.answers set photo = null, photo_gone = true where question_id = p_question and photo is not null;
end;
$$;

revoke all on function public.create_group(text, text, text), public.join_group(uuid, text, text), public.mark_photo_gone(uuid),
  public.my_photo_bytes(), public.photo_bytes(uuid), public.is_member(uuid), public.is_owner(uuid), public.photo_expired(uuid)
  from public, anon;
grant execute on function public.create_group(text, text, text), public.join_group(uuid, text, text), public.mark_photo_gone(uuid),
  public.my_photo_bytes(), public.is_member(uuid), public.is_owner(uuid), public.photo_expired(uuid) to authenticated;

-- names of files, for deleting an account (own files) and a group (its owner removes everything in it)
create or replace function public.my_photo_names() returns setof text
language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o where o.bucket_id = 'photos' and o.owner_id = auth.uid()::text;
$$;
create or replace function public.group_photo_names(p_group uuid) returns setof text
language sql stable security definer set search_path = '' as $$
  select o.name from storage.objects o where o.bucket_id = 'photos' and public.is_owner(p_group) and o.name like 'g/' || p_group::text || '/%';
$$;
revoke all on function public.my_photo_names(), public.group_photo_names(uuid) from public, anon;
grant execute on function public.my_photo_names(), public.group_photo_names(uuid) to authenticated;

-- ---------- photos: own folder <uid>/..., group folder g/<group>/q/<question>_<hash> and g/<group>/a/<question>/<answer>_<hash> ----------
-- 150 MB per person (personal and group photos together), checked before each upload
create or replace function public.can_delete_group_photo(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  with p as (select public.uuid_or_null(split_part(p_name, '/', 2)) as g, split_part(p_name, '/', 3) as kind,
                    public.uuid_or_null(case when split_part(p_name, '/', 3) = 'q' then split_part(split_part(p_name, '/', 4), '_', 1)
                                             else split_part(p_name, '/', 4) end) as q)
  select coalesce((select public.is_owner(p.g)
      or exists (select 1 from public.questions x where x.id = p.q and x.group_id = p.g and x.author = auth.uid())
      or (public.is_member(p.g) and public.photo_expired(p.q)) from p), false);
$$;
grant execute on function public.can_delete_group_photo(text) to authenticated;
revoke all on function public.can_delete_group_photo(text) from public, anon;

drop policy if exists "photos: own folder" on storage.objects;
drop policy if exists "photos: read" on storage.objects;
drop policy if exists "photos: upload" on storage.objects;
drop policy if exists "photos: replace" on storage.objects;
drop policy if exists "photos: delete" on storage.objects;
create policy "photos: read" on storage.objects for select to authenticated using (bucket_id = 'photos' and (
  (storage.foldername(name))[1] = (select auth.uid())::text
  or ((storage.foldername(name))[1] = 'g' and public.is_member(public.uuid_or_null((storage.foldername(name))[2])))));
create policy "photos: upload" on storage.objects for insert to authenticated with check (bucket_id = 'photos'
  and public.my_photo_bytes() < 150 * 1024 * 1024 and (
  (storage.foldername(name))[1] = (select auth.uid())::text
  or ((storage.foldername(name))[1] = 'g' and public.is_member(public.uuid_or_null((storage.foldername(name))[2])))));
create policy "photos: replace" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "photos: delete" on storage.objects for delete to authenticated using (bucket_id = 'photos' and (
  (storage.foldername(name))[1] = (select auth.uid())::text
  or ((storage.foldername(name))[1] = 'g' and (owner_id = (select auth.uid())::text or public.can_delete_group_photo(name)))));

-- ---------- invite-only sign-up ----------
-- The app sends invite = '<group id>.<proof>' with the sign-up; without a valid one the account is not created.
create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  code text := coalesce(event -> 'user' -> 'user_metadata' ->> 'invite', event -> 'user' -> 'raw_user_meta_data' ->> 'invite', '');
  g uuid := public.uuid_or_null(split_part(code, '.', 1));
  proof text := split_part(code, '.', 2);
begin
  if g is not null and proof <> '' and exists (select 1 from public.groups x where x.id = g
       and x.join_hash = encode(extensions.digest(proof, 'sha256'), 'hex')) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403,
    'message', case when code = '' then 'Hesap açmak için davet kodu gerekli.' else 'Davet kodu geçersiz.' end));
end;
$$;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
grant usage on schema public to supabase_auth_admin;
revoke all on function public.hook_before_user_created(jsonb) from public, anon, authenticated;

-- ---------- account deletion also removes groups the user owns (their files are deleted by the app first) ----------
create or replace function public.delete_me() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.groups where owner = auth.uid();
  delete from public.vault where user_id = auth.uid();
  delete from auth.users where id = auth.uid();
end;
$$;
revoke all on function public.delete_me() from public, anon;
grant execute on function public.delete_me() to authenticated;
