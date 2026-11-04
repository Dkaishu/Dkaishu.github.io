import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const video = z
  .object({ youtube: z.string().default(''), bilibili: z.string().default('') })
  .default({ youtube: '', bilibili: '' });
const chapters = z.array(z.object({ time: z.string(), title: z.string() })).default([]);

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
      .array(z.object({ name: z.string(), close: z.number(), change_pct: z.number() }))
      .default([]),
    sectors: z.array(z.object({ name: z.string(), change_pct: z.number() })).default([]),
    movers: z
      .array(
        z.object({
          symbol: z.string(),
          change_pct: z.number(),
          driver: z.string(),
          note: z.string(),
        }),
      )
      .default([]),
    chapters,
    video,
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
    draft: z.boolean().default(false),
  });

const folder = (name: string) => glob({ pattern: '**/*.md', base: `./src/content/${name}` });

export const collections = {
  daily: defineCollection({ loader: folder('daily'), schema: report }),
  weekly: defineCollection({ loader: folder('weekly'), schema: report }),
  tech: defineCollection({ loader: folder('tech'), schema: post }),
  notes: defineCollection({ loader: folder('notes'), schema: post }),
  pages: defineCollection({
    loader: folder('pages'),
    schema: z.object({ title: z.string(), summary: z.string().optional() }),
  }),
};
