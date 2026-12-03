param(
  [Parameter(Mandatory = $true)][string]$SqlFile,
  [switch]$AllowRemote,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'lib\m2-apply-guards.ps1')

$target = Resolve-M2ApplyTarget `
  -DirectUrl $env:DIRECT_URL `
  -DatabaseUrl $env:DATABASE_URL `
  -ConfirmDbHost $env:CONFIRM_DB_HOST `
  -AllowRemote:$AllowRemote

Write-Host "Target host: $($target.Host)"
Write-Host "Target database: $($target.DatabaseName)"

if ($DryRun) {
  Write-Host 'Dry run validation passed. No database connection was made.'
  return
}

if (-not $target.HasPasswordField -or [string]::IsNullOrWhiteSpace($target.Username)) {
  throw 'DIRECT_URL must include a username and password field for a real apply.'
}

if (-not (Test-Path -LiteralPath $SqlFile -PathType Leaf)) {
  throw "SQL file not found: $SqlFile"
}
$resolvedSqlFile = (Resolve-Path -LiteralPath $SqlFile).Path

$psql = Get-Command psql -CommandType Application -ErrorAction SilentlyContinue
if (-not $psql) {
  throw 'psql was not found on PATH.'
}

$confirmation = Read-Host "Type the database name '$($target.DatabaseName)' to continue"
if ($confirmation -cne $target.DatabaseName) {
  throw 'Database confirmation did not match.'
}

$arguments = @(
  '--dbname', $target.CredentialFreeUrl,
  '--username', $target.Username,
  '--set=ON_ERROR_STOP=1',
  "--set=confirm_db_host=$($target.Host)",
  '--file', $resolvedSqlFile
)

$startInfo = New-Object System.Diagnostics.ProcessStartInfo
$startInfo.FileName = $psql.Source
$startInfo.Arguments = ($arguments | ForEach-Object {
  ConvertTo-M2ProcessArgument -Value $_
}) -join ' '
$startInfo.UseShellExecute = $false
$startInfo.EnvironmentVariables['PGPASSWORD'] = $target.Password

$process = New-Object System.Diagnostics.Process
$process.StartInfo = $startInfo
$exitCode = $null

try {
  if (-not $process.Start()) {
    throw 'Unable to start psql.'
  }
  $process.WaitForExit()
  $exitCode = $process.ExitCode
} finally {
  [void]$startInfo.EnvironmentVariables.Remove('PGPASSWORD')
  $process.Dispose()
}

if ($exitCode -ne 0) {
  throw "psql failed with exit code $exitCode."
}

Write-Host 'M2 SQL apply completed.'
