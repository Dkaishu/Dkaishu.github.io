<#
.SYNOPSIS
  Windows 美股日报/周报自动任务：生成 -> 本地构建校验 -> git push 上线 -> 异常发邮件告警
.EXAMPLE
  .\scripts\run-daily.ps1                  # 自动识别最新交易日生成并推送（周六顺带生成周报）
  .\scripts\run-daily.ps1 -NoPush          # 仅生成和构建验证，不提交推送
  .\scripts\run-daily.ps1 -Weekly -NoPush  # 额外强制触发周报生成
#>
param(
  [string]$Date = "",
  [switch]$Weekly,
  [switch]$AiWeekly,
  [switch]$NoPush,
  [switch]$Force,
  [switch]$Refresh
)

$ErrorActionPreference = "Stop"
# 统一 UTF-8 编码，避免 PowerShell 5.1 捕获 Node 中文输出时出现 GBK 乱码
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8NoBom
[Console]::OutputEncoding = $utf8NoBom
$OutputEncoding = $utf8NoBom
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Set-Location $RepoRoot

$LogDir = Join-Path $RepoRoot "logs"
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir | Out-Null }
$LogFile = Join-Path $LogDir ("daily-" + (Get-Date -Format "yyyy-MM-dd") + ".log")

function Log([string]$Msg) {
  $line = "[" + (Get-Date -Format "yyyy-MM-dd HH:mm:ss") + "] " + $Msg
  Write-Host $line
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

function Invoke-Native([string]$Label, [scriptblock]$Cmd) {
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    & $Cmd 2>&1 | ForEach-Object {
      $text = $_.ToString()
      Write-Host $text
      Add-Content -Path $LogFile -Value $text -Encoding UTF8
    }
    $code = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $prevPref
  }
  if ($code -ne 0) {
    throw "$Label 失败 (exit=$code)"
  }
}

# 读取 .env 中的代理设置（若填写则启用 Node 24 原生代理支持）
$EnvFile = Join-Path $RepoRoot ".env"
$ConfiguredProxy = ""
if (Test-Path $EnvFile) {
  Get-Content $EnvFile | ForEach-Object {
    if ($_ -match '^\s*(HTTPS_PROXY|HTTP_PROXY)\s*=\s*(.+)$') {
      $k = $Matches[1].Trim()
      $v = $Matches[2].Trim().Trim('"').Trim("'")
      if ($v) {
        [Environment]::SetEnvironmentVariable($k, $v, "Process")
        $env:NODE_USE_ENV_PROXY = "1"
        if (-not $ConfiguredProxy) { $ConfiguredProxy = $v }
      }
    }
  }
}

function Test-ProxyHealth([string]$ProxyUrl) {
  if (-not $ProxyUrl) { return }
  try {
    $uri = [Uri]$ProxyUrl
    if ($uri.Host -in @("127.0.0.1", "localhost", "::1") -and $uri.Port -gt 0) {
      $client = New-Object System.Net.Sockets.TcpClient
      $iar = $client.BeginConnect($uri.Host, $uri.Port, $null, $null)
      $connected = $iar.AsyncWaitHandle.WaitOne(2000, $false)
      if (-not $connected -or -not $client.Connected) {
        $client.Close()
        throw "本机代理端口未监听，请确认代理客户端（如 v2rayN/xray）已启动"
      }
      $client.EndConnect($iar)
      $client.Close()
    }
  } catch {
    throw "代理预检失败: $($_.Exception.Message)"
  }
}

