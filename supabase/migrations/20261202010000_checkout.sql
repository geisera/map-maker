-- Phase 4 checkout: approved print proofs, price quotes and pending orders.
-- Proofs and quotes are immutable once written. Amounts are integer minor units (cents).

create table public.map_proofs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.map_projects (id) on delete cascade,
  version_id uuid not null references public.map_versions (id) on delete restrict,
  output_sha256 text not null check (output_sha256 ~ '^[0-9a-f]{64}$'),
  product text not null,
  size text not null,
  sku text not null,
  attributes jsonb not null,
  transform jsonb not null,
  approved_at timestamptz not null default now()
);
create index map_proofs_project_idx on public.map_proofs (project_id, approved_at desc);

create table public.map_quotes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.map_projects (id) on delete cascade,
  proof_id uuid not null references public.map_proofs (id) on delete restrict,
  copies integer not null check (copies between 1 and 10),
  shipping_method text not null check (shipping_method in ('Budget', 'Standard', 'Express')),
  destination_country text not null check (destination_country = 'US'),
  currency text not null check (currency = 'USD'),
  unit_cost_cents integer not null check (unit_cost_cents >= 0),
  shipping_cost_cents integer not null check (shipping_cost_cents >= 0),
  unit_markup_cents integer not null check (unit_markup_cents >= 0),
  unit_price_cents integer not null check (unit_price_cents = unit_cost_cents + unit_markup_cents),
  shipping_price_cents integer not null check (shipping_price_cents = shipping_cost_cents),
  total_cents integer not null check (total_cents = unit_price_cents * copies + shipping_price_cents),
  supplier_quote jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index map_quotes_proof_idx on public.map_quotes (proof_id);

create table public.map_orders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.map_projects (id) on delete restrict,
  quote_id uuid not null unique references public.map_quotes (id) on delete restrict,
  proof_id uuid not null references public.map_proofs (id) on delete restrict,
  merchant_reference text not null unique,
  status text not null check (status in ('pending_payment', 'paid', 'cancelled', 'expired')),
  currency text not null,
  total_cents integer not null check (total_cents > 0),
  stripe_session_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Approved proofs and issued quotes never change.
create function public.reject_change() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% rows are immutable', tg_table_name;
end;
$$;
create trigger map_proofs_immutable before update on public.map_proofs for each row execute function public.reject_change();
create trigger map_quotes_immutable before update on public.map_quotes for each row execute function public.reject_change();

alter table public.map_proofs enable row level security;
alter table public.map_quotes enable row level security;
alter table public.map_orders enable row level security;
revoke all on public.map_proofs, public.map_quotes, public.map_orders from public, anon, authenticated;
grant select, insert on public.map_proofs, public.map_quotes to service_role;
grant select, insert, update on public.map_orders to service_role;

-- Records an approved proof for a version the session owns. The version must have passed the
-- customer's place-name check, and the proof binds the hash of that version's stored image.
create function public.approve_map_proof(
  p_session text, p_project uuid, p_version uuid, p_product text, p_size text, p_sku text,
  p_attributes jsonb, p_transform jsonb
) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  sha text;
  reviewed boolean;
  proof uuid;
begin
  perform 1 from public.map_projects where id = p_project and owner_session = p_session;
  if not found then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  select a.sha256, v.labels_reviewed into sha, reviewed
  from public.map_versions v join public.map_assets a on a.id = v.asset_id
  where v.id = p_version and v.project_id = p_project;
  if not found then
    raise exception 'version not found' using errcode = 'P0002';
  end if;
  if not reviewed then
    raise exception 'place names not reviewed' using errcode = 'MMLBL';
  end if;
  insert into public.map_proofs (project_id, version_id, output_sha256, product, size, sku, attributes, transform)
  values (p_project, p_version, sha, p_product, p_size, p_sku, p_attributes, p_transform)
  returning id into proof;
  return proof;
end;
$$;

-- Starts (or returns) the order for a quote the session owns, while the quote is still valid.
create function public.open_map_order(p_session text, p_quote uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  quote public.map_quotes;
  existing uuid;
  order_id uuid;
begin
  select q.* into quote from public.map_quotes q
  join public.map_projects p on p.id = q.project_id
  where q.id = p_quote and p.owner_session = p_session;
  if not found then
    raise exception 'quote not found' using errcode = 'P0002';
  end if;
  select id into existing from public.map_orders where quote_id = p_quote;
  if found then
    return existing;
  end if;
  if quote.expires_at < now() then
    raise exception 'quote expired' using errcode = 'MMEXP';
  end if;
  order_id := gen_random_uuid();
  insert into public.map_orders (id, project_id, quote_id, proof_id, merchant_reference, status, currency, total_cents)
  values (order_id, quote.project_id, quote.id, quote.proof_id, 'MMA-' || upper(substr(replace(order_id::text, '-', ''), 1, 12)),
    'pending_payment', quote.currency, quote.total_cents);
  return order_id;
end;
$$;

revoke all on function public.reject_change() from public, anon, authenticated;
revoke all on function public.approve_map_proof(text, uuid, uuid, text, text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.open_map_order(text, uuid) from public, anon, authenticated;
grant execute on function public.approve_map_proof(text, uuid, uuid, text, text, text, jsonb, jsonb) to service_role;
grant execute on function public.open_map_order(text, uuid) to service_role;
