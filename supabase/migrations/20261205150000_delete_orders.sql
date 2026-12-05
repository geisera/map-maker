-- Deleting an order from the admin: only orders that are not a real sale, that is unpaid checkouts
-- (pending, expired or cancelled) and orders paid in Stripe test mode (a cs_test_ checkout session).
-- Its queue entry, events and email records go with it; its print file and packing slip are removed by
-- the caller. Its quote, proof and map stay with the map.
create function public.delete_map_order(p_order uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target public.map_orders;
begin
  select * into target from public.map_orders where id = p_order for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;
  if target.status = 'paid' and coalesce(target.stripe_session_id, '') not like 'cs_test\_%' then
    return jsonb_build_object('result', 'paid');
  end if;
  delete from public.map_fulfilment_queue where order_id = p_order;
  delete from public.map_order_events where order_id = p_order;
  delete from public.map_order_emails where order_id = p_order;
  delete from public.map_orders where id = p_order;
  return jsonb_build_object('result', 'deleted', 'reference', target.merchant_reference, 'printKey', target.print_asset_key);
end;
$$;
revoke all on function public.delete_map_order(uuid) from public, anon, authenticated;
grant execute on function public.delete_map_order(uuid) to service_role;
