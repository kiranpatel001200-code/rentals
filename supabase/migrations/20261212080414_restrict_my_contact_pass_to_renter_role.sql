create or replace function public.my_contact_pass()
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
  select public.is_admin((select auth.uid()))
      or (
        exists (
          select 1
          from public.profiles p
          where p.id = (select auth.uid())
            and p.role::text = 'renter'
        )
        and public.has_contact_pass((select auth.uid()))
      );
$function$;
