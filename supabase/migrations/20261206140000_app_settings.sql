-- Settings the admin can change without a deploy: the markup added to Prodigi's price of each print, the
-- price of the digital file alone, and the prompt used to illustrate maps (the sketch and edit templates
-- and each style's treatment). A null prompt field means the built-in default (src/lib/settings.ts).
-- Every change keeps the previous values in map_settings_history.

create table public.map_app_settings (
  id smallint primary key default 1 check (id = 1),
  unit_markup_cents integer not null default 1500 check (unit_markup_cents between 0 and 20000),
  digital_price_cents integer not null default 700 check (digital_price_cents between 50 and 50000),
  prompt_sketch text check (prompt_sketch is null or char_length(prompt_sketch) between 1 and 6000),
  prompt_edit text check (prompt_edit is null or char_length(prompt_edit) between 1 and 6000),
  style_treatments jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into public.map_app_settings (id) values (1);

create table public.map_settings_history (
  id bigint generated always as identity primary key,
  changed_at timestamptz not null default now(),
  changed_by text,
  previous jsonb not null
);
create index map_settings_history_changed_idx on public.map_settings_history (changed_at desc);

alter table public.map_app_settings enable row level security;
alter table public.map_settings_history enable row level security;
revoke all on public.map_app_settings, public.map_settings_history from public, anon, authenticated;
grant select, update on public.map_app_settings to service_role;
grant select, insert on public.map_settings_history to service_role;
