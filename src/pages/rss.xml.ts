import type { APIContext } from 'astro';
import { buildRss } from '../lib/feeds';

export async function GET(context: APIContext) {
  return buildRss(context.site!, 'zh-cn');
}
