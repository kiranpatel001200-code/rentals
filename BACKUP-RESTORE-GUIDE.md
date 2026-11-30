# RenterHere — Free-plan manual backup

This is a **local/manual backup**, not a Supabase-hosted automatic backup. It does not add a paid service or change the live website/database.

## What the backup contains

- `roles.sql`, `schema.sql`, `data.sql`: PostgreSQL roles, application schema, functions, triggers, policies, and data exported with the Supabase CLI.
- `storage/`: downloaded copies of every object in every Supabase Storage bucket, preserving bucket and folder paths.
- `storage-buckets.json`: bucket names, public/private setting, file-size limits, and allowed MIME types.
- `storage-policies.json`: current Storage RLS policy definitions and expressions.
- `auth-users.json`: Auth user rows, including bcrypt password hashes, with short-lived confirmation/recovery tokens removed.
- `auth-identities.json`: OAuth/email identity rows.
- `storage-objects-metadata.json`: Storage object metadata (actual file bytes are in `storage/`).
- `storage-index.json`, `backup-manifest.json`, `checksums.sha256`: inventory, summary, and SHA-256 integrity hashes.

The current RenterHere project has two Storage buckets: `listing-images` and `profile-photos`.

## Important limits — read before relying on this backup

- Supabase's documented `supabase db dump` excludes managed `auth` and `storage` schemas. The script separately exports `auth.users`, `auth.identities`, Storage object metadata and policy definitions, and downloads the Storage file bytes.
- Auth exports include password hashes, user IDs and identity rows, but not active sessions, refresh tokens, ephemeral confirmation/recovery tokens, or Google OAuth client secrets. These files are highly sensitive; keep the backup encrypted and private. A full Auth restore into a fresh Supabase project still requires a carefully tested restore procedure against the target project's managed Auth schema.
- Storage files are included, but recreating a project also requires recreating bucket settings and Storage RLS policies from the JSON files. Do not restore Storage policies blindly; review them against the restored schema first.
- Supabase dashboard secrets/settings are not exportable by this script. Keep PayPal credentials, Google OAuth client secrets, Resend credentials, SMTP settings, and Edge Function secrets in a separate password manager/secure vault.
- A local backup is not protected against loss of the computer itself. Copy each completed backup folder to an encrypted external drive or another private/off-site location. Never commit backup files to this public GitHub repository.

## Windows setup — one-time

1. Install and start **Docker Desktop**.
2. Install **Node.js 20+**.
3. Install the **Supabase CLI** using the current official Windows installation method: <https://supabase.com/docs/guides/local-development/cli/getting-started>.
4. Install PostgreSQL command-line tools so `psql` is available. PostgreSQL 17 client tools are a good match for this project's PostgreSQL 17 database.
5. Download/clone the RenterHere repository to your PC so `backup-renterhere.ps1`, `supabase/config.toml`, and `scripts/backup-storage.mjs` are in the same project folder.
6. Open Windows Terminal in that folder and run these one-time link commands:

   ```powershell
   supabase login
   supabase link --project-ref abppfpgazlngdhrejrog
   ```

   Complete the Supabase browser sign-in and enter the database password if the CLI asks. This links the local CLI project; it does not change the live schema or website.

## Run a manual backup

1. In Windows File Explorer, open the RenterHere project folder.
2. Right-click an empty area and choose **Open in Terminal**.
3. Run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\backup-renterhere.ps1
   ```

4. When prompted, paste the database connection string from **Supabase Dashboard → Connect → Session Pooler**. Enter it into the hidden prompt. URL-encode special characters in the database password if required.
5. When prompted, paste the legacy **service_role** secret from **Project Settings → API Keys → Legacy API Keys**. The input is hidden. Never paste this key into chat, a public file, or GitHub.
6. Wait for `BACKUP COMPLETED`. The backup is saved under `Documents\RenterHereBackups\<timestamp>`.
7. Copy the completed timestamped folder to an encrypted external drive or private off-site storage. Keep more than one copy.

Repeat this after important changes and at least weekly while the project is on the Free plan. Check that `checksums.sha256`, `backup-manifest.json`, all three SQL files, both Storage buckets, `auth-users.json`, `auth-identities.json`, and `storage-objects-metadata.json` exist before treating a run as successful.

## Restore overview

Restores should be tested against a **new/staging Supabase project first**, not directly against the live project.

1. Create a new Supabase project and note its database connection string.
2. Review the Supabase migration/restore instructions for the target Postgres version. The source project currently uses PostgreSQL 17.
3. Restore `roles.sql`, `schema.sql`, and `data.sql` in the documented order using `psql`. Review version-specific SQL differences before importing.
4. Recreate Storage buckets using `storage-buckets.json`.
5. Upload files from `storage/<bucket-name>/` to the matching bucket/path, keeping object paths unchanged.
6. Recreate Storage RLS policies from `storage-policies.json` after reviewing them against the restored schema and ownership rules.
7. Restore `auth.users` and `auth.identities` only through a tested procedure compatible with the target Supabase Auth version. The backup contains password hashes but no active sessions or refresh tokens; plan for users to sign in again.
8. Restore/verify Edge Functions, secrets, Auth providers, SMTP and custom-domain configuration separately.
9. Check row counts, listing images, profile pictures, login, messaging, premium/payment records, and RLS before switching production traffic.

Official references:

- <https://supabase.com/docs/guides/platform/backups>
- <https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore>
- <https://supabase.com/docs/reference/cli/supabase-db-dump>
- <https://supabase.com/docs/guides/storage/management/download-objects>
