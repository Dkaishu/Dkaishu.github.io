#!/usr/bin/env node
// 部署后把最近更新的网址提交给 IndexNow（Bing、Yandex 等），让新内容更快被发现。
// 用法：node scripts/indexnow.mjs https://dkaishu.github.io
import { readFileSync, readdirSync } from 'node:fs';

const site = (process.argv[2] ?? '').replace(/\/$/, '');
if (!site) throw new Error('缺少网站地址');

const keyFile = readdirSync('public').find((f) => /^[0-9a-f]{32}\.txt$/.test(f));
const key = readFileSync(`public/${keyFile}`, 'utf8').trim();

const xml = await (await fetch(`${site}/sitemap.xml`)).text();
const cutoff = Date.now() - 3 * 24 * 3600 * 1000;
const urlList = [...xml.matchAll(/<loc>([^<]+)<\/loc><lastmod>([^<]+)<\/lastmod>/g)]
  .filter((m) => new Date(m[2]).getTime() >= cutoff)
  .map((m) => m[1])
  .slice(0, 200);

if (!urlList.length) {
  console.log('最近没有更新的网址');
  process.exit(0);
}

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: new URL(site).host, key, keyLocation: `${site}/${key}.txt`, urlList }),
});
console.log(`已提交 ${urlList.length} 个网址，返回 ${res.status}`);
