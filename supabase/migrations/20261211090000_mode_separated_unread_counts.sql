-- Landlord and renter messaging stay fully separate.
-- my_unread_by_mode(): unread counts for each side of the account.
--   landlord_unread = new inquiries on my listings + unread replies in conversations on my listings
--   renter_unread   = unread replies in conversations where I am the renter
-- my_unread_count(): unread count for the CURRENT mode only (profiles.role), so the header badge
-- never shows landlord messages while the user is in renter mode, and the other way round.

create or replace function public.my_unread_by_mode()
returns table(landlord_unread integer, renter_unread integer)
language sql
stable
security definer
set search_path to ''
as $function$
  select
    (
      select count(*)::int
      from public.inquiries i
      where i.landlord_id = (select auth.uid())
        and i.read_at is null
        and not public.is_blocked((select auth.uid()))
        and not public.is_blocked(i.renter_id)
    ) + (
      select count(*)::int
      from public.inquiry_replies r
      join public.inquiries i on i.id = r.inquiry_id
      where r.recipient_id = (select auth.uid())
        and i.landlord_id = (select auth.uid())
        and r.read_at is null
        and not public.is_blocked((select auth.uid()))
        and not public.is_blocked(r.sender_id)
    ),
    (
      select count(*)::int
      from public.inquiry_replies r
      join public.inquiries i on i.id = r.inquiry_id
      where r.recipient_id = (select auth.uid())
        and i.renter_id = (select auth.uid())
        and r.read_at is null
        and not public.is_blocked((select auth.uid()))
        and not public.is_blocked(r.sender_id)
    );
$function$;

revoke all on function public.my_unread_by_mode() from public, anon;
grant execute on function public.my_unread_by_mode() to authenticated;

create or replace function public.my_unread_count()
returns integer
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when (select p.role::text from public.profiles p where p.id = (select auth.uid())) in ('landlord', 'admin')
      then m.landlord_unread
    else m.renter_unread
  end
  from public.my_unread_by_mode() m;
$function$;
