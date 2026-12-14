-- Deleting a user cascades to the profile, then to listings/contact_passes. Their AFTER DELETE
-- triggers wrote an activity log row for a profile that was already gone, which violated
-- user_activity_logs_user_id_fkey and rolled back the whole account deletion (HTTP 500).
-- Fix: when the profile no longer exists, log with user_id NULL and keep the old id in details.

create or replace function public.log_listing_activity()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_user uuid;
  v_event text;
  v_id uuid;
  v_details jsonb;
begin
  if tg_op = 'DELETE' then
    v_user := old.landlord_id;
    v_id := old.id;
    v_event := 'listing_deleted';
    v_details := jsonb_build_object('title', old.title, 'status', old.status::text);
    if not exists (select 1 from public.profiles p where p.id = v_user) then
      v_details := v_details || jsonb_build_object('former_user_id', v_user);
      v_user := null;
    end if;
    insert into public.user_activity_logs(user_id, event_type, entity_type, entity_id, details)
    values (v_user, v_event, 'listing', v_id, v_details);
    return old;
  elsif tg_op = 'INSERT' then
    v_user := new.landlord_id;
    v_id := new.id;
    v_event := 'listing_created';
    v_details := jsonb_build_object('title', new.title, 'status', new.status::text, 'city', new.city, 'state', new.state);
    insert into public.user_activity_logs(user_id, event_type, entity_type, entity_id, details)
    values (v_user, v_event, 'listing', v_id, v_details);
    return new;
  else
    if row(new.title, new.description, new.monthly_rent, new.status, new.city, new.state,
           new.street_address, new.available_date, new.bedrooms, new.bathrooms)
       is distinct from
       row(old.title, old.description, old.monthly_rent, old.status, old.city, old.state,
           old.street_address, old.available_date, old.bedrooms, old.bathrooms) then
      v_user := new.landlord_id;
      v_id := new.id;
      v_event := case when new.status is distinct from old.status
                      then 'listing_status_changed' else 'listing_updated' end;
      v_details := jsonb_build_object(
        'title', new.title,
        'status', new.status::text,
        'changed_fields', to_jsonb(array_remove(array[
          case when new.title is distinct from old.title then 'title' end,
          case when new.description is distinct from old.description then 'description' end,
          case when new.monthly_rent is distinct from old.monthly_rent then 'monthly_rent' end,
          case when new.status is distinct from old.status then 'status' end,
          case when new.city is distinct from old.city then 'city' end,
          case when new.state is distinct from old.state then 'state' end,
          case when new.street_address is distinct from old.street_address then 'street_address' end,
          case when new.available_date is distinct from old.available_date then 'available_date' end,
          case when new.bedrooms is distinct from old.bedrooms then 'bedrooms' end,
          case when new.bathrooms is distinct from old.bathrooms then 'bathrooms' end
        ], null))
      );
      insert into public.user_activity_logs(user_id, event_type, entity_type, entity_id, details)
      values (v_user, v_event, 'listing', v_id, v_details);
    end if;
    return new;
  end if;
end;
$function$;

create or replace function public.log_contact_pass_activity()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_user uuid;
  v_event text;
  v_id uuid;
  v_details jsonb;
begin
  if tg_op = 'DELETE' then
    v_user := old.user_id; v_id := old.user_id; v_event := 'contact_pass_revoked';
    v_details := jsonb_build_object('source', old.source);
    if not exists (select 1 from public.profiles p where p.id = v_user) then
      v_details := v_details || jsonb_build_object('former_user_id', v_user);
      v_user := null;
    end if;
    insert into public.user_activity_logs(user_id, event_type, entity_type, entity_id, details)
    values (v_user, v_event, 'contact_pass', v_id, v_details);
    return old;
  elsif tg_op = 'INSERT' then
    v_user := new.user_id; v_id := new.user_id; v_event := 'contact_pass_granted';
    v_details := jsonb_build_object('source', new.source, 'expires_at', new.expires_at);
    insert into public.user_activity_logs(user_id, event_type, entity_type, entity_id, details)
    values (v_user, v_event, 'contact_pass', v_id, v_details);
    return new;
  elsif row(new.expires_at, new.source, new.granted_at) is distinct from row(old.expires_at, old.source, old.granted_at) then
    v_user := new.user_id; v_id := new.user_id; v_event := 'contact_pass_updated';
    v_details := jsonb_build_object('source', new.source, 'expires_at', new.expires_at);
    insert into public.user_activity_logs(user_id, event_type, entity_type, entity_id, details)
    values (v_user, v_event, 'contact_pass', v_id, v_details);
  end if;
  return new;
end;
$function$;
