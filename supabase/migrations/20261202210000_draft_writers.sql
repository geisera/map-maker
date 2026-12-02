-- Draft saves from one browser page can overlap: a save may still be in flight when the page reloads and
-- sends its newest change on the way out. Both carry the same base revision, so the second was refused as
-- a conflict and the newest change was lost. Each page now identifies itself (writer) and numbers its
-- saves (seq): a save from the page that wrote last is applied if it is newer, ignored if it is older,
-- and saves from any other page still need the current revision.

alter table public.map_projects
  add column last_writer uuid,
  add column last_writer_seq bigint not null default 0;

create function public.save_map_draft(p_session text, p_project uuid, p_revision integer, p_writer uuid, p_seq bigint,
  p_style text, p_settings jsonb)
returns text language plpgsql set search_path = '' as $$
declare
  current_revision integer;
  writer uuid;
  writer_seq bigint;
begin
  select revision, last_writer, last_writer_seq into current_revision, writer, writer_seq
  from public.map_projects where id = p_project and owner_session = p_session and source_asset_id is not null
  for update;
  if not found then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  if current_revision = p_revision or (p_writer is not null and writer = p_writer and writer_seq < p_seq) then
    update public.map_projects
    set style = p_style, settings = p_settings, revision = current_revision + 1,
        last_writer = p_writer, last_writer_seq = coalesce(p_seq, 0), updated_at = now()
    where id = p_project;
    return 'saved';
  end if;
  -- An older save from the page that already saved something newer.
  if p_writer is not null and writer = p_writer then return 'stale'; end if;
  return 'conflict';
end;
$$;

revoke all on function public.save_map_draft(text, uuid, integer, uuid, bigint, text, jsonb) from public, anon, authenticated;
grant execute on function public.save_map_draft(text, uuid, integer, uuid, bigint, text, jsonb) to service_role;
