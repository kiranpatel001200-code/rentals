-- Enforce renter conversation access using the existing three-listing pass ledger.
create or replace function public.unlock_my_inquiry_listing(p_inquiry_id uuid)
returns table(unlocked boolean,used_count integer,remaining_count integer)
language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_listing uuid; v_renter uuid; v_granted_at timestamptz; v_used integer:=0;
begin
 if v_uid is null or public.is_blocked(v_uid) then raise exception 'Please log in to unlock this conversation.'; end if;
 select i.listing_id,i.renter_id into v_listing,v_renter from public.inquiries i where i.id=p_inquiry_id;
 if not found or v_renter is distinct from v_uid then raise exception 'Conversation not found.'; end if;
 if public.is_admin(v_uid) then return query select true,0,3; return; end if;
 if not exists(select 1 from public.profiles p where p.id=v_uid and p.role::text='renter')
    or not public.has_contact_pass(v_uid) then raise exception 'Renter Premium is required to view this conversation.'; end if;
 select cp.granted_at into v_granted_at from public.contact_passes cp
 where cp.user_id=v_uid and (cp.expires_at is null or cp.expires_at>now());
 if v_granted_at is null then raise exception 'Your Renter Premium pass is not active.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(v_uid::text,0));
 if not exists(select 1 from rentnest_private.contact_access_views v where v.renter_id=v_uid and v.listing_id=v_listing and v.viewed_at>=v_granted_at) then
   select count(distinct v.listing_id)::integer into v_used from rentnest_private.contact_access_views v where v.renter_id=v_uid and v.viewed_at>=v_granted_at;
   if v_used>=3 then return query select false,v_used,0; return; end if;
   insert into rentnest_private.contact_access_views(renter_id,listing_id,viewed_at) values(v_uid,v_listing,now())
   on conflict(renter_id,listing_id) do update set viewed_at=excluded.viewed_at
   where rentnest_private.contact_access_views.viewed_at<v_granted_at;
 end if;
 select count(distinct v.listing_id)::integer into v_used from rentnest_private.contact_access_views v where v.renter_id=v_uid and v.viewed_at>=v_granted_at;
 return query select true,v_used,greatest(0,3-v_used);
end; $$;
revoke all on function public.unlock_my_inquiry_listing(uuid) from public;
grant execute on function public.unlock_my_inquiry_listing(uuid) to authenticated;

create or replace function public.my_sent_inquiries()
returns table(id uuid,listing_id uuid,listing_title text,landlord_name text,message text,move_in_date date,wants_tour boolean,status text,created_at timestamptz,landlord_email text,landlord_phone text)
language sql stable security definer set search_path=''
as $$
 select i.id,i.listing_id,l.title,coalesce(nullif(lc.contact_name,''),'Landlord'),
 case when public.is_admin(auth.uid()) or (public.has_contact_pass(auth.uid()) and exists(
  select 1 from rentnest_private.contact_access_views v where v.renter_id=auth.uid() and v.listing_id=i.listing_id
  and v.viewed_at>=coalesce((select cp.granted_at from public.contact_passes cp where cp.user_id=auth.uid()),'infinity'::timestamptz)
 )) then i.message end,
 i.move_in_date,i.wants_tour,i.status,i.created_at,
 case when public.is_admin(auth.uid()) or (public.has_contact_pass(auth.uid()) and exists(
  select 1 from rentnest_private.contact_access_views v where v.renter_id=auth.uid() and v.listing_id=i.listing_id
  and v.viewed_at>=coalesce((select cp.granted_at from public.contact_passes cp where cp.user_id=auth.uid()),'infinity'::timestamptz)
 )) then lc.contact_email end,
 case when public.is_admin(auth.uid()) or (public.has_contact_pass(auth.uid()) and exists(
  select 1 from rentnest_private.contact_access_views v where v.renter_id=auth.uid() and v.listing_id=i.listing_id
  and v.viewed_at>=coalesce((select cp.granted_at from public.contact_passes cp where cp.user_id=auth.uid()),'infinity'::timestamptz)
 )) then lc.contact_phone end
 from public.inquiries i join public.listings l on l.id=i.listing_id left join public.listing_contacts lc on lc.listing_id=i.listing_id
 where i.renter_id=auth.uid() and not public.is_blocked(auth.uid()) order by i.created_at desc;
$$;

