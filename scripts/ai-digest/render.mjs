/**
 * 技术栏（src/content/posts/tech/）文章渲染与三语自动本地化模块：
 * - 简体中文：写入 src/content/posts/tech/<slug>.md
 * - 繁体中文：复用 convertMarkdownToZhTw (opencc-js 离线 0 成本) 写入 src/content/posts/zh-tw/tech/<slug>.md
 * - 英文版本：使用 fast 档 LLM 翻译技术长文并强制保留所有精确 sources.url，写入 src/content/posts/en/tech/<slug>.md
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT } from '../daily/http.mjs';
import { callLlmJson } from '../daily/llm.mjs';
import { convertMarkdownToZhTw } from '../daily/localize.mjs';
import { sanitizeTag } from '../daily/validate.mjs';

function sanitizeSources(sources) {
  const seen = new Set();
  const out = [];
  for (const s of sources || []) {
    const url = String(s?.url || '').trim();
    const title = String(s?.title || '').trim();
    if (!title || !/^https?:\/\//i.test(url)) continue;
    try {
      new URL(url);
    } catch {
      continue;
    }
    if (seen.has(url)) continue;
    seen.add(url);
    out.push({ title, url });
  }
  return out;
}

export function buildTechPostMarkdown({ title, date, summary, tags = [], sources = [], draft = false, body }) {
  const j = (v) => JSON.stringify(v);
  const cleanSources = sanitizeSources(sources);
  const cleanTags = [...new Set(tags.map((t) => sanitizeTag(t)).filter(Boolean))].slice(0, 8);

  const lines = ['---'];
  lines.push(`title: ${j(String(title).trim())}`);
  lines.push(`date: ${date}`);
  if (summary) lines.push(`summary: ${j(String(summary).trim())}`);
  lines.push(`tags: ${j(cleanTags)}`);
  if (draft) lines.push('draft: true');
  if (cleanSources.length) {
    lines.push('sources:');
    for (const s of cleanSources) {
      lines.push(`  - title: ${j(s.title)}`);
      lines.push(`    url: ${j(s.url)}`);
    }
  }
  lines.push('---', '');
  return `${lines.join('\n')}\n${String(body).trim()}\n`;
}

async function translateTechPostToEn({ title, date, summary, tags, sources, draft, body }) {
  const payload = { title, summary, tags, body };

  const system = `You are a senior AI engineering editor translating a Chinese technical digest or deep-dive article into publication-grade English.
Output strict JSON only:
{
  "title": "...",
  "summary": "...",
  "tags": ["..."],
  "body": "..."
}
Rules:
1. Keep all numbers, metrics, benchmarks, model names, architecture names, code identifiers, and URLs 100% accurate.
2. Preserve Markdown structure (headings, lists, code blocks, links, **bold** emphasis).
3. Use crisp, restrained, analytical engineering prose: no hype, no exclamation marks, no filler.
4. Keep tags concise English technical tags (3-6 tags).`;

  const translated = await callLlmJson('fast', {
    system,
    user: JSON.stringify(payload),
    temperature: 0.2,
    maxTokens: 6000,
  });

  return buildTechPostMarkdown({
    title: translated.title || title,
    date,
    summary: translated.summary || summary,
    tags: Array.isArray(translated.tags) && translated.tags.length ? translated.tags : tags,
    sources, // 保留原始英文/规范化引用来源 URL 与标题，零幻觉
    draft,
    body: translated.body || body,
  });
}

/**
 * 写入简体技术栏文章，并同步生成繁/英三语文件
 */
export async function writeTechPostLocalized({
  slug,
  title,
  date,
  summary,
  tags,
  sources,
  draft = false,
  body,
  force = false,
}) {
  const cleanSlug = String(slug)
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (!cleanSlug) throw new Error('无效的文章 slug');

  const zhPath = join(ROOT, 'src', 'content', 'posts', 'tech', `${cleanSlug}.md`);
  const twPath = join(ROOT, 'src', 'content', 'posts', 'zh-tw', 'tech', `${cleanSlug}.md`);
  const enPath = join(ROOT, 'src', 'content', 'posts', 'en', 'tech', `${cleanSlug}.md`);

  if (!force && existsSync(zhPath)) {
    console.log(`[ai-render] 文章已存在，跳过写入（传 --force 覆盖）: ${zhPath}`);
    return { slug: cleanSlug, zhPath, twPath, enPath, skipped: true };
  }

  const zhMarkdown = buildTechPostMarkdown({ title, date, summary, tags, sources, draft, body });
  mkdirSync(dirname(zhPath), { recursive: true });
  writeFileSync(zhPath, zhMarkdown, 'utf8');
  console.log(`[ai-render] 已写入简体文章: ${zhPath}`);

  // 繁体版（opencc-js 离线转换）
  const twMarkdown = convertMarkdownToZhTw(zhMarkdown);
  mkdirSync(dirname(twPath), { recursive: true });
  writeFileSync(twPath, twMarkdown, 'utf8');
  console.log(`[ai-render] 已写入繁体文章: ${twPath}`);

  // 英文版（fast 档翻译，失败仅警告，不阻断整体流程）
  try {
    const enMarkdown = await translateTechPostToEn({ title, date, summary, tags, sources, draft, body });
    mkdirSync(dirname(enPath), { recursive: true });
    writeFileSync(enPath, enMarkdown, 'utf8');
    console.log(`[ai-render] 已写入英文文章: ${enPath}`);
  } catch (err) {
    console.warn(`[ai-render] 英文版本生成失败（站点将自动回退简体显示）: ${err.message}`);
  }

  return { slug: cleanSlug, zhPath, twPath, enPath, skipped: false };
}
