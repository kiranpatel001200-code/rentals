alter table public.listing_view_events
  add column if not exists viewer_ip_hash text;

create index if not exists idx_listing_view_events_anon_hash_time
  on public.listing_view_events (listing_id, viewer_ip_hash, created_at desc)
  where viewer_id is null and viewer_ip_hash is not null;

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
  v_ip_hash text;
begin
  -- Use Supabase's trusted client-IP header, but persist only a one-way hash.
  begin
    v_headers := coalesce(
      nullif(current_setting('request.headers', true), ''),
      '{}'
    )::jsonb;
    v_ip := nullif(v_headers ->> 'cf-connecting-ip', '')::inet;
    if v_ip is not null then
      v_ip_hash := encode(
        extensions.digest(convert_to(v_ip::text, 'UTF8'), 'sha256'),
        'hex'
      );
    end if;
  exception when others then
    v_ip_hash := null;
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

  if v_uid is null and v_ip_hash is not null and exists (
    select 1
    from public.listing_view_events e
    where e.listing_id = p_listing_id
      and e.viewer_id is null
      and e.viewer_ip_hash = v_ip_hash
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
    insert into public.listing_view_events (listing_id, viewer_id, viewer_ip, viewer_ip_hash)
    values (p_listing_id, v_uid, null, v_ip_hash);
  end if;
end;
$function$;
