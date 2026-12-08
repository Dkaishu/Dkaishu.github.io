#!/usr/bin/env node
/**
 * 批量同步多语言独立 Markdown 文件：
 * - pages / posts：为简体原文自动生成 zh-tw 独立文件（缺失时生成，--force 覆盖）
 * - daily / weekly：为简体原文自动生成 zh-tw 与 en 独立文件（缺失时生成，--force 覆盖）
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT, loadEnv } from './http.mjs';
import { convertMarkdownToZhTw, writeLocalizedReports } from './localize.mjs';

loadEnv();
const force = process.argv.includes('--force');

function writeZhTwIfNeeded(srcPath, destPath) {
  if (!force && existsSync(destPath)) return;
  const raw = readFileSync(srcPath, 'utf8');
  const tw = convertMarkdownToZhTw(raw);
  mkdirSync(dirname(destPath), { recursive: true });
  writeFileSync(destPath, tw, 'utf8');
  console.log(`[i18n] 已生成繁体版本: ${destPath}`);
}

async function main() {
  // 1. pages/*.md -> pages/zh-tw/*.md
  const pagesDir = join(ROOT, 'src', 'content', 'pages');
  for (const f of readdirSync(pagesDir)) {
    if (!f.endsWith('.md')) continue;
    writeZhTwIfNeeded(join(pagesDir, f), join(pagesDir, 'zh-tw', f));
  }

  // 2. posts/<section>/*.md -> posts/zh-tw/<section>/*.md
  const postsDir = join(ROOT, 'src', 'content', 'posts');
  for (const sec of readdirSync(postsDir)) {
    if (sec === 'zh-tw' || sec === 'en') continue;
    const secDir = join(postsDir, sec);
    if (!statSync(secDir).isDirectory()) continue;
    for (const f of readdirSync(secDir)) {
      if (!f.endsWith('.md')) continue;
      writeZhTwIfNeeded(join(secDir, f), join(postsDir, 'zh-tw', sec, f));
    }
  }

  // 3. daily/*.md & weekly/*.md -> zh-tw/ & en/
  for (const kind of ['daily', 'weekly']) {
    const dir = join(ROOT, 'src', 'content', kind);
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir)
      .filter((f) => f.endsWith('.md'))
      .sort();
    for (const f of files) {
      const zhPath = join(dir, f);
      const zhMarkdown = readFileSync(zhPath, 'utf8');
      await writeLocalizedReports({ zhPath, zhMarkdown, force });
    }
  }

  console.log('[i18n] 多语言内容同步完成。');
}

main().catch((err) => {
  console.error(`[i18n] 同步失败: ${err.stack || err.message}`);
  process.exit(1);
});
