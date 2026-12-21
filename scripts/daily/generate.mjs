#!/usr/bin/env node
/**
 * 美股日报自动生成主入口（Windows / Linux 跨平台）
 *
 * 用法：
 *   node scripts/daily/generate.mjs                    # 自动识别最新已收盘美东交易日并生成
 *   node scripts/daily/generate.mjs --date 2026-12-04  # 指定交易日
 *   node scripts/daily/generate.mjs --dry-run          # 仅预览校验，不写入正式文章
 *   node scripts/daily/generate.mjs --force            # 覆盖已存在的同日日报
 *   node scripts/daily/generate.mjs --refresh          # 忽略本地接口缓存，重新拉取数据
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ROOT, formatFetchError, loadEnv, withCache } from './http.mjs';
import { resolveTradingDay, fetchMarketData } from './fetch-market.mjs';
import { fetchNewsBundle } from './fetch-news.mjs';
import { generateReportContent } from './write-report.mjs';
import { validateAndAssemble } from './validate.mjs';
import { renderCover } from './render-cover.mjs';
import { writeLocalizedReports } from './localize.mjs';

loadEnv();

function parseArgs(argv) {
  // 默认不生成冗余封面图（页面已用原生交互图表展示数据），如需生成封面可传 --with-cover
  const args = { date: '', dryRun: false, force: false, refresh: false, withCover: false, noBackfill: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--date' && argv[i + 1]) args.date = argv[++i];
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--force') args.force = true;
    else if (a === '--refresh') args.refresh = true;
    else if (a === '--with-cover') args.withCover = true;
    else if (a === '--no-backfill') args.noBackfill = true;
  }
  return args;
}

/**
 * 找出自最近一篇已有日报之后漏掉的已收盘交易日（最多自动补齐最近 3 个交易日，按时间正序）
 */
function resolveTargetDays({ args, day, latestDay, tradingDays }) {
  if (args.date || args.force || args.dryRun || args.noBackfill) {
    return [day];
  }
  const dailyDir = join(ROOT, 'src', 'content', 'daily');
  if (!existsSync(dailyDir)) return [latestDay];

  const existing = readdirSync(dailyDir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f))
    .map((f) => f.slice(0, 10))
    .sort();
  if (!existing.length) return [latestDay];

  const newestExisting = existing[existing.length - 1];
  const missed = (tradingDays || [latestDay]).filter((d) => d > newestExisting && d <= latestDay);
  if (!missed.length) return [latestDay];

  const MAX_BACKFILL = 3;
  if (missed.length > MAX_BACKFILL) {
    console.warn(
      `[daily] 检测到 ${missed.length} 个未生成交易日（${missed.join(', ')}），仅自动补齐最近 ${MAX_BACKFILL} 个交易日。`,
    );
    return missed.slice(-MAX_BACKFILL);
  }
  if (missed.length > 1) {
    console.log(`[daily] 检测到连续漏跑 ${missed.length} 个交易日，将按时间顺序自动补齐: ${missed.join(', ')}`);
  }
  return missed;
}

async function generateSingleDay(day, spx, args) {
  const outPath = join(ROOT, 'src', 'content', 'daily', `${day}.md`);
  const coverPath = join(ROOT, 'src', 'assets', 'covers', `${day}.webp`);

  if (!args.force && !args.dryRun && existsSync(outPath)) {
    console.log(`[daily] ${day} 日报已存在 (${outPath})，跳过生成。如需覆盖请加 --force。`);
    return;
  }

  // 2. 采集行情数据（带本地缓存与域名限流）
  const marketData = await withCache(
    day,
    'market',
    () => fetchMarketData(day, spx),
    { refresh: args.refresh },
  );

  // 3. 采集新闻与历史日报上下文（带本地缓存与域名限流）
  const newsBundle = await withCache(
    day,
    'news',
    () => fetchNewsBundle(day, marketData.candidates),
    { refresh: args.refresh },
  );

  // 4. 双档位 LLM 选题 + 撰写
  const { draft, allowedUrls } = await generateReportContent(marketData, newsBundle);

  // 5. 原始数据强制回填 + 质量校验 + 组装 Markdown
  const hasCover = args.withCover;
  const result = validateAndAssemble({
    day,
    marketData,
    draft,
    allowedUrls,
    outPath,
    hasCover,
  });

  if (args.dryRun) {
    console.log('\n========== DRY RUN 预览 ==========');
    console.log(result.markdown);
    console.log('========== DRY RUN 结束 ==========');
    return;
  }

  // 6. 渲染封面并写入文章
  if (hasCover) {
    await renderCover({
      day,
      title: result.title,
      market: result.market,
      movers: result.movers,
      outPath: coverPath,
    });
    console.log(`[daily] 已生成封面: ${coverPath}`);
  }

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, result.markdown, 'utf8');
  console.log(
    `[daily] 已生成日报: ${outPath}（${result.market.length} 指数 / ${result.sectors.length} 板块 / ${result.movers.length} 异动股 / ${result.sources.length} 来源）`,
  );

  // 7. 同步生成繁体中文与英文独立 Markdown 版本
  await writeLocalizedReports({ zhPath: outPath, zhMarkdown: result.markdown, force: args.force });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.date && !/^\d{4}-\d{2}-\d{2}$/.test(args.date)) {
    throw new Error(`--date 格式必须为 YYYY-MM-DD，收到: ${args.date}`);
  }

  // 1. 交易日校验（休市日自动跳过，返回码 0）
  console.log('[daily] 检查美股最新交易日...');
  const { isTradingDay, day, latestDay, tradingDays, spx } = await resolveTradingDay(args.date);
  if (!isTradingDay) {
    console.log(`[daily] ${day} 为美股休市日（最近交易日为 ${latestDay}），跳过生成。`);
    return;
  }

  const targetDays = resolveTargetDays({ args, day, latestDay, tradingDays });
  for (const targetDay of targetDays) {
    await generateSingleDay(targetDay, spx, args);
  }
}

main().catch((err) => {
  console.error(`[daily] 生成失败: ${formatFetchError(err)}`);
  if (err?.stack) console.error(err.stack);
  process.exit(1);
});
