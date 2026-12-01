-- Record the title and subtitle lettered into each illustration version.

alter table public.map_versions
  add column personalization jsonb not null default '{"title": "", "subtitle": ""}'::jsonb
  check (
    jsonb_typeof(personalization -> 'title') = 'string'
    and jsonb_typeof(personalization -> 'subtitle') = 'string'
    and char_length(personalization ->> 'title') <= 100
    and char_length(personalization ->> 'subtitle') <= 120
  );

drop function public.record_map_version(text, uuid, uuid, text, text, text, text, integer, text);

create function public.record_map_version(
  p_session text, p_project uuid, p_parent uuid, p_style text, p_mode text, p_directions text,
  p_personalization jsonb, p_object_key text, p_byte_size integer, p_sha256 text
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  asset uuid;
  version uuid;
begin
  perform 1 from public.map_projects where id = p_project and owner_session = p_session for update;
  if not found then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  if p_parent is not null and not exists (
    select 1 from public.map_versions where id = p_parent and project_id = p_project
  ) then
    raise exception 'parent version not found' using errcode = 'P0002';
  end if;
  insert into public.map_assets (project_id, role, object_key, content_type, byte_size, sha256, moderation)
  values (p_project, 'output', p_object_key, 'image/jpeg', p_byte_size, p_sha256, 'approved')
  returning id into asset;
  insert into public.map_versions (project_id, asset_id, parent_version_id, style, mode, directions, personalization)
  values (p_project, asset, p_parent, p_style, p_mode, p_directions, p_personalization)
  returning id into version;
  update public.map_projects set updated_at = now() where id = p_project;
  return version;
end;
$$;

revoke all on function public.record_map_version(text, uuid, uuid, text, text, text, jsonb, text, integer, text) from public, anon, authenticated;
grant execute on function public.record_map_version(text, uuid, uuid, text, text, text, jsonb, text, integer, text) to service_role;
