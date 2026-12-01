-- Illustrations run as background jobs that the customer can cancel (Phase 3).
-- A job keeps the project revision, prompt, input asset and lettering it was started with.

alter table public.map_assets drop constraint map_assets_role_check;
alter table public.map_assets add constraint map_assets_role_check check (role in ('source', 'input', 'output'));

create table public.map_generations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.map_projects (id) on delete cascade,
  project_revision integer not null,
  status text not null check (status in ('running', 'succeeded', 'failed', 'cancelled')),
  mode text not null check (mode in ('sketch', 'edit')),
  style text not null,
  directions text not null default '' check (char_length(directions) <= 800),
  personalization jsonb not null,
  prompt text not null,
  input_asset_id uuid not null references public.map_assets (id) on delete cascade,
  parent_version_id uuid references public.map_versions (id) on delete set null,
  version_id uuid references public.map_versions (id) on delete set null,
  error text check (char_length(error) <= 300),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index map_generations_project_idx on public.map_generations (project_id, created_at desc);
-- At most one running job per draft.
create unique index map_generations_one_running_idx on public.map_generations (project_id) where status = 'running';

alter table public.map_generations enable row level security;
revoke all on public.map_generations from public, anon, authenticated;
grant select, insert, update on public.map_generations to service_role;

-- Jobs end within the function's 300-second limit. Older running jobs were cut off by the platform.
create function public.expire_map_generations(p_project uuid)
returns void
language sql
set search_path = ''
as $$
  update public.map_generations
  set status = 'failed', error = 'The illustration did not finish in time.', finished_at = now()
  where project_id = p_project and status = 'running' and created_at < now() - interval '6 minutes';
$$;

-- Starts a job for a draft the session owns. Sketch jobs pass a new input object; edit jobs pass the parent version.
create function public.start_map_generation(
  p_session text, p_project uuid, p_mode text, p_style text, p_directions text, p_personalization jsonb,
  p_prompt text, p_parent uuid, p_input_key text, p_input_bytes integer, p_input_sha256 text
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  revision integer;
  input uuid;
  job uuid;
begin
  select p.revision into revision from public.map_projects p
  where p.id = p_project and p.owner_session = p_session for update;
  if not found then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  perform public.expire_map_generations(p_project);
  if exists (select 1 from public.map_generations where project_id = p_project and status = 'running') then
    raise exception 'generation already running' using errcode = 'MMBSY';
  end if;

  if p_mode = 'edit' then
    select v.asset_id into input from public.map_versions v where v.id = p_parent and v.project_id = p_project;
    if not found then
      raise exception 'parent version not found' using errcode = 'P0002';
    end if;
  else
    insert into public.map_assets (project_id, role, object_key, content_type, byte_size, sha256, moderation)
    values (p_project, 'input', p_input_key, 'image/jpeg', p_input_bytes, p_input_sha256, 'pending')
    returning id into input;
  end if;

  insert into public.map_generations (project_id, project_revision, status, mode, style, directions, personalization, prompt, input_asset_id, parent_version_id)
  values (p_project, revision, 'running', p_mode, p_style, p_directions, p_personalization, p_prompt, input, case when p_mode = 'edit' then p_parent end)
  returning id into job;
  return job;
end;
$$;

-- Stores the moderated output as a version unless the job was cancelled or expired first.
-- Returns the version id, or null when the job is no longer running.
create function public.complete_map_generation(
  p_job uuid, p_object_key text, p_byte_size integer, p_sha256 text
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  job public.map_generations;
  asset uuid;
  version uuid;
begin
  select * into job from public.map_generations where id = p_job for update;
  if not found or job.status <> 'running' then
    return null;
  end if;
  insert into public.map_assets (project_id, role, object_key, content_type, byte_size, sha256, moderation)
  values (job.project_id, 'output', p_object_key, 'image/jpeg', p_byte_size, p_sha256, 'approved')
  returning id into asset;
  insert into public.map_versions (project_id, asset_id, parent_version_id, style, mode, directions, personalization)
  values (job.project_id, asset, job.parent_version_id, job.style, job.mode, job.directions, job.personalization)
  returning id into version;
  update public.map_generations set status = 'succeeded', version_id = version, finished_at = now() where id = p_job;
  update public.map_projects set updated_at = now() where id = job.project_id;
  return version;
end;
$$;

-- Cancels a running job for a draft the session owns. Returns the job's status afterwards.
create function public.cancel_map_generation(p_session text, p_job uuid)
returns text
language plpgsql
set search_path = ''
as $$
declare
  current_status text;
begin
  select g.status into current_status from public.map_generations g
  join public.map_projects p on p.id = g.project_id
  where g.id = p_job and p.owner_session = p_session
  for update of g;
  if not found then
    raise exception 'generation not found' using errcode = 'P0002';
  end if;
  if current_status = 'running' then
    update public.map_generations set status = 'cancelled', finished_at = now() where id = p_job;
    return 'cancelled';
  end if;
  return current_status;
end;
$$;

-- Versions are now written only by complete_map_generation.
drop function public.record_map_version(text, uuid, uuid, text, text, text, jsonb, text, integer, text);

revoke all on function public.expire_map_generations(uuid) from public, anon, authenticated;
revoke all on function public.start_map_generation(text, uuid, text, text, text, jsonb, text, uuid, text, integer, text) from public, anon, authenticated;
revoke all on function public.complete_map_generation(uuid, text, integer, text) from public, anon, authenticated;
revoke all on function public.cancel_map_generation(text, uuid) from public, anon, authenticated;
grant execute on function public.expire_map_generations(uuid) to service_role;
grant execute on function public.start_map_generation(text, uuid, text, text, text, jsonb, text, uuid, text, integer, text) to service_role;
grant execute on function public.complete_map_generation(uuid, text, integer, text) to service_role;
grant execute on function public.cancel_map_generation(text, uuid) to service_role;
