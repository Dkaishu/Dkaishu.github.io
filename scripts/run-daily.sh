#!/usr/bin/env bash
# Linux 服务器每日美股日报/周报：自动生成 -> 构建校验 -> git push 上线 -> 失败发邮件告警
# 建议 cron（每天 06:30 北京时间；美股休市日自动跳过日报，周六顺带生成美股周报与 AI 深度周报）：
#   30 6 * * * /path/to/dk-blog/scripts/run-daily.sh >> /path/to/dk-blog/logs/cron.log 2>&1
set -euo pipefail

cd "$(dirname "$0")/.."
mkdir -p logs
LOG_FILE="logs/daily-$(date +%Y-%m-%d).log"

on_error() {
  local code=$?
  echo "[ERROR] 任务异常终止 (exit=$code)" | tee -a "$LOG_FILE"
  node scripts/daily/notify-email.mjs \
    --subject "[DK说] 美股日报/周报自动任务失败" \
    --body "Linux 服务器自动任务失败，退出码：$code，主机：$(hostname)" \
    --log "$LOG_FILE" || true
  exit "$code"
}
trap on_error ERR

# 若 .env 中配置了代理，启用 Node 24 原生代理支持
if [ -f .env ]; then
  proxy_val=$(grep -E '^(HTTPS_PROXY|HTTP_PROXY)=' .env | head -n 1 | cut -d= -f2- | tr -d "\"'\r")
  if [ -n "${proxy_val:-}" ]; then
    export HTTPS_PROXY="$proxy_val"
    export HTTP_PROXY="$proxy_val"
    export NODE_USE_ENV_PROXY=1
  fi
fi

exec > >(tee -a "$LOG_FILE") 2>&1

git pull --rebase --autostash origin main
node scripts/daily/generate.mjs "$@"

# 幂等检查并生成最近完整交易周的美股周报（若周六漏跑，次日自动补齐；已存在则秒级跳过）
node scripts/daily/generate-weekly.mjs

# AI 技术与产品情报：每日静默采集 + 优质长文深度解析 + 周六 AI 深度周报（异常不阻断美股日报）
{
  node scripts/ai-digest/collect.mjs
  node scripts/ai-digest/generate-deepdive.mjs
  if [ "$(date +%u)" -eq 6 ]; then
    node scripts/ai-digest/generate-weekly.mjs
  fi
} || echo "[WARN] AI 情报流水线出现异常，继续执行后续校验"

if [ -z "$(git status --porcelain src/content/daily/ src/content/weekly/ src/content/posts/ src/assets/covers/)" ]; then
  echo "[daily] 无新日报、周报或技术文章变更，跳过构建与推送。"
  exit 0
fi

npm run build

git add src/content/daily/ src/content/weekly/ src/content/posts/ src/assets/covers/
if git diff --cached --quiet; then
  exit 0
fi

label=$(git diff --cached --name-only | grep -oE '(daily|weekly|posts/tech)/[^/]+\.md$' | head -n 1 | sed 's|\.md$||; s|/|: |')
git commit -m "${label:-auto: $(date +%Y-%m-%d)}"

for attempt in 1 2 3; do
  if git push origin main; then
    echo "[daily] 推送成功: $label"
    exit 0
  fi
  echo "[daily] 推送失败，第 $attempt 次，稍后重试..." >&2
  sleep $((attempt * 20))
  git pull --rebase origin main
done
exit 1
