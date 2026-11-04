# 服务器自动发布

服务器只负责导入和推送，构建在 GitHub Actions 上完成。音视频不进仓库。

## 一次性配置

1. 安装 Node.js 22 或更新版本和 Git。
2. 生成只用于这个仓库的密钥：

   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/dk-blog -N "" -C dk-blog-deploy
   cat ~/.ssh/dk-blog.pub
   ```

3. 在 GitHub 仓库的 Settings → Deploy keys 添加公钥，勾选 Allow write access。
4. 克隆仓库并安装依赖：

   ```bash
   GIT_SSH_COMMAND="ssh -i ~/.ssh/dk-blog" git clone git@github.com:Dkaishu/Dkaishu.github.io.git ~/dk-blog
   cd ~/dk-blog
   git config core.sshCommand "ssh -i ~/.ssh/dk-blog"
   git config user.name "dk-blog-bot"
   git config user.email "dk-blog-bot@users.noreply.github.com"
   npm ci
   ```

## 每日发布

生成程序完成后运行：

```bash
~/dk-blog/scripts/publish-daily.sh /你的输出目录/2026-11-03
```

视频上传完成后，带上视频 ID 再运行一次：

```bash
YOUTUBE_ID=xxxx BILIBILI_ID=BVxxxx ~/dk-blog/scripts/publish-daily.sh /你的输出目录/2026-11-03
```

脚本在数据缺失时会报错退出，不会发布残缺内容。

## 当前输入文件

`scripts/import-daily.mjs` 读取这些文件：

| 文件 | 用途 |
|---|---|
| `日期.md` | 摘要、正文、个股表 |
| `日期.title.txt` | 标题、标签、要点、章节 |
| `日期.broadcast.html` | 指数和板块数据 |
| `日期.youtube.cover.png` | 封面，转成 1280px WebP |

## 建议的程序改动

让程序直接输出下面的 Markdown，就不用再解析 `title.txt` 和 `broadcast.html`。这时可以把文件直接写到 `src/content/daily/`，导入脚本只需保留封面压缩。

```yaml
---
title: "美股日报 11月3日：AMD销售预期暂压过苹果警告"
date: 2026-11-03
summary: "一段 80–120 字的摘要"
cover: ../../assets/covers/2026-11-03.webp
highlights:
  - "大盘：指数涨跌互现，必需消费领跌"
tags: ["标普500", "AI资本开支"]
tickers: ["SHOP", "ETN"]
market:
  - { name: 标普500, close: 7568.92, change_pct: 0.36 }
sectors:
  - { name: 科技, change_pct: 1.31 }
movers:
  - { symbol: SHOP, name: Shopify, change_pct: -8.74, driver: earnings, note: "简析" }
chapters:
  - { time: "0:00", title: 当日大盘 }
video: { youtube: "", bilibili: "" }
sources:
  - { title: "来源名称", url: "https://example.com" }
---

## 大盘综述

<!-- market -->

正文……

<!-- sectors -->

## 个股异动

导语……

<!-- movers -->

## 热点深挖

### 话题标题

正文……
```

`<!-- market -->`、`<!-- sectors -->` 和 `<!-- movers -->` 是表格的位置，内容由网站根据上面的字段生成。`driver` 可用 `earnings`、`news`、`technical`、`macro`，网站会显示对应中文。

周报用同样的格式，放在 `src/content/weekly/2026-W45.md`。
