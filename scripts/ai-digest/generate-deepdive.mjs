#!/usr/bin/env node
/**
 * 优质文章 / 硬核技术单篇深度解析生成器：
 *
 * 两种使用模式：
 * 1. 自动挑选模式（接入每日调度，严控数量与质量）：
 *    从近 7 天采集记录中筛选 deepdive_worthy === true && score >= 8.5 且未解析的顶级长文
 *    （例如一手工程架构重构、系统方法论综述、量化研发效能复盘），每周默认最多产出 2 篇、单次最多 1 篇。
 * 2. 手动指定 URL 模式（看到任意重磅文章一键生成三语精读）：
 *    node scripts/ai-digest/generate-deepdive.mjs --url https://openai.com/index/harness-engineering/
 *
 * 可选参数：
 *   --url <url>        指定单篇文章链接直接生成深度解析
 *   --slug <slug>      自定义输出文件名 slug（默认自动生成 ai-deepdive-<slug>）
 *   --max <N>          本次最多生成篇数（默认 1）
 *   --weekly-cap <N>   每周自动解析上限（默认 2）
 *   --draft            写入 draft: true
 *   --force            覆盖已存在文章
 */
import { pathToFileURL } from 'node:url';
import { loadEnv } from '../daily/http.mjs';
import { callLlmJson } from '../daily/llm.mjs';
import { fetchArticleContent } from './fetchers.mjs';
import { writeTechPostLocalized } from './render.mjs';
import {
  countDeepdivesInWeek,
  getBeijingDate,
  getIsoWeekLabel,
  loadRecentItems,
  loadSeen,
  normalizeUrl,
  recordDeepdive,
} from './store.mjs';

loadEnv();

const MIN_CONTENT_CHARS = 900;

function parseArgs(argv) {
  const args = { max: 1, weeklyCap: 2, days: 7, force: false, draft: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') args.force = true;
    else if (a === '--draft') args.draft = true;
    else if (a === '--url' && argv[i + 1]) args.url = argv[++i];
    else if (a === '--slug' && argv[i + 1]) args.slug = argv[++i];
    else if (a === '--date' && argv[i + 1]) args.date = argv[++i];
    else if (a === '--max' && argv[i + 1]) args.max = Number(argv[++i]);
    else if (a === '--weekly-cap' && argv[i + 1]) args.weeklyCap = Number(argv[++i]);
    else if (a === '--days' && argv[i + 1]) args.days = Number(argv[++i]);
  }
  return args;
}

function buildFallbackSlug(url, date) {
  try {
    const seg = new URL(url).pathname
      .split('/')
      .filter(Boolean)
      .pop()
      ?.toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    if (seg && seg.length >= 4) return `ai-deepdive-${seg}`;
  } catch {
    // ignore
  }
  return `ai-deepdive-${date}`;
}

async function generateSingleDeepdive({ candidate, date, week, customSlug = '', force = false, draft = false }) {
  console.log(`[ai-deepdive] 拉取全文: ${candidate.url}`);
  const fullText = await fetchArticleContent(candidate.url, { maxChars: 12000 });

  if (fullText.length < MIN_CONTENT_CHARS) {
    console.warn(`[ai-deepdive] 正文过短 (${fullText.length} 字符，可能存在付费墙或反爬)，跳过: ${candidate.url}`);
    return null;
  }

  const system = `你是「DK说」技术栏的首席架构师与技术专栏作者，专门对全球最顶级的 AI 工程、基础设施重构与前沿方法论长文撰写高密度中文深度解析。

请基于输入的原文全文，输出严格 JSON：
{
  "slug": "简洁英文短横线 slug，3-6个词，如 harness-engineering-codex",
  "title": "深度解析：<准确且有信息量的中文标题，可保留关键英文专有名词>",
  "summary": "70-120字核心导语，精准交代背景、关键量化事实与核心方法论。",
  "tags": ["深度解析", "3-5个精准技术标签"],
  "body": "完整 Markdown 正文（不含 H1 和 frontmatter）"
}

写作标准（参考一线工程复盘与机构研报风格）：
1. 文风：专业、克制、工程视角、零口语化、零情绪夸张、零感叹号、零空洞套话。
2. 内容深度（2000–3500 字），必须把原文真正硬核的东西讲透，禁止泛泛复述目录：
   - 正文最开头必须先放一个 Markdown 引用块交代原文出处（时间、作者/团队、发表平台与带链接的原文标题），格式示例：
     > **原文信息**：YYYY 年 M 月 D 日，[作者或团队] 在 [平台/博客名] 发表了 [*原文标题*](原文URL)，[一句话概括原文背景或契机]。
   - 紧接开篇 2 个短自然段：用关键量化数据或真实瓶颈切入，点出这篇文章为何值得业界关注。
   - ## 一、背景与真实瓶颈（触发架构演进或方法论诞生的客观约束与规模数据）
   - ## 二、核心方法论与架构拆解（拆解具体工程机制、关键组件、护栏设计与技术取舍，保留原文真实专有名词、指标、流程）
   - ## 三、关键量化结果与实证观察（如有实验数据、吞吐变化、代码合并量、效能数据，务必精确呈现；若原文未给数据则分析其工程权衡，严禁编造数字）
   - ## 四、工程启示与落地边界（提炼对研发团队与 AI 工程实践的可复用原则，并客观指出适用前提与局限）
3. 零幻觉红线：所有数字、百分比、系统名、时间线、引用事实必须 100% 来自输入正文，绝不脑补。
4. 排版：短自然段（80–130 字/段），合理使用小节标题、无序列表或对比要点，每段克制地使用双星号加粗 1–2 处核心数据或结论。`;

  console.log(`[ai-deepdive] 调用 smart 档撰写深度解析: ${candidate.title || candidate.url}`);
  const res = await callLlmJson('smart', {
    system,
    user: JSON.stringify({
      source: candidate.sourceName || new URL(candidate.url).host,
      title: candidate.title || '',
      url: candidate.url,
      publishedAt: candidate.publishedAt || '',
      reason: candidate.deepdive_reason || '',
      articleText: fullText,
    }),
    temperature: 0.25,
    maxTokens: 7000,
    fallbackToFast: true,
  });

  if (!res?.title || !res?.body) {
    throw new Error('LLM 返回的深度解析缺少 title 或 body');
  }

  const rawSlug = customSlug || (res.slug ? `ai-deepdive-${res.slug}` : buildFallbackSlug(candidate.url, date));
  const tags = Array.isArray(res.tags) && res.tags.length ? res.tags : ['深度解析', 'AI工程'];
  if (!tags.includes('深度解析')) tags.unshift('深度解析');

  const sourceTitle = candidate.title
    ? `${candidate.sourceName ? `${candidate.sourceName}: ` : ''}${candidate.title}`
    : res.title;

  const written = await writeTechPostLocalized({
    slug: rawSlug,
    title: res.title,
    date,
    summary: res.summary || '',
    tags,
    sources: [{ title: sourceTitle, url: candidate.url }],
    draft,
    body: res.body,
    force,
  });

  if (!written.skipped) {
    recordDeepdive({
      url: candidate.url,
      slug: written.slug,
      title: res.title,
      date,
      week,
    });
  }

  return written;
}

