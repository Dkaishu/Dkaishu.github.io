#!/usr/bin/env node
/**
 * 每日静默采集与打分脚本：
 * 1. 并发拉取 AI_SOURCES 中的全部信源（单源异常容错不中断）
 * 2. URL 规范化去重 + 过滤 seen.json 已收录条目
 * 3. 调用 fast 档 LLM 批量做 AI 相关性过滤、主题分类、1-10 评分与「年度经典级深度解析」识别
 * 4. 落盘 .cache/ai-digest/items/YYYY-MM-DD.json 并更新 seen.json
 *
 * 用法：
 *   node scripts/ai-digest/collect.mjs
 *   node scripts/ai-digest/collect.mjs --days 7 --refresh
 *   node scripts/ai-digest/collect.mjs --source anthropic-eng
 */
import { pathToFileURL } from 'node:url';
import { loadEnv } from '../daily/http.mjs';
import { callLlmJson } from '../daily/llm.mjs';
import { fetchSource } from './fetchers.mjs';
import { AI_SOURCES, TIER_BONUS } from './sources.mjs';
import { getBeijingDate, loadDailyItems, loadSeen, normalizeUrl, saveDailyItems, saveSeen } from './store.mjs';

loadEnv();

const BATCH_SIZE = 18;
const CONCURRENCY = 4;

