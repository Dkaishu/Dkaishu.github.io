import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const video = z
  .object({ youtube: z.string().default(''), bilibili: z.string().default('') })
  .default({ youtube: '', bilibili: '' });
const chapters = z.array(z.object({ time: z.string(), title: z.string() })).default([]);
const sources = z.array(z.object({ title: z.string(), url: z.string().url() })).default([]);

// 日报和周报：由程序生成，字段较全
const report = ({ image }: { image: () => z.ZodTypeAny }) =>
  z.object({
    title: z.string().min(1),
    date: z.coerce.date(),
    summary: z.string().optional(),
    cover: image().optional(),
    highlights: z.array(z.string()).default([]),
    tags: z.array(z.string()).default([]),
    tickers: z.array(z.string()).default([]),
    market: z
      .array(
        z.object({
          name: z.string(),
          close: z.number(),
          change_pct: z.number(),
          change_5d_pct: z.number().optional(),
          from_high_pct: z.number().optional(),
          spark: z.array(z.number()).default([]),
        }),
      )
      .default([]),
    macro: z
      .array(
        z.object({
          name: z.string(),
          value: z.string(),
          change: z.string(),
          dir: z.enum(['up', 'down', 'flat']).default('flat'),
        }),
      )
      .default([]),
    sectors: z.array(z.object({ name: z.string(), change_pct: z.number() })).default([]),
    movers: z
      .array(
        z.object({
          symbol: z.string(),
          name: z.string().optional(),
          close: z.number().optional(),
          change_pct: z.number(),
          change_5d_pct: z.number().optional(),
          driver: z.string(),
          note: z.string(),
        }),
      )
      .default([]),
    chapters,
    video,
    sources,
    updated: z.coerce.date().optional(),
  });

// 手写文章：只有 title 和 date 必填
const post = ({ image }: { image: () => z.ZodTypeAny }) =>
  z.object({
    title: z.string().min(1),
    date: z.coerce.date(),
    summary: z.string().optional(),
    cover: image().optional(),
    tags: z.array(z.string()).default([]),
    chapters,
    video,
    sources,
    updated: z.coerce.date().optional(), // 大幅修改后填写，告诉搜索引擎内容已更新
    draft: z.boolean().default(false),
    risk: z.boolean().default(false), // 涉及投资内容时显示风险提示
  });

const folder = (name: string) => glob({ pattern: '**/*.md', base: `./src/content/${name}` });

export const collections = {
  daily: defineCollection({ loader: folder('daily'), schema: report }),
  weekly: defineCollection({ loader: folder('weekly'), schema: report }),
  // 手写文章：src/content/posts/<栏目>/<文件名>.md
  posts: defineCollection({
    loader: glob({ pattern: '*/**/*.md', base: './src/content/posts' }),
    schema: post,
  }),
  pages: defineCollection({
    loader: folder('pages'),
    schema: z.object({ title: z.string(), summary: z.string().optional() }),
  }),
};
