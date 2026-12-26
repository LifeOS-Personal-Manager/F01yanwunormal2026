# Stop yanwustudy (kills the process tree listening on port 18780). ASCII only, see start.ps1.
$port = 18780
$root = Split-Path -Parent $PSScriptRoot

$netLines = & netstat.exe -ano -p tcp 2>$null
$pids = @()
foreach ($ln in $netLines) {
  if ($ln -match "127\.0\.0\.1:$port\s+.*LISTENING\s+(\d+)") {
    $pids += [int]$Matches[1]
  }
}
foreach ($id in ($pids | Select-Object -Unique)) {
  if ($id -gt 0) {
    & taskkill.exe /PID $id /T /F 2>$null | Out-Null
  }
}

$pidFile = Join-Path $root 'data\server.pid'
if (Test-Path -LiteralPath $pidFile) {
  $old = (Get-Content -LiteralPath $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
  if ($old -match '^\d+$') {
    & taskkill.exe /PID $old /T /F 2>$null | Out-Null
  }
  Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
}
Write-Host "yanwustudy stopped"
