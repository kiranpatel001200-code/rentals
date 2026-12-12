-- Remove the obsolete database-trigger email path.
-- New-message notifications are sent by the authenticated client after the
-- inquiry insert succeeds; keeping the old trigger caused duplicate/unauthorized
-- Edge Function calls using a hard-coded anon JWT.
drop trigger if exists trg_inquiries_notify on public.inquiries;
drop function if exists public.notify_new_inquiry();
