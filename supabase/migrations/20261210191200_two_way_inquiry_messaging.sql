-- Two-way replies for an existing renter-to-landlord inquiry.
-- The table is not directly exposed to browser roles; users interact only through
-- tightly scoped authenticated RPC functions.

create table public.inquiry_replies (
  id uuid primary key default gen_random_uuid(),
  inquiry_id uuid not null references public.inquiries(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  message text not null check (char_length(btrim(message)) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  notified_at timestamptz,
  constraint inquiry_replies_sender_recipient_different check (sender_id <> recipient_id)
);

create index inquiry_replies_conversation_created_idx
  on public.inquiry_replies (inquiry_id, created_at, id);
create index inquiry_replies_recipient_unread_idx
  on public.inquiry_replies (recipient_id, read_at)
  where read_at is null;

alter table public.inquiry_replies enable row level security;
revoke all on table public.inquiry_replies from public, anon, authenticated;
grant all on table public.inquiry_replies to service_role;

create or replace function public.create_inquiry_reply(
  p_inquiry_id uuid,
  p_message text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_recipient uuid;
  v_listing uuid;
  v_reply_id uuid;
  v_text text := btrim(coalesce(p_message, ''));
begin
  if v_uid is null then
    raise exception 'Please log in to reply.';
  end if;
  if char_length(v_text) < 1 or char_length(v_text) > 2000 then
    raise exception 'Reply must be between 1 and 2000 characters.';
  end if;

  select i.listing_id, i.renter_id, i.landlord_id
    into v_listing, v_recipient, v_recipient
  from public.inquiries i
  where i.id = p_inquiry_id;

  if not found then
    raise exception 'Conversation not found.';
  end if;

  -- Re-read the participant ids explicitly to avoid accepting a client-supplied recipient.
  declare
    v_renter uuid;
    v_landlord uuid;
  begin
    select i.renter_id, i.landlord_id
      into v_renter, v_landlord
    from public.inquiries i
    where i.id = p_inquiry_id;

    if v_renter = v_uid then
      v_recipient := v_landlord;
    elsif v_landlord = v_uid and public.listing_premium_active(v_listing) then
      v_recipient := v_renter;
    else
      raise exception 'You do not have access to reply to this conversation.';
    end if;
  end;

  if v_recipient is null then
    raise exception 'The other participant is not available.';
  end if;
  if public.is_blocked(v_uid) or public.is_blocked(v_recipient) then
    raise exception 'This conversation is not available.';
  end if;

  insert into public.inquiry_replies (inquiry_id, sender_id, recipient_id, message)
  values (p_inquiry_id, v_uid, v_recipient, v_text)
  returning id into v_reply_id;

  return v_reply_id;
end;
$function$;

revoke all on function public.create_inquiry_reply(uuid, text) from public, anon;
grant execute on function public.create_inquiry_reply(uuid, text) to authenticated;

create or replace function public.my_inquiry_replies(p_inquiry_id uuid)
returns table (
  id uuid,
  sender_id uuid,
  recipient_id uuid,
  message text,
  created_at timestamptz,
  read_at timestamptz,
  sender_name text,
  sender_avatar_url text,
  sender_is_me boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_listing uuid;
  v_renter uuid;
  v_landlord uuid;
begin
  if v_uid is null then
    raise exception 'Please log in to view this conversation.';
  end if;

  select i.listing_id, i.renter_id, i.landlord_id
    into v_listing, v_renter, v_landlord
  from public.inquiries i
  where i.id = p_inquiry_id;

  if not found
     or not (v_uid = v_renter or (v_uid = v_landlord and public.listing_premium_active(v_listing)))
     or public.is_blocked(v_uid)
     or public.is_blocked(v_uid = v_renter and v_landlord or v_renter) then
    raise exception 'Conversation not found or not available.';
  end if;

  update public.inquiry_replies r
     set read_at = now()
   where r.inquiry_id = p_inquiry_id
     and r.recipient_id = v_uid
     and r.read_at is null;

  return query
  select r.id, r.sender_id, r.recipient_id, r.message, r.created_at, r.read_at,
         coalesce(nullif(split_part(btrim(p.full_name), ' ', 1), ''), 'RenterHere member')::text,
         p.avatar_url,
         (r.sender_id = v_uid)
  from public.inquiry_replies r
  join public.profiles p on p.id = r.sender_id
  where r.inquiry_id = p_inquiry_id
  order by r.created_at asc, r.id asc;
end;
$function$;

revoke all on function public.my_inquiry_replies(uuid) from public, anon;
grant execute on function public.my_inquiry_replies(uuid) to authenticated;

create or replace function public.my_unread_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $function$
  select (
    select count(*)::int
    from public.inquiries i
    where i.landlord_id = (select auth.uid())
      and i.read_at is null
      and not public.is_blocked((select auth.uid()))
      and not public.is_blocked(i.renter_id)
  ) + (
    select count(*)::int
    from public.inquiry_replies r
    where r.recipient_id = (select auth.uid())
      and r.read_at is null
      and not public.is_blocked((select auth.uid()))
      and not public.is_blocked(r.sender_id)
  );
$function$;
