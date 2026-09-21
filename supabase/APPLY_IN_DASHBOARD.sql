-- nowww · Profiles, row-level security and document storage, as one paste
--
-- GENERATED. Do not edit by hand: this file is exactly the files in
-- supabase/migrations/ concatenated in order, and
-- tests/supabase-apply-file.mts fails if it ever stops being.
--
-- WHY IT EXISTS. This repository holds no credential for the Supabase
-- database, so these are applied by hand in the dashboard SQL editor, or by
-- .github/workflows/supabase-policies.yml. Working out which files a database
-- already has, and pasting the right subset, is a poor thing to ask of someone
-- on a phone. Every statement in every file is idempotent, so running the whole
-- set is safe whether some were applied before or none were, and safe to run
-- twice.
--
-- ONE THING TO KNOW. 001 creates the recursive policies that 002 replaces;
-- 002's create-or-replace re-grants EXECUTE to anon under Supabase's default
-- privileges, which 003 revokes; and 004 depends on public.is_admin() existing.
-- Run the whole script in one go, in this order. Do not run only part of it.
--
-- After it completes, "Success. No rows returned" is the expected result.

-- ======================== 001_profiles_rls.sql ========================
-- nowww · Supabase Auth profiles + RLS
-- Run in Supabase SQL Editor (or supabase db push) when using Supabase Auth.
-- App DB for bookings remains Prisma Postgres; this table syncs identity.

create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text unique,
  full_name text,
  phone text,
  role text not null default 'USER'
    check (role in ('USER', 'VENDOR', 'DRIVER', 'ADMIN')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists profiles_email_idx on public.profiles (email);
create index if not exists profiles_role_idx on public.profiles (role);

-- Auto-create profile on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, phone)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    new.phone
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = coalesce(excluded.full_name, public.profiles.full_name),
        phone = coalesce(excluded.phone, public.profiles.phone),
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- RLS
alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    -- users cannot self-elevate to ADMIN
    and role = (select p.role from public.profiles p where p.id = auth.uid())
  );

drop policy if exists "profiles_admin_select_all" on public.profiles;
create policy "profiles_admin_select_all"
  on public.profiles for select
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'ADMIN'
    )
  );

drop policy if exists "profiles_admin_update_all" on public.profiles;
create policy "profiles_admin_update_all"
  on public.profiles for update
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'ADMIN'
    )
  );

-- Helper for Edge / service role checks
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'ADMIN'
  );
$$;

grant usage on schema public to anon, authenticated;
grant select, update on public.profiles to authenticated;

-- ======================== 002_profiles_rls_recursion_fix.sql ========================
-- nowww · Fix the recursion in the profiles policies
--
-- `001_profiles_rls.sql` is correct in intent and unrunnable in practice. Three
-- of its four policies reach for `public.profiles` from inside a policy that is
-- itself attached to `public.profiles`, so evaluating the policy re-evaluates
-- the policy. PostgreSQL detects it and refuses the whole read:
--
--     ERROR:  infinite recursion detected in policy for relation "profiles"
--
-- Reproduced on PostgreSQL 16 before writing this; `scripts/verify-rls.mts`
-- applies 001 and then this file to a disposable database and asserts the
-- behaviour, so the claim is executed rather than argued.
--
-- The fix is already sitting in 001, unused: `public.is_admin()` is declared
-- SECURITY DEFINER, which runs it as the function's owner. The owner is also
-- the table's owner, and a table owner is not subject to that table's row
-- security, so the lookup inside the function does not re-enter the policy.
-- 001 defines the helper and then inlines the subquery anyway.
--
-- This migration is additive: it creates one new helper and replaces four
-- policies by name. 001 is left exactly as it is, per the repository rule that
-- committed migrations are history. Running this after 001 is safe, and running
-- it twice is safe.
--
-- WHAT THIS DOES NOT CHANGE. The application does not read `public.profiles` at
-- all — authorisation runs through Prisma, where `resolveIdentity` verifies the
-- Supabase token and then reads the role from the Prisma `User` row. So these
-- policies are defence in depth for anything that reaches Supabase directly
-- (the client SDK, the dashboard, a future edge function), not the boundary the
-- API relies on. That boundary is tested in `tests/tenant-isolation.mts`.

-- The self-elevation guard in 001 also recurses: its WITH CHECK compares the
-- incoming role against a SELECT on the same table. Same remedy.
create or replace function public.my_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select p.role from public.profiles p where p.id = auth.uid();
$$;

comment on function public.my_role() is
  'The caller''s own role, read without re-entering row security. Used by the profiles policies; see 002_profiles_rls_recursion_fix.sql.';

-- Recreate the four policies. Each is dropped by the name 001 gave it, so this
-- replaces rather than layers: a stale recursive policy left in place would
-- still fail every read, because policies of the same command are OR-ed and a
-- recursion error is raised rather than returning false.

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    -- Still cannot self-elevate: the role must match what it already is.
    and role = public.my_role()
  );

drop policy if exists "profiles_admin_select_all" on public.profiles;
create policy "profiles_admin_select_all"
  on public.profiles for select
  using (public.is_admin());

drop policy if exists "profiles_admin_update_all" on public.profiles;
create policy "profiles_admin_update_all"
  on public.profiles for update
  using (public.is_admin());

