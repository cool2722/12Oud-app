# 12Oud one-click setup
#   1. gets the engine (portable Node.js) if this PC does not have it - nothing to install
#   2. puts a 12Oud icon on the Desktop
#   3. double-clicks that icon for you, which starts the app and opens the dashboard
# Safe to run again at any time.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}

$Root    = Split-Path -Parent $PSScriptRoot
$NodeDir = Join-Path $Root 'runtime\node'
$NodeExe = Join-Path $NodeDir 'node.exe'
$Server  = Join-Path $Root 'app\server.js'
Set-Location $Root
try { $Host.UI.RawUI.WindowTitle = '12Oud - setup' } catch {}

function Step($n, $text) { Write-Host ''; Write-Host ('  [{0}/3] {1}' -f $n, $text) -ForegroundColor Cyan }
function Info($text)     { Write-Host ('        ' + $text) }
function Good($text)     { Write-Host ('        ' + $text) -ForegroundColor Green }

function Test-Node([string]$exe) {
  try {
    $v = & $exe -v 2>$null
    if ($v -match '^v(\d+)\.(\d+)') {
      $maj = [int]$Matches[1]; $min = [int]$Matches[2]
      return (($maj -ge 24) -or ($maj -eq 22 -and $min -ge 13))
    }
  } catch {}
  return $false
}

function Get-PortableNode {
  $arch = 'x64'
  if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { $arch = 'arm64' }
  $pattern = 'node-v24\.\d+\.\d+-win-' + $arch + '\.zip\s*$'
  foreach ($base in @('https://nodejs.org/dist/latest-v24.x/', 'https://nodejs.org/dist/v24.22.3/')) {
    $tmp = Join-Path $env:TEMP ('12oud-' + [guid]::NewGuid().ToString('N'))
    try {
      $sums = (Invoke-WebRequest -Uri ($base + 'SHASUMS256.txt') -UseBasicParsing -TimeoutSec 60).Content
      if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
      $line = ($sums -split "`n") | Where-Object { $_ -match $pattern } | Select-Object -First 1
      if (-not $line) { continue }
      $bits = $line.Trim() -split '\s+'
      $hash = $bits[0]; $file = $bits[1]
      New-Item -ItemType Directory -Force -Path $tmp | Out-Null
      $zip = Join-Path $tmp $file
      Info 'Downloading (about 30 MB, one time only)...'
      Invoke-WebRequest -Uri ($base + $file) -OutFile $zip -UseBasicParsing -TimeoutSec 900
      if ((Get-FileHash -Path $zip -Algorithm SHA256).Hash.ToLower() -ne $hash.ToLower()) { throw 'The download was damaged.' }
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      $z = [System.IO.Compression.ZipFile]::OpenRead($zip)
      try {
        $entry = $z.Entries | Where-Object { $_.FullName -like '*/node.exe' } | Select-Object -First 1
        if (-not $entry) { throw 'The download did not contain the engine.' }
        New-Item -ItemType Directory -Force -Path $NodeDir | Out-Null
        [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $NodeExe, $true)
      } finally { $z.Dispose() }
      return $true
    } catch {
      Info ('That source did not work (' + $_.Exception.Message + '). Trying another...')
    } finally {
      if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
    }
  }
  return $false
}

function Get-Ports {
  $ports = @(80, 8080)
  foreach ($f in @('config.json', 'config.local.json')) {
    $p = Join-Path $Root $f
    if (Test-Path $p) {
      try {
        $c = Get-Content $p -Raw | ConvertFrom-Json
        $list = @()
        if ($c.port) { $list += [int]$c.port }
        if ($c.fallbackPort) { $list += [int]$c.fallbackPort }
        if ($list.Count -gt 0) { $ports = $list }
      } catch {}
    }
  }
  return $ports
}

function Wait-ForApp([int]$seconds) {
  $ports = Get-Ports
  for ($i = 0; $i -lt ($seconds * 2); $i++) {
    Start-Sleep -Milliseconds 500
    foreach ($p in $ports) {
      try {
        $r = Invoke-WebRequest -Uri ('http://127.0.0.1:' + $p + '/api/ping') -UseBasicParsing -TimeoutSec 2
        if ($r.Content -match '"ok":true') { return $true }
      } catch {}
    }
  }
  return $false
}

Write-Host ''
Write-Host '  ================================================' -ForegroundColor Yellow
Write-Host '    12OUD QATAR  -  one-click setup' -ForegroundColor Yellow
Write-Host '    Please wait. This window closes by itself.' -ForegroundColor Yellow
Write-Host '  ================================================' -ForegroundColor Yellow

try {
  # Files from a downloaded zip are marked "untrusted" by Windows - clear that mark.
  Get-ChildItem -Path $Root -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notlike '*\.git\*' } | Unblock-File -ErrorAction SilentlyContinue

  # ---- 1. the engine ----
  Step 1 'Getting the engine ready'
  $node = $null
  if ((Test-Path $NodeExe) -and (Test-Node $NodeExe)) { $node = $NodeExe }
  if (-not $node) {
    if (Get-PortableNode) { if (Test-Node $NodeExe) { $node = $NodeExe } }
  }
  if (-not $node) {
    $sys = Get-Command node -ErrorAction SilentlyContinue
    if ($sys -and (Test-Node $sys.Source)) { $node = $sys.Source; Info 'Using the Node.js already installed on this PC.' }
  }
  if (-not $node) { throw 'Could not get the engine. Please check that this PC is connected to the internet, then run START HERE again.' }
  Good 'Engine ready.'

  # ---- 2. the desktop icon ----
  Step 2 'Putting the 12Oud icon on your Desktop'
  $lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) '12Oud.lnk'
  $q = [char]34
  $sh = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
  $sh.TargetPath       = $node
  $sh.Arguments        = '--no-warnings ' + $q + $Server + $q + ' --open'
  $sh.WorkingDirectory = $Root
  $sh.IconLocation     = (Join-Path $Root 'app\public\12oud.ico')
  $sh.WindowStyle      = 7
  $sh.Description      = '12Oud Qatar Management System'
  $sh.Save()
  Good 'Icon added.'

  # ---- 3. start it (by double-clicking the icon for you) ----
  Step 3 'Starting 12Oud'
  Info 'If Windows asks about the firewall, click "Allow".'
  Start-Process -FilePath $lnk
  $up = Wait-ForApp 15
  if (-not $up) {
    Start-Process -FilePath $node -ArgumentList ('--no-warnings ' + $q + $Server + $q + ' --open') -WorkingDirectory $Root -WindowStyle Minimized
    $up = Wait-ForApp 25
  }
  if (-not $up) { throw '12Oud did not start. Please restart this PC and run START HERE again.' }

  Write-Host ''
  Write-Host '  All done!  12Oud is open in your browser.' -ForegroundColor Green
  Write-Host '  Next time, just double-click the 12Oud icon on your Desktop.' -ForegroundColor Green
  Write-Host '  For your phone: open "Phone & Setup" in the menu and scan the QR code.' -ForegroundColor Green
  Start-Sleep -Seconds 6
  exit 0
} catch {
  Write-Host ''
  Write-Host ('  Something went wrong: ' + $_.Exception.Message) -ForegroundColor Red
  exit 1
}
