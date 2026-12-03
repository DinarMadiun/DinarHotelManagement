param(
  [switch]$Child,
  [string]$CaseName
)

$ErrorActionPreference = 'Stop'
$applyScript = Join-Path $PSScriptRoot 'm2-apply.ps1'
$migrationFile = Join-Path $PSScriptRoot '..\prisma\migrations\20261129000000_hotel_dinar_m2\migration.sql'
$migrationFile = [System.IO.Path]::GetFullPath($migrationFile)

$cases = @(
  [pscustomobject]@{
    Name = 'wrong CONFIRM_DB_HOST'
    DirectUrl = 'postgresql://testuser@127.0.0.1:5432/dinar_m2_scratch'
    DatabaseUrl = 'postgresql://appuser@127.0.0.1:5432/dinar_m2_scratch'
    ConfirmHost = 'localhost'
    AllowRemote = $false
    Pghost = $null
    ShouldPass = $false
  },
  [pscustomobject]@{
    Name = 'fake Supabase host remains blocked with AllowRemote'
    DirectUrl = 'postgresql://testuser@db.fake.supabase.co:5432/dinar_m2_scratch'
    DatabaseUrl = 'postgresql://appuser@db.fake.supabase.co:5432/dinar_m2_scratch'
    ConfirmHost = 'db.fake.supabase.co'
    AllowRemote = $true
    Pghost = $null
    ShouldPass = $false
  },
  [pscustomobject]@{
    Name = 'database name without scratch or restored'
    DirectUrl = 'postgresql://testuser@localhost:5432/dinar_m2'
    DatabaseUrl = 'postgresql://appuser@localhost:5432/dinar_m2'
    ConfirmHost = 'localhost'
    AllowRemote = $false
    Pghost = $null
    ShouldPass = $false
  },
  [pscustomobject]@{
    Name = 'DATABASE_URL missing'
    DirectUrl = 'postgresql://testuser@localhost:5432/dinar_m2_scratch'
    DatabaseUrl = $null
    ConfirmHost = 'localhost'
    AllowRemote = $false
    Pghost = $null
    ShouldPass = $false
  },
  [pscustomobject]@{
    Name = 'DATABASE_URL on another host'
    DirectUrl = 'postgresql://testuser@localhost:5432/dinar_m2_scratch'
    DatabaseUrl = 'postgresql://appuser@127.0.0.1:5432/dinar_m2_scratch'
    ConfirmHost = 'localhost'
    AllowRemote = $false
    Pghost = $null
    ShouldPass = $false
  },
  [pscustomobject]@{
    Name = 'DATABASE_URL on same host but different database'
    DirectUrl = 'postgresql://testuser@localhost:5432/dinar_m2_scratch'
    DatabaseUrl = 'postgresql://appuser@localhost:5432/dinar_m2_restored'
    ConfirmHost = 'localhost'
    AllowRemote = $false
    Pghost = $null
    ShouldPass = $false
  },
  [pscustomobject]@{
    Name = 'DATABASE_URL on same host but different port'
    DirectUrl = 'postgresql://testuser@localhost:5432/dinar_m2_scratch'
    DatabaseUrl = 'postgresql://appuser@localhost:5433/dinar_m2_scratch'
    ConfirmHost = 'localhost'
    AllowRemote = $false
    Pghost = $null
    ShouldPass = $false
  },
  [pscustomobject]@{
    Name = 'DIRECT_URL target-override query rejected'
    DirectUrl = 'postgresql://testuser@localhost:5432/dinar_m2_scratch?host=other'
    DatabaseUrl = 'postgresql://appuser@localhost:5432/dinar_m2_scratch'
    ConfirmHost = 'localhost'
    AllowRemote = $false
    Pghost = $null
    ShouldPass = $false
  },
  [pscustomobject]@{
    Name = 'PGHOST environment override rejected'
    DirectUrl = 'postgresql://testuser@localhost:5432/dinar_m2_scratch'
    DatabaseUrl = 'postgresql://appuser@localhost:5432/dinar_m2_scratch'
    ConfirmHost = 'localhost'
    AllowRemote = $false
    Pghost = 'other'
    ShouldPass = $false
  },
  [pscustomobject]@{
    Name = 'remote host refused without AllowRemote'
    DirectUrl = 'postgresql://testuser@db.example.com:5432/dinar_m2_scratch'
    DatabaseUrl = 'postgresql://appuser@db.example.com:5432/dinar_m2_scratch'
    ConfirmHost = 'db.example.com'
    AllowRemote = $false
    Pghost = $null
    ShouldPass = $false
  },
  [pscustomobject]@{
    Name = 'valid local scratch URL passes DryRun'
    DirectUrl = 'postgresql://testuser@localhost/dinar_m2_scratch?sslmode=prefer&connect_timeout=5'
    DatabaseUrl = 'postgresql://appuser@localhost:5432/dinar_m2_scratch'
    ConfirmHost = 'localhost'
    AllowRemote = $false
    Pghost = $null
    ShouldPass = $true
  }
)

if ($Child) {
  $testCase = $cases | Where-Object { $_.Name -eq $CaseName } | Select-Object -First 1
  if (-not $testCase) {
    Write-Output 'M2_APPLY_TEST_UNKNOWN_CASE'
    exit 2
  }

  $env:DIRECT_URL = $testCase.DirectUrl
  if ($null -eq $testCase.DatabaseUrl) {
    Remove-Item Env:\DATABASE_URL -ErrorAction SilentlyContinue
  } else {
    $env:DATABASE_URL = $testCase.DatabaseUrl
  }
  $env:CONFIRM_DB_HOST = $testCase.ConfirmHost
  foreach ($name in @('PGHOST', 'PGHOSTADDR', 'PGDATABASE', 'PGSERVICE', 'PGSERVICEFILE', 'PGPASSWORD')) {
    Remove-Item "Env:\$name" -ErrorAction SilentlyContinue
  }
  if ($testCase.Pghost) {
    $env:PGHOST = $testCase.Pghost
  }
  $env:PATH = ''

  try {
    $applyParameters = @{
      SqlFile = $migrationFile
      DryRun = $true
    }
    if ($testCase.AllowRemote) {
      $applyParameters.AllowRemote = $true
    }

    & $applyScript @applyParameters
    if ($testCase.ShouldPass) {
      Write-Output 'M2_APPLY_DRYRUN_OK'
      exit 0
    }

    Write-Output 'M2_APPLY_UNEXPECTED_PASS'
    exit 1
  } catch {
    if (-not $testCase.ShouldPass) {
      Write-Output 'M2_APPLY_GUARD_REFUSED'
      exit 0
    }

    Write-Output 'M2_APPLY_UNEXPECTED_REFUSAL'
    exit 1
  }
}

$powershellExe = Join-Path $PSHOME 'powershell.exe'
$failed = $false
foreach ($testCase in $cases) {
  $output = @(
    & $powershellExe -NoProfile -NonInteractive -ExecutionPolicy Bypass `
      -File $PSCommandPath -Child -CaseName $testCase.Name 2>&1
  )
  $childExitCode = $LASTEXITCODE
  $expectedMarker = if ($testCase.ShouldPass) { 'M2_APPLY_DRYRUN_OK' } else { 'M2_APPLY_GUARD_REFUSED' }
  $passed = $childExitCode -eq 0 -and $output -contains $expectedMarker

  if ($passed) {
    Write-Output "PASS: $($testCase.Name)"
  } else {
    Write-Output "FAIL: $($testCase.Name)"
    $failed = $true
  }
}

if ($failed) {
  exit 1
}
