# Stop yanwustudy (kills the process tree listening on port 18780). ASCII only, see start.ps1.
$port = 18780
$root = Split-Path -Parent $PSScriptRoot
$conns = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
foreach ($id in ($conns.OwningProcess | Sort-Object -Unique)) { & taskkill /PID $id /T /F | Out-Null }
$pidFile = Join-Path $root 'data\server.pid'
if (Test-Path $pidFile) {
  $old = Get-Content $pidFile
  & taskkill /PID $old /T /F 2>$null | Out-Null
  Remove-Item $pidFile
}
Write-Host "yanwustudy stopped"
