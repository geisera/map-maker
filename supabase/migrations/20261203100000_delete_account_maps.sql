-- Customers can delete maps saved to their account. A map with no orders is deleted with its versions,
-- generations, proofs and quotes, and the Storage keys of its images are returned for the caller to
-- delete. A map that was ordered is kept with the order (sales and tax records) and only removed from the
-- account, so it no longer appears there.

create function public.delete_account_map(p_customer uuid, p_project uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  object_keys text[];
begin
  perform 1 from public.map_projects where id = p_project and owner_user = p_customer for update;
  if not found then return jsonb_build_object('result', 'not_found'); end if;

  if exists (select 1 from public.map_orders where project_id = p_project) then
    update public.map_projects set owner_user = null, owner_session = 'removed:' || gen_random_uuid()::text where id = p_project;
    return jsonb_build_object('result', 'removed');
  end if;

  select coalesce(array_agg(object_key), '{}') into object_keys from public.map_assets where project_id = p_project;
  delete from public.map_quotes where project_id = p_project;
  delete from public.map_proofs where project_id = p_project;
  update public.map_projects set source_asset_id = null where id = p_project;
  delete from public.map_projects where id = p_project;
  return jsonb_build_object('result', 'deleted', 'objectKeys', to_jsonb(object_keys));
end;
$$;

revoke all on function public.delete_account_map(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_account_map(uuid, uuid) to service_role;
