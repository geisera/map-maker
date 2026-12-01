create table public.map_generation_usage (
  day date not null,
  subject text not null,
  requests integer not null,
  primary key (day, subject)
);
alter table public.map_generation_usage enable row level security;

create function public.reserve_map_generation(visitor text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  today date := (now() at time zone 'UTC')::date;
begin
  -- Serialize reservations for this day so both limits are checked together.
  perform pg_catalog.pg_advisory_xact_lock(423641, today - date '2000-01-01');

  if exists (
    select 1 from public.map_generation_usage
    where day = today
      and ((subject = 'global' and requests >= 30)
        or (subject = visitor and requests >= 3))
  ) then
    return false;
  end if;

  insert into public.map_generation_usage as usage (day, subject, requests)
  values (today, 'global', 1), (today, visitor, 1)
  on conflict (day, subject) do update set requests = usage.requests + 1;
  return true;
end;
$$;

revoke all on function public.reserve_map_generation(text) from public, anon, authenticated;
grant execute on function public.reserve_map_generation(text) to service_role;
grant select, insert, update on public.map_generation_usage to service_role;
