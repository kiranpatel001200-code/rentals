alter table public.listings
  alter column description drop not null;

alter table public.listings
  drop constraint if exists listings_description_check;

alter table public.listings
  add constraint listings_description_check
  check (
    description is null
    or char_length(btrim(description)) = 0
    or char_length(btrim(description)) >= 20
  );