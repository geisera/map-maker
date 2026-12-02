-- Customer accounts without sign-up, in the pattern of Shopify's customer accounts: an account is an email
-- address. Customers sign in with a one-time code sent to that address; orders placed with the same email
-- belong to the account; drafts are linked when a signed-in browser saves them. No passwords are stored.

create table public.map_customers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);

-- One-time sign-in codes. Only an HMAC of the code is stored; codes expire and allow five attempts.
create table public.map_sign_in_codes (
  id bigint generated always as identity primary key,
  email text not null,
  client_hash text not null,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index map_sign_in_codes_email_idx on public.map_sign_in_codes (email, created_at desc);
create index map_sign_in_codes_client_idx on public.map_sign_in_codes (client_hash, created_at desc);

-- map_projects.owner_user (reserved since draft restoration) now holds the customer who saved the draft.
alter table public.map_projects
  add constraint map_projects_owner_user_fkey foreign key (owner_user) references public.map_customers (id) on delete set null;
create index map_projects_owner_user_idx on public.map_projects (owner_user, updated_at desc) where owner_user is not null;

-- Orders belong to the account with the email they were paid with.
create index map_orders_customer_email_idx on public.map_orders ((lower(customer ->> 'email'))) where customer is not null;

alter table public.map_customers enable row level security;
alter table public.map_sign_in_codes enable row level security;
revoke all on public.map_customers, public.map_sign_in_codes from public, anon, authenticated;
grant select, insert, update, delete on public.map_customers to service_role;
grant select, insert, update, delete on public.map_sign_in_codes to service_role;

-- Finds or creates the account for an email address.
create function public.ensure_map_customer(p_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  customer uuid;
begin
  insert into public.map_customers (email) values (lower(trim(p_email)))
  on conflict (email) do update set email = excluded.email
  returning id into customer;
  return customer;
end;
$$;

-- Checks a sign-in code: the newest unused, unexpired code for the email, with attempts left. Each wrong
-- guess uses an attempt. On success the code is spent, the account is created if needed, and its id returned.
create function public.redeem_map_sign_in_code(p_email text, p_code_hash text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  normalized text := lower(trim(p_email));
  pending public.map_sign_in_codes;
  customer uuid;
begin
  select * into pending from public.map_sign_in_codes
  where email = normalized and used_at is null and expires_at > now() and attempts < 5
  order by created_at desc limit 1
  for update;
  if not found then return null; end if;
  if pending.code_hash <> p_code_hash then
    update public.map_sign_in_codes set attempts = attempts + 1 where id = pending.id;
    return null;
  end if;
  update public.map_sign_in_codes set used_at = now() where id = pending.id;
  customer := public.ensure_map_customer(normalized);
  update public.map_customers set last_sign_in_at = now() where id = customer;
  return customer;
end;
$$;

-- Links every draft this browser owns to the signed-in customer.
create function public.link_map_drafts(p_session text, p_customer uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  linked integer;
begin
  update public.map_projects set owner_user = p_customer
  where owner_session = p_session and (owner_user is null or owner_user = p_customer);
  get diagnostics linked = row_count;
  return linked;
end;
$$;

-- Opens one of the customer's drafts in this browser: the browser takes it over, and it becomes the draft the
-- studio restores (the most recently updated).
create function public.open_map_draft(p_session text, p_customer uuid, p_project uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.map_projects set owner_session = p_session, updated_at = now()
  where id = p_project and owner_user = p_customer and source_asset_id is not null;
  return found;
end;
$$;

-- Retention: drafts saved to an account are kept while the customer has signed in within a year; other
-- drafts are kept for 30 days after they last changed (purge_map_drafts' cutoff).
create or replace function public.purge_map_drafts(p_before timestamptz, p_limit integer default 100)
returns setof text language plpgsql security definer set search_path = '' as $$
declare
  expired uuid[];
  object_keys text[];
begin
  select coalesce(array_agg(id), '{}') into expired from (
    select p.id from public.map_projects p
    left join public.map_customers c on c.id = p.owner_user
    where p.updated_at < p_before
      and not exists (select 1 from public.map_orders o where o.project_id = p.id)
      and (c.id is null or greatest(c.last_sign_in_at, c.created_at, p.updated_at) < now() - interval '365 days')
    order by p.updated_at
    limit greatest(1, least(p_limit, 500))
    for update of p skip locked
  ) due;
  if cardinality(expired) = 0 then return; end if;
  select coalesce(array_agg(object_key), '{}') into object_keys from public.map_assets where project_id = any(expired);
  delete from public.map_quotes where project_id = any(expired);
  delete from public.map_proofs where project_id = any(expired);
  update public.map_projects set source_asset_id = null where id = any(expired);
  delete from public.map_projects where id = any(expired);
  return query select unnest(object_keys);
end;
$$;

revoke all on function public.ensure_map_customer(text) from public, anon, authenticated;
revoke all on function public.redeem_map_sign_in_code(text, text) from public, anon, authenticated;
revoke all on function public.link_map_drafts(text, uuid) from public, anon, authenticated;
revoke all on function public.open_map_draft(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.ensure_map_customer(text) to service_role;
grant execute on function public.redeem_map_sign_in_code(text, text) to service_role;
grant execute on function public.link_map_drafts(text, uuid) to service_role;
grant execute on function public.open_map_draft(text, uuid, uuid) to service_role;
