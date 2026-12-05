param(
  [switch]$ConfirmPurge,
  [switch]$AllowRemote
)

$ErrorActionPreference = 'Stop'

if ([string]::IsNullOrWhiteSpace($env:DIRECT_URL)) {
  throw 'DIRECT_URL must be set in this PowerShell session.'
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
  throw "Refusing to connect: DIRECT_URL host '$targetHost' must strictly match CONFIRM_DB_HOST."
}

$remoteHostPattern = '(?i)(^|\.)((supabase\.co)|(supabase\.com)|(neon\.tech))$|vercel'
if ($targetHost -match $remoteHostPattern -and -not $AllowRemote) {
  throw "Refusing remote host '$targetHost'. Pass -AllowRemote only for an explicitly approved database."
}

Write-Host "Mode: $(if ($ConfirmPurge) { 'PURGE APPLY' } else { 'DRY RUN' })"
Write-Host "Target host: $targetHost"
Write-Host "Target database: $databaseName"

$tsxArgs = @('exec', 'tsx', (Join-Path $PSScriptRoot 'purge-transaction-data.ts'))
if ($AllowRemote) {
  $tsxArgs += '--allow-remote'
}

if ($ConfirmPurge) {
  $typedDatabaseName = Read-Host "Type the exact database name '$databaseName' to confirm PURGE"
  if ($typedDatabaseName -cne $databaseName) {
    throw 'Database confirmation did not match; purge cancelled.'
  }
  $tsxArgs += '--confirm-purge'
  $tsxArgs += '--confirm-db-name'
  $tsxArgs += $typedDatabaseName
}

& pnpm @tsxArgs
if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}
