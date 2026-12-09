# AGENTS.md — DK说 / DK Notes 仓库协作规范

本仓库是基于 **Astro 7** 的个人博客与自动化美股复盘站点（部署于 GitHub Pages: `https://dkaishu.github.io/`）。在此仓库中工作时，请严格遵守以下约定。

## 1. Git 与安全红线

- **不要主动 `git push`**：小改动只保留在本地并告知用户预览，仅在用户明确要求推送（或大批完整功能验收完毕）时再提交并推送到 `origin main`。
- **绝不泄露或提交敏感信息**：严禁在回复、日志或 Git 中输出或暂存 `.env`、`old.env.*`、`.cache/`、`logs/` 的内容。
- **推送前必须验证**：每次推送前运行 `npm run build` 确保全部静态页面、Schema 与多语言路由零报错。

## 2. 多语言架构约定（`zh-cn` / `zh-tw` / `en`）

- **路由前缀**：简体中文保留根路径（`/`），繁体用 `/zh-tw/`，英文用 `/en/`。核心字典与路径工具在 `src/lib/i18n.ts`，数据加载在 `src/lib/site.ts`。
- **页面复用**：页面逻辑集中在 `src/views/*.astro`，根路径 `src/pages/` 与 `src/pages/[lang]/` 仅作薄路由封装；修改页面 UI 时改 `src/views/` 即可三语同步生效。
- **独立 Markdown 与回退**：各集合下繁体放 `zh-tw/`、英文放 `en/`（如 `src/content/daily/en/2026-12-07.md`）。子目录文章若含 `cover` 相对路径，需多一层 `../`。缺失翻译时自动回退简体并显示提示，不得 404。
- **涨跌配色**：简体与繁体保持**红涨绿跌**；英文版通过 `<html data-market-color="us">` 和 `remark-report-blocks.mjs` 自动切换为**绿涨红跌**（浅色/深色主题同步生效）。
- **评论无损共用**：`src/components/Comments.astro` 必须保持 `data-mapping="specific"` 且 `data-term` 为去掉语言前缀的规范路径（如 `/daily/2026-12-07/`），确保历史评论不丢失且三语共用讨论区。

## 3. Astro 7 双缓存与构建坑点

- **构建缓存 vs 开发缓存**：`astro build` 缓存渲染后的 Markdown HTML 在 `node_modules/.astro/data-store.json`，而 `astro dev` 缓存在 `.astro/data-store.json`。
- `package.json` 的 `"build"` 只清理 `node_modules/.astro/data-store.json`，**切勿在 `"build"` 中删除 `.astro/data-store.json`**，否则会清空正在运行的 `astro dev` 数据导致页面空白。
- 修改 `src/plugins/remark-report-blocks.mjs` 后，本地 `astro dev` 需手动删除 `.astro/data-store.json` 并重启服务才能看到最新编译的图表 HTML。

## 4. 自动化日报与周报流水线（`scripts/daily/`）

- **零数字幻觉**：行情数值（`market` / `macro` / `sectors` / `movers`）必须 100% 来自原始行情接口并在写入前强制回填；10 年期美债收益率统一用基点（`bp`）表示变动。
- **双档位 LLM**：
  - `fast` 档（DeepSeek）：日报选题规划 + 英文研报翻译（`localize.mjs`）。
  - `smart` 档（OpenAI，失败自动降级 `fast`）：撰写简体日报与周报主稿。
  - 繁体版本由 `opencc-js` 本地离线转换（0 API 调用）。
- **本机代理与跨平台**：Windows 本机调试拉取外网行情/LLM 时需设置 `NODE_USE_ENV_PROXY=1` 以读取 `.env` 中的代理；业务脚本需保持 Windows / Linux 跨平台兼容。

## 5. 文风与 UI 设计偏好

- **研报内容风格**：机构策略研报风——专业、克制、准确；零口语化、零情绪夸张、零 AI 空洞套话；正文拆分为 **4–5 个短自然段**（约 70–110 字/段），每段克制地使用 `**加粗**` 标出 1–2 处核心数据或结论。
- **UI 审美约束**：高信息密度、层次分明、克制耐看；避免常见“AI 模板”视觉套路（如卡片左侧彩色粗竖条、过多彩色药丸标签、半透明干扰阅读的顶栏）。顶部栏保持完全不透明吸顶；手机端单行紧凑布局并保持激活 Tab 可见。

## 6. 常用命令

```bash
npm run dev               # 本地预览
npm run build             # 清理 build 内容缓存并静态构建
npm run daily:generate    # 生成最新已收盘交易日日报（含繁/英）
npm run weekly:generate   # 生成最新完整交易周周报（含繁/英）
npm run i18n:sync         # 批量补齐缺失的繁体与英文独立文件
npm run scripts:check     # 自动化脚本语法、模块加载与模板字符串自检
npm run notify:test       # 测试 SMTP 告警邮件
```
