-- Discount codes: Stripe promotion codes the customer types in the studio. The code is checked before
-- checkout and applied to the Stripe Checkout Session; the discount comes off the prints only, never
-- shipping. Paid orders record the code and the discount, and total_cents becomes the pre-tax amount
-- actually paid (the quote total less the discount).

alter table public.map_orders
  add column discount_cents integer not null default 0 check (discount_cents >= 0),
  add column promotion_code text check (promotion_code is null or char_length(promotion_code) <= 64),
  add column stripe_promotion_code text;

-- Code checks from the studio, to slow down guessing: a few per visitor per hour.
create table public.map_discount_checks (
  id bigint generated always as identity primary key,
  client_hash text not null,
  created_at timestamptz not null default now()
);
create index map_discount_checks_client_idx on public.map_discount_checks (client_hash, created_at desc);
alter table public.map_discount_checks enable row level security;
revoke all on public.map_discount_checks from public, anon, authenticated;
grant select, insert, delete on public.map_discount_checks to service_role;

-- Payment confirmation with a discount: p_total is the pre-tax amount paid and p_discount what the code
-- took off. Together they must equal the quote, and the discount can't exceed the prints' price
-- (shipping is never discounted). The eight-argument version stays for deployments that have not
-- shipped this yet.
create function public.confirm_map_payment(p_order uuid, p_reference text, p_session text,
  p_total integer, p_currency text, p_country text, p_customer jsonb, p_tax integer, p_discount integer)
returns boolean language plpgsql set search_path = '' as $$
declare
  current_status text;
begin
  if p_tax is null or p_tax < 0 then raise exception 'Invalid tax'; end if;
  if p_discount is null or p_discount < 0 then raise exception 'Invalid discount'; end if;
  select o.status into strict current_status
  from public.map_orders o join public.map_quotes q on q.id = o.quote_id
  where o.id = p_order and o.merchant_reference = p_reference and o.stripe_session_id = p_session
    and o.total_cents + o.discount_cents = q.total_cents and q.total_cents = p_total + p_discount
    and p_discount <= q.copies * q.unit_price_cents
    and o.currency = p_currency and q.currency = p_currency and q.destination_country = p_country
  for update of o;

  if current_status = 'paid' then
    update public.map_orders set customer = coalesce(customer, p_customer) where id = p_order;
    return false;
  end if;
  if current_status <> 'pending_payment' then raise exception 'Order closed'; end if;
  update public.map_orders
  set status = 'paid', customer = p_customer, tax_cents = p_tax, total_cents = p_total, discount_cents = p_discount,
      fulfilment_status = 'queued', fulfilment_updated_at = now(), updated_at = now()
  where id = p_order;
  insert into public.map_fulfilment_queue (order_id) values (p_order) on conflict (order_id) do nothing;
  insert into public.map_order_events (order_id, kind, detail)
  values (p_order, 'paid', jsonb_build_object('stripe_session', p_session, 'taxCents', p_tax, 'discountCents', p_discount)
    || case when p_discount > 0 then jsonb_build_object('promotionCode', (select promotion_code from public.map_orders where id = p_order)) else '{}'::jsonb end);
  return true;
end;
$$;

revoke all on function public.confirm_map_payment(uuid, text, text, integer, text, text, jsonb, integer, integer) from public, anon, authenticated;
grant execute on function public.confirm_map_payment(uuid, text, text, integer, text, text, jsonb, integer, integer) to service_role;
