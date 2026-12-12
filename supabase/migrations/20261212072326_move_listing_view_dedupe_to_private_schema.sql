create table if not exists rentnest_private.listing_view_dedupe (
  listing_id uuid not null references public.listings(id) on delete cascade,
  viewer_key text not null,
  last_viewed_at timestamptz not null default now(),
  primary key (listing_id, viewer_key)
);

alter table rentnest_private.listing_view_dedupe enable row level security;
revoke all on table rentnest_private.listing_view_dedupe from public, anon, authenticated;

drop index if exists public.idx_listing_view_events_anon_hash_time;
alter table public.listing_view_events drop column if exists viewer_ip_hash;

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
  v_viewer_key text;
  v_listing_owner uuid;
begin
  select l.landlord_id
    into v_listing_owner
  from public.listings l
  where l.id = p_listing_id
    and l.status::text = 'approved'
    and l.deleted_at is null
    and not rentnest_private.is_blocked(l.landlord_id)
  for update;

  if not found then
    return;
  end if;

  if v_uid is not null then
    v_viewer_key := 'user:' || v_uid::text;
  else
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
        v_viewer_key := 'ip:' || v_ip_hash;
      end if;
    exception when others then
      v_viewer_key := null;
    end;
  end if;

  if v_viewer_key is null then
    return;
  end if;

  insert into rentnest_private.listing_view_dedupe (listing_id, viewer_key, last_viewed_at)
  values (p_listing_id, v_viewer_key, now())
  on conflict (listing_id, viewer_key) do update
    set last_viewed_at = excluded.last_viewed_at
    where rentnest_private.listing_view_dedupe.last_viewed_at
          < now() - interval '30 minutes';

  if not found then
    return;
  end if;

  update public.listings
  set view_count = view_count + 1
  where id = p_listing_id
    and landlord_id = v_listing_owner;

  if found then
    insert into public.listing_view_events (listing_id, viewer_id, viewer_ip)
    values (p_listing_id, v_uid, null);
  end if;
end;
$function$;
