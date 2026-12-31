create or replace function public.has_contact_info(input text)
returns boolean
language sql
immutable
set search_path to ''
as $function$
  select coalesce(lower(input) ~ any (array[
    '[a-z0-9._%+-]+\\s*(@|\\(at\\)|\\[at\\])\\s*[a-z0-9-]+\\s*(\\.|\\(dot\\)|\\[dot\\]| dot )\\s*[a-z]{2,}',
    '(gmail|yahoo|outlook|hotmail|icloud)\\s*(\\.|\\(dot\\)|\\[dot\\]| dot )\\s*com',
    '(^|[^0-9])(\\+?1[ .()-]*)?\\(?[2-9][0-9]{2}\\)?[ .()-]*[0-9]{3}[ .-]*[0-9]{4}([^0-9]|$)',
    '\\+[0-9]([ .()-]*[0-9]){8,}',
    '([0-9][ .-]){9,}[0-9]',
    '(https?://|www\\.|wa\\.me/|t\\.me/)'
  ]), false)
$function$;

create or replace function public.block_listing_contact_info()
returns trigger
language plpgsql
set search_path to ''
as $function$
begin
  if (tg_op = 'INSERT' or new.title is distinct from old.title) and public.has_contact_info(new.title) then
    raise exception 'Remove phone numbers, emails and links from the title.';
  end if;
  if (tg_op = 'INSERT' or new.description is distinct from old.description) and public.has_contact_info(new.description) then
    raise exception 'Remove phone numbers, emails and links from the description.';
  end if;
  if (tg_op = 'INSERT' or new.neighborhood is distinct from old.neighborhood) and public.has_contact_info(new.neighborhood) then
    raise exception 'Remove phone numbers, emails and links from the neighborhood.';
  end if;
  if (tg_op = 'INSERT' or new.pet_details is distinct from old.pet_details) and public.has_contact_info(new.pet_details) then
    raise exception 'Remove phone numbers, emails and links from the pet details.';
  end if;
  return new;
end $function$;

create trigger trg_listings_block_contact_info
before insert or update of title, description, neighborhood, pet_details
on public.listings
for each row execute function public.block_listing_contact_info();
