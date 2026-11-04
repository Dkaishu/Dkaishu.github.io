# DK说

基于 Astro 的个人博客，通过 GitHub Actions 部署到 GitHub Pages。

- [写作指南](docs/writing.md)
- [服务器自动发布](docs/server-sync.md)
- [SEO 说明](docs/seo.md)

```bash
npm install
npm run dev      # 本地预览
npm run build    # 构建并生成搜索索引
```

绑定自定义域名时，修改 `astro.config.mjs` 里的 `site`，并在仓库 Settings → Pages 填写域名。
