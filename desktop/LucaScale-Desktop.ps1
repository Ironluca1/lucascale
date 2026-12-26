#Requires -Version 5.1
<#
.SYNOPSIS
  LucaScale desktop presence — marks you Working on lucascale.xyz/team while this runs.
#>
[CmdletBinding()]
param(
  [switch]$Install,
  [switch]$Uninstall,
  [string]$Site = "https://lucascale.xyz"
)

$ErrorActionPreference = "Stop"
$Ua = "LucaScale-Desktop/1.0"
$HeartbeatSeconds = 60
$DataDir = Join-Path $env:APPDATA "lucascale"
$SessionPath = Join-Path $DataDir "session.json"
$InstallDir = Join-Path $env:LOCALAPPDATA "LucaScaleDesktop"
$ScriptTarget = Join-Path $InstallDir "LucaScale-Desktop.ps1"
$StartupDir = [Environment]::GetFolderPath("Startup")
$ShortcutPath = Join-Path $StartupDir "LucaScale Desktop.lnk"
$VbsLauncher = Join-Path $InstallDir "start-hidden.vbs"

function Write-Info([string]$Message) {
  Write-Host "[LucaScale] $Message"
}

function Ensure-DataDir {
  if (-not (Test-Path $DataDir)) {
    New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
  }
}

function Get-StartupShortcut {
  if (-not (Test-Path $ShortcutPath)) { return $false }
  return $true
}

