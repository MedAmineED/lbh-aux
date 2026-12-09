<#
.SYNOPSIS
  Registers (or updates) the Windows scheduled task that runs the lbh-aux robot.

.EXAMPLE
  # Every hour from 08:00 for 14 hours, Monday to Saturday
  .\register-task.ps1 -IntervalMinutes 60 -StartTime 08:00 -DurationHours 14

.EXAMPLE
  # Every 2 hours
  .\register-task.ps1 -IntervalMinutes 120

.NOTES
  The robot itself never loops: each trigger = one run. Change the cadence by re-running this script.
  Run from an elevated PowerShell. Use -User/-Password to run when nobody is logged on.
#>
param(
  [ValidateSet(30, 60, 120, 180)]
  [int]$IntervalMinutes = 60,
  [string]$StartTime = "08:00",
  [int]$DurationHours = 14,
  [string[]]$Days = @("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"),
  [string]$TaskName = "lbh-aux-robot",
  [string]$User,
  [string]$Password
)

$ErrorActionPreference = "Stop"
$robotDir = Split-Path -Parent $PSScriptRoot
$cmd = Join-Path $PSScriptRoot "run-robot.cmd"

$action = New-ScheduledTaskAction -Execute $cmd -WorkingDirectory $robotDir
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek $Days -At $StartTime
# Weekly triggers cannot carry a repetition directly: borrow it from a -Once trigger
$repeat = New-ScheduledTaskTrigger -Once -At $StartTime `
  -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes) `
  -RepetitionDuration (New-TimeSpan -Hours $DurationHours)
$trigger.Repetition = $repeat.Repetition

$settings = New-ScheduledTaskSettingsSet `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 45) `
  -StartWhenAvailable `
  -RestartCount 1 -RestartInterval (New-TimeSpan -Minutes 5)

$params = @{ TaskName = $TaskName; Action = $action; Trigger = $trigger; Settings = $settings; Force = $true;
             Description = "lbh-aux: extract Diabolocom agent breaks/occupation every $IntervalMinutes min" }
if ($User) { $params.User = $User; $params.Password = $Password; $params.RunLevel = "Highest" }

Register-ScheduledTask @params | Out-Null
Write-Host "Task '$TaskName' registered: every $IntervalMinutes min from $StartTime for $DurationHours h ($($Days -join ', '))."
Write-Host "Run now:     Start-ScheduledTask -TaskName $TaskName"
Write-Host "Disable:     Disable-ScheduledTask -TaskName $TaskName"
