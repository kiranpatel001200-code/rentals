-- site_settings held stale values (sandbox PayPal mode, $4 / $15 prices, old site name) that nothing
-- in the site, database or edge functions reads, but anyone could read them through the public API.
-- Keep the rows for admins, remove public read access.
drop policy if exists "Settings are publicly readable" on public.site_settings;
