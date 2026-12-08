# DK说 / DK Notes

基于 Astro 7 的个人博客与自动化美股复盘站点，支持**简体中文 / 繁體中文 / English** 三语，通过 GitHub Actions 自动部署到 GitHub Pages（[dkaishu.github.io](https://dkaishu.github.io/)）。

## 核心特性

- **三语支持**：简体（`/`）、繁體（`/zh-tw/`）、English（`/en/`），各语言独立 Markdown、独立搜索索引与 RSS、完整 `hreflang`；英文版自动切换为美股习惯的**绿涨红跌**，简/繁保持**红涨绿跌**。
- **自动化美股日报与周报**：原生 Node.js ESM 流水线自动采集行情、宏观指标、板块 ETF、新闻与财报日历，双档位 LLM 撰写并强制回填原始行情数值，同步生成简/繁/英三语独立文件。
- **零重型依赖金融图表**：自定义 Remark 插件在构建期渲染近 10 日指数 Sparkline、跨资产温度计、标普 500 权重 Treemap 热力图与交互式个股异动图。
- **开箱即用**：原生全文检索（dev/build 均可用）、本地 SVG 二维码分享、Giscus 三语共用评论区、Cloudflare Web Analytics 与深浅色主题切换。

## 常用命令

```bash
npm install               # 安装依赖
npm run dev               # 本地预览 (http://localhost:4321)
npm run build             # 清理内容缓存并静态构建
npm run daily:generate    # 生成最新已收盘交易日的美股日报（含繁/英）
npm run weekly:generate   # 生成最新完整交易周的美股周报（含繁/英）
npm run i18n:sync         # 批量补齐缺失的繁体与英文独立文件
npm run notify:test       # 测试失败告警邮件（SMTP）
```

## 文档

- [写作与多语言指南](docs/writing.md)
- [自动化日报、周报与定时发布](docs/server-sync.md)
- [SEO 与部署说明](docs/seo.md)

## 部署注意事项

- 在 GitHub 仓库 **Settings → Pages → Build and deployment → Source** 中必须选择 **GitHub Actions**（不要选 `Deploy from a branch`，否则会触发默认的 Jekyll 构建并报错）。
- 绑定自定义域名时，修改 `astro.config.mjs` 里的 `site`，并在仓库 **Settings → Pages** 填写域名。
