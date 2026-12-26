# Register user-level yanwustudy-watchdog scheduled task (daily 3-min health loop, PT0S unlimited runtime).
# ASCII only: Windows PowerShell 5.1 misreads BOM-less UTF-8 scripts.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install_autostart_task.ps1
$ErrorActionPreference = 'Stop'
$taskName = 'yanwustudy-watchdog'
$startScript = Join-Path $PSScriptRoot 'start.ps1'

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$startScript`""

# Daily trigger at 00:00 repeating every 3 minutes for 1 day -> perpetually re-armed across reboots and midnights.
$trigDaily = New-ScheduledTaskTrigger -Daily -At '00:00'
$subTrigger = New-ScheduledTaskTrigger -Once -At '00:00' `
  -RepetitionInterval (New-TimeSpan -Minutes 3) `
  -RepetitionDuration (New-TimeSpan -Days 1)
$trigDaily.Repetition = $subTrigger.Repetition

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) `
  -RestartCount 3 `
  -RestartInterval (New-TimeSpan -Minutes 1) `
  -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigDaily -Settings $settings -Force | Out-Null
Write-Host "Registered '$taskName' (daily 3-min perpetual self-healing watchdog, PT0S unlimited runtime)."
