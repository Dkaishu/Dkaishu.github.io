# 写作与多语言指南

所有内容都是 Git 仓库里的 Markdown 文件，推送到 `main` 后 1–2 分钟由 GitHub Actions 自动构建上线。

## 目录结构与网址映射

| 内容类型 | 简体主稿位置 | 繁体位置 | 英文位置 | 访问网址（以简体为例） |
| --- | --- | --- | --- | --- |
| 手写文章 | `src/content/posts/<栏目>/<文件名>.md` | `src/content/posts/zh-tw/<栏目>/<文件名>.md` | `src/content/posts/en/<栏目>/<文件名>.md` | `/<栏目>/<文件名>/` |
| 美股日报 | `src/content/daily/<YYYY-MM-DD>.md` | `src/content/daily/zh-tw/<YYYY-MM-DD>.md` | `src/content/daily/en/<YYYY-MM-DD>.md` | `/daily/<YYYY-MM-DD>/` |
| 美股周报 | `src/content/weekly/<YYYY-Www>.md` | `src/content/weekly/zh-tw/<YYYY-Www>.md` | `src/content/weekly/en/<YYYY-Www>.md` | `/weekly/<YYYY-Www>/` |
| 静态页面 | `src/content/pages/<文件名>.md` | `src/content/pages/zh-tw/<文件名>.md` | `src/content/pages/en/<文件名>.md` | `/<文件名>/` |
| 顶部导航 | `src/nav.md` | — | — | 名称映射在 `src/lib/i18n.ts` |

- 繁体访问前缀为 `/zh-tw/...`，英文访问前缀为 `/en/...`。
- **优雅回退**：如果某篇手写文章暂时没写繁体或英文版，访问 `/zh-tw/` 或 `/en/` 不会 404，会自动显示简体原文并在文章顶部提示尚未翻译。
- 写完简体文章后，运行 `npm run i18n:sync` 可自动通过 `opencc-js` 生成对应的繁体独立 `.md` 文件（英文手写文章建议人工润色或独立编写）。

## 写一篇文章

目前已有两个手写栏目：`notes`（思考）与 `tech`（技术）。例如新建 `src/content/posts/tech/astro-tips.md`：

```markdown
---
title: Astro 静态博客实践笔记
date: 2026-12-08
summary: "一两句话概括核心内容（含英文冒号时请用双引号包裹）"
tags: [Astro, 软件工程]
risk: false
---

正文从这里开始。如果不填 summary，系统会自动提取正文第一段作为摘要。

## 二级标题（自动进入右侧目录）

建议控制单段长度，重点结论用 **加粗** 标出，手机端和桌面端都更易扫读。

### 三级标题

![图片说明](../../../assets/demo.png)
```

只有 `title` 和 `date` 必填。所在文件夹决定栏目，文件名决定网址，建议使用小写英文加连字符（`-`）。文章必须放在栏目子目录里，直接放在 `posts/` 根目录不会发布。

### 可选字段

```yaml
summary: "搜索结果和列表页显示的摘要，建议 80–120 字"
tags: [投资方法, 复盘框架]
cover: ../../../assets/cover.png
draft: true                # 草稿，构建时自动跳过
risk: true                 # 涉及投资分析时填 true，文末显示风险提示
updated: 2026-12-10        # 大幅修改旧文后填写
sources:                   # 右侧栏显示“参考来源”
  - { title: "来源名称", url: "https://example.com" }
video:
  youtube: 视频ID
  bilibili: BV号
chapters:
  - { time: "0:00", title: "开场" }
```

填写了 `video` 的文章会自动显示播放器，并归入 `/videos/` 列表。完整 Schema 校验规则见 `src/content.config.ts`。

## 调整或新增栏目

顶部导航顺序由 `src/nav.md` 控制，一行一个栏目：

```markdown
- [思考](/notes/) 投资、创作与生活中的思考。
```

| 操作 | 改法 |
| --- | --- |
| 改名 / 改简介 | 修改 `src/nav.md`（简体）及 `src/lib/i18n.ts` 中的 `navLabels` / `navIntros`（繁/英） |
| 调整顺序 | 移动 `src/nav.md` 中对应行的位置 |
| 从导航隐藏 | 删掉该行，栏目页与文章 URL 仍保留可访问 |
| 新增栏目 | 新建 `src/content/posts/books/`，在 `src/nav.md` 加一行，并在 `src/lib/i18n.ts` 补齐三语名称 |

> 不要修改已有栏目的文件夹名或网址，避免已收录链接失效。保留路径 `daily`、`weekly`、`videos`、`tags`、`stocks`、`archive`、`search`、`about`、`disclaimer`、`zh-tw`、`en` 不可用作新栏目名。

## 本地预览与发布

```bash
npm run i18n:sync   # 可选：为新写的简体文章自动生成繁体版
npm run dev         # 打开 http://localhost:4321（站内搜索在 dev 下也可直接使用）
npm run build       # 发布前做一次完整静态构建与 Schema 校验
```

确认无误后提交并推送到 `main` 分支即可自动上线。
