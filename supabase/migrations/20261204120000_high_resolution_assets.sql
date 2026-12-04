-- Illustrations are now generated at up to 3504 × 2336 px, so a finished map can be larger than 4 MB.
-- Raise the stored-asset limit and the map-assets bucket to 20 MB (uploaded sketches stay capped at 4 MB in the app).
alter table public.map_assets drop constraint map_assets_byte_size_check;
alter table public.map_assets add constraint map_assets_byte_size_check check (byte_size > 0 and byte_size <= 20000000);
update storage.buckets set file_size_limit = 20000000 where id = 'map-assets';
