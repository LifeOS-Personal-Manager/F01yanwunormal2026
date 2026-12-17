# Start yanwustudy in background (listens on 127.0.0.1:18780 only; public access via Cloudflare Tunnel).
# ASCII only: Windows PowerShell 5.1 misreads BOM-less UTF-8 scripts.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\start.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$port = 18780
$busy = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
if ($busy) { Write-Host "yanwustudy already running (port $port, pid $($busy[0].OwningProcess))"; exit 0 }
New-Item -ItemType Directory -Force -Path (Join-Path $root 'data') | Out-Null
$log = Join-Path $root 'data\server.log'
$err = Join-Path $root 'data\server.err.log'
$env:PYTHONUTF8 = '1'
$p = Start-Process -FilePath 'uv' -ArgumentList @('run', '--frozen', 'uvicorn', 'server.app:app', '--host', '127.0.0.1', '--port', "$port", '--proxy-headers', '--no-access-log') `
  -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError $err -PassThru
Set-Content -LiteralPath (Join-Path $root 'data\server.pid') -Value $p.Id -Encoding ascii
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    $r = Invoke-RestMethod "http://127.0.0.1:$port/api/health" -TimeoutSec 2
    Write-Host "yanwustudy started: http://127.0.0.1:$port (lessons: $($r.lessons))"
    exit 0
  } catch {}
}
Write-Host "Start failed, see $err"
exit 1
