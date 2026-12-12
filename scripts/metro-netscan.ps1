<#
.SYNOPSIS
  Signal trace for mod-metro-menu: where your traffic leaves your network, and
  which edge the Claude API answers from. Writes one JSON file the mod reads.

.DESCRIPTION
  Run it before starting Claude Code, or let the mod run it when its reading is
  missing or older than 12 hours.

  What it measures, and what it cannot:
    - YOUR EXIT: your public IP as the internet sees it (ipinfo.io/json), with
      its city, country and network (ASN). This is your side of the connection:
      your ISP, office network or VPN.
    - API EDGE: the address api.anthropic.com resolves to from this machine,
      and its network. This is the front door the client connects to (anycast /
      CDN), NOT the datacenter where the model processes the session.
    - PROCESSING: Anthropic does not disclose to the client where inference
      runs, so the file records it as not disclosed. Nothing here guesses it.

  Network calls: ipinfo.io sees your public IP (twice: once for you, once with
  the edge IP in the URL) plus a DNS lookup of api.anthropic.com. No token, no
  user name, no other data is sent.

.PARAMETER OutFile
  Where to write the JSON. Default: <mod folder>\data\metro-net.json.

.EXAMPLE
  pwsh -NoProfile -File "$HOME\.claude\mods\claude-metro-menu\scripts\metro-netscan.ps1"
#>
[CmdletBinding()]
param(
  [string]$OutFile = (Join-Path (Split-Path $PSScriptRoot -Parent) 'data\metro-net.json'),
  [string]$ApiHost = 'api.anthropic.com',
  [int]$TimeoutSec = 8
)

$ErrorActionPreference = 'Stop'
$errors = New-Object System.Collections.Generic.List[string]

function Get-IpInfo([string]$Ip) {
  $uri = if ($Ip) { "https://ipinfo.io/$Ip/json" } else { 'https://ipinfo.io/json' }
  $r = Invoke-RestMethod -Uri $uri -TimeoutSec $TimeoutSec -Headers @{ Accept = 'application/json' }
  [ordered]@{
    ip       = [string]$r.ip
    city     = [string]$r.city
    region   = [string]$r.region
    country  = [string]$r.country
    org      = [string]$r.org
    timezone = [string]$r.timezone
    anycast  = [bool]$r.anycast
  }
}

# 1. Your exit: the public IP this machine leaves through.
$egress = $null
try { $egress = Get-IpInfo $null } catch { $errors.Add("egress: $($_.Exception.Message)") }

# 2. API edge: what api.anthropic.com resolves to here, and whose network that is.
$edge = $null
try {
  $addr = [System.Net.Dns]::GetHostAddresses($ApiHost) |
    Where-Object { $_.AddressFamily -eq [System.Net.Sockets.AddressFamily]::InterNetwork } |
    Select-Object -First 1
  if (-not $addr) { throw "no IPv4 address for $ApiHost" }
  $edge = [ordered]@{ host = $ApiHost; ip = $addr.IPAddressToString }
  try {
    $info = Get-IpInfo $edge.ip
    foreach ($k in 'city', 'region', 'country', 'org', 'anycast') { $edge[$k] = $info[$k] }
  } catch { $errors.Add("edge lookup: $($_.Exception.Message)") }
} catch { $errors.Add("edge dns: $($_.Exception.Message)") }

$status = if ($egress -and $edge) { 'ok' } elseif ($egress -or $edge) { 'partial' } else { 'unknown' }

$result = [ordered]@{
  version    = 1
  status     = $status
  measuredAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  egress     = $egress
  apiEdge    = $edge
  processing = 'not disclosed by Anthropic'
  errors     = @($errors)
}

$dir = Split-Path $OutFile -Parent
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
# UTF-8 without BOM, so Windows PowerShell 5.1 writes the same bytes as pwsh 7.
[System.IO.File]::WriteAllText($OutFile, ($result | ConvertTo-Json -Depth 5), (New-Object System.Text.UTF8Encoding $false))

Write-Host "Signal trace ($status) written to $OutFile"
if ($egress) { Write-Host "  YOUR EXIT  $($egress.ip) | $($egress.city), $($egress.country) | $($egress.org)" }
if ($edge)   { Write-Host "  API EDGE   $($edge.host) -> $($edge.ip) | $($edge.country) | $($edge.org)" }
Write-Host '  PROCESSING not disclosed by Anthropic'
foreach ($e in $errors) { Write-Warning $e }
