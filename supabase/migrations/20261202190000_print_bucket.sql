-- Print-ready files (up to 7200 × 10800 px for 24 × 36 in) exceed map-assets' 4 MB limit, so they get
-- their own private bucket. 50 MB is the largest single upload Supabase allows on every plan.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('map-prints', 'map-prints', false, 52428800, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
