-- Per-account illustration allowances, set in the admin: a daily number in place of the usual one, or no
-- limit at all. They apply only to a browser signed in to that account (with the emailed code), never to
-- one that only saved a map with the address, so typing someone's email cannot borrow their allowance.

alter table public.map_customers
  add column illustrations_per_day integer check (illustrations_per_day is null or illustrations_per_day between 0 and 1000),
  add column illustrations_unlimited boolean not null default false;

drop function public.reserve_map_illustration(text, text, uuid, text, integer, integer);
drop function public.map_illustration_status(text, text, uuid, text, integer, integer);

-- p_customer: the account the visitor's maps are saved to (for the paid-order reset); p_signed_in: the
-- account the browser is signed in to, whose allowance applies.
create function public.map_illustration_status(p_visitor text, p_address text, p_customer uuid, p_session text,
  p_visitor_limit integer, p_address_limit integer, p_signed_in uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  since timestamptz := public.map_illustration_since(p_customer, p_session);
  per_day integer;
  unlimited boolean := false;
  visitor_limit integer := p_visitor_limit;
  address_limit integer := p_address_limit;
  used integer;
  by_address integer;
begin
  if p_signed_in is not null then
    select c.illustrations_per_day, c.illustrations_unlimited into per_day, unlimited from public.map_customers c where c.id = p_signed_in;
    unlimited := coalesce(unlimited, false);
    -- A larger allowance raises the address's limit by as much, so the account's own use fits.
    if per_day is not null then
      address_limit := p_address_limit + greatest(0, per_day - p_visitor_limit);
      visitor_limit := per_day;
    end if;
  end if;
  select count(*) into used from public.map_illustration_usage
    where visitor = p_visitor and created_at >= since and released_at is null;
  select count(*) into by_address from public.map_illustration_usage
    where address = p_address and created_at >= since and released_at is null;
  return jsonb_build_object(
    'used', used, 'limit', case when unlimited then null else visitor_limit end, 'unlimited', unlimited,
    'remaining', case when unlimited then null else greatest(0, least(visitor_limit - used, address_limit - by_address)) end,
    'byAddress', by_address, 'addressLimit', address_limit,
    'resetsAt', ((date_trunc('day', now() at time zone 'America/New_York') + interval '1 day') at time zone 'America/New_York'));
end;
$$;

create function public.reserve_map_illustration(p_visitor text, p_address text, p_customer uuid, p_session text,
  p_visitor_limit integer, p_address_limit integer, p_signed_in uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  status jsonb;
  reservation uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('illustration:' || p_visitor, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('illustration-address:' || p_address, 0));
  status := public.map_illustration_status(p_visitor, p_address, p_customer, p_session, p_visitor_limit, p_address_limit, p_signed_in);
  if not (status->>'unlimited')::boolean and (status->>'remaining')::integer <= 0 then
    return status || jsonb_build_object('allowed', false,
      'reason', case when (status->>'used')::integer >= (status->>'limit')::integer then 'visitor' else 'address' end);
  end if;
  insert into public.map_illustration_usage (visitor, address) values (p_visitor, p_address) returning id into reservation;
  return status || jsonb_build_object('allowed', true, 'id', reservation, 'used', (status->>'used')::integer + 1,
    'remaining', case when (status->>'unlimited')::boolean then null else (status->>'remaining')::integer - 1 end);
end;
$$;

-- For the admin: today's use and the allowance of one account.
create function public.map_customer_illustrations(p_customer uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'usedToday', (select count(*) from public.map_illustration_usage u
      where u.visitor = 'account:' || p_customer and u.released_at is null
        and u.created_at >= public.map_illustration_since(p_customer, null)),
    'total', (select count(*) from public.map_illustration_usage u where u.visitor = 'account:' || p_customer and u.released_at is null),
    'perDay', c.illustrations_per_day, 'unlimited', c.illustrations_unlimited)
  from public.map_customers c where c.id = p_customer;
$$;

revoke all on function public.map_illustration_status(text, text, uuid, text, integer, integer, uuid) from public, anon, authenticated;
revoke all on function public.reserve_map_illustration(text, text, uuid, text, integer, integer, uuid) from public, anon, authenticated;
revoke all on function public.map_customer_illustrations(uuid) from public, anon, authenticated;
grant execute on function public.map_illustration_status(text, text, uuid, text, integer, integer, uuid) to service_role;
grant execute on function public.reserve_map_illustration(text, text, uuid, text, integer, integer, uuid) to service_role;
grant execute on function public.map_customer_illustrations(uuid) to service_role;
