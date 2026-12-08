-- Abandoned order: now any saved map without a paid order, due N days after the last studio activity on it
-- (the map changed: draft saved, illustrated or edited, lettering, opened on another device; or a checkout
-- started for it). Before, only maps taken to Stripe Checkout, counted from the checkout.
-- Only a paid order stops it. The unfinished-map and review reminders are unchanged.
-- A held reminder that stopped being due is marked skipped; it is no longer final, so a map the customer
-- came back to and left again is reminded once its new wait is over. Each reminder is still sent once.

create or replace function public.due_followups(p_now timestamptz default now(), p_limit integer default 100)
returns table (kind text, subject_id uuid, email text, title text, order_id uuid)
language sql stable set search_path = '' as $$
  with settings as (select * from public.map_marketing_settings where id = 1),
  candidates as (
    -- A saved map with no paid order, N days after its last studio activity. order_id is its latest order, if any.
    select 'abandoned_order'::text as kind, p.id as subject_id, c.email,
      p.settings->'personalization'->>'title' as title,
      (select o.id from public.map_orders o where o.project_id = p.id order by o.created_at desc limit 1) as order_id
    from public.map_projects p
    join public.map_customers c on c.id = p.owner_user
    cross join settings s
    where s.abandoned_order_enabled and p.source_asset_id is not null
      and greatest(p.updated_at, (select max(x.created_at) from public.map_orders x where x.project_id = p.id))
        <= p_now - make_interval(days => s.abandoned_order_days)
      and not exists (select 1 from public.map_orders paid where paid.project_id = p.id and paid.status = 'paid')
    union all
    -- A saved map, unchanged for N days, never taken to checkout.
    select 'unfinished_map', p.id, c.email, p.settings->'personalization'->>'title', null::uuid
    from public.map_projects p
    join public.map_customers c on c.id = p.owner_user
    cross join settings s
    where s.unfinished_map_enabled and p.updated_at <= p_now - make_interval(days => s.unfinished_map_days)
      and not exists (select 1 from public.map_orders o where o.project_id = p.id and (o.status = 'paid' or o.stripe_session_id is not null))
    union all
    -- Shipped N days ago (the first shipment), paid, not refunded, not reviewed yet.
    select 'review_request', o.id, lower(o.customer->>'email'), p.settings->'personalization'->>'title', o.id
    from public.map_orders o
    join public.map_projects p on p.id = o.project_id
    cross join settings s
    where s.review_request_enabled and o.status = 'paid' and o.fulfilment_status = 'shipped' and o.refunded_cents = 0
      and o.customer->>'email' is not null
      and (select min((item->>'dispatchedAt')::timestamptz) from jsonb_array_elements(o.shipments) item where item->>'dispatchedAt' is not null)
        <= p_now - make_interval(days => s.review_request_days)
      and not exists (select 1 from public.map_reviews r where r.order_id = o.id)
  )
  select candidate.kind, candidate.subject_id, lower(candidate.email), candidate.title, candidate.order_id
  from candidates candidate
  join public.map_email_consents consent on consent.email = lower(candidate.email) and consent.unsubscribed_at is null
  where not exists (select 1 from public.map_followups f where f.kind = candidate.kind and f.subject_id = candidate.subject_id
    and f.status = 'sent')
  order by 1, 2
  limit p_limit;
$$;
revoke all on function public.due_followups(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.due_followups(timestamptz, integer) to service_role;
