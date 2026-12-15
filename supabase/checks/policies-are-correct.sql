-- What must be true of public.profiles AND the document bucket after the policy
-- script has run.
--
-- Emits one row per PROBLEM, and nothing at all when the policies are correct.
-- That shape is deliberate: a caller fails on any output, so a query that breaks
-- and returns nothing cannot be mistaken for a pass -- the caller also checks
-- that this file's own self-test row is absent, which only happens if the file
-- ran at all.
--
-- Run by two things, on purpose, so neither can drift from the other:
--   .github/workflows/supabase-policies.yml  against the real Supabase database
--   scripts/verify-rls.mts                   against a disposable one, in CI
--
-- So the assertions used on the live database are executed on every pull
-- request. 001 shipped broken because nothing ever executed it; the same must
-- not be true of the thing that checks it.

with problems as (
  -- The defect 002 exists to fix. A policy on public.profiles that reads
  -- public.profiles re-enters itself, and PostgreSQL raises
  -- "infinite recursion detected in policy for relation profiles" rather than
  -- returning false, so every read fails rather than returning nothing.
  select 'recursive_policy: ' || polname as problem
    from pg_policy
   where polrelid = to_regclass('public.profiles')
     and (coalesce(pg_get_expr(polqual, polrelid), '') ~ 'profiles'
       or coalesce(pg_get_expr(polwithcheck, polrelid), '') ~ 'profiles')

  union all
  -- The policies need both helpers and profile creation needs its trigger function.
  select 'missing_function: ' || expected
    from (values ('public.is_admin()'), ('public.my_role()'), ('public.handle_new_user()')) as f(expected)
   where to_regprocedure(expected) is null

  union all
  -- They are SECURITY DEFINER, so an unauthenticated caller must not be able to
  -- run them. PostgreSQL grants EXECUTE to PUBLIC on a new function and `anon`
  -- holds that right through PUBLIC rather than directly, which is why 002
  -- revokes from PUBLIC. This checks the effect, not the grant: the first draft
  -- of 002 revoked from `anon` and changed nothing.
  select 'callable_by_anon: ' || n.nspname || '.' || p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('is_admin', 'my_role')
     and has_function_privilege('anon', p.oid, 'execute')

  union all
  -- Test effective privileges, including PUBLIC and inherited grants.
  select 'signup_trigger_callable_by: ' || r.rolname
    from pg_roles r
   where r.rolname in ('anon', 'authenticated')
     and has_function_privilege(r.oid, to_regprocedure('public.handle_new_user()'), 'execute')

  union all
  -- A signed-in caller must be able to run them, or every policy denies.
  select 'not_callable_by_authenticated: ' || n.nspname || '.' || p.proname
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname in ('is_admin', 'my_role')
     and not has_function_privilege('authenticated', p.oid, 'execute')

  union all
  -- Policies that are not enforced are decoration.
  select 'row_security_disabled_on_profiles'
   where exists (select 1 from pg_class where oid = to_regclass('public.profiles'))
     and not (select relrowsecurity from pg_class where oid = to_regclass('public.profiles'))

  union all
  -- The table itself. Without it nothing above means anything.
  select 'profiles_table_missing'
   where to_regclass('public.profiles') is null

  union all
  -- ---- 004: where applicants' documents live -----------------------------
  --
  -- Added because this file used to cover public.profiles and the helpers only,
  -- and 004 landed after it was written. A run could therefore report "correct"
  -- while document upload was entirely unconfigured -- which is the same shape
  -- of blind spot that let 001 ship with a recursion nothing executed.
  --
  -- The bucket itself. Without it every upload fails and every operator link is
  -- a 404.
  select 'onboarding_bucket_missing'
   where to_regclass('storage.buckets') is not null
     and not exists (select 1 from storage.buckets where id = 'onboarding-docs')

  union all
  -- The load-bearing line of 004. A public bucket makes every applicant's
  -- identity document readable by anyone who can guess a uuid.
  select 'onboarding_bucket_is_public'
   where exists (select 1 from storage.buckets where id = 'onboarding-docs' and public)

  union all
  -- Policies are what stop one applicant reading another's ID. Named
  -- individually so the answer says which one is absent.
  select 'onboarding_policy_missing: ' || wanted
    from (values
      ('onboarding_docs_insert_own'),
      ('onboarding_docs_read_own'),
      ('onboarding_docs_read_operator'),
      ('onboarding_docs_operator_removes')
    ) as w(wanted)
   where to_regclass('storage.objects') is not null
     and not exists (
       select 1 from pg_policy
        where polrelid = to_regclass('storage.objects')
          and polname = w.wanted)

  union all
  -- ---- 005: where product photos live -------------------------------------
  --
  -- The inverse of 004's bucket: this one must be public, because customers
  -- read photos with no session. A private one breaks every photo silently --
  -- the page loads and every image 404s -- so it is named here.
  select 'product_images_bucket_missing'
   where to_regclass('storage.buckets') is not null
     and not exists (select 1 from storage.buckets where id = 'product-images')

  union all
  select 'product_images_bucket_not_public'
   where exists (select 1 from storage.buckets where id = 'product-images' and not public)

  union all
  -- The insert policy is what stops one merchant putting a photo into another's
  -- folder, and so onto another's product.
  select 'product_images_policy_missing: ' || wanted
    from (values
      ('product_images_insert_own'),
      ('product_images_read'),
      ('product_images_delete_own'),
      ('product_images_operator_removes')
    ) as w(wanted)
   where to_regclass('storage.objects') is not null
     and not exists (
       select 1 from pg_policy
        where polrelid = to_regclass('storage.objects')
          and polname = w.wanted)

  union all
  -- Unenforced policies on the object table would be decoration, exactly as on
  -- profiles.
  select 'row_security_disabled_on_storage_objects'
   where exists (select 1 from pg_class where oid = to_regclass('storage.objects'))
     and not (select relrowsecurity from pg_class where oid = to_regclass('storage.objects'))

  union all
  -- Storage is supplied by the platform, not by these files. Its absence is a
  -- different fault from a missing policy and is reported as one.
  select 'storage_schema_missing'
   where to_regclass('storage.objects') is null

  union all
  -- Proof this file ran. A caller requires this row and no other, so an empty
  -- result -- from a failed connection, a syntax error swallowed somewhere, or
  -- this file not being found -- reads as a failure rather than a pass.
  select 'ok_marker'
)
select problem from problems order by problem;
