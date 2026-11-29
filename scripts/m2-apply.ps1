param(
  [Parameter(Mandatory = $true)]
  [string]$SqlFile,
  [switch]$AllowRemote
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

if ($databaseName -notmatch '(?i)(scratch|restored)') {
  throw "Refusing to apply M2 SQL: database name '$databaseName' must contain 'scratch' or 'restored'."
}

$remoteHostPattern = '(?i)(^|\.)((supabase\.co)|(supabase\.com)|(neon\.tech))$|vercel'
if ($targetHost -match $remoteHostPattern -and -not $AllowRemote) {
  throw "Refusing remote host '$targetHost'. Pass -AllowRemote only for an explicitly approved disposable target."
}

$resolvedSqlFile = (Resolve-Path -LiteralPath $SqlFile).Path
if ([IO.Path]::GetExtension($resolvedSqlFile) -ine '.sql') {
  throw 'SqlFile must be a .sql file.'
}

$psql = Get-Command psql -ErrorAction SilentlyContinue
if (-not $psql) {
  throw 'psql is required. Install the PostgreSQL client or use an equivalent guarded docker exec workflow.'
}

Write-Host "Target host: $targetHost"
Write-Host "Target database: $databaseName"
$typedDatabaseName = Read-Host "Type the database name '$databaseName' to continue"
if ($typedDatabaseName -cne $databaseName) {
  throw 'Database confirmation did not match; no SQL was run.'
}

& $psql.Source `
  --dbname $env:DIRECT_URL `
  --set=ON_ERROR_STOP=1 `
  --set="confirm_db_host=$targetHost" `
  --set="confirm_db_name=$databaseName" `
  --file $resolvedSqlFile
if ($LASTEXITCODE -ne 0) {
  throw "psql failed with exit code $LASTEXITCODE."
}
