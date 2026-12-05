-- When each order was paid, for the admin's date ranges, totals and export. Set once, when the order first
-- becomes paid (any code path), and filled in for existing orders from their 'paid' event.
alter table public.map_orders add column paid_at timestamptz;

create function public.set_map_order_paid_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'paid' and new.paid_at is null then new.paid_at := now(); end if;
  return new;
end;
$$;
create trigger map_orders_paid_at before insert or update of status on public.map_orders
  for each row execute function public.set_map_order_paid_at();

update public.map_orders o set paid_at = coalesce(
  (select min(e.created_at) from public.map_order_events e where e.order_id = o.id and e.kind = 'paid'), o.updated_at)
where o.status = 'paid' and o.paid_at is null;

create index map_orders_paid_at_idx on public.map_orders (paid_at desc) where paid_at is not null;
