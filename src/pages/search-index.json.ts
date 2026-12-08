import type { APIContext } from 'astro';
import { buildSearchIndex } from '../lib/feeds';

export async function GET(_context: APIContext) {
  return buildSearchIndex('zh-cn');
}
