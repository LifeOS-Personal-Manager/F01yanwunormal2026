# Start yanwustudy in background (listens on 127.0.0.1:18780 only; public access via Cloudflare Tunnel).
# ASCII only: Windows PowerShell 5.1 misreads BOM-less UTF-8 scripts.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$port = 18780

$listeners = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
$busy = $listeners | Where-Object { $_.Port -eq $port }
if ($busy) {
  $healthy = $false
  for ($k = 0; $k -lt 3; $k++) {
    try {
      $chk = Invoke-RestMethod -Uri "http://127.0.0.1:$port/api/health" -TimeoutSec 3
      if ($chk.ok) {
        Write-Host "yanwustudy already healthy on port $port (version: $($chk.version), lessons: $($chk.lessons))"
        exit 0
      }
    } catch {
      Start-Sleep -Seconds 2
    }
  }
  if (-not $healthy) {
    Write-Host "Port $port unresponsive after 3 probes; recycling hung listener..."
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'stop.ps1') | Out-Null
    Start-Sleep -Seconds 1
  }
}

New-Item -ItemType Directory -Force -Path (Join-Path $root 'data') | Out-Null
$log = Join-Path $root 'data\server.log'
$err = Join-Path $root 'data\server.err.log'
$env:PYTHONUTF8 = '1'

$venvPy = Join-Path $root '.venv\Scripts\python.exe'
if (Test-Path -LiteralPath $venvPy) {
  $exe = $venvPy
  $argsList = @('-m', 'uvicorn', 'server.app:app', '--host', '127.0.0.1', '--port', "$port", '--proxy-headers', '--no-access-log')
} else {
  $uvCmd = Get-Command uv -ErrorAction SilentlyContinue
  $exe = if ($uvCmd) { $uvCmd.Source } else { 'uv' }
  $argsList = @('run', '--frozen', 'uvicorn', 'server.app:app', '--host', '127.0.0.1', '--port', "$port", '--proxy-headers', '--no-access-log')
}

$p = Start-Process -FilePath $exe -ArgumentList $argsList `
  -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError $err -PassThru
Set-Content -LiteralPath (Join-Path $root 'data\server.pid') -Value $p.Id -Encoding ascii

for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    $r = Invoke-RestMethod "http://127.0.0.1:$port/api/health" -TimeoutSec 2
    Write-Host "yanwustudy started: http://127.0.0.1:$port (version: $($r.version), lessons: $($r.lessons), pid: $($p.Id))"
    exit 0
  } catch {}
}
Write-Host "Start failed, see $err"
exit 1
