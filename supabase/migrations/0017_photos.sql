-- Migration 0017: photos in the cloud (docs/PRODUCT_PLAN.md, Deferred: photos in backups and
-- cloud).
--
-- A photo is a blob and travels outside the row: a Supabase Storage bucket `photos`, one
-- object per animal at `<farm id>/<animal id>`. The row carries only when the photo was last
-- set or cleared (animals.photo_at, an ISO string like the other dates, not money), which is
-- how a phone knows it holds an older copy and fetches the new one. Any member of the farm may
-- read a photo; only its owners may write one, which is who may edit an animal anyway.
--
-- The bucket and its policies exist only where Supabase's storage schema does; the PGlite tests
-- have no storage and skip them. Idempotent.

alter table public.animals add column if not exists photo_at text;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public) values ('photos', 'photos', false) on conflict (id) do nothing;

    drop policy if exists "photos: members read" on storage.objects;
    create policy "photos: members read" on storage.objects for select to authenticated
      using (bucket_id = 'photos' and public.my_role(split_part(name, '/', 1)) is not null);

    drop policy if exists "photos: owners add" on storage.objects;
    create policy "photos: owners add" on storage.objects for insert to authenticated
      with check (bucket_id = 'photos' and public.my_role(split_part(name, '/', 1)) = 'owner');

    drop policy if exists "photos: owners replace" on storage.objects;
    create policy "photos: owners replace" on storage.objects for update to authenticated
      using (bucket_id = 'photos' and public.my_role(split_part(name, '/', 1)) = 'owner')
      with check (bucket_id = 'photos' and public.my_role(split_part(name, '/', 1)) = 'owner');

    drop policy if exists "photos: owners remove" on storage.objects;
    create policy "photos: owners remove" on storage.objects for delete to authenticated
      using (bucket_id = 'photos' and public.my_role(split_part(name, '/', 1)) = 'owner');
  end if;
end $$;
