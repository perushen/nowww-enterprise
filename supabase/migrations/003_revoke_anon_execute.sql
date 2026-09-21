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
