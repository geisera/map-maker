-- One durable fulfilment request per paid order. Inserted in the payment transaction.
create table public.map_fulfilment_queue (
  order_id uuid primary key references public.map_orders(id),
  queued_at timestamptz not null default now()
);
alter table public.map_fulfilment_queue enable row level security;
revoke all on public.map_fulfilment_queue from public, anon, authenticated;
grant select, insert on public.map_fulfilment_queue to service_role;

create function public.confirm_map_payment(p_order uuid, p_reference text, p_session text,
  p_total integer, p_currency text, p_country text)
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

  if current_status = 'paid' then return false; end if;
  if current_status <> 'pending_payment' then raise exception 'Order closed'; end if;
  update public.map_orders set status = 'paid', updated_at = now() where id = p_order;
  insert into public.map_fulfilment_queue(order_id) values (p_order);
  return true;
end;
$$;

revoke all on function public.confirm_map_payment(uuid,text,text,integer,text,text) from public, anon, authenticated;
grant execute on function public.confirm_map_payment(uuid,text,text,integer,text,text) to service_role;
