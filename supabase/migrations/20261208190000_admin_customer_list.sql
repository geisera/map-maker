-- The admin's list of customer accounts: searchable by email, filtered, sorted and paged in the database.
-- Maps are the saved maps an account owns; orders and spent are its paid orders (by the account's maps or
-- its email), spent including tax and net of refunds. Marketing is the email consent: subscribed, unsubscribed or none.

create index if not exists map_orders_project_status_idx on public.map_orders (project_id, status);

create or replace function public.admin_customers(
  p_search text default null, p_filter text default 'all', p_sort text default 'created', p_desc boolean default true,
  p_limit integer default 25, p_offset integer default 0)
returns table (id uuid, email text, created_at timestamptz, last_sign_in_at timestamptz, maps integer, orders integer,
  spent_cents bigint, last_order_at timestamptz, illustrations_per_day integer, illustrations_unlimited boolean,
  marketing text, total_count bigint)
language sql stable set search_path = '' as $$
  with base as (
    select c.id, c.email, c.created_at, c.last_sign_in_at, c.illustrations_per_day, c.illustrations_unlimited,
      (select count(*)::integer from public.map_projects p where p.owner_user = c.id and p.source_asset_id is not null) as maps,
      paid.orders, paid.spent_cents, paid.last_order_at,
      case when consent.email is null then 'none' when consent.unsubscribed_at is null then 'subscribed' else 'unsubscribed' end as marketing
    from public.map_customers c
    left join public.map_email_consents consent on consent.email = c.email
    cross join lateral (
      select count(*)::integer as orders, coalesce(sum(o.total_cents + o.tax_cents - o.refunded_cents), 0)::bigint as spent_cents,
        max(coalesce(o.paid_at, o.created_at)) as last_order_at
      from public.map_orders o
      where o.status = 'paid' and (lower(o.customer ->> 'email') = c.email
        or o.project_id in (select p.id from public.map_projects p where p.owner_user = c.id))
    ) paid
    where (coalesce(trim(p_search), '') = '' or position(lower(trim(p_search)) in c.email) > 0)
  ),
  filtered as (
    select * from base
    where case p_filter
      when 'allowance' then illustrations_per_day is not null or illustrations_unlimited
      when 'ordered' then orders > 0
      when 'not_ordered' then orders = 0
      when 'subscribed' then marketing = 'subscribed'
      when 'unsubscribed' then marketing = 'unsubscribed'
      else true end
  )
  select f.id, f.email, f.created_at, f.last_sign_in_at, f.maps, f.orders, f.spent_cents, f.last_order_at,
    f.illustrations_per_day, f.illustrations_unlimited, f.marketing, count(*) over () as total_count
  from filtered f
  order by
    case when not p_desc and p_sort = 'email' then f.email end asc,
    case when p_desc and p_sort = 'email' then f.email end desc,
    case when not p_desc and p_sort = 'created' then f.created_at end asc,
    case when p_desc and p_sort = 'created' then f.created_at end desc,
    case when not p_desc and p_sort = 'last_sign_in' then f.last_sign_in_at end asc nulls first,
    case when p_desc and p_sort = 'last_sign_in' then f.last_sign_in_at end desc nulls last,
    case when not p_desc and p_sort = 'maps' then f.maps end asc,
    case when p_desc and p_sort = 'maps' then f.maps end desc,
    case when not p_desc and p_sort = 'orders' then f.orders end asc,
    case when p_desc and p_sort = 'orders' then f.orders end desc,
    case when not p_desc and p_sort = 'spent' then f.spent_cents end asc,
    case when p_desc and p_sort = 'spent' then f.spent_cents end desc,
    f.created_at desc, f.id
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
$$;
revoke all on function public.admin_customers(text, text, text, boolean, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_customers(text, text, text, boolean, integer, integer) to service_role;
