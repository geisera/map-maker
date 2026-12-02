-- US sales tax through Stripe Tax. The quote and order total stay pre-tax (what Prodigi's cost and the
-- markup add up to); Stripe adds tax at checkout once it knows the delivery address, and the tax collected
-- is recorded on the order.

alter table public.map_orders add column tax_cents integer not null default 0 check (tax_cents >= 0);

-- Payment confirmation with tax: p_total is the pre-tax amount and must match the order and quote.
-- The six- and seven-argument versions stay for deployments that have not shipped this yet.
create function public.confirm_map_payment(p_order uuid, p_reference text, p_session text,
  p_total integer, p_currency text, p_country text, p_customer jsonb, p_tax integer)
returns boolean language plpgsql set search_path = '' as $$
declare
  current_status text;
begin
  if p_tax is null or p_tax < 0 then raise exception 'Invalid tax'; end if;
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
  set status = 'paid', customer = p_customer, tax_cents = p_tax, fulfilment_status = 'queued',
      fulfilment_updated_at = now(), updated_at = now()
  where id = p_order;
  insert into public.map_fulfilment_queue (order_id) values (p_order) on conflict (order_id) do nothing;
  insert into public.map_order_events (order_id, kind, detail)
  values (p_order, 'paid', jsonb_build_object('stripe_session', p_session, 'taxCents', p_tax));
  return true;
end;
$$;

revoke all on function public.confirm_map_payment(uuid, text, text, integer, text, text, jsonb, integer) from public, anon, authenticated;
grant execute on function public.confirm_map_payment(uuid, text, text, integer, text, text, jsonb, integer) to service_role;
