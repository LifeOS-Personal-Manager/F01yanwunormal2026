# Register a daily Windows Scheduled Task to hot-backup SQLite DB at 21:30.
# ASCII only: Windows PowerShell 5.1 misreads BOM-less UTF-8 scripts.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install_backup_task.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$taskName = 'yanwustudy-daily-backup'
$venvPy = Join-Path $root '.venv\Scripts\python.exe'
if (Test-Path -LiteralPath $venvPy) {
  $action = New-ScheduledTaskAction -Execute $venvPy -Argument 'scripts/backup_db.py' -WorkingDirectory $root
} else {
  $uv = (Get-Command uv -ErrorAction Stop).Source
  $action = New-ScheduledTaskAction -Execute $uv -Argument 'run --frozen python scripts/backup_db.py' -WorkingDirectory $root
}
$trigger = New-ScheduledTaskTrigger -Daily -At '21:30'
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Write-Host "Scheduled task '$taskName' registered (daily 21:30)."
