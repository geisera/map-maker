-- Daily illustration limits: each illustration or edit reserves one slot before the image service is
-- called. A visitor (an account, or else a browser) gets p_visitor_limit a day and an IP address
-- p_address_limit, counted from midnight in New York. A paid order starts both counts again for that
-- visitor. A slot is handed back when the job fails before the image service charges for it.
-- Replaces the unused reserve_map_generation and map_generation_usage.

drop function if exists public.reserve_map_generation(text);
drop table if exists public.map_generation_usage;

create table public.map_illustration_usage (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  visitor text not null,
  address text not null,
  released_at timestamptz
);
create index map_illustration_usage_visitor_idx on public.map_illustration_usage (visitor, created_at);
create index map_illustration_usage_address_idx on public.map_illustration_usage (address, created_at);
alter table public.map_illustration_usage enable row level security;
revoke all on public.map_illustration_usage from public, anon, authenticated;
grant select, insert, update, delete on public.map_illustration_usage to service_role;

-- Where today's counts start for this visitor: midnight in New York, or their latest paid order since.
create function public.map_illustration_since(p_customer uuid, p_session text)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select greatest(
    (date_trunc('day', now() at time zone 'America/New_York')) at time zone 'America/New_York',
    coalesce((
      select max(e.created_at) from public.map_order_events e
      join public.map_orders o on o.id = e.order_id
      join public.map_projects p on p.id = o.project_id
      where e.kind = 'paid' and o.status = 'paid'
        and ((p_customer is not null and p.owner_user = p_customer) or (p_session is not null and p.owner_session = p_session))
    ), '-infinity'::timestamptz));
$$;

create function public.map_illustration_status(p_visitor text, p_address text, p_customer uuid, p_session text,
  p_visitor_limit integer, p_address_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  since timestamptz := public.map_illustration_since(p_customer, p_session);
  used integer;
  by_address integer;
begin
  select count(*) into used from public.map_illustration_usage
    where visitor = p_visitor and created_at >= since and released_at is null;
  select count(*) into by_address from public.map_illustration_usage
    where address = p_address and created_at >= since and released_at is null;
  return jsonb_build_object(
    'used', used, 'limit', p_visitor_limit, 'remaining', greatest(0, least(p_visitor_limit - used, p_address_limit - by_address)),
    'byAddress', by_address, 'addressLimit', p_address_limit,
    'resetsAt', ((date_trunc('day', now() at time zone 'America/New_York') + interval '1 day') at time zone 'America/New_York'));
end;
$$;

create function public.reserve_map_illustration(p_visitor text, p_address text, p_customer uuid, p_session text,
  p_visitor_limit integer, p_address_limit integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  status jsonb;
  reservation uuid;
begin
  -- One reservation at a time per visitor and per address, so two tabs cannot both take the last slot.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('illustration:' || p_visitor, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('illustration-address:' || p_address, 0));
  status := public.map_illustration_status(p_visitor, p_address, p_customer, p_session, p_visitor_limit, p_address_limit);
  if (status->>'remaining')::integer <= 0 then
    return status || jsonb_build_object('allowed', false,
      'reason', case when (status->>'used')::integer >= p_visitor_limit then 'visitor' else 'address' end);
  end if;
  insert into public.map_illustration_usage (visitor, address) values (p_visitor, p_address) returning id into reservation;
  return status || jsonb_build_object('allowed', true, 'id', reservation,
    'used', (status->>'used')::integer + 1, 'remaining', (status->>'remaining')::integer - 1);
end;
$$;

create function public.release_map_illustration(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  update public.map_illustration_usage set released_at = now() where id = p_id and released_at is null;
$$;

revoke all on function public.map_illustration_since(uuid, text) from public, anon, authenticated;
revoke all on function public.map_illustration_status(text, text, uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.reserve_map_illustration(text, text, uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.release_map_illustration(uuid) from public, anon, authenticated;
grant execute on function public.map_illustration_since(uuid, text) to service_role;
grant execute on function public.map_illustration_status(text, text, uuid, text, integer, integer) to service_role;
grant execute on function public.reserve_map_illustration(text, text, uuid, text, integer, integer) to service_role;
grant execute on function public.release_map_illustration(uuid) to service_role;
