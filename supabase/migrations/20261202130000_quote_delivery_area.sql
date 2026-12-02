-- Prodigi API v5 quotes delivery for an address, so a quote records the ZIP code and state it was priced for.
-- Stripe collects the full address at checkout; fulfilment re-checks the cost for the address entered there.
alter table public.map_quotes
  add column destination_postal_code text check (destination_postal_code ~ '^\d{5}(-\d{4})?$'),
  add column destination_state text check (destination_state ~ '^[A-Z]{2}$');

