-- An optional topic chosen on the contact form. 'order' requires an order number (checked by the route and here).
alter table public.map_feedback
  add column category text check (category is null or category in ('general', 'order', 'studio', 'feedback', 'other'));
alter table public.map_feedback
  add constraint map_feedback_order_needs_reference check (category is distinct from 'order' or order_reference is not null);
