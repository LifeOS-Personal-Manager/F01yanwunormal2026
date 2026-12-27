# Register user-level yanwustudy-watchdog scheduled task (daily 3-min health loop, PT0S unlimited runtime).
# ASCII only: Windows PowerShell 5.1 misreads BOM-less UTF-8 scripts.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install_autostart_task.ps1
$ErrorActionPreference = 'Stop'
$taskName = 'yanwustudy-watchdog'
$startScript = Join-Path $PSScriptRoot 'start.ps1'

$psArgs = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$startScript`""
# Launch via pythonw + run_hidden.pyw (CREATE_NO_WINDOW) so Windows Terminal never flashes a window.
# The launcher path is found by searching the Harness folder (its folder name is not ASCII); falls back to plain powershell.exe.
$pyw = Join-Path $env:LOCALAPPDATA 'Programs\Python\Python313\pythonw.exe'
$launcher = Get-ChildItem -Path 'E:\AI\Harness' -Filter 'run_hidden.pyw' -Recurse -Depth 2 -ErrorAction SilentlyContinue | Select-Object -First 1
if ((Test-Path -LiteralPath $pyw) -and $launcher) {
  $action = New-ScheduledTaskAction -Execute $pyw -Argument "`"$($launcher.FullName)`" powershell.exe $psArgs"
} else {
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $psArgs
}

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
