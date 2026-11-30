$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$projectUrl = 'https://abppfpgazlngdhrejrog.supabase.co'
$projectRef = 'abppfpgazlngdhrejrog'
$repoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$storageScript = Join-Path $repoRoot 'scripts\backup-storage.mjs'
$backupRoot = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'RenterHereBackups'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupDir = Join-Path $backupRoot $stamp

function Convert-SecureStringToPlainText([Security.SecureString]$Value) {
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
    try {
        return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    }
    finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    }
}

function Assert-Command([string]$Name, [string]$InstallHint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "$Name is not installed. $InstallHint"
    }
}

try {
    Write-Host ''
    Write-Host 'RenterHere manual backup' -ForegroundColor Cyan
    Write-Host 'This creates a private backup folder in your Documents folder.'
    Write-Host 'Secrets are requested only for this run. Do not paste them into GitHub or chat.'
    Write-Host ''

    Assert-Command 'supabase' 'Install the Supabase CLI first.'
    Assert-Command 'docker' 'Install and start Docker Desktop first.'
    Assert-Command 'psql' 'Install PostgreSQL command-line tools (psql) first.'
    Assert-Command 'node' 'Install Node.js 20 or newer first.'

    if (-not (Test-Path $storageScript)) { throw "Storage backup script not found: $storageScript" }
    $linkedRefPath = Join-Path $repoRoot 'supabase\.temp\project-ref'
    if (-not (Test-Path $linkedRefPath) -or (Get-Content $linkedRefPath -Raw).Trim() -ne $projectRef) {
        throw "This local copy is not linked to the RenterHere Supabase project. Run 'supabase login' and then 'supabase link --project-ref $projectRef' from this folder once, then start the backup again."
    }

    docker info --format '{{.ServerVersion}}' *> $null
    if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop is not running. Start Docker Desktop and try again.' }

    $dbSecure = Read-Host 'Paste the Supabase Session Pooler database connection string' -AsSecureString
    $keySecure = Read-Host 'Paste the Supabase service_role secret key (Legacy API Keys)' -AsSecureString
    $dbUrl = Convert-SecureStringToPlainText $dbSecure
    $serviceKey = Convert-SecureStringToPlainText $keySecure
    if ([string]::IsNullOrWhiteSpace($dbUrl) -or $dbUrl -notmatch '^postgres(ql)?://') {
        throw 'The database connection string does not look valid. Copy it from Supabase > Connect > Session Pooler.'
    }
    if ([string]::IsNullOrWhiteSpace($serviceKey)) { throw 'The service_role key was empty.' }

    New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
    $env:SUPABASE_URL = $projectUrl
    $env:SUPABASE_SERVICE_ROLE_KEY = $serviceKey

    Write-Host "`n1/7 Exporting PostgreSQL roles..." -ForegroundColor Cyan
    & supabase db dump --db-url $dbUrl -f (Join-Path $backupDir 'roles.sql') --role-only
    if ($LASTEXITCODE -ne 0) { throw 'Supabase roles export failed.' }

    Write-Host "`n2/7 Exporting database schema, functions, triggers and policies..." -ForegroundColor Cyan
    & supabase db dump --db-url $dbUrl -f (Join-Path $backupDir 'schema.sql')
    if ($LASTEXITCODE -ne 0) { throw 'Supabase schema export failed.' }

    Write-Host "`n3/7 Exporting application database data..." -ForegroundColor Cyan
    & supabase db dump --db-url $dbUrl -f (Join-Path $backupDir 'data.sql') --use-copy --data-only -x 'storage.buckets_vectors' -x 'storage.vector_indexes'
    if ($LASTEXITCODE -ne 0) { throw 'Supabase data export failed.' }

    Write-Host "`n4/7 Exporting Auth users and sign-in identities..." -ForegroundColor Cyan
    $authUsersSql = @'
SELECT COALESCE(
  json_agg(
    (to_jsonb(u) - ARRAY[
      'confirmation_token', 'recovery_token', 'email_change_token_new',
      'email_change_token_current', 'email_change', 'phone_change',
      'phone_change_token', 'reauthentication_token'
    ]) ORDER BY u.id
  ),
  '[]'::json
)::text
FROM auth.users AS u;
'@
    $authUsersPath = Join-Path $backupDir 'auth-users.json'
    $authUsersResult = & psql $dbUrl -X -A -t -v ON_ERROR_STOP=1 -c $authUsersSql
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace(($authUsersResult -join ''))) { throw 'Could not export Auth users.' }
    ($authUsersResult -join "`n") | Set-Content -Path $authUsersPath -Encoding UTF8
    $null = (Get-Content $authUsersPath -Raw | ConvertFrom-Json)

    $authIdentitiesSql = @'
SELECT COALESCE(json_agg(to_jsonb(i) ORDER BY i.user_id, i.provider), '[]'::json)::text
FROM auth.identities AS i;
'@
    $authIdentitiesPath = Join-Path $backupDir 'auth-identities.json'
    $authIdentitiesResult = & psql $dbUrl -X -A -t -v ON_ERROR_STOP=1 -c $authIdentitiesSql
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace(($authIdentitiesResult -join ''))) { throw 'Could not export Auth identities.' }
    ($authIdentitiesResult -join "`n") | Set-Content -Path $authIdentitiesPath -Encoding UTF8
    $null = (Get-Content $authIdentitiesPath -Raw | ConvertFrom-Json)

    Write-Host "`n5/7 Exporting Storage object metadata and access policies..." -ForegroundColor Cyan
    $storageObjectsSql = @'