create or replace function public.my_inquiry_replies(p_inquiry_id uuid)
returns table(id uuid,sender_id uuid,recipient_id uuid,message text,created_at timestamptz,read_at timestamptz,sender_name text,sender_avatar_url text,sender_is_me boolean)
language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_listing uuid; v_renter uuid; v_landlord uuid; v_other uuid;
begin
 if v_uid is null then raise exception 'Please log in to view this conversation.'; end if;
 select i.listing_id,i.renter_id,i.landlord_id into v_listing,v_renter,v_landlord from public.inquiries i where i.id=p_inquiry_id;
 if not found then raise exception 'Conversation not found or not available.'; end if;
 if v_uid=v_renter then
  if not public.is_admin(v_uid) and (not public.has_contact_pass(v_uid) or not exists(
   select 1 from rentnest_private.contact_access_views v where v.renter_id=v_uid and v.listing_id=v_listing
   and v.viewed_at>=coalesce((select cp.granted_at from public.contact_passes cp where cp.user_id=v_uid),'infinity'::timestamptz)
  )) then raise exception 'This conversation is locked. Unlock it with Renter Premium.'; end if;
  v_other:=v_landlord;
 elsif v_uid=v_landlord and public.listing_premium_active(v_listing) then v_other:=v_renter;
 elsif public.is_admin(v_uid) then v_other:=case when v_uid=v_renter then v_landlord else v_renter end;
 else raise exception 'Conversation not found or not available.'; end if;
 if public.is_blocked(v_uid) or public.is_blocked(v_other) then raise exception 'Conversation not found or not available.'; end if;
 update public.inquiry_replies r set read_at=now() where r.inquiry_id=p_inquiry_id and r.recipient_id=v_uid and r.read_at is null;
 return query select r.id,r.sender_id,r.recipient_id,r.message,r.created_at,r.read_at,
 coalesce(nullif(split_part(btrim(p.full_name),' ',1),''),'RenterHere member')::text,p.avatar_url,(r.sender_id=v_uid)
 from public.inquiry_replies r join public.profiles p on p.id=r.sender_id where r.inquiry_id=p_inquiry_id order by r.created_at asc,r.id asc;
end; $$;

create or replace function public.create_inquiry_reply(p_inquiry_id uuid,p_message text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_uid uuid:=auth.uid(); v_listing uuid; v_renter uuid; v_landlord uuid; v_recipient uuid; v_reply_id uuid; v_text text:=btrim(coalesce(p_message,''));
begin
 if v_uid is null then raise exception 'Please log in to reply.'; end if;
 if char_length(v_text)<1 or char_length(v_text)>2000 then raise exception 'Reply must be between 1 and 2000 characters.'; end if;
 select i.listing_id,i.renter_id,i.landlord_id into v_listing,v_renter,v_landlord from public.inquiries i where i.id=p_inquiry_id;
 if not found then raise exception 'Conversation not found.'; end if;
 if v_uid=v_renter then
  if not public.is_admin(v_uid) and (not public.has_contact_pass(v_uid) or not exists(
   select 1 from rentnest_private.contact_access_views v where v.renter_id=v_uid and v.listing_id=v_listing
   and v.viewed_at>=coalesce((select cp.granted_at from public.contact_passes cp where cp.user_id=v_uid),'infinity'::timestamptz)
  )) then raise exception 'Unlock this conversation with Renter Premium before replying.'; end if;
  v_recipient:=v_landlord;
 elsif v_uid=v_landlord and public.listing_premium_active(v_listing) then v_recipient:=v_renter;
 else raise exception 'You do not have access to reply to this conversation.'; end if;
 if v_recipient is null then raise exception 'The other participant is not available.'; end if;
 if public.is_blocked(v_uid) or public.is_blocked(v_recipient) then raise exception 'This conversation is not available.'; end if;
 insert into public.inquiry_replies(inquiry_id,sender_id,recipient_id,message) values(p_inquiry_id,v_uid,v_recipient,v_text) returning id into v_reply_id;
 return v_reply_id;
end; $$;

create or replace function public.my_locked_reply_counts()
returns table(inquiry_id uuid,listing_id uuid,listing_title text,unread_count integer,latest_reply_at timestamptz)
language sql stable security definer set search_path=''
as $$
 select i.id,i.listing_id,l.title,count(r.id)::integer,max(r.created_at)
 from public.inquiries i join public.listings l on l.id=i.listing_id join public.inquiry_replies r on r.inquiry_id=i.id
 where i.renter_id=auth.uid() and r.recipient_id=auth.uid() and r.read_at is null and not public.is_blocked(auth.uid())
 and not public.is_admin(auth.uid()) and not exists(
  select 1 from rentnest_private.contact_access_views v where v.renter_id=auth.uid() and v.listing_id=i.listing_id
  and v.viewed_at>=coalesce((select cp.granted_at from public.contact_passes cp where cp.user_id=auth.uid()),'infinity'::timestamptz)
 ) group by i.id,i.listing_id,l.title order by max(r.created_at) desc;
$$;
revoke all on function public.my_locked_reply_counts() from public;
grant execute on function public.my_locked_reply_counts() to authenticated;
alter table rentnest_private.cron_secret_hashes enable row level security;
revoke all on table rentnest_private.cron_secret_hashes from anon,authenticated;
