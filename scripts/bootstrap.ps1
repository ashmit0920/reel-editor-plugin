# Reel Studio first step on Windows 10/11: make sure there is a Node to run the studio with.
# Uses a Node that is already installed (22.19 or newer); otherwise downloads the pinned
# official build from nodejs.org into %USERPROFILE%\.reel-studio\runtime\node, checks its
# SHA-256 and unpacks it there. No admin rights, no installer.
# Prints one JSON line: {"ok":true,"node":"<path>","version":"x.y.z","installed":true|false}
# or {"ok":false,"error":"<plain sentence>","code":"..."}.
#
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\bootstrap.ps1 [-Check]
#
# The pins below must match config/runtime.json (a test keeps them in step).
param([switch]$Check)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$NodeVersion = "24.24.0"
$NodeMin = [version]"22.19.0"
$Pins = @{
  "x64"   = "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"
  "arm64" = "e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f"
}

$Runtime = if ($env:REEL_STUDIO_RUNTIME) { $env:REEL_STUDIO_RUNTIME } else { Join-Path $env:USERPROFILE ".reel-studio\runtime" }

function Out-Json($obj) { $obj | ConvertTo-Json -Compress | Write-Output }
function Fail($msg, $code) { Out-Json ([ordered]@{ ok = $false; error = $msg; code = $code }); exit 1 }
function Ok($path, $v, $installed) { Out-Json ([ordered]@{ ok = $true; node = $path; version = $v; installed = $installed }); exit 0 }

function Usable($path) {
  if (-not $path -or -not (Test-Path $path)) { return $null }
  try { $v = (& $path --version 2>$null).Trim().TrimStart("v") } catch { return $null }
  try { if ([version]$v -ge $NodeMin) { return $v } } catch { }
  return $null
}

# 1. Our own Node, from an earlier run.
$Own = Join-Path $Runtime "node\node.exe"
$v = Usable $Own
if ($v) { Ok $Own $v $false }

# 2. A Node already on this computer (unless told to ignore it, for testing).
if (-not $env:REEL_STUDIO_IGNORE_SYSTEM_NODE) {
  $sys = Get-Command node -ErrorAction SilentlyContinue
  if ($sys) { $v = Usable $sys.Source; if ($v) { Ok $sys.Source $v $false } }
}

if ($Check) { Fail "Reel Studio needs a helper program that isn't installed yet." "no_node" }

# 3. Download the pinned build.
$Arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64" -or $env:PROCESSOR_ARCHITEW6432 -eq "ARM64") { "arm64" } else { "x64" }
$Name = "node-v$NodeVersion-win-$Arch"
$Url = "https://nodejs.org/dist/v$NodeVersion/$Name.zip"
$Sum = $Pins[$Arch]
if ($env:REEL_STUDIO_NODE_URL -and $env:REEL_STUDIO_NODE_SHA256) {
  $Url = $env:REEL_STUDIO_NODE_URL; $Sum = $env:REEL_STUDIO_NODE_SHA256
  if ($env:REEL_STUDIO_NODE_DIR) { $Name = $env:REEL_STUDIO_NODE_DIR }
}

try { New-Item -ItemType Directory -Force -Path $Runtime | Out-Null } catch { Fail "I couldn't make a folder in your user folder, so check there is free space." "no_space" }
$Tmp = Join-Path $Runtime ".node-staging"
if (Test-Path $Tmp) { Remove-Item -Recurse -Force $Tmp }
New-Item -ItemType Directory -Force -Path $Tmp | Out-Null
$Archive = Join-Path $Tmp "node.zip"

try {
  # curl.exe ships with Windows 10 (1803+) and 11 and follows proxy settings; fall back to PowerShell.
  $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
  if ($curl) {
    & $curl.Source -fsSL --retry 3 --connect-timeout 20 -o $Archive $Url 2>$null
    if ($LASTEXITCODE -ne 0) { throw "curl failed" }
  } else {
    Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $Archive
  }
} catch {
  Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue
  Fail "I couldn't download a helper program, so check your internet connection and try again." "download_failed"
}

$Got = (Get-FileHash -Algorithm SHA256 -Path $Archive).Hash.ToLower()
if ($Got -ne $Sum) {
  Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue
  Fail "A download didn't match what I expected, so I stopped to keep your computer safe; try again later." "checksum_mismatch"
}

try { Expand-Archive -Path $Archive -DestinationPath $Tmp -Force } catch { }
if (-not (Test-Path (Join-Path $Tmp "$Name\node.exe"))) {
  Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue
  Fail "A download came through damaged, so try again." "bad_archive"
}

$Dest = Join-Path $Runtime "node"
if (Test-Path $Dest) { Remove-Item -Recurse -Force $Dest }
Move-Item (Join-Path $Tmp $Name) $Dest
Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue

$v = Usable $Own
if ($v) { Ok $Own $v $true }
Fail "The helper program downloaded but won't start on this computer; the setup guide has other options." "node_broken"
