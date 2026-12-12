drop policy if exists "Approved reviews public only from active users"
on public.reviews;

create policy "Approved reviews public only from active users"
on public.reviews
for select
to anon, authenticated
using (
  status = 'approved'
  and not rentnest_private.is_blocked(user_id)
);
