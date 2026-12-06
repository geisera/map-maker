-- Follow-up emails, sent from the marketing subdomain by the daily cron:
--   abandoned_order  an order started (Stripe Checkout opened) and not paid, N days later
--   unfinished_map   a map saved to an account, unchanged and never ordered, N days later
--   review_request   a paid order, N days after it shipped, asking for a review
-- An address may be emailed once it was given to us (saving a map, signing in, or paying) after the terms
-- said so; it can unsubscribe. Each follow-up is sent at most once per map or order (map_followups).
-- Marketing emails must carry a postal address: until the admin sets one, due emails wait as "held".

create table public.map_marketing_settings (
  id smallint primary key default 1 check (id = 1),
  abandoned_order_enabled boolean not null default true,
  abandoned_order_days integer not null default 3 check (abandoned_order_days between 1 and 60),
  unfinished_map_enabled boolean not null default true,
  unfinished_map_days integer not null default 7 check (unfinished_map_days between 1 and 300),
  review_request_enabled boolean not null default true,
  review_request_days integer not null default 14 check (review_request_days between 1 and 90),
  postal_address text check (postal_address is null or char_length(postal_address) between 10 and 300),
  updated_at timestamptz not null default now()
);
insert into public.map_marketing_settings (id) values (1);

create table public.map_email_consents (
  email text primary key check (email = lower(email)),
  source text not null check (source in ('saved_map', 'sign_in', 'order')),
  consented_at timestamptz not null default now(),
  unsubscribed_at timestamptz
);

create table public.map_followups (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('abandoned_order', 'unfinished_map', 'review_request')),
  subject_id uuid not null, -- the map (abandoned_order, unfinished_map) or the order (review_request)
  email text not null,
  status text not null check (status in ('held', 'sent', 'skipped', 'failed')),
  detail text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (kind, subject_id)
);
create index map_followups_created_idx on public.map_followups (created_at desc);

create table public.map_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.map_orders (id) on delete cascade,
  thumbs_up boolean not null,
  name text check (name is null or char_length(name) between 1 and 80),
  comment text check (comment is null or char_length(comment) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index map_reviews_created_idx on public.map_reviews (created_at desc);

alter table public.map_marketing_settings enable row level security;
alter table public.map_email_consents enable row level security;
alter table public.map_followups enable row level security;
alter table public.map_reviews enable row level security;
revoke all on public.map_marketing_settings, public.map_email_consents, public.map_followups, public.map_reviews from public, anon, authenticated;
grant select, update on public.map_marketing_settings to service_role;
grant select, insert, update on public.map_email_consents, public.map_followups, public.map_reviews to service_role;

-- Records that an address agreed to our emails by giving it to us. An address that unsubscribed stays
-- unsubscribed.
create function public.record_email_consent(p_email text, p_source text)
returns void language sql set search_path = '' as $$
  insert into public.map_email_consents (email, source) values (lower(p_email), p_source)
  on conflict (email) do nothing;
$$;
revoke all on function public.record_email_consent(text, text) from public, anon, authenticated;
grant execute on function public.record_email_consent(text, text) to service_role;

-- Follow-ups due now that may be emailed (consented, not unsubscribed) and were not sent or skipped yet.
-- Held ones come back while they are still due, so they send once the postal address is set.
create function public.due_followups(p_now timestamptz default now(), p_limit integer default 100)
returns table (kind text, subject_id uuid, email text, title text, order_id uuid)
language sql stable set search_path = '' as $$
  with settings as (select * from public.map_marketing_settings where id = 1),
  candidates as (
    -- Checkout opened and not paid: the latest such order per map, when nothing on the map was paid since.
    select distinct on (o.project_id) 'abandoned_order'::text as kind, o.project_id as subject_id, c.email,
      p.settings->'personalization'->>'title' as title, o.id as order_id
    from public.map_orders o
    join public.map_projects p on p.id = o.project_id
    join public.map_customers c on c.id = p.owner_user
    cross join settings s
    where s.abandoned_order_enabled and o.status = 'pending_payment' and o.stripe_session_id is not null
      and o.created_at <= p_now - make_interval(days => s.abandoned_order_days)
      and not exists (select 1 from public.map_orders paid where paid.project_id = o.project_id and paid.status = 'paid')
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
    and f.status in ('sent', 'skipped'))
  order by 1, 2
  limit p_limit;
$$;
revoke all on function public.due_followups(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.due_followups(timestamptz, integer) to service_role;
