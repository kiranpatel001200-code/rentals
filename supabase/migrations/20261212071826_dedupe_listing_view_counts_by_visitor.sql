create or replace function public.increment_listing_view(p_listing_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := (select auth.uid());
  v_headers jsonb;
  v_ip inet;
begin
  -- Supabase Cloudflare supplies this trusted client-IP header to PostgREST.
  -- A visitor should not inflate a listing's counter by repeatedly calling this RPC.
  begin
    v_headers := coalesce(
      nullif(current_setting('request.headers', true), ''),
      '{}'
    )::jsonb;
    v_ip := nullif(v_headers ->> 'cf-connecting-ip', '')::inet;
  exception when others then
    v_ip := null;
  end;

  if v_uid is not null and exists (
    select 1
    from public.listing_view_events e
    where e.listing_id = p_listing_id
      and e.viewer_id = v_uid
      and e.created_at >= now() - interval '30 minutes'
  ) then
    return;
  end if;

  if v_uid is null and v_ip is not null and exists (
    select 1
    from public.listing_view_events e
    where e.listing_id = p_listing_id
      and e.viewer_id is null
      and e.viewer_ip = v_ip
      and e.created_at >= now() - interval '30 minutes'
  ) then
    return;
  end if;

  update public.listings l
  set view_count = l.view_count + 1
  where l.id = p_listing_id
    and l.status::text = 'approved'
    and l.deleted_at is null
    and not rentnest_private.is_blocked(l.landlord_id);

  if found then
    insert into public.listing_view_events (listing_id, viewer_id, viewer_ip)
    values (p_listing_id, v_uid, v_ip);
  end if;
end;
$function$;
