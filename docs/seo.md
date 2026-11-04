# SEO 说明

## 自动完成的部分

写内容时不用操心这些，构建时自动处理。

| 项目 | 做法 |
|---|---|
| 标题和描述 | 每页独立生成，摘要作为搜索结果描述 |
| 规范网址 | 每页输出 canonical，网址统一以 `/` 结尾 |
| 结构化数据 | 日报和周报用 `NewsArticle`，手写文章用 `BlogPosting`，另有 `BreadcrumbList`；有 YouTube ID 时加 `VideoObject` 和章节 |
| 社交分享 | Open Graph 和 Twitter 卡片，没有封面时用默认分享图 |
| sitemap | `/sitemap.xml` 只列可收录页面，并带更新日期 |
| 薄页面控制 | 空栏目、内容少于 2 条的标签和个股页自动 noindex，内容够了自动放开 |
| 内部链接 | 面包屑、上下篇、相关阅读、个股页、标签页、全部文章页 |
| 速度 | 静态页面、系统字体、内联 CSS、WebP 响应式图片、首屏封面优先加载、YouTube 点击后才加载 |
| 新内容通知 | 部署后通过 IndexNow 把近 3 天更新的网址提交给 Bing 等搜索引擎 |

门槛在 `src/lib/site.ts` 的 `MIN_ITEMS_TO_INDEX`。修改 noindex 规则时，要同步修改 `src/pages/sitemap.xml.ts`。

## 需要手动完成的部分

1. **绑定自己的域名**：修改 `astro.config.mjs` 的 `site`，并在仓库 Settings → Pages 填写域名。
2. **提交站长平台**：在 [Google Search Console](https://search.google.com/search-console) 和 [Bing Webmaster Tools](https://www.bing.com/webmasters) 添加网站，提交 `sitemap.xml`。如果用 HTML 标签验证，把验证码填到 `src/lib/site.ts` 的 `verification`。
3. **完善作者信息**：在 `src/content/pages/about.md` 写清你的经历和投资背景，把 YouTube、B 站主页加到 `src/lib/site.ts` 的 `sameAs`。

## 写内容的建议

财经内容属于 Google 所说的 YMYL（影响财务决策的内容），对可信度要求更高。

- **标题**：写清日期和当日主线，不要每天重复同一句话。
- **摘要**：80–120 字，说明发生了什么、为什么重要。
- **自己的判断**：每篇都要有判断或分析框架，这是与新闻聚合页的主要区别。
- **来源**：在 frontmatter 的 `sources` 里列出原始来源，页面会显示“参考来源”。
- **更新**：大幅修改旧文时填写 `updated`，小改动不要填。
- **网址**：发布后不要修改文件名或栏目文件夹。
- **长期内容**：把高频话题写成专题长文，让日报链接过去。这类页面比单篇日报更容易积累排名。
