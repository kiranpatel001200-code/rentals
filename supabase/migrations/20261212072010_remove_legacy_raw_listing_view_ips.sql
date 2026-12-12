update public.listing_view_events
set viewer_ip = null
where viewer_ip is not null;
