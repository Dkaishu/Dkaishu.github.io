# 自动化日报、周报与定时发布

本站的美股日报与周报由仓库内原生 Node.js（ESM）流水线自动采集、撰写、校验并本地化，推送到 `main` 后由 GitHub Actions 构建上线。这套脚本在 Windows 本机和 Linux 服务器上均可直接运行。

## 流水线工作原理

1. **交易日与盘中校验**（`scripts/daily/fetch-market.mjs`）：通过标普 500 日线自动判断美股休市日（休市自动跳过）与美东盘中时段（`< 16:05 ET` 自动回退至上一完整收盘日）。
2. **数据与新闻采集**（`fetch-market.mjs` / `fetch-news.mjs`）：
   - Yahoo Finance：3 大主指数（含近 10 日 `spark` 与 5 日涨跌）、8 个跨资产宏观指标（10Y 美债以 `bp` 计）、11 大 SPDR 板块 ETF、83 只核心观察池 + Yahoo Screener 大市值异动股（3 档热度加权）。
   - 华尔街见闻 + Finnhub（大盘新闻、财报日历、Top 12 个股新闻）+ Tavily（受限补搜，严格过滤未来日期新闻）。
   - 所有接口内置按域名限流、指数退避重试与按日期本地缓存（`.cache/daily/<date>/`）。
3. **双档位 LLM 撰写与强校验**（`llm.mjs` / `write-report.mjs` / `validate.mjs`）：
   - 阶段一（`fast` 档，如 DeepSeek）：主编选题规划与 1–2 个纵深补搜词。
   - 阶段二（`smart` 档，如 OpenAI，失败自动降级 `fast`）：撰写机构策略研报风的 3 段式简体日报/周报。
   - **零数字幻觉**：写入前用原始行情数据强制覆写 `market` / `macro` / `sectors` / `movers` 全部数值，并用 URL 白名单校验 `sources`。
4. **自动三语本地化**（`localize.mjs`）：
   - 繁体中文：通过 `opencc-js` + 金融词汇表离线生成 `zh-tw/<file>.md`（0 API 调用）。
   - 英文：通过 `fast` 档 LLM 翻译生成 `en/<file>.md`，同样强制锁定原市场数据的全部数值与来源 URL。
5. **构建校验、推送与告警**（`run-daily.ps1` / `run-daily.sh` / `notify-email.mjs`）：
   - 推送前先执行 `npm run build` 校验所有页面与 Schema；推送最多重试 3 次；任一环节失败自动通过 SMTP 发送含错误日志尾部的告警邮件。

## 环境变量配置

复制 `.env.example` 为 `.env`（已被 `.gitignore` 忽略，切勿提交到仓库），按需填入：

- **行情与新闻**：`FINNHUB_API_KEY`、`TAVILY_API_KEY`（可选 `ENABLE_WEB_SEARCH=true`）
- **LLM 双档位**：
  - `LLM_FAST_BASE_URL` / `LLM_FAST_API_KEY` / `LLM_FAST_MODEL`（如 DeepSeek）
  - `LLM_SMART_BASE_URL` / `LLM_SMART_API_KEY` / `LLM_SMART_MODEL`（如 OpenAI）
- **网络代理**（国内运行需要）：`HTTPS_PROXY` / `HTTP_PROXY`（Node 24 运行时需配合 `NODE_USE_ENV_PROXY=1`，定时脚本已自动设置）
- **失败告警邮件**（可选）：`ALERT_SMTP_HOST`、`ALERT_SMTP_PORT`、`ALERT_SMTP_USER`、`ALERT_SMTP_PASS`、`ALERT_MAIL_TO`

配置完 SMTP 后可测试发信：

```bash
npm run notify:test
```

## 手动运行命令

```bash
# 美股日报
npm run daily:generate                        # 自动识别最新已收盘交易日
node scripts/daily/generate.mjs --date 2026-12-07   # 指定交易日
node scripts/daily/generate.mjs --dry-run     # 仅预览校验，不写入文件
node scripts/daily/generate.mjs --force       # 覆盖已存在的同日日报（含繁/英）
node scripts/daily/generate.mjs --refresh     # 忽略 .cache/daily/ 缓存重新拉取
node scripts/daily/generate.mjs --with-cover  # 额外生成静态封面图（默认不生成）

# 美股周报
npm run weekly:generate                       # 生成最近一个完整收盘周的周报
node scripts/daily/generate-weekly.mjs --force --dry-run

# 批量补齐多语言独立文件
npm run i18n:sync
node scripts/daily/sync-i18n.mjs --force      # 强制重生成全部繁/英文件
```

## Windows 本机定时任务

仓库内置了一键注册脚本（周二至周六每天 06:30 运行，周六自动追加生成当周周报；若关机错过会在开机后自动补跑）：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/install-windows-task.ps1
```

- 任务名：`DKBlog-USStock-Daily`
- 执行入口：`scripts/run-daily.ps1`
- 运行日志：`logs/daily-YYYY-MM-DD.log`（已被 `.gitignore` 忽略）

## Linux 服务器部署与迁移

若后期迁到 Linux 云服务器，无需改动业务代码：

1. 安装 Node.js 22+ 与 Git，为仓库配置带写权限的 SSH Deploy key 并克隆到 `~/dk-blog`。
2. 在仓库根目录配置 `.env` 并执行 `npm ci`。
3. 添加 `cron`（例如北京时间周二至周六 06:30，对应 UTC 周一至周五 22:30）：

```cron
30 22 * * 1-5 /bin/bash /home/ubuntu/dk-blog/scripts/run-daily.sh >> /home/ubuntu/dk-blog/logs/cron.log 2>&1
```

## 日报 / 周报 Markdown 结构说明

正文通过三个语义占位符由 `src/plugins/remark-report-blocks.mjs` 在构建期渲染原生交互图表：

- `<!-- market -->`：左栏三大指数 KPI + 10 日 Sparkline + 跨资产温度计，右栏标普 500 权重 Treemap 热力图（合并渲染）。
- `<!-- sectors -->`：仅当文章没有 `market` 数据时单独渲染板块热力图。
- `<!-- movers -->`：居中零轴双向个股异动图（支持按 `earnings` / `news` / `macro` / `technical` 筛选、桌面端悬浮简析与点击单行展开）。
