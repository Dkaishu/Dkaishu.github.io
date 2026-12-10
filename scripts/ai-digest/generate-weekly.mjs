#!/usr/bin/env node
/**
 * 每周 AI 技术与产品深度周报生成器：
 * - 汇总过去 7 天 .cache/ai-digest/items/ 中高分 AI 情报（若为空则自动补采）
 * - 为 Top 6 核心条目拉取正文片段，保证技术细节与真实数据
 * - 调用 smart 档 LLM（失败降级 fast）撰写机构研报风周报，落盘 src/content/posts/tech/ai-weekly-<week>.md 并同步三语
 *
 * 用法：
 *   node scripts/ai-digest/generate-weekly.mjs
 *   node scripts/ai-digest/generate-weekly.mjs --week 2026-W50 --force
 *   node scripts/ai-digest/generate-weekly.mjs --draft
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, loadEnv } from '../daily/http.mjs';
import { callLlmJson } from '../daily/llm.mjs';
import { runCollect } from './collect.mjs';
import { fetchArticleContent } from './fetchers.mjs';
import { writeTechPostLocalized } from './render.mjs';
import { getBeijingDate, getIsoWeekLabel, loadRecentItems } from './store.mjs';

loadEnv();

function parseArgs(argv) {
  const args = { days: 7, force: false, draft: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') args.force = true;
    else if (a === '--draft') args.draft = true;
    else if (a === '--week' && argv[i + 1]) args.week = argv[++i];
    else if (a === '--date' && argv[i + 1]) args.date = argv[++i];
    else if (a === '--days' && argv[i + 1]) args.days = Number(argv[++i]);
  }
  return args;
}

export async function runWeekly({ date = getBeijingDate(), week, days = 7, force = false, draft = false } = {}) {
  const weekLabel = (week || getIsoWeekLabel(date)).toUpperCase();
  const slug = `ai-weekly-${weekLabel.toLowerCase()}`;
  const zhPath = join(ROOT, 'src', 'content', 'posts', 'tech', `${slug}.md`);

  if (!force && existsSync(zhPath)) {
    console.log(`[ai-weekly] 本周 AI 周报已存在，跳过（传 --force 覆盖）: ${zhPath}`);
    return { skipped: true, slug, zhPath };
  }

  let items = loadRecentItems(days, date).filter((x) => x.is_ai_relevant);
  if (items.length < 5) {
    console.log(`[ai-weekly] 本地近 ${days} 天情报仅 ${items.length} 条，先触发一次采集补齐...`);
    await runCollect({ date, days, refresh: false });
    items = loadRecentItems(days, date).filter((x) => x.is_ai_relevant);
  }

  if (!items.length) {
    console.warn('[ai-weekly] 未获取到有效 AI 情报，跳过本周周报生成。');
    return { skipped: true, slug, zhPath };
  }

  // 精选 Top 18 条作为候选池（兼顾不同来源多样性）
  const perSourceCount = new Map();
  const selected = [];
  for (const item of items) {
    const cnt = perSourceCount.get(item.sourceId) || 0;
    if (cnt >= 4) continue;
    perSourceCount.set(item.sourceId, cnt + 1);
    selected.push(item);
    if (selected.length >= 18) break;
  }

  // 为前 6 条核心条目拉取更完整的正文片段
  console.log(`[ai-weekly] 正在为 ${Math.min(6, selected.length)} 篇核心条目拉取正文细节...`);
  const enriched = [];
  for (let i = 0; i < selected.length; i++) {
    const item = selected[i];
    let contentSnippet = item.excerpt || '';
    if (i < 6) {
      try {
        contentSnippet = await fetchArticleContent(item.url, { maxChars: 2400 });
      } catch (err) {
        console.warn(`  [warn] 正文提取失败 (${item.title}): ${err.message}`);
      }
    }
    enriched.push({
      id: i + 1,
      source: item.sourceName,
      tier: item.tier,
      topic: item.topic,
      score: item.score,
      title: item.title,
      url: item.url,
      publishedAt: item.publishedAt,
      one_liner: item.one_liner,
      content: contentSnippet.slice(0, i < 6 ? 2400 : 500),
    });
  }

  const system = `你是「DK说」技术栏的主编，擅长撰写机构研报级、高信息密度的 AI 技术与产品周报。
请基于提供的本周精选 AI 情报素材，输出严格 JSON：
{
  "title": "AI 技术与产品周报（${weekLabel}）：<10-20字核心主题概括>",
  "summary": "60-110字的高度浓缩摘要，点出本周最关键的技术突破、工程实践与行业主线。",
  "tags": ["AI周报", "3-5个具体技术或产品标签"],
  "used_ids": [1, 2, 3],
  "body": "完整的 Markdown 正文（不含 H1 标题和 frontmatter）"
}

写作规范与红线：
1. 文风：专业、克制、准确；零口语化、零情绪夸张、零感叹号、零 AI 空洞套话（严禁“值得注意的是”“综上所述”“让我们拭目以待”等）。
2. 结构清晰、易扫读，正文建议 1800–2800 字，包含以下二级标题：
   - 开篇 2–3 个短自然段（每段 70–120 字）：提炼本周底层技术与产品形态的 1–2 条主线。
   - ## 一、模型发布与前沿研究
   - ## 二、基础设施与 AI 工程实践
   - ## 三、产品演进与商业观察
   - ## 四、本周必读长文与高票论文（精简清单，每条 1–2 句说明核心价值并附 Markdown 原文链接）
3. 事实与数字零幻觉：所有性能基准、吞吐量、成本、参数量、版本号、链接 URL 必须 100% 来自输入素材，严禁编造或推测未出现的数字与链接。
4. 排版克制：每个自然段控制在 70–120 字，克制地使用双星号加粗标出 1–2 处核心数据或结论。
5. used_ids：列出正文实际引用或提及的所有素材 id，用于自动生成 frontmatter sources。`;

  console.log(`[ai-weekly] 调用 smart 档撰写 ${weekLabel} 周报...`);
  const draftRes = await callLlmJson('smart', {
    system,
    user: JSON.stringify({ week: weekLabel, date, items: enriched }),
    temperature: 0.25,
    maxTokens: 6000,
    fallbackToFast: true,
  });

  if (!draftRes?.title || !draftRes?.body) {
    throw new Error('LLM 返回的周报内容缺少 title 或 body');
  }

  const usedSet = new Set(Array.isArray(draftRes.used_ids) ? draftRes.used_ids.map(Number) : []);
  const sourcePool = usedSet.size ? enriched.filter((x) => usedSet.has(x.id)) : enriched.slice(0, 12);
  const sources = sourcePool.map((x) => ({
    title: `${x.source}: ${x.title}`,
    url: x.url,
  }));

  const tags = Array.isArray(draftRes.tags) && draftRes.tags.length ? draftRes.tags : ['AI周报', 'AI工程'];
  if (!tags.includes('AI周报')) tags.unshift('AI周报');

  const res = await writeTechPostLocalized({
    slug,
    title: draftRes.title,
    date,
    summary: draftRes.summary || '',
    tags,
    sources,
    draft,
    body: draftRes.body,
    force,
  });

  console.log(`[ai-weekly] ${weekLabel} AI 周报完成: ${res.zhPath}`);
  return res;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runWeekly(parseArgs(process.argv.slice(2))).catch((err) => {
    console.error(`[ai-weekly] 失败: ${err.stack || err.message}`);
    process.exit(1);
  });
}