try {
  Log "=== 开始执行美股日报/周报自动任务 ==="

  # 1. 先同步远端代码
  if (-not $NoPush) {
    Log "同步远端 main 分支..."
    Invoke-Native "git pull" { git pull --rebase --autostash origin main }
  }

  # 1.5 代理连通性预检（若 .env 配置了本机代理）
  if ($ConfiguredProxy) {
    Test-ProxyHealth $ConfiguredProxy
  }

  # 2. 生成日报（自动补齐最近漏跑交易日，最多 3 天）
  $genArgs = @("scripts/daily/generate.mjs")
  if ($Date) { $genArgs += @("--date", $Date) }
  if ($Force) { $genArgs += "--force" }
  if ($Refresh) { $genArgs += "--refresh" }

  Log ("运行日报生成器: node " + ($genArgs -join " "))
  Invoke-Native "日报生成" { & node @genArgs }

  # 3. 幂等检查并生成最近完整交易周的美股周报（若周六漏跑，次日会自动补齐；已存在则秒级跳过）
  $isSaturday = (Get-Date).DayOfWeek -eq [System.DayOfWeek]::Saturday
  if ((-not $Date) -or $Weekly) {
    $wkArgs = @("scripts/daily/generate-weekly.mjs")
    if ($Force -and $Weekly) { $wkArgs += "--force" }
    Log ("检查/运行周报生成器: node " + ($wkArgs -join " "))
    Invoke-Native "周报生成" { & node @wkArgs }
  }

  # 3.5 AI 技术与产品情报：每日静默采集 + 优质长文深度解析 + 周六生成 AI 深度周报
  try {
    $aiCollectArgs = @("scripts/ai-digest/collect.mjs")
    if ($Refresh) { $aiCollectArgs += "--refresh" }
    Log ("运行 AI 每日静默采集: node " + ($aiCollectArgs -join " "))
    Invoke-Native "AI 情报采集" { & node @aiCollectArgs }

    $aiDeepArgs = @("scripts/ai-digest/generate-deepdive.mjs")
    if ($Force) { $aiDeepArgs += "--force" }
    Log ("检查 AI 优质长文深度解析: node " + ($aiDeepArgs -join " "))
    Invoke-Native "AI 深度解析" { & node @aiDeepArgs }

    if ($AiWeekly -or $Weekly -or $isSaturday) {
      $aiWkArgs = @("scripts/ai-digest/generate-weekly.mjs")
      if ($Force) { $aiWkArgs += "--force" }
      Log ("运行 AI 深度周报生成器: node " + ($aiWkArgs -join " "))
      Invoke-Native "AI 周报生成" { & node @aiWkArgs }
    }
  } catch {
    Log ("[WARN] AI 情报流水线出现异常（不阻断美股日报发布）: " + $_.Exception.Message)
  }

  # 4. 检查是否有新增/变更的日报、周报或技术栏文章
  $changed = git status --porcelain src/content/daily/ src/content/weekly/ src/content/posts/ src/assets/covers/
  if (-not $changed) {
    Log "没有新的日报、周报或技术文章变更（可能为休市日或已发布），任务结束。"
    exit 0
  }

  # 5. 本地构建校验
  Log "运行 npm run build 校验站点构建..."
  Invoke-Native "站点构建校验" { npm run build }

  if ($NoPush) {
    Log "已指定 -NoPush，跳过 git commit/push。任务完成。"
    exit 0
  }

  # 6. 提交并推送（带 3 次重试）
  git add src/content/daily/ src/content/weekly/ src/content/posts/ src/assets/covers/
  $staged = git diff --cached --name-only
  if (-not $staged) {
    Log "暂存区无变化，跳过提交。"
    exit 0
  }

  $dayLabel = if ($Date) { $Date } else {
    $md = $staged | Where-Object { $_ -match 'src/content/(daily|weekly|posts/tech)/(.+)\.md$' } | Select-Object -First 1
    if ($md -match 'src/content/(daily|weekly|posts/tech)/(.+)\.md$') { "$($Matches[1]): $($Matches[2])" } else { "auto: " + (Get-Date -Format "yyyy-MM-dd") }
  }

  Invoke-Native "git commit" { git commit -m "$dayLabel" }

  for ($attempt = 1; $attempt -le 3; $attempt++) {
    Log "推送到 origin main（第 $attempt 次）..."
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    git push origin main 2>&1 | ForEach-Object {
      $t = $_.ToString(); Write-Host $t; Add-Content -Path $LogFile -Value $t -Encoding UTF8
    }
    $pushCode = $LASTEXITCODE
    $ErrorActionPreference = $prevPref
    if ($pushCode -eq 0) {
      Log "=== 推送成功，GitHub Actions 将自动部署上线 ==="
      exit 0
    }
    Log "推送失败，等待后重试..."
    Start-Sleep -Seconds ($attempt * 20)
    Invoke-Native "git pull --rebase" { git pull --rebase origin main }
  }

  throw "连续 3 次推送失败，请检查网络或 Git 权限。"
} catch {
  $errMsg = $_.Exception.Message
  Log "[ERROR] 任务异常终止: $errMsg"
  # 尝试发送失败告警邮件（未配置 SMTP 时会自动跳过，并记录日志便于排查）
  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  & node scripts/daily/notify-email.mjs --subject "[DK说] 美股日报/周报自动任务失败" --body "错误信息：$errMsg`n主机：$env:COMPUTERNAME" --log "$LogFile" 2>&1 | ForEach-Object {
    $t = $_.ToString()
    Write-Host $t
    Add-Content -Path $LogFile -Value $t -Encoding UTF8
  }
  $ErrorActionPreference = $prevPref
  exit 1
}
