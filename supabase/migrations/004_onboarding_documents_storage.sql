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
