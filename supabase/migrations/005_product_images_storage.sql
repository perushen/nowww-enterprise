-- nowww · A public place for product photos
--
-- Creates the bucket merchants' product photos live in, and the policies that
-- decide who may put one there. Idempotent, like the rest of these files.
--
-- WHY A BUCKET AND NOT A URL FIELD. `Product.imageUrl` could hold any address,
-- and until now only seed scripts wrote it. Letting a merchant type one would
-- make every customer's browser fetch an image from wherever that merchant
-- pointed it: a tracking pixel, a host that later serves something else, or a
-- page that logs who looked. A photo NOWWW stores is a photo NOWWW can vouch
-- for, so the application only ever writes an imageUrl it built itself, for an
-- object in this bucket, under the merchant's own folder.
--
-- PUBLIC, UNLIKE 004. A product photo is shown to anyone browsing the shop, so
-- it is read through Supabase's public object URL with no session at all. The
-- onboarding bucket is private because it holds identity documents; nothing in
-- this bucket is meant to be private, and nothing private should go in it.
--
-- THE PREFIX IS THE SUPABASE USER ID, as in 004, for the same reason: it is the
-- only identity `auth.uid()` can compare against. Paths are
-- `<supabase auth uid>/<product id>/<uuid>.<ext>`.
--
-- A merchant may add photos under their own folder and remove them. Unlike an
-- identity document a photo is not evidence, so removing one is allowed; there
-- is still no update policy, because a replacement is a new object at a new
-- path and a cached URL should never start showing a different picture.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'product-images',
  'product-images',
  true,
  5242880,
  array['image/jpeg','image/png','image/webp']
)
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- The mime list is enforced by storage itself, not only by our route, so a
-- client that skips the route still cannot store an SVG -- which can carry
-- script, and which every customer's browser would render. HEIC is absent,
-- unlike 004: browsers cannot display it, and the merchant page re-encodes
-- every photo to WebP or JPEG before upload anyway.

drop policy if exists "product_images_insert_own" on storage.objects;
create policy "product_images_insert_own"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "product_images_read" on storage.objects;
create policy "product_images_read"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'product-images');

drop policy if exists "product_images_delete_own" on storage.objects;
create policy "product_images_delete_own"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'product-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "product_images_operator_removes" on storage.objects;
create policy "product_images_operator_removes"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'product-images' and public.is_admin());

-- Read is open because the bucket is public: the public URL bypasses policies
-- entirely, so a narrower select policy would protect nothing and would only
-- stop the application's existence check from seeing a photo it just stored.
