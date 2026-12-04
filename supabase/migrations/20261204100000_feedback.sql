-- Messages from the contact form (/feedback): questions, help with an order, comments. The packing slip
-- links here. Each message is also emailed to ADMIN_EMAIL with Reply-To set to the sender.
create table public.map_feedback (
  id uuid primary key default gen_random_uuid(),
  name text check (name is null or char_length(name) <= 100),
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  order_reference text check (order_reference is null or order_reference ~ '^MMA-[0-9A-F]{12}$'),
  message text not null check (char_length(message) between 1 and 5000),
  client_hash text not null,
  emailed text not null default 'pending' check (emailed in ('pending', 'sent', 'skipped', 'failed')),
  created_at timestamptz not null default now()
);
create index map_feedback_client_idx on public.map_feedback (client_hash, created_at desc);
create index map_feedback_created_idx on public.map_feedback (created_at desc);

alter table public.map_feedback enable row level security;
revoke all on public.map_feedback from public, anon, authenticated;
grant select, insert, update, delete on public.map_feedback to service_role;
