-- The earlier revoke_anon_execute_is_admin migration broke public browsing: the RLS policies on
-- listings and listing_images call is_admin(auth.uid()), and Postgres checks EXECUTE on that
-- function for the calling role, so every anonymous query failed with
-- "permission denied for function is_admin" (HTTP 401).
-- is_admin() only returns true when p_uid equals the caller's own auth.uid() and that profile
-- has role = 'admin'; for anonymous callers auth.uid() is NULL so it always returns false.
-- Restoring EXECUTE for anon is therefore safe.
grant execute on function public.is_admin(uuid) to anon;
