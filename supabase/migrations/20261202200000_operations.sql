-- Order operations: refunds and disputes recorded from Stripe, an operator override for a held price
-- rise, admin sign-in throttling, and the refund email.

alter table public.map_orders
  add column refunded_cents integer not null default 0 check (refunded_cents >= 0),
  add column disputed_at timestamptz;

-- Set when an operator releases an order held for a price rise and accepts Prodigi's current price.
alter table public.map_fulfilment_queue
  add column accept_price_rise boolean not null default false;

alter table public.map_order_emails drop constraint map_order_emails_kind_check;
alter table public.map_order_emails add constraint map_order_emails_kind_check
  check (kind in ('confirmed', 'shipped', 'problem', 'refunded'));

-- Failed admin sign-ins, by hashed client address, to throttle password guessing.
create table public.map_admin_logins (
  id bigint generated always as identity primary key,
  client_hash text not null,
  succeeded boolean not null,
  created_at timestamptz not null default now()
);
create index map_admin_logins_recent_idx on public.map_admin_logins (client_hash, created_at desc);
alter table public.map_admin_logins enable row level security;
revoke all on public.map_admin_logins from public, anon, authenticated;
grant select, insert, delete on public.map_admin_logins to service_role;

-- Puts an order back in the fulfilment queue (release from hold, or retry after failure).
create function public.requeue_map_fulfilment(p_order uuid, p_accept_price_rise boolean)
returns boolean language plpgsql set search_path = '' as $$
declare
  current_status text;
begin
  select fulfilment_status into current_status from public.map_orders where id = p_order and status = 'paid' for update;
  if not found or current_status not in ('on_hold', 'failed', 'queued') then return false; end if;
  insert into public.map_fulfilment_queue (order_id) values (p_order) on conflict (order_id) do nothing;
  update public.map_fulfilment_queue
  set done_at = null, locked_until = null, attempts = 0, next_attempt_at = now(), last_error = null,
      accept_price_rise = p_accept_price_rise
  where order_id = p_order;
  update public.map_orders set fulfilment_status = 'queued', fulfilment_updated_at = now(), updated_at = now() where id = p_order;
  return true;
end;
$$;

revoke all on function public.requeue_map_fulfilment(uuid, boolean) from public, anon, authenticated;
grant execute on function public.requeue_map_fulfilment(uuid, boolean) to service_role;