SELECT COALESCE(json_agg(to_jsonb(o) ORDER BY o.bucket_id, o.name), '[]'::json)::text
FROM storage.objects AS o;
'@
    $storageObjectsPath = Join-Path $backupDir 'storage-objects-metadata.json'
    $storageObjectsResult = & psql $dbUrl -X -A -t -v ON_ERROR_STOP=1 -c $storageObjectsSql
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace(($storageObjectsResult -join ''))) { throw 'Could not export Storage object metadata.' }
    ($storageObjectsResult -join "`n") | Set-Content -Path $storageObjectsPath -Encoding UTF8
    $null = (Get-Content $storageObjectsPath -Raw | ConvertFrom-Json)

    $policySql = @'
SELECT COALESCE(json_agg(row_to_json(p)), '[]'::json)::text
FROM (
  SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
  FROM pg_policies
  WHERE schemaname = 'storage'
  ORDER BY tablename, policyname
) AS p;
'@
    $policyFile = Join-Path $backupDir 'storage-policies.json'
    $policyResult = & psql $dbUrl -X -A -t -v ON_ERROR_STOP=1 -c $policySql
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace(($policyResult -join ''))) { throw 'Could not export Storage RLS policies.' }
    ($policyResult -join "`n") | Set-Content -Path $policyFile -Encoding UTF8
    $null = (Get-Content $policyFile -Raw | ConvertFrom-Json)

    Write-Host "`n6/7 Downloading all Storage files..." -ForegroundColor Cyan
    & node $storageScript $backupDir
    if ($LASTEXITCODE -ne 0) { throw 'Storage or Auth metadata export failed.' }

    Write-Host "`n7/7 Building backup manifest and SHA-256 checksums..." -ForegroundColor Cyan
    $storageSummary = Get-Content (Join-Path $backupDir 'storage-export-summary.json') -Raw | ConvertFrom-Json
    $authUsersCount = @((Get-Content $authUsersPath -Raw | ConvertFrom-Json)).Count
    $authIdentitiesCount = @((Get-Content $authIdentitiesPath -Raw | ConvertFrom-Json)).Count
    $storageMetadataCount = @((Get-Content $storageObjectsPath -Raw | ConvertFrom-Json)).Count
    $manifest = [ordered]@{
        project_name = 'renterhere'
        project_ref = $projectRef
        created_at_utc = (Get-Date).ToUniversalTime().ToString('o')
        database_files = @('roles.sql', 'schema.sql', 'data.sql')
        storage_bucket_count = $storageSummary.storage_bucket_count
        storage_object_count = $storageSummary.storage_object_count
        auth_users_count = $authUsersCount
        auth_identities_count = $authIdentitiesCount
        storage_metadata_rows = $storageMetadataCount
        storage_policy_file = 'storage-policies.json'
        limitations = @(
            'Supabase CLI database dumps omit the managed auth and storage schemas.',
            'auth-users.json includes the bcrypt password hash but omits one-time confirmation/recovery tokens; auth-identities.json preserves provider identity rows.',
            'Active sessions, refresh tokens, and OAuth provider client secrets are not exported.',
            'Storage files are downloaded separately under the storage folder; bucket settings, object metadata, and Storage policies are exported separately.',
            'Supabase project secrets, PayPal credentials, Google OAuth client secrets, SMTP credentials, and other dashboard settings are not exported.'
        )
    }
    $manifest | ConvertTo-Json -Depth 8 | Set-Content -Path (Join-Path $backupDir 'backup-manifest.json') -Encoding UTF8

    $hashLines = foreach ($file in Get-ChildItem -LiteralPath $backupDir -File -Recurse | Where-Object { $_.Name -ne 'checksums.sha256' }) {
        $hash = Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256
        $relative = $file.FullName.Substring($backupDir.Length).TrimStart('\')
        "$($hash.Hash)  $relative"
    }
    $hashLines | Set-Content -Path (Join-Path $backupDir 'checksums.sha256') -Encoding ASCII

    Write-Host ''
    Write-Host 'BACKUP COMPLETED' -ForegroundColor Green
    Write-Host "Folder: $backupDir" -ForegroundColor Green
    Write-Host "Storage buckets: $($storageSummary.storage_bucket_count)"
    Write-Host "Storage files: $($storageSummary.storage_object_count)"
    Write-Host "Auth users backed up: $authUsersCount"
    Write-Host "Auth identities backed up: $authIdentitiesCount"
    Write-Host 'Copy this folder to an encrypted external drive or another private storage location.'
    Write-Host 'Keep at least two separate copies. Never upload this backup into the public GitHub repository.'
}
catch {
    Write-Host "`nBACKUP FAILED: $($_.Exception.Message)" -ForegroundColor Red
    if (Test-Path $backupDir) { Write-Host "Any partial files were left here for inspection: $backupDir" }
    exit 1
}
finally {
    Remove-Item Env:\SUPABASE_SERVICE_ROLE_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:\SUPABASE_URL -ErrorAction SilentlyContinue
    $dbUrl = $null
    $serviceKey = $null
}