async function mapConcurrent(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

async function scoreBatch(batch) {
  const compact = batch.map((item, idx) => ({
    idx,
    source: item.sourceName,
    tier: item.tier,
    category: item.sourceCategory,
    title: item.title,
    url: item.url,
    publishedAt: item.publishedAt,
    excerpt: (item.excerpt || '').slice(0, 420),
  }));

  const system = `你是资深 AI 技术与产品主编，负责对每日采集的英文/中文 AI 技术、工程架构、研究论文与产品分析条目进行严格筛选与打分。

请对输入 JSON 数组中的每一条输出严格 JSON：
{
  "results": [
    {
      "idx": 0,
      "is_ai_relevant": true,
      "topic": "model | infra | engineering | product | paper | opinion",
      "score": 8.2,
      "deepdive_worthy": false,
      "deepdive_reason": "",
      "one_liner": "用克制、专业的简体中文写一句话核心结论（30-65字），优先保留真实数字、架构名或结论，零感叹号与情绪词。"
    }
  ]
}

评分与筛选红线：
1. is_ai_relevant：严格过滤非 AI 的通用产品管理、纯前端非 AI 更新、纯公司公关/招聘/活动通告、无实质信息的短转发。
2. score（1.0–10.0）：
   - 9.0–10.0：年度/季度重磅：前沿大模型核心架构发布、大型 AI 工程基础设施重构实证（如百万行 Agent 编程、VCS 重构、量化研发效能复盘）、顶级万字综述。
   - 7.5–8.9：高密度干货：一线工程实践、推理优化、Agent 协议与评估体系、高质量开源论文、深度商业/算力分析。
   - 5.0–7.4：常规动态、小版本更新、一般讨论。
   - < 5.0：低价值或噪音。
3. deepdive_worthy（极度克制，只有真正配得上单独写一篇 2500 字技术精读的长文才设为 true）：
   - 必须是一手工程架构实战、系统方法论总结、核心基础设施重构案例或量化复盘报告（例如 OpenAI Harness Engineering、Anthropic 自研 VCS、Lilian Weng/Chip Huyen 长文综述）。
   - 普通产品发布新闻、短动态、纯观点随笔、简短 HN 链接帖一律为 false。`;

  const res = await callLlmJson('fast', {
    system,
    user: JSON.stringify(compact),
    temperature: 0.2,
    maxTokens: 4096,
  });

  const rows = Array.isArray(res?.results) ? res.results : [];
  const byIdx = new Map(rows.map((r) => [Number(r.idx), r]));

  return batch.map((item, idx) => {
    const r = byIdx.get(idx) || {};
    const rawScore = Number(r.score);
    const baseScore = Number.isFinite(rawScore) ? Math.max(0, Math.min(10, rawScore)) : 5;
    const bonus = TIER_BONUS[item.tier] ?? 0;
    const finalScore = Number(Math.min(10, baseScore + bonus).toFixed(1));
    return {
      ...item,
      is_ai_relevant: Boolean(r.is_ai_relevant),
      topic: String(r.topic || item.sourceCategory || 'engineering'),
      score: finalScore,
      deepdive_worthy: Boolean(r.deepdive_worthy) && finalScore >= 8.5,
      deepdive_reason: String(r.deepdive_reason || '').trim(),
      one_liner: String(r.one_liner || item.title).trim(),
    };
  });
}

export async function runCollect({ date = getBeijingDate(), days, refresh = false, sourceFilter = '' } = {}) {
  const seen = loadSeen();
  const isFirstRun = Object.keys(seen.urls).length === 0;
  const lookbackDays = days ?? (isFirstRun ? 7 : 3);

  const existingDay = loadDailyItems(date);
  if (!refresh && existingDay && !sourceFilter && (existingDay.items?.length ?? 0) > 0) {
    console.log(`[ai-collect] ${date} 已有 ${existingDay.items.length} 条采集记录（传 --refresh 可重采）。`);
    return existingDay;
  }

  const sources = sourceFilter
    ? AI_SOURCES.filter((s) => s.id === sourceFilter)
    : AI_SOURCES;

  if (!sources.length) {
    throw new Error(`未找到匹配信源: ${sourceFilter}`);
  }

  console.log(`[ai-collect] 开始采集 ${sources.length} 个信源（回溯 ${lookbackDays} 天，日期 ${date}）...`);

  const stats = { ok: 0, failed: [] };
  const fetchedBatches = await mapConcurrent(sources, CONCURRENCY, async (src) => {
    try {
      const items = await fetchSource(src, { days: lookbackDays });
      stats.ok += 1;
      console.log(`  ✓ ${src.id} (${src.name}): ${items.length} 条`);
      return items;
    } catch (err) {
      stats.failed.push({ id: src.id, error: err.message });
      console.warn(`  ✗ ${src.id} 采集失败（已跳过）: ${err.message}`);
      return [];
    }
  });

  // 合并并按规范化 URL 去重，跳过历史已处理的 URL
  const deduped = [];
  const batchUrls = new Set();
  for (const list of fetchedBatches) {
    for (const item of list) {
      const norm = normalizeUrl(item.url);
      if (!norm || batchUrls.has(norm)) continue;
      if (!refresh && seen.urls[norm]) continue;
      batchUrls.add(norm);
      deduped.push({ ...item, url: norm });
    }
  }

  console.log(`[ai-collect] 抓取完成：成功 ${stats.ok}/${sources.length} 源，新条目 ${deduped.length} 条。`);

  const scoredAll = [];
  for (let i = 0; i < deduped.length; i += BATCH_SIZE) {
    const slice = deduped.slice(i, i + BATCH_SIZE);
    console.log(`[ai-collect] fast 档打分进度 ${i + 1}-${i + slice.length} / ${deduped.length}...`);
    const scored = await scoreBatch(slice);
    scoredAll.push(...scored);
  }

  // 更新 seen.json
  for (const item of scoredAll) {
    const prev = seen.urls[item.url] || {};
    seen.urls[item.url] = {
      firstSeen: prev.firstSeen || date,
      sourceId: item.sourceId,
      title: item.title,
      score: item.score,
      is_ai_relevant: item.is_ai_relevant,
      deepdive_worthy: item.deepdive_worthy,
      deepdived: Boolean(prev.deepdived),
      deepdiveSlug: prev.deepdiveSlug || '',
    };
  }
  saveSeen(seen);

  const relevant = scoredAll
    .filter((x) => x.is_ai_relevant)
    .sort((a, b) => b.score - a.score);

  // 如果当天之前已有数据且本次为增量，合并保留
  const prevItems = !refresh && existingDay?.items ? existingDay.items : [];
  const mergedMap = new Map(prevItems.map((x) => [x.url, x]));
  for (const item of relevant) mergedMap.set(item.url, item);
  const merged = [...mergedMap.values()].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

  const payload = {
    date,
    collectedAt: new Date().toISOString(),
    lookbackDays,
    sourcesOk: stats.ok,
    sourcesFailed: stats.failed,
    rawNewCount: deduped.length,
    relevantCount: merged.length,
    items: merged,
  };

  const outFile = saveDailyItems(date, payload);
  console.log(`[ai-collect] 已落盘 ${merged.length} 条高相关 AI 情报 -> ${outFile}`);

  const gems = merged.filter((x) => x.deepdive_worthy);
  if (gems.length) {
    console.log(`[ai-collect] 发现 ${gems.length} 篇候选深度解析文章：`);
    for (const g of gems) {
      console.log(`  ★ [${g.score}] (${g.sourceName}) ${g.title}`);
    }
  }

  return payload;
}

function parseArgs(argv) {
  const args = { refresh: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--refresh') args.refresh = true;
    else if (a === '--date' && argv[i + 1]) args.date = argv[++i];
    else if (a === '--days' && argv[i + 1]) args.days = Number(argv[++i]);
    else if (a === '--source' && argv[i + 1]) args.sourceFilter = argv[++i];
  }
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCollect(parseArgs(process.argv.slice(2))).catch((err) => {
    console.error(`[ai-collect] 失败: ${err.stack || err.message}`);
    process.exit(1);
  });
}
