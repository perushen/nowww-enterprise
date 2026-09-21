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
