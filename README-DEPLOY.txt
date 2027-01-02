RENTERHERE — CURRENT DEPLOYMENT NOTES
Last checked: January 1, 2027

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

CASHFREE PAYMENT CONFIGURATION
- New renter and landlord purchases use the Cashfree hosted debit/credit card checkout through the Supabase Edge Function `cashfree-payments`.
- Supabase > Edge Functions > Secrets (Project ref: abppfpgazlngdhrejrog):
    CASHFREE_CLIENT_ID                 (Cashfree Production/Sandbox App ID)
    CASHFREE_CLIENT_SECRET             (Cashfree Production/Sandbox Secret Key)
    CASHFREE_ENV                       (sandbox for tests; production for live charges)
    CASHFREE_API_VERSION               (2025-01-01; optional, this is the code default)
    APP_BASE_URL                       (https://renterhere.com; optional)
    CASHFREE_PASS_PRICE_USD            (optional; defaults to 25.00)
    CASHFREE_LISTING_PREMIUM_PRICE_USD (optional; defaults to 35.00)
- Never put Cashfree App ID/Secret Key in website JavaScript, GitHub, email, screenshots or public files. Add them only to Supabase Edge Function Secrets. Do not paste Secret Keys into ChatGPT.
- Start with Cashfree Sandbox App ID and Secret Key, set CASHFREE_ENV=sandbox, and test with separate renter and landlord accounts. Switch to production credentials and CASHFREE_ENV=production only after the Cashfree merchant account has been approved for the required card modes and currency.
- Renter Contact Pass remains USD 25 for 7 months, one-time and no automatic renewal. Listing Premium remains USD 35 per listing for 7 months, one-time and no automatic renewal. The backend fixes these amounts and checks the final Cashfree order/payment status before activation.
- The checkout creates Cashfree orders server-side, restricts the order to credit/debit cards, verifies amount/currency and card payment status, and activates Premium only after Cashfree confirms a successful paid order.
- Once the Supabase Cashfree secrets are saved, register the Payment Gateway webhooks in Cashfree for API version 2025-01-01:
    https://abppfpgazlngdhrejrog.supabase.co/functions/v1/cashfree-payments?mode=webhook
  Subscribe to SUCCESS_PAYMENT, FAILED_PAYMENT and USER_DROPPED_PAYMENT. The webhook verifies Cashfree's HMAC signature using the raw request body and the CASHFREE_CLIENT_SECRET.
- Cashfree account/domain whitelisting for renterhere.com was approved during the January 1, 2027 setup. International card acceptance and USD/foreign-currency processing still require explicit activation/approval from Cashfree. Do not assume an Indian domestic-card approval also enables US-issued cards.
- PayPal has been retired from RenterHere checkout. PayPal create/capture/config/refund endpoints now reject requests; PayPal webhook processing and the 5-minute PayPal payment monitor are disabled. Old PayPal database rows remain archived for accounting and the Admin > Payments page is read-only for those records. Any historic refund must be handled directly in the PayPal merchant dashboard.
- Keep the existing Resend credentials and payment email setup unchanged. Cashfree success/failure notifications use the existing RESEND_API_KEY / RESEND_FROM configuration.
- Remove old PAYPAL_ENV, PAYPAL_LIVE_CLIENT_ID, PAYPAL_LIVE_SECRET, PAYPAL_SANDBOX_CLIENT_ID, PAYPAL_SANDBOX_SECRET, PAYPAL_CLIENT_ID and PAYPAL_SECRET values from Supabase Edge Function Secrets manually after confirming no external reconciliation is still required. These secrets are no longer used by active RenterHere checkout.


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
- Admin > Listings supports a free Listing Premium grant per listing for 1–210 days. This does not create a payment record. Remove the grant after testing.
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
- Use Cashfree Sandbox cards/orders first. Do not create a live capture just to test the UI.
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
