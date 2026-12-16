RENTERHERE — CURRENT DEPLOYMENT NOTES
Last checked: December 12, 2026

LIVE SITE AND SOURCE
- Current published site: https://kiranpatel001200-code.github.io/rentals/
- GitHub repository: https://github.com/kiranpatel001200-code/rentals
- The GitHub Pages custom-domain cutover to renterhere.com is not confirmed yet. Do not change canonical URLs or Auth redirect URLs until the custom domain is added in GitHub Pages and its DNS records are configured.
- Make changes in the existing repository files. Do not upload an older ZIP over the current project; that can overwrite newer fixes.
- Shared header, footer, mobile navigation and unread-message badge are rendered by nav.js. Keep the RenterHere logo assets renterhere-logo.svg and renterhere-mark.svg.

SUPABASE PROJECT
- Project ref: abppfpgazlngdhrejrog
- Production migrations through 20261212080414 are applied.
- Keep SUPABASE_SERVICE_ROLE_KEY and all secret keys out of browser files, GitHub and public documentation. The website uses only the public publishable key.

PAYPAL CONFIGURATION
- Supabase > Edge Functions > Secrets:
    PAYPAL_ENV                 (sandbox or live; controls the checkout environment)
    PAYPAL_SANDBOX_CLIENT_ID   (optional while legacy Sandbox credentials are kept)
    PAYPAL_SANDBOX_SECRET      (optional while legacy Sandbox credentials are kept)
    PAYPAL_LIVE_CLIENT_ID      (required before selecting live)
    PAYPAL_LIVE_SECRET         (required before selecting live)
    PAYPAL_CLIENT_ID           (legacy Sandbox fallback; do not replace with Live)
    PAYPAL_SECRET              (legacy Sandbox fallback; do not replace with Live)
    PASS_PRICE_RENTER          (optional; Renter Premium defaults to USD 25.00)
    LISTING_PREMIUM_PRICE      (optional; Listing Premium defaults to USD 35.00)
- Keep the existing PAYPAL_CLIENT_ID and PAYPAL_SECRET unchanged: while PAYPAL_ENV=sandbox they continue to power the current Sandbox checkout. The functions prefer PAYPAL_SANDBOX_CLIENT_ID / PAYPAL_SANDBOX_SECRET when supplied, otherwise use the legacy pair.
- Live mode uses only PAYPAL_LIVE_CLIENT_ID / PAYPAL_LIVE_SECRET. It deliberately does not fall back to the legacy pair, so a missing Live credential cannot accidentally send a real checkout with Sandbox credentials.
- To test, set PAYPAL_ENV=sandbox. To process real transactions, add both Live secrets and then set PAYPAL_ENV=live. Only one mode is active on the public checkout at a time; switch back to sandbox any time to run test transactions again.
- Payment records already store paypal_environment (sandbox/live), and the Admin payment view displays it. No database migration is needed for the dual-environment change. Legacy account-wide payment refunds use the environment stored on the original payment record.
- Renter Premium / Contact Pass: USD 25.00 for 210 days (7 months), one-time payment, no automatic renewal. It is purchasable only while the account is in Renter mode. It unlocks contact details for up to 3 distinct approved rental listings during the pass period.
- Listing Premium: USD 35.00 per listing for 210 days (7 months), one-time payment, no automatic renewal. Basic listings remain live and searchable without it. Active Listing Premium is required to edit that listing and to read/reply to enquiries for that listing; it also enables eligible featured visibility.
- The renter checkout gets its PayPal Client ID and environment from the paypal-pass Edge Function. Do not put a PayPal Client ID in pass.js and never put a PayPal Secret in browser code.
- paypal-landlord-premium is a retired account-wide annual checkout. It remains deployed for admin handling of historic payment records/refunds; do not use it for new purchases. New landlord purchases are per-listing through paypal-listing-premium.

EMAIL AND RESEND
- Supabase > Edge Functions > Secrets:
    RESEND_API_KEY
    RESEND_FROM     (used by welcome-email and Contact Us notifications; must be a verified sender)