-- `is_admin()` and `my_role()` are SECURITY DEFINER, so they must not be
-- callable in a way that lets the caller change what they mean. search_path is
-- pinned above; the grants below keep them off the pre-sign-in surface.
--
-- It has to be REVOKE ... FROM PUBLIC, not FROM anon. PostgreSQL grants EXECUTE
-- on a new function to PUBLIC by default, and `anon` holds that right through
-- PUBLIC rather than directly, so revoking from `anon` revokes nothing. The
-- first draft of this file did exactly that and the verification script caught
-- it: the helper stayed callable by an unauthenticated caller.
revoke execute on function public.is_admin() from public;
revoke execute on function public.my_role() from public;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.my_role() to authenticated;

-- Supabase's server-side role, when the project has one.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.is_admin() to service_role';
    execute 'grant execute on function public.my_role() to service_role';
  end if;
end $$;

-- ======================== 003_revoke_anon_execute.sql ========================
-- nowww · Take EXECUTE away from `anon` directly, not only through PUBLIC
--
-- 002 revokes EXECUTE on the two SECURITY DEFINER helpers FROM PUBLIC, and on a
-- plain PostgreSQL that is the whole story: EXECUTE is granted to PUBLIC by
-- default, `anon` holds it only through PUBLIC, and revoking from `anon`
-- directly would do nothing. scripts/verify-rls.mts proves exactly that, and it
-- is correct -- about plain PostgreSQL.
--
-- Supabase is not plain PostgreSQL. A Supabase project ships with
--
--     alter default privileges in schema public
--       grant all on functions to anon, authenticated, service_role;
--
-- so every `create or replace function` in 002 hands `anon` its OWN grant, in
-- addition to the one it inherits from PUBLIC. Revoking from PUBLIC leaves that
-- direct grant untouched, and the helpers stay callable before sign-in.
--
-- Found by running the check against the real project rather than trusting the
-- apply: `mode=apply` reported
--
--     callable_by_anon: public.is_admin
--     callable_by_anon: public.my_role
--
-- AFTER applying 001 and 002 cleanly. The apply had worked; the outcome was
-- still wrong.
--
-- Additive, in keeping with the rule that a committed migration is history: 002
-- is left exactly as it is. Safe to run twice, and safe on a database where the
-- grant was never there.
--
-- ORDER MATTERS. This must run after 002, because 002's `create or replace`
-- re-grants under the default privileges above. supabase/APPLY_IN_DASHBOARD.sql
-- and the workflow both apply the files in order.

revoke execute on function public.is_admin() from anon;
revoke execute on function public.my_role() from anon;

-- Belt and braces: PUBLIC again, in case this file is ever applied on its own.
revoke execute on function public.is_admin() from public;
revoke execute on function public.my_role() from public;

-- And the roles that must keep it. A revoke that also silenced a signed-in
-- caller would turn every policy into a denial.
grant execute on function public.is_admin() to authenticated;
grant execute on function public.my_role() to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.is_admin() to service_role';
    execute 'grant execute on function public.my_role() to service_role';
  end if;
end $$;

-- ======================== 004_onboarding_documents_storage.sql ========================
-- nowww · A private place for onboarding documents
--
-- Creates the bucket and the policies that decide who may put a file in it and
-- who may read one. Nothing else in this repository can create a bucket: it is
-- a row in storage.buckets, so it belongs here with the other policy files.
--
-- THE PREFIX IS THE SUPABASE USER ID, NOT THE APPLICATION'S.
--
-- Paths are `<supabase auth uid>/<kind>/<uuid>.<ext>`. The application's own
-- User.id is a cuid and `auth.uid()` is the Supabase uuid, and they are
-- different values for the same person. A policy comparing a path prefix to
-- auth.uid() can only ever match the Supabase one, so lib/onboarding-documents
-- is handed User.supabaseId to build the path. Using the cuid would produce a
-- bucket nobody could read from, including its owner, and the failure would look
-- like a permissions bug rather than the mismatch it is.
--
-- An applicant may add and read their own. They may NOT delete or overwrite:
-- an uploaded document is evidence, a correction is a new upload, and an
-- applicant who could remove one could remove it after approval. Operators read
-- everything and may remove, which is what a POPIA deletion request needs.
--
-- Idempotent, like the rest of these files.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'onboarding-docs',
  'onboarding-docs',
  false,
  10485760,
  array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- `public = false` is the load-bearing line. A public bucket would make every
-- applicant's identity document readable by anyone who could guess a uuid, and
-- the mime list is enforced by storage itself rather than only by our route, so
-- a client that skips the route still cannot store an SVG.

drop policy if exists "onboarding_docs_insert_own" on storage.objects;
create policy "onboarding_docs_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'onboarding-docs'
    -- foldername()[1] is the first path segment. Comparing the whole prefix
    -- rather than using `like` avoids one applicant whose id begins with
    -- another's matching it.
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "onboarding_docs_read_own" on storage.objects;
create policy "onboarding_docs_read_own"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'onboarding-docs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "onboarding_docs_read_operator" on storage.objects;
create policy "onboarding_docs_read_operator"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'onboarding-docs' and public.is_admin());

drop policy if exists "onboarding_docs_operator_removes" on storage.objects;
create policy "onboarding_docs_operator_removes"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'onboarding-docs' and public.is_admin());

-- There is deliberately no update policy and no delete policy for the applicant.
-- Replacing a document in place would destroy the version an operator may
-- already have approved against; a correction is a new upload under a new uuid,
-- and the newest is what the queue shows.

