-- Drafts are kept for 30 days after they last changed (see the privacy page). purge_map_drafts deletes
-- expired drafts that have no orders, with their versions, generations, proofs and quotes, and returns
-- the Storage keys of their images for the caller to delete. Drafts with orders are kept with the order.
-- Security definer: the service role may only insert into proofs and quotes, never delete them directly.

create function public.purge_map_drafts(p_before timestamptz, p_limit integer default 100)
returns setof text language plpgsql security definer set search_path = '' as $$
declare
  expired uuid[];
  object_keys text[];
begin
  select coalesce(array_agg(id), '{}') into expired from (
    select p.id from public.map_projects p
    where p.updated_at < p_before
      and not exists (select 1 from public.map_orders o where o.project_id = p.id)
    order by p.updated_at
    limit greatest(1, least(p_limit, 500))
    for update skip locked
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

revoke all on function public.purge_map_drafts(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.purge_map_drafts(timestamptz, integer) to service_role;
