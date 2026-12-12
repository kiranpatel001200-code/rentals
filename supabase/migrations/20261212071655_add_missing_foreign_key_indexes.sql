create index if not exists idx_admin_listing_premium_grants_granted_by
  on public.admin_listing_premium_grants (granted_by);

create index if not exists idx_contact_unlocks_payment_id
  on public.contact_unlocks (payment_id);

create index if not exists idx_inquiry_replies_sender_id
  on public.inquiry_replies (sender_id);

create index if not exists idx_listing_reports_reviewed_by
  on public.listing_reports (reviewed_by);

create index if not exists idx_listings_country_state
  on public.listings (country, state);

create index if not exists idx_contact_access_views_listing_id
  on rentnest_private.contact_access_views (listing_id);
