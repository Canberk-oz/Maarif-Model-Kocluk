-- Çalışma Koçu: database setup for syncing between devices (see docs/ESITLEME.md).
-- Run once: Supabase → SQL Editor → New query → paste all of this → Run. Running it again is harmless.
--
-- What is stored: one row per account with the app's data, and photos of wrong questions.
-- Both are encrypted on the device before upload, so this database only ever holds unreadable bytes.
-- Every rule below limits a signed-in user to their own row and their own photo folder.

-- 1. the encrypted data, one row per user
create table if not exists public.vault (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  rev bigint not null default 1,          -- goes up by one on every save; two devices can't overwrite each other
  data text not null,                     -- encrypted (AES-GCM) on the device
  updated_at timestamptz not null default now()
);
alter table public.vault drop constraint if exists vault_size;
alter table public.vault add constraint vault_size check (length(data) < 5000000);

alter table public.vault enable row level security;
drop policy if exists "vault: own row" on public.vault;
create policy "vault: own row" on public.vault for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
revoke all on public.vault from anon, authenticated;
grant select, insert, update, delete on public.vault to authenticated;

-- 2. encrypted photos: private bucket, files under <user id>/
insert into storage.buckets (id, name, public, file_size_limit)
values ('photos', 'photos', false, 2097152)
on conflict (id) do update set public = false, file_size_limit = 2097152;

drop policy if exists "photos: own folder" on storage.objects;
create policy "photos: own folder" on storage.objects for all to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 3. "Bulut hesabını sil": deletes the caller's data and account (the app removes the photos first)
create or replace function public.delete_me() returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.vault where user_id = auth.uid();
  delete from auth.users where id = auth.uid();
end;
$$;
revoke all on function public.delete_me() from public, anon;
grant execute on function public.delete_me() to authenticated;
