-- Only the auth.users trigger creates a profile. API clients need no
-- direct EXECUTE privilege, including grants from Supabase defaults.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
