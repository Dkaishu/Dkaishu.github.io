# 写作指南

所有内容都是 Markdown 文件，放进对应文件夹并推送到 `main`，1–2 分钟后自动上线。

| 栏目 | 文件夹 | 网址 |
|---|---|---|
| 技术 | `src/content/tech/` | `/tech/文件名/` |
| 心得 | `src/content/notes/` | `/notes/文件名/` |
| 周报 | `src/content/weekly/` | `/weekly/文件名/` |
| 日报 | `src/content/daily/` | `/daily/文件名/` |
| 关于、免责声明 | `src/content/pages/` | `/文件名/` |

## 写一篇文章

新建 `src/content/tech/claude-code-intro.md`：

```markdown
---
title: Claude Code 入门
date: 2026-11-05
---

正文从这里开始，第一段会自动作为摘要。

## 小标题

![图片说明](./images/demo.png)
```

只有 `title` 和 `date` 必填。文件名就是网址，建议用小写英文和连字符。

## 可选字段

```yaml
summary: 搜索结果里显示的摘要，建议 80–120 字
tags: [Claude Code, 效率]
cover: ./images/cover.png
draft: true                # 写完之前不发布
video:
  youtube: 视频ID
  bilibili: BV号
chapters:
  - { time: "0:00", title: 开场 }
```

填了 `video` 的文章会显示播放器，并自动进入“视频”栏目。

## 本地预览

```bash
npm install     # 第一次需要
npm run dev     # 打开 http://localhost:4321
```

搜索功能要运行 `npm run build` 后才能用。
