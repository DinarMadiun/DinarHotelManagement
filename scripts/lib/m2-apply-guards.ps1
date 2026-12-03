function ConvertTo-M2CanonicalHost {
  param([Parameter(Mandatory = $true)][System.Uri]$Uri)

  if ($Uri.HostNameType -eq [System.UriHostNameType]::IPv6) {
    return [System.Net.IPAddress]::Parse($Uri.DnsSafeHost).ToString()
  }

  return $Uri.DnsSafeHost
}

function ConvertFrom-M2PostgresUrl {
  param(
    [Parameter(Mandatory = $true)][string]$Value,
    [Parameter(Mandatory = $true)][string]$VariableName
  )

  if ([string]::IsNullOrWhiteSpace($Value)) {
    throw "$VariableName must be set."
  }

  try {
    $uri = [System.Uri]::new($Value, [System.UriKind]::Absolute)
  } catch {
    throw "$VariableName is not a valid PostgreSQL URL."
  }

  if ($uri.Scheme -notin @('postgres', 'postgresql')) {
    throw "$VariableName must use the postgres or postgresql scheme."
  }

  if ([string]::IsNullOrWhiteSpace($uri.DnsSafeHost) -or $uri.Fragment) {
    throw "$VariableName must contain a host and database name, and must not contain a fragment."
  }

  $databaseName = [System.Uri]::UnescapeDataString($uri.AbsolutePath.TrimStart('/'))
  if ([string]::IsNullOrWhiteSpace($databaseName)) {
    throw "$VariableName must contain a database name."
  }

  $port = if ($uri.IsDefaultPort -or $uri.Port -lt 1) { 5432 } else { $uri.Port }
  $hostName = ConvertTo-M2CanonicalHost -Uri $uri

  $queryParameters = @{}
  $rawQuery = $uri.Query.TrimStart('?')
  if ($rawQuery) {
    foreach ($pair in $rawQuery.Split('&')) {
      $separator = $pair.IndexOf('=')
      if ($separator -lt 1) {
        throw "$VariableName has an invalid query parameter."
      }

      try {
        $key = [System.Uri]::UnescapeDataString($pair.Substring(0, $separator))
        $value = [System.Uri]::UnescapeDataString($pair.Substring($separator + 1))
      } catch {
        throw "$VariableName has an invalid query parameter."
      }

      if ($key -notin @('sslmode', 'connect_timeout')) {
        throw "$VariableName query parameters may only be sslmode and connect_timeout."
      }
      if ($queryParameters.ContainsKey($key)) {
        throw "$VariableName must not repeat query parameters."
      }

      if ($key -eq 'sslmode' -and $value -notin @('disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full')) {
        throw "$VariableName has an invalid sslmode value."
      }
      if ($key -eq 'connect_timeout' -and $value -notmatch '^\d+$') {
        throw "$VariableName has an invalid connect_timeout value."
      }

      $queryParameters[$key] = $value
    }
  }

  $encodedUserInfo = $uri.GetComponents(
    [System.UriComponents]::UserInfo,
    [System.UriFormat]::UriEscaped
  )
  $username = ''
  $password = ''
  $hasPasswordField = $false
  $separator = $encodedUserInfo.IndexOf(':')
  if ($separator -ge 0) {
    $username = [System.Uri]::UnescapeDataString($encodedUserInfo.Substring(0, $separator))
    $password = [System.Uri]::UnescapeDataString($encodedUserInfo.Substring($separator + 1))
    $hasPasswordField = $true
  } elseif ($encodedUserInfo) {
    $username = [System.Uri]::UnescapeDataString($encodedUserInfo)
  }

  $credentialFreeBuilder = New-Object System.UriBuilder($uri)
  $credentialFreeBuilder.UserName = ''
  $credentialFreeBuilder.Password = ''
  $credentialFreeBuilder.Port = $port

  return [pscustomobject]@{
    Host = $hostName
    Port = [int]$port
    DatabaseName = $databaseName
    Uri = $uri
    CredentialFreeUrl = $credentialFreeBuilder.Uri.AbsoluteUri
    Username = $username
    Password = $password
    HasPasswordField = $hasPasswordField
  }
}

function Resolve-M2ApplyTarget {
  param(
    [string]$DirectUrl,
    [string]$DatabaseUrl,
    [string]$ConfirmDbHost,
    [switch]$AllowRemote
  )

  $environment = [System.Environment]::GetEnvironmentVariables('Process')
  foreach ($name in @('PGHOST', 'PGHOSTADDR', 'PGDATABASE', 'PGSERVICE', 'PGSERVICEFILE')) {
    if ($environment.Contains($name)) {
      throw "Refusing to run while $name is set."
    }
  }

  $direct = ConvertFrom-M2PostgresUrl -Value $DirectUrl -VariableName 'DIRECT_URL'
  $database = ConvertFrom-M2PostgresUrl -Value $DatabaseUrl -VariableName 'DATABASE_URL'

  if (-not [string]::Equals($direct.Host, $database.Host, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw 'DIRECT_URL and DATABASE_URL hosts must match.'
  }
  if ($direct.Port -ne $database.Port) {
    throw 'DIRECT_URL and DATABASE_URL ports must match.'
  }
  if ($direct.DatabaseName -cne $database.DatabaseName) {
    throw 'DIRECT_URL and DATABASE_URL database names must match.'
  }

  if ([string]::IsNullOrWhiteSpace($ConfirmDbHost) -or $ConfirmDbHost -cne $direct.Host) {
    throw 'CONFIRM_DB_HOST must exactly match the host string shown for DIRECT_URL.'
  }

  $blockedProviderPattern = '(?i)(^|\.)supabase\.(co|com)$|(^|\.)neon\.tech$|vercel'
  if ($direct.Host -match $blockedProviderPattern) {
    throw 'Refusing protected Supabase, Neon, or Vercel host.'
  }

  $localHosts = @('localhost', '127.0.0.1', '::1')
  if ($direct.Host -notin $localHosts -and -not $AllowRemote) {
    throw 'Refusing non-local host without -AllowRemote.'
  }

  if ($direct.DatabaseName -notmatch '(?i)(scratch|restored)') {
    throw "Refusing database name '$($direct.DatabaseName)': it must contain 'scratch' or 'restored'."
  }

  return [pscustomobject]@{
    Host = $direct.Host
    Port = $direct.Port
    DatabaseName = $direct.DatabaseName
    CredentialFreeUrl = $direct.CredentialFreeUrl
    Username = $direct.Username
    Password = $direct.Password
    HasPasswordField = $direct.HasPasswordField
  }
}

function ConvertTo-M2ProcessArgument {
  param([Parameter(Mandatory = $true)][AllowEmptyString()][string]$Value)

  $builder = New-Object System.Text.StringBuilder
  [void]$builder.Append('"')
  $backslashes = 0

  foreach ($character in $Value.ToCharArray()) {
    if ([int]$character -eq 92) {
      $backslashes += 1
      continue
    }

    if ([int]$character -eq 34) {
      if ($backslashes -gt 0) {
        [void]$builder.Append([string]::new([char]92, (2 * $backslashes) + 1))
      } else {
        [void]$builder.Append([char]92)
      }
      [void]$builder.Append([char]34)
    } else {
      if ($backslashes -gt 0) {
        [void]$builder.Append([string]::new([char]92, $backslashes))
      }
      [void]$builder.Append($character)
    }

    $backslashes = 0
  }

  if ($backslashes -gt 0) {
    [void]$builder.Append([string]::new([char]92, 2 * $backslashes))
  }
  [void]$builder.Append('"')
  return $builder.ToString()
}