- Inquiry and reply notifications use the RESEND_FROM Edge Function secret when set. Set it to `RenterHere <hello@renterhere.com>` only after `renterhere.com` is verified in Resend; otherwise the functions retain the existing notifications@mail.renterhere.com fallback.
- The Resend domain mail.renterhere.com currently needs DNS verification. Add the exact DKIM TXT, SPF MX, SPF TXT and CNAME records shown in Resend to the DNS provider. Do not create a second SPF TXT record at the same hostname; merge SPF mechanisms if one already exists. Do not replace unrelated MX records.
- Until Resend verifies mail.renterhere.com and the sender, app messages still save in RenterHere, but email alerts cannot be considered operational or guaranteed.
- Contact Us submissions are saved in the database even when email delivery fails; the page supports retrying the notification.

AUTHENTICATION
- Supabase Auth uses email verification/6-digit OTP and a 24-hour lock after repeated invalid OTP attempts.
- Keep the GitHub Pages site URL and its login redirect URL in Supabase Authentication > URL Configuration.
- Add renterhere.com and www.renterhere.com redirect URLs only after the GitHub Pages custom-domain setup is completed and both hostnames resolve correctly.
- Google OAuth needs the correct Supabase redirect URL and Google OAuth client configuration.

ADMIN AND TESTING
- Use the website Admin page to manage users, review reports, inspect payments and grant test access.
- Admin > Listings supports a free Listing Premium grant per listing for 1–210 days. This does not create a PayPal payment record. Remove the grant after testing.
- Admin > Users includes account-level Contact Pass testing controls. A Contact Pass is usable in Renter mode; Listing Premium is separate and is managed per listing.
- The old README instructions about a global premium_grants email row granting universal Premium are obsolete. Use the current Admin UI and its specific grant controls instead.
- Block or unblock users through Admin > Users. Do not run the old block-list-migration.sql instruction; that file is not part of the current repository.

BACKUPS
- Follow BACKUP-RESTORE-GUIDE.md for the database backup/restore process.
- backup-renterhere.ps1 coordinates the database and Storage backup workflow on Windows.
- scripts/backup-storage.mjs backs up Storage objects; it requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY supplied locally through environment variables. Never commit those values.
- Confirm that backup files are being saved somewhere separate from the website repository and periodically test a restore.

IMPORTANT PRODUCTION CHECKS
- Verify Resend DNS before treating instant message emails as working.
- Run a real renter + landlord test with two separate accounts to verify inquiry creation, landlord Premium locking, replies, unread counts and email notifications.
- Use PayPal Sandbox cards/orders first. Do not create a live capture just to test the UI.
- OTP, Google sign-in, photo uploads, payment capture and expiry should be checked in a real browser session after any related changes.

SOCIAL SHARING AND LISTING PREVIEWS
- `renterhere-social-preview.png` is the site's public 1200×630 Open Graph image. The homepage and generic listing fallback use this RenterHere-branded card.
- `listing/index.html` supplies a static branded fallback for extension-free listing links. Dynamic listing previews require the Cloudflare Worker in `workers/listing-social-preview.js`.
- The Worker serves server-rendered Open Graph and Twitter Card tags for `https://renterhere.com/listing?id=<listing-uuid>`. It uses only approved, non-deleted listings and the first public listing photo; it does not use a Supabase service-role key. Suspended landlords' listings are excluded when the public profile check confirms the ban.
- `wrangler.toml` configures the `renterhere.com/listing*` route and the Supabase URL / publishable key. The publishable key is public and is already used by the website; never put a service-role key or Cloudflare API token in this file.
- To enable automated Worker deployment, add these two repository secrets in GitHub > Settings > Secrets and variables > Actions:
    CLOUDFLARE_ACCOUNT_ID
    CLOUDFLARE_API_TOKEN
  Create the API token with Cloudflare's custom **Edit Cloudflare Workers** permission, scoped only to the RenterHere Cloudflare account and renterhere.com zone. Do not commit the token. Then push the Worker/config change to `main`, or run the **Deploy RenterHere listing social preview Worker** workflow from GitHub Actions.
- The Cloudflare zone for renterhere.com must be active and its DNS record must be proxied through Cloudflare for the Worker route to run. A successful GitHub Actions deployment is not proof that the route is active; verify the route and test a real approved listing URL with Facebook Sharing Debugger and WhatsApp.
- If the Worker is not deployed or the Cloudflare route is inactive, social crawlers receive only the static branded fallback; per-listing title, rent, location and photo are not available to crawlers on GitHub Pages alone.
