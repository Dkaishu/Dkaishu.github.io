# 写作指南

所有内容都是 Markdown 文件，推送到 `main` 后 1–2 分钟自动上线。

| 内容 | 位置 | 网址 |
|---|---|---|
| 手写文章 | `src/content/posts/栏目/文件名.md` | `/栏目/文件名/` |
| 日报 | `src/content/daily/` | `/daily/文件名/` |
| 周报 | `src/content/weekly/` | `/weekly/文件名/` |
| 关于、免责声明 | `src/content/pages/` | `/文件名/` |
| 顶部导航 | `src/nav.md` | |

## 写一篇文章

新建 `src/content/posts/tech/claude-code-intro.md`：

```markdown
---
title: Claude Code 入门
date: 2026-11-05
---

正文从这里开始，第一段会自动作为摘要。

## 小标题

![图片说明](./images/demo.png)
```

只有 `title` 和 `date` 必填。所在文件夹决定栏目，文件名决定网址，建议用小写英文和连字符。文章必须放在栏目文件夹里，直接放在 `posts/` 下不会发布。

## 可选字段

```yaml
summary: 搜索结果里显示的摘要，建议 80–120 字
tags: [Claude Code, 效率]
cover: ./images/cover.png
draft: true                # 写完之前不发布
risk: true                 # 涉及投资内容时显示风险提示
updated: 2026-12-01        # 大幅修改后填写
sources:                   # 显示“参考来源”
  - { title: 来源名称, url: "https://example.com" }
video:
  youtube: 视频ID
  bilibili: BV号
chapters:
  - { time: "0:00", title: 开场 }
```

填了 `video` 的文章会显示播放器，并自动进入视频栏目。

## 调整栏目

所有改动都在 `src/nav.md`，一行一个栏目：

```markdown
- [心得](/notes/) 投资、创作与生活中的思考。
```

| 想做什么 | 怎么改 |
|---|---|
| 改名 | 改方括号里的文字，页面标题和首页同步变化，网址不变 |
| 改介绍 | 改行尾的文字，它会显示在栏目页上 |
| 调整顺序 | 移动这一行 |
| 从导航隐藏 | 删掉这一行，页面和文章都保留 |
| 新增栏目 | 新建 `src/content/posts/books/`，再加一行 `- [读书](/books/) 读过的书` |
| 加外部链接 | 加一行 `- [YouTube](https://...)` |

不要修改已有栏目的网址或文件夹名。这样做会改变文章网址，已被搜索引擎收录的链接会失效。想换名字时，只改方括号里的文字。

`daily`、`videos`、`tags`、`stocks`、`search`、`about`、`disclaimer` 已被占用，不能用作新栏目的文件夹名。

## 本地预览

```bash
npm install     # 第一次需要
npm run dev     # 打开 http://localhost:4321
```

搜索功能要运行 `npm run build` 后才能用。
