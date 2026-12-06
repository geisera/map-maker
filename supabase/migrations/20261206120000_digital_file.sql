-- The digital file sold without a print: the full-resolution, unmarked map as JPEG and PNG. It is a quote
-- and order like a print's (proof product 'digital', delivery 'Digital', no shipping), paid through Stripe
-- Checkout, and delivered on payment: the order page and account offer the files, and nothing is sent to
-- Prodigi. Buyers may be outside the US, as nothing ships.

alter table public.map_quotes drop constraint map_quotes_shipping_method_check;
alter table public.map_quotes add constraint map_quotes_shipping_method_check
  check (shipping_method in ('Budget', 'Standard', 'Express', 'Digital'));

alter table public.map_orders drop constraint map_orders_fulfilment_status_check;
alter table public.map_orders add constraint map_orders_fulfilment_status_check check (fulfilment_status in (
  'not_started', 'queued', 'on_hold', 'submitted', 'in_production', 'shipped', 'cancelled', 'failed', 'delivered'));

alter table public.map_order_emails drop constraint map_order_emails_kind_check;
alter table public.map_order_emails add constraint map_order_emails_kind_check
  check (kind in ('confirmed', 'shipped', 'problem', 'refunded', 'digital'));

-- Payment confirmation (the nine-argument version, with discounts), now also for digital orders: their
-- buyer's country isn't checked against a delivery address, and they are delivered at once instead of
-- queued for printing.
create or replace function public.confirm_map_payment(p_order uuid, p_reference text, p_session text,
  p_total integer, p_currency text, p_country text, p_customer jsonb, p_tax integer, p_discount integer)
returns boolean language plpgsql set search_path = '' as $$
declare
  current_status text;
  digital boolean;
begin
  if p_tax is null or p_tax < 0 then raise exception 'Invalid tax'; end if;
  if p_discount is null or p_discount < 0 then raise exception 'Invalid discount'; end if;
  select o.status, q.shipping_method = 'Digital' into strict current_status, digital
  from public.map_orders o join public.map_quotes q on q.id = o.quote_id
  where o.id = p_order and o.merchant_reference = p_reference and o.stripe_session_id = p_session
    and o.total_cents + o.discount_cents = q.total_cents and q.total_cents = p_total + p_discount
    and p_discount <= q.copies * q.unit_price_cents
    and o.currency = p_currency and q.currency = p_currency
    and (q.shipping_method = 'Digital' or q.destination_country = p_country)
  for update of o;

  if current_status = 'paid' then
    update public.map_orders set customer = coalesce(customer, p_customer) where id = p_order;
    return false;
  end if;
  if current_status <> 'pending_payment' then raise exception 'Order closed'; end if;
  update public.map_orders
  set status = 'paid', customer = p_customer, tax_cents = p_tax, total_cents = p_total, discount_cents = p_discount,
      fulfilment_status = case when digital then 'delivered' else 'queued' end, fulfilment_updated_at = now(), updated_at = now()
  where id = p_order;
  if not digital then
    insert into public.map_fulfilment_queue (order_id) values (p_order) on conflict (order_id) do nothing;
  end if;
  insert into public.map_order_events (order_id, kind, detail)
  values (p_order, 'paid', jsonb_build_object('stripe_session', p_session, 'taxCents', p_tax, 'discountCents', p_discount)
    || case when p_discount > 0 then jsonb_build_object('promotionCode', (select promotion_code from public.map_orders where id = p_order)) else '{}'::jsonb end
    || case when digital then jsonb_build_object('digital', true) else '{}'::jsonb end);
  return true;
end;
$$;

-- The PNG made from a bought map is kept with the print files.
update storage.buckets set allowed_mime_types = array['image/jpeg', 'image/png'] where id = 'map-prints';
