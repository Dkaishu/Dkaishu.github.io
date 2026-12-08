# SEO 与部署说明

## 自动完成的部分

构建时全自动生成，日常写作无需手动维护：

| 项目 | 实现方式 |
| --- | --- |
| 三语国际化 SEO | 每页自动输出 `canonical`、`<link rel="alternate" hreflang="zh-CN\|zh-TW\|en\|x-default">` 与 `og:locale` / `og:locale:alternate` |
| 多语言 Sitemap | `/sitemap.xml` 包含三语所有可收录页面、更新日期与 `xhtml:link` 多语言互指 |
| 多语言 RSS | 分别提供 `/rss.xml`、`/zh-tw/rss.xml`、`/en/rss.xml` |
| 结构化数据 | 日报/周报输出 `NewsArticle`，手写文章输出 `BlogPosting`，全站输出 `BreadcrumbList`；有 YouTube ID 时附加 `VideoObject` 与章节 |
| 薄页面控制 | 空栏目、内容少于 `MIN_ITEMS_TO_INDEX`（默认 2 篇）的标签页与个股页自动 `noindex` 且不进 Sitemap |
| 社交分享与二维码 | 完整 Open Graph / Twitter Card；文章元信息栏内置构建期生成的本地 SVG 二维码与链接复制 |
| 评论与统计 | Giscus 评论区通过规范路径 `data-mapping="specific"` 让三语共用同一讨论区；Cloudflare Web Analytics 零 Cookie 统计 |
| 性能 | 纯静态 HTML、系统字体、内联 CSS、WebP 响应式图片、YouTube 懒加载 |
| 新内容主动推送 | GitHub Actions 部署完成后通过 `scripts/indexnow.mjs` 向 Bing 等支持 IndexNow 的搜索引擎推送近 3 天更新 |

`MIN_ITEMS_TO_INDEX`、站长验证码、Cloudflare Analytics Token、Giscus 配置与 `sameAs` 均集中在 `src/lib/site.ts`。

## GitHub Pages 部署设置

1. 打开仓库 **Settings → Pages → Build and deployment**。
2. 将 **Source** 设为 **GitHub Actions**（工作流定义在 `.github/workflows/deploy.yml`）。
   - 不要选择 `Deploy from a branch`，否则 GitHub 会额外触发默认 Jekyll 构建并在解析 `.astro` 文件时报错发邮件。
3. 绑定自定义域名时：修改 `astro.config.mjs` 的 `site`，并在仓库 **Settings → Pages** 填写自定义域名。

## 站长平台与内容建议

- **站长平台**：在 [Google Search Console](https://search.google.com/search-console) 和 [Bing Webmaster Tools](https://www.bing.com/webmasters) 提交 `https://dkaishu.github.io/sitemap.xml`（Google HTML 验证码已配置在 `src/lib/site.ts`）。
- **财经内容（YMYL）可信度**：
  - 标题明确日期与当日核心定价主线，摘要控制在 80–120 字。
  - 在 `sources` 中提供可验证的原始参考来源。
  - 发布后不要修改已有文章的文件名或栏目名；大幅修订旧文时再填写 `updated`。
  - 定期把高频主题沉淀为长青专栏文章，与日常复盘形成内链互指。
