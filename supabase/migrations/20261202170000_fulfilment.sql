-- Phase 5 fulfilment: the customer and delivery address from Stripe, Prodigi order state, a retrying
-- work queue, an order event log and one record per customer email.

alter table public.map_orders
  add column customer jsonb,
  add column fulfilment_status text not null default 'not_started' check (fulfilment_status in (
    'not_started', 'queued', 'on_hold', 'submitted', 'in_production', 'shipped', 'cancelled', 'failed')),
  add column prodigi_order_id text unique,
  add column print_asset_key text,
  add column shipments jsonb not null default '[]'::jsonb,
  add column fulfilment_updated_at timestamptz;

alter table public.map_fulfilment_queue
  add column attempts integer not null default 0,
  add column next_attempt_at timestamptz not null default now(),
  add column locked_until timestamptz,
  add column last_error text,
  add column done_at timestamptz;
create index map_fulfilment_queue_due_idx on public.map_fulfilment_queue (next_attempt_at) where done_at is null;
grant update on public.map_fulfilment_queue to service_role;

create table public.map_order_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.map_orders (id) on delete restrict,
  kind text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index map_order_events_order_idx on public.map_order_events (order_id, created_at);

-- Each email kind is sent at most once per order; the row is written before sending.
create table public.map_order_emails (
  order_id uuid not null references public.map_orders (id) on delete restrict,
  kind text not null check (kind in ('confirmed', 'shipped', 'problem')),
  status text not null default 'sending' check (status in ('sending', 'sent', 'skipped', 'failed')),
  provider_id text,
  created_at timestamptz not null default now(),
  primary key (order_id, kind)
);

alter table public.map_order_events enable row level security;
alter table public.map_order_emails enable row level security;
revoke all on public.map_order_events, public.map_order_emails from public, anon, authenticated;
grant select, insert on public.map_order_events to service_role;
grant select, insert, update on public.map_order_emails to service_role;

-- Payment confirmation that also records the customer (name, email, phone, delivery address) and
-- queues fulfilment. The six-argument version stays for deployments that have not shipped this yet.
create function public.confirm_map_payment(p_order uuid, p_reference text, p_session text,
  p_total integer, p_currency text, p_country text, p_customer jsonb)
returns boolean language plpgsql set search_path = '' as $$
declare
  current_status text;
begin
  select o.status into strict current_status
  from public.map_orders o join public.map_quotes q on q.id = o.quote_id
  where o.id = p_order and o.merchant_reference = p_reference and o.stripe_session_id = p_session
    and o.total_cents = p_total and q.total_cents = p_total
    and o.currency = p_currency and q.currency = p_currency and q.destination_country = p_country
  for update of o;

  if current_status = 'paid' then
    update public.map_orders set customer = coalesce(customer, p_customer) where id = p_order;
    return false;
  end if;
  if current_status <> 'pending_payment' then raise exception 'Order closed'; end if;
  update public.map_orders
  set status = 'paid', customer = p_customer, fulfilment_status = 'queued', fulfilment_updated_at = now(), updated_at = now()
  where id = p_order;
  insert into public.map_fulfilment_queue (order_id) values (p_order) on conflict (order_id) do nothing;
  insert into public.map_order_events (order_id, kind, detail) values (p_order, 'paid', jsonb_build_object('stripe_session', p_session));
  return true;
end;
$$;

-- Claims due queue entries for ten minutes so that only one worker processes an order at a time.
create function public.claim_map_fulfilment(p_order uuid default null, p_limit integer default 5)
returns setof uuid language plpgsql set search_path = '' as $$
begin
  return query
  with due as (
    select order_id from public.map_fulfilment_queue
    where done_at is null and next_attempt_at <= now() and (locked_until is null or locked_until < now())
      and (p_order is null or order_id = p_order)
    order by next_attempt_at
    limit greatest(1, least(p_limit, 20))
    for update skip locked
  )
  update public.map_fulfilment_queue q
  set locked_until = now() + interval '10 minutes', attempts = q.attempts + 1
  from due where q.order_id = due.order_id
  returning q.order_id;
end;
$$;

revoke all on function public.confirm_map_payment(uuid, text, text, integer, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.claim_map_fulfilment(uuid, integer) from public, anon, authenticated;
grant execute on function public.confirm_map_payment(uuid, text, text, integer, text, text, jsonb) to service_role;
grant execute on function public.claim_map_fulfilment(uuid, integer) to service_role;
