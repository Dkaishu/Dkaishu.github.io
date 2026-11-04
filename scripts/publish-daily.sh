#!/usr/bin/env bash
# 在服务器上运行：导入当天内容并推送到 GitHub，由 Actions 构建上线。
# 用法：scripts/publish-daily.sh /data/out/2026-11-03
# 可选环境变量：YOUTUBE_ID、BILIBILI_ID（视频上传完成后再运行一次即可补上）
set -euo pipefail

day_dir="$(cd "$1" && pwd)"
day="$(basename "$day_dir")"
cd "$(dirname "$0")/.."

git pull --rebase --autostash origin main
node scripts/import-daily.mjs "$day_dir"
git add "src/content/daily/$day.md" src/assets/covers/
if git diff --cached --quiet; then
  echo "没有变化，跳过推送"
  exit 0
fi
git commit -m "daily: $day"

for attempt in 1 2 3; do
  if git push origin main; then exit 0; fi
  echo "推送失败，第 $attempt 次，稍后重试" >&2
  sleep $((attempt * 30))
  git pull --rebase origin main
done
exit 1