function Install-Autostart {
  if (-not (Test-Path $InstallDir)) {
    New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
  }

  $source = $PSCommandPath
  if (-not $source -or -not (Test-Path $source)) {
    throw "Could not locate this script to install."
  }
  Copy-Item -Path $source -Destination $ScriptTarget -Force

  @"
Set sh = CreateObject("WScript.Shell")
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File ""$ScriptTarget""", 0, False
"@ | Set-Content -Path $VbsLauncher -Encoding ASCII

  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut($ShortcutPath)
  $shortcut.TargetPath = "wscript.exe"
  $shortcut.Arguments = "`"$VbsLauncher`""
  $shortcut.WorkingDirectory = $InstallDir
  $shortcut.WindowStyle = 7
  $shortcut.Description = "LucaScale Desktop — Working status"
  $shortcut.Save()

  Write-Info "Installed to $InstallDir"
  Write-Info "Autostart enabled (runs hidden at Windows sign-in)."
}

function Uninstall-Autostart {
  if (Test-Path $ShortcutPath) { Remove-Item $ShortcutPath -Force }
  if (Test-Path $InstallDir) { Remove-Item $InstallDir -Recurse -Force }
  Write-Info "Autostart and install folder removed. Session kept in $DataDir"
}

function Read-Session {
  if (-not (Test-Path $SessionPath)) { return $null }
  try {
    return Get-Content -Raw -Path $SessionPath | ConvertFrom-Json
  } catch {
    return $null
  }
}

function Save-Session($Session) {
  Ensure-DataDir
  $payload = [ordered]@{
    access_token  = $Session.access_token
    refresh_token = $Session.refresh_token
    expires_at    = $Session.expires_at
    email         = $Session.email
  }
  ($payload | ConvertTo-Json) | Set-Content -Path $SessionPath -Encoding UTF8
}

function Clear-Session {
  if (Test-Path $SessionPath) { Remove-Item $SessionPath -Force }
}

function Get-PublicConfig {
  $res = Invoke-RestMethod -Method Get -Uri "$Site/api/public-config" -Headers @{
    Accept     = "application/json"
    "User-Agent" = $Ua
  }
  if (-not $res.supabaseUrl -or -not $res.supabasePublishableKey) {
    throw "Public config missing Supabase keys."
  }
  return $res
}

function Invoke-Supabase {
  param(
    [Parameter(Mandatory)][string]$Method,
    [Parameter(Mandatory)][string]$Url,
    [Parameter(Mandatory)]$Config,
    [hashtable]$Headers = @{},
    $Body = $null,
    [string]$Bearer = $null
  )
  $h = @{
    apikey         = $Config.supabasePublishableKey
    "Content-Type" = "application/json"
    "User-Agent"   = $Ua
  }
  foreach ($key in $Headers.Keys) { $h[$key] = $Headers[$key] }
  if ($Bearer) { $h.Authorization = "Bearer $Bearer" }
  else { $h.Authorization = "Bearer $($Config.supabasePublishableKey)" }

  $params = @{
    Method  = $Method
    Uri     = $Url
    Headers = $h
  }
  if ($null -ne $Body) {
    $params.Body = ($Body | ConvertTo-Json -Compress)
  }
  return Invoke-RestMethod @params
}

function Get-QueryParam([Uri]$Uri, [string]$Name) {
  if (-not $Uri.Query) { return $null }
  foreach ($pair in $Uri.Query.TrimStart("?").Split("&")) {
    $parts = $pair.Split("=", 2)
    if ($parts.Count -ge 1 -and [Uri]::UnescapeDataString($parts[0]) -eq $Name) {
      if ($parts.Count -lt 2) { return "" }
      return [Uri]::UnescapeDataString($parts[1])
    }
  }
  return $null
}

function Resolve-MagicLinkInput([string]$Raw, [string]$Email) {
  $value = $Raw.Trim().Trim('"').Trim("'")
  if (-not $value) { throw "Cancelled." }

  # 6–8 digit email OTP (if the Auth template uses {{ .Token }})
  if ($value -match '^\d{6,8}$') {
    return @{ type = "email"; email = $Email; token = $value }
  }

  # Pasted "Sign in" URL from the Supabase email
  if ($value -match '^https?://') {
    try {
      $uri = [Uri]$value
    } catch {
      throw "That does not look like a valid sign-in link."
    }
    $token = Get-QueryParam $uri "token"
    $tokenHash = Get-QueryParam $uri "token_hash"
    $type = Get-QueryParam $uri "type"
    if (-not $type) { $type = "magiclink" }

    # Supabase magic-link emails put the hash in ?token=… — verify needs token_hash.
    if (-not $tokenHash -and $token -and $token -notmatch '^\d{6,8}$') {
      $tokenHash = $token
      $token = $null
    }

    if ($tokenHash) {
      return @{ type = "magiclink"; token_hash = $tokenHash }
    }
    if ($token) {
      $body = @{ type = $type; token = $token }
      if ($Email) { $body.email = $Email }
      return $body
    }
    throw "Could not find a token in that link. Copy the full Sign-in URL from the email."
  }

  throw "Paste the full Sign-in link from the email (or a 6-digit code)."
}

function Login-Interactive($Config) {
  Write-Host ""
  Write-Host "LucaScale Desktop — once-only sign-in"
  Write-Host "Bottin:   compagnoneluca20@gmail.com"
  Write-Host "Träbing:  gleggmire.berkoli@gmail.com"
  Write-Host ""
  $email = Read-Host "Email"
  if (-not $email) { throw "Cancelled." }

  Write-Host ""
  Write-Info "If you already have a Sign-in link, paste it now."
  Write-Info "Leave empty only if you want Supabase to email a new one."
  $pasted = Read-Host "Sign-in link"

  if (-not $pasted.Trim()) {
    try {
      Invoke-Supabase -Method Post -Config $Config `
        -Url "$($Config.supabaseUrl)/auth/v1/otp" `
        -Body @{ email = $email; create_user = $false } | Out-Null
    } catch {
      $msg = $_.Exception.Message
      if ($msg -match '429|Too Many Requests') {
        throw "Email rate limit hit. Wait ~10–15 min, or paste a Sign-in link from someone who can generate one (no new email needed)."
      }
      throw
    }
    Write-Info "Email sent. Right-click Sign in → Copy link address → paste here."
    Write-Info "Do not open the link in the browser."
    $pasted = Read-Host "Sign-in link"
  }

  $verifyBody = Resolve-MagicLinkInput -Raw $pasted -Email $email

  $verified = Invoke-Supabase -Method Post -Config $Config `
    -Url "$($Config.supabaseUrl)/auth/v1/verify" `
    -Body $verifyBody

  if (-not $verified.access_token) { throw "Login failed. Get a fresh Sign-in link and try again." }
  $session = [pscustomobject]@{
    access_token  = $verified.access_token
    refresh_token = $verified.refresh_token
    expires_at    = $verified.expires_at
    email         = $email
  }
  Save-Session $session
  return $session
}

function Refresh-Session($Config, $Session) {
  # GoTrue expects JSON here (form bodies return 400 bad_json).
  $res = Invoke-Supabase -Method Post -Config $Config `
    -Url "$($Config.supabaseUrl)/auth/v1/token?grant_type=refresh_token" `
    -Body @{ refresh_token = $Session.refresh_token }

  if (-not $res.access_token) { throw "Session refresh failed." }
  $next = [pscustomobject]@{
    access_token  = $res.access_token
    refresh_token = $res.refresh_token
    expires_at    = $res.expires_at
    email         = $Session.email
  }
  Save-Session $next
  return $next
}

function Send-Heartbeat($Session) {
  $null = Invoke-RestMethod -Method Post -Uri "$Site/api/presence" -Headers @{
    Authorization    = "Bearer $($Session.access_token)"
    "Content-Type"   = "application/json"
    "User-Agent"     = $Ua
  } -Body (@{ source = "desktop" } | ConvertTo-Json -Compress)
}

if ($Uninstall) {
  Uninstall-Autostart
  exit 0
}

if ($Install) {
  Install-Autostart
  Write-Info "Starting agent…"
  & $ScriptTarget
  exit $LASTEXITCODE
}

# First interactive run from the zip: auto-install autostart into AppData.
$runningFromInstall = $PSCommandPath -and ($PSCommandPath -eq $ScriptTarget)
if (-not $runningFromInstall -and -not (Get-StartupShortcut)) {
  try {
    Install-Autostart
  } catch {
    Write-Info "Autostart setup skipped: $($_.Exception.Message)"
  }
}

try {
  $config = Get-PublicConfig
  $session = Read-Session
  if ($session -and $session.access_token -and $session.refresh_token) {
    try {
      $session = Refresh-Session $config $session
      Write-Info "Signed in as $($session.email)"
    } catch {
      Clear-Session
      $session = Login-Interactive $config
      Write-Info "Signed in as $($session.email)"
    }
  } else {
    $session = Login-Interactive $config
    Write-Info "Signed in as $($session.email)"
  }

  Write-Info "Heartbeat every ${HeartbeatSeconds}s → $Site (Working)"
  Write-Info "Leave this running. Close the window or End Task to go Away."

  while ($true) {
    try {
      $expiresAt = 0
      [void][long]::TryParse([string]$session.expires_at, [ref]$expiresAt)
      $needsRefresh = $expiresAt -le 0 -or (([DateTimeOffset]::UtcNow.ToUnixTimeSeconds()) -ge ($expiresAt - 120))
      if ($needsRefresh) {
        $session = Refresh-Session $config $session
      }
      Send-Heartbeat $session
      Write-Info "$(Get-Date -Format T) Working"
    } catch {
      Write-Info "$(Get-Date -Format T) $($_.Exception.Message)"
      if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) {
        Clear-Session
        throw "Session rejected — run the app again to sign in."
      }
    }
    Start-Sleep -Seconds $HeartbeatSeconds
  }
} catch {
  Write-Host ""
  Write-Host $_.Exception.Message -ForegroundColor Red
  if (-not $runningFromInstall) {
    Read-Host "Press Enter to close"
  }
  exit 1
}
