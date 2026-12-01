create table public.map_projects (
  id uuid primary key,
  style text not null,
  rights_version integer not null check (rights_version = 1),
  rights_confirmed_at timestamptz not null default now()
);
alter table public.map_projects enable row level security;
revoke all on public.map_projects from public, anon, authenticated;
grant select, insert, update on public.map_projects to service_role;
