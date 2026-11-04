import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import remarkReportBlocks from './src/plugins/remark-report-blocks.mjs';

export default defineConfig({
  // 绑定自定义域名后只需修改这里
  site: 'https://dkaishu.github.io',
  trailingSlash: 'always',
  integrations: [sitemap()],
  markdown: { remarkPlugins: [remarkReportBlocks] },
});
