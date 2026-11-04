import { defineConfig } from 'astro/config';
import remarkReportBlocks from './src/plugins/remark-report-blocks.mjs';

export default defineConfig({
  // 绑定自定义域名后只需修改这里
  site: 'https://dkaishu.github.io',
  trailingSlash: 'always',
  // CSS 很小，内联后省掉一次阻塞渲染的请求
  build: { inlineStylesheets: 'always' },
  markdown: { remarkPlugins: [remarkReportBlocks] },
});