export async function runDeepdive({
  url = '',
  slug = '',
  date = getBeijingDate(),
  days = 7,
  max = 1,
  weeklyCap = 2,
  force = false,
  draft = false,
} = {}) {
  const week = getIsoWeekLabel(date);

  // 模式 1：手动指定 URL
  if (url) {
    const norm = normalizeUrl(url);
    const result = await generateSingleDeepdive({
      candidate: { url: norm, title: '', sourceName: new URL(norm).host },
      date,
      week,
      customSlug: slug,
      force,
      draft,
    });
    if (!result) throw new Error(`无法为指定链接生成深度解析: ${url}`);
    console.log(`[ai-deepdive] 单篇深度解析完成: ${result.zhPath}`);
    return [result];
  }

  // 模式 2：自动从近 7 天采集记录中挑选年度/季度级硬核长文
  const usedThisWeek = countDeepdivesInWeek(week);
  const remainingQuota = force ? max : Math.max(0, Math.min(max, weeklyCap - usedThisWeek));
  if (remainingQuota <= 0) {
    console.log(`[ai-deepdive] ${week} 已产出 ${usedThisWeek}/${weeklyCap} 篇深度解析，达到本周配额，跳过。`);
    return [];
  }

  const seen = loadSeen();
  const recent = loadRecentItems(days, date);
  const candidates = recent
    .filter((item) => {
      if (!item.is_ai_relevant) return false;
      if (!item.deepdive_worthy || (item.score ?? 0) < 8.5) return false;
      const norm = normalizeUrl(item.url);
      if (!force && seen.urls[norm]?.deepdived) return false;
      return true;
    })
    .sort((a, b) => {
      // 优先 P0 源，再按分数降序
      const tierRank = { P0: 3, P1: 2, P2: 1 };
      const diff = (tierRank[b.tier] || 0) - (tierRank[a.tier] || 0);
      if (diff !== 0) return diff;
      return (b.score ?? 0) - (a.score ?? 0);
    });

  if (!candidates.length) {
    console.log(`[ai-deepdive] 近 ${days} 天暂无新达标的深度解析候选（门槛：deepdive_worthy 且 score >= 8.5）。`);
    return [];
  }

  console.log(`[ai-deepdive] 发现 ${candidates.length} 篇候选，本次配额 ${remainingQuota} 篇...`);
  const published = [];
  for (const cand of candidates) {
    if (published.length >= remainingQuota) break;
    try {
      const res = await generateSingleDeepdive({
        candidate: cand,
        date,
        week,
        force,
        draft,
      });
      if (res && !res.skipped) {
        published.push(res);
        console.log(`[ai-deepdive] 已发布深度解析: ${res.zhPath}`);
      }
    } catch (err) {
      console.warn(`[ai-deepdive] 候选解析失败 (${cand.title}): ${err.message}`);
    }
  }

  return published;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runDeepdive(parseArgs(process.argv.slice(2))).catch((err) => {
    console.error(`[ai-deepdive] 失败: ${err.stack || err.message}`);
    process.exit(1);
  });
}
