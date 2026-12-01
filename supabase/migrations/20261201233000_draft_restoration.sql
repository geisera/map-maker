-- Server-side drafts owned by an anonymous browser session (Phase 3).
-- A user owner is reserved for Phase 6 magic-link ownership transfer.

alter table public.map_projects
  alter column rights_version drop not null,
  alter column rights_confirmed_at drop not null,
  alter column rights_confirmed_at drop default,
  add column owner_session text,
  add column owner_user uuid,
  add column title text not null default '' check (char_length(title) <= 200),
  add column settings jsonb not null default '{}'::jsonb,
  add column revision integer not null default 1 check (revision > 0),
  add column source_asset_id uuid,
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now();

create index map_projects_owner_session_idx
  on public.map_projects (owner_session, updated_at desc)
  where owner_session is not null;

create table public.map_assets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.map_projects (id) on delete cascade,
  role text not null check (role in ('source', 'output')),
  object_key text not null unique,
  content_type text not null check (content_type = 'image/jpeg'),
  byte_size integer not null check (byte_size > 0 and byte_size <= 4000000),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  moderation text not null check (moderation in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);
create index map_assets_project_idx on public.map_assets (project_id);

alter table public.map_projects
  add constraint map_projects_source_asset_fk
  foreign key (source_asset_id) references public.map_assets (id) on delete set null;

create table public.map_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.map_projects (id) on delete cascade,
  asset_id uuid not null references public.map_assets (id) on delete cascade,
  parent_version_id uuid references public.map_versions (id) on delete set null,
  style text not null,
  mode text not null check (mode in ('sketch', 'edit')),
  directions text not null default '' check (char_length(directions) <= 800),
  labels_reviewed boolean not null default false,
  created_at timestamptz not null default now()
);
create index map_versions_project_idx on public.map_versions (project_id, created_at);

alter table public.map_assets enable row level security;
alter table public.map_versions enable row level security;
revoke all on public.map_assets, public.map_versions from public, anon, authenticated;
grant select, insert, update, delete on public.map_assets, public.map_versions to service_role;
grant delete on public.map_projects to service_role;

-- Creates a project and its source asset together.
create function public.create_map_project(
  p_project uuid, p_session text, p_title text, p_style text, p_settings jsonb,
  p_object_key text, p_byte_size integer, p_sha256 text
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  project uuid := p_project;
  asset uuid;
begin
  insert into public.map_projects (id, owner_session, title, style, settings)
  values (project, p_session, p_title, p_style, p_settings);
  insert into public.map_assets (project_id, role, object_key, content_type, byte_size, sha256, moderation)
  values (project, 'source', p_object_key, 'image/jpeg', p_byte_size, p_sha256, 'pending')
  returning id into asset;
  update public.map_projects set source_asset_id = asset where id = project;
  return project;
end;
$$;

-- Records a moderated output and its version only when the session owns the project.
create function public.record_map_version(
  p_session text, p_project uuid, p_parent uuid, p_style text, p_mode text, p_directions text,
  p_object_key text, p_byte_size integer, p_sha256 text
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
  insert into public.map_versions (project_id, asset_id, parent_version_id, style, mode, directions)
  values (p_project, asset, p_parent, p_style, p_mode, p_directions)
  returning id into version;
  update public.map_projects set updated_at = now() where id = p_project;
  return version;
end;
$$;

revoke all on function public.create_map_project(uuid, text, text, text, jsonb, text, integer, text) from public, anon, authenticated;
revoke all on function public.record_map_version(text, uuid, uuid, text, text, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.create_map_project(uuid, text, text, text, jsonb, text, integer, text) to service_role;
grant execute on function public.record_map_version(text, uuid, uuid, text, text, text, text, integer, text) to service_role;

-- Private bucket. Only the server (service role) reads or writes objects.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('map-assets', 'map-assets', false, 4000000, array['image/jpeg'])
on conflict (id) do nothing;
