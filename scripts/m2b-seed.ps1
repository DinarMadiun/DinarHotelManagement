param(
  [switch]$Apply,
  [switch]$Rollback,
  [switch]$AllowRemote,
  [switch]$ConfirmRoomMapping
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($env:DIRECT_URL)) {
  throw 'DIRECT_URL must be set in this fresh PowerShell session.'
}

try {
  $connection = [Uri]$env:DIRECT_URL
} catch {
  throw 'DIRECT_URL is not a valid PostgreSQL connection URL.'
}

if ($connection.Scheme -notin @('postgres', 'postgresql')) {
  throw 'DIRECT_URL must use the postgres or postgresql scheme.'
}

$targetHost = $connection.DnsSafeHost
$databaseName = [Uri]::UnescapeDataString($connection.AbsolutePath.TrimStart('/'))
if ([string]::IsNullOrWhiteSpace($targetHost) -or [string]::IsNullOrWhiteSpace($databaseName)) {
  throw 'DIRECT_URL must include a hostname and database name.'
}

$confirmedHost = $env:CONFIRM_DB_HOST
if ([string]::IsNullOrWhiteSpace($confirmedHost) -or $confirmedHost.Trim() -cne $targetHost) {
  throw "Refusing to connect: DIRECT_URL host '$targetHost' must exactly match CONFIRM_DB_HOST."
}

$remoteHostPattern = '(?i)(^|\.)((supabase\.co)|(supabase\.com)|(neon\.tech))$|vercel'
if ($targetHost -match $remoteHostPattern -and -not $AllowRemote) {
  throw "Refusing remote host '$targetHost'. Pass -AllowRemote only for an explicitly approved fresh production database."
}

if ($Apply -and -not $ConfirmRoomMapping) {
  throw 'Production seeding is blocked until the room mapping has been confirmed with the owner. Pass -ConfirmRoomMapping only after that approval.'
}

$sqlName = if ($Rollback) { 'm2b-production-seed-rollback.sql' } else { 'm2b-production-seed.sql' }
$sqlFile = Join-Path $PSScriptRoot $sqlName
if (-not (Test-Path -LiteralPath $sqlFile -PathType Leaf)) {
  throw "Production seed SQL was not found: $sqlFile"
}

$psql = Get-Command psql -ErrorAction SilentlyContinue
if (-not $psql) {
  throw 'psql is required. Install the PostgreSQL client or use an equivalent guarded docker exec workflow.'
}

if ($Rollback) {
  Write-Host "Mode: $(if ($Apply) { 'ROLLBACK APPLY' } else { 'ROLLBACK DRY RUN' })"
} else {
  Write-Host "Mode: $(if ($Apply) { 'APPLY' } else { 'DRY RUN' })"
}
Write-Host "Target host: $targetHost"
Write-Host "Target database: $databaseName"

if ($Apply) {
  $typedDatabaseName = Read-Host "Type the database name '$databaseName' to continue"
  if ($typedDatabaseName -cne $databaseName) {
    throw 'Database confirmation did not match; no SQL was run.'
  }
}

$applyValue = if ($Apply) { 'true' } else { 'false' }
$mappingValue = if ($ConfirmRoomMapping) { 'true' } else { 'false' }
& $psql.Source `
  --dbname $env:DIRECT_URL `
  --set=ON_ERROR_STOP=1 `
  --set="confirm_db_host=$targetHost" `
  --set="confirm_db_name=$databaseName" `
  --set="apply=$applyValue" `
  --set="confirm_room_mapping=$mappingValue" `
  --file $sqlFile

if ($LASTEXITCODE -ne 0) {
  throw "psql failed with exit code $LASTEXITCODE."
}
