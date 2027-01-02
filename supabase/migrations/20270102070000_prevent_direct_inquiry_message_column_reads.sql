-- Restrict direct table reads so message bodies are only returned by gated RPCs.
revoke select on table public.inquiries from anon, authenticated;
grant select (id) on table public.inquiries to authenticated;
revoke all on table public.inquiry_replies from anon, authenticated;
revoke all on function public.unlock_my_inquiry_listing(uuid) from anon;
revoke all on function public.my_locked_reply_counts() from anon;
