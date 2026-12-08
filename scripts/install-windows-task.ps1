<#
.SYNOPSIS
  注册 Windows 任务计划程序：每个美股交易日次日（周二至周六 06:30）自动生成并推送美股日报。
  若电脑当时关机，会在下次开机联网后自动补跑。
.EXAMPLE
  .\scripts\install-windows-task.ps1
  .\scripts\install-windows-task.ps1 -Time "07:00"
  .\scripts\install-windows-task.ps1 -Uninstall
#>
param(
  [string]$TaskName = "DKBlog-USStock-Daily",
  [string]$Time = "06:30",
  [switch]$Uninstall
)

$ErrorActionPreference = "Stop"

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "已移除计划任务: $TaskName"
  exit 0
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ScriptPath = Join-Path $RepoRoot "scripts\run-daily.ps1"

$Action = New-ScheduledTaskAction `
  -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$ScriptPath`"" `
  -WorkingDirectory $RepoRoot

# 周二至周六（对应美东周一至周五收盘后）
$Trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Tuesday,Wednesday,Thursday,Friday,Saturday -At $Time

$Settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 20) `
  -RestartCount 2 `
  -RestartInterval (New-TimeSpan -Minutes 10)

Register-ScheduledTask `
  -TaskName $TaskName `
  -Action $Action `
  -Trigger $Trigger `
  -Settings $Settings `
  -Description "DK说博客：每个美股交易日自动生成复盘日报并推送到 GitHub" `
  -Force | Out-Null

Write-Host "已注册计划任务: $TaskName（周二至周六 $Time 执行，关机错过后开机自动补跑）"
Write-Host "手动测试任务命令: Start-ScheduledTask -TaskName '$TaskName'"
Write-Host "卸载任务命令:     .\scripts\install-windows-task.ps1 -Uninstall"
