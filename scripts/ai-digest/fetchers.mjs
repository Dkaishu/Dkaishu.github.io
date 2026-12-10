/**
 * 多类型信源采集器（零外部依赖）：
 * - RSS 2.0 / Atom XML 解析
 * - Sitemap 增量提取（Anthropic 等无原生 RSS 站点）
 * - Web 列表页提取（OpenAI Developers Blog 等）
 * - Hacker News Algolia API & Hugging Face Daily Papers API
 * - Jina Reader / HTML 正文提取（仅用于入选专题与深度解析）
 */
import { fetchJson, sleep } from '../daily/http.mjs';

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export async function fetchText(url, { timeoutMs = 20000, retries = 2, headers = {}, label = url } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': DEFAULT_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml,text/plain;q=0.9,*/*;q=0.8',
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
        if (attempt < retries) {
          await sleep(Math.min(2000 * 2 ** attempt, 10000));
          continue;
        }
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} (${label})`);
      }
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await sleep(Math.min(1500 * 2 ** attempt, 8000));
      }
    }
  }
  throw lastErr;
}

export function decodeEntities(str) {
  if (!str) return '';
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

export function stripHtml(html) {
  if (!html) return '';
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function getTagText(block, tagNames) {
  for (const tag of tagNames) {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const m = block.match(re);
    if (m && m[1].trim()) return decodeEntities(m[1]).trim();
  }
  return '';
}

function getAtomLink(block) {
  // 优先 rel="alternate" 或无 rel 的 link
  const links = [...block.matchAll(/<link\b([^>]*?)\/?>/gi)];
  for (const m of links) {
    const attrs = m[1];
    const hrefMatch = attrs.match(/href=["']([^"']+)["']/i);
    if (!hrefMatch) continue;
    const relMatch = attrs.match(/rel=["']([^"']+)["']/i);
    const rel = relMatch ? relMatch[1].toLowerCase() : 'alternate';
    if (rel === 'alternate') return decodeEntities(hrefMatch[1]).trim();
  }
  const plain = getTagText(block, ['link', 'guid', 'id']);
  return /^https?:\/\//i.test(plain) ? plain : '';
}

function toIsoDate(raw) {
  if (!raw) return '';
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

/**
 * 解析 RSS 2.0 与 Atom Feed
 */
export function parseFeedXml(xml, source) {
  const items = [];
  const isAtom = /<entry[\s>]/i.test(xml) && !/<item[\s>]/i.test(xml);
  const blockRe = isAtom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi;

  for (const m of xml.matchAll(blockRe)) {
    const block = m[0];
    const title = stripHtml(getTagText(block, ['title']));
    const url = isAtom ? getAtomLink(block) : getTagText(block, ['link']) || getAtomLink(block);
    const rawDate = getTagText(block, ['pubDate', 'published', 'updated', 'dc:date']);
    const rawDesc = getTagText(block, ['content:encoded', 'content', 'description', 'summary']);
    const categories = [...block.matchAll(/<category[^>]*?(?:term=["']([^"']+)["']|>([\s\S]*?)<\/category>)/gi)]
      .map((c) => stripHtml(c[1] || c[2] || ''))
      .filter(Boolean);

    if (!title || !url || !/^https?:\/\//i.test(url)) continue;

    items.push({
      sourceId: source.id,
      sourceName: source.name,
      tier: source.tier,
      sourceCategory: source.category,
      title,
      url,
      publishedAt: toIsoDate(rawDate),
      excerpt: stripHtml(rawDesc).slice(0, 1200),
      categories: categories.slice(0, 6),
    });

    if (items.length >= (source.maxItems || 15)) break;
  }
  return items;
}

function slugToTitle(urlStr) {
  try {
    const seg = new URL(urlStr).pathname.split('/').filter(Boolean).pop() || '';
    return seg
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
      .trim();
  } catch {
    return urlStr;
  }
}

/**
 * 解析 Sitemap XML（如 Anthropic /engineering/ 与 /research/）
 */
async function fetchSitemapSource(source, sinceMs) {
  const xml = await fetchText(source.url, { label: source.id });
  const prefixes = source.pathPrefixes || [];
  const items = [];

  for (const m of xml.matchAll(/<url\b[\s\S]*?<\/url>/gi)) {
    const block = m[0];
    const loc = getTagText(block, ['loc']);
    if (!loc || !/^https?:\/\//i.test(loc)) continue;

    let pathname = '';
    try {
      pathname = new URL(loc).pathname;
    } catch {
      continue;
    }

    if (prefixes.length && !prefixes.some((p) => pathname.startsWith(p) && pathname !== p)) {
      continue;
    }

    const lastmod = toIsoDate(getTagText(block, ['lastmod']));
    if (lastmod && new Date(lastmod).getTime() < sinceMs) continue;

    items.push({
      sourceId: source.id,
      sourceName: source.name,
      tier: source.tier,
      sourceCategory: source.category,
      title: slugToTitle(loc),
      url: loc,
      publishedAt: lastmod,
      excerpt: '',
      categories: prefixes.filter((p) => pathname.startsWith(p)).map((p) => p.replace(/\//g, '')),
      needsTitleEnrich: true,
    });
  }

  // 有 lastmod 的按时间倒序排
  items.sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  return items.slice(0, source.maxItems || 15);
}

/**
 * 抓取 Web 博客列表页（如 OpenAI Developers Blog）
 */
async function fetchWebListSource(source) {
  const origin = new URL(source.url).origin;
  const html = await fetchText(source.url, { label: source.id });
  const linkRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const seen = new Set();
  const items = [];

  for (const m of html.matchAll(linkRe)) {
    let href = decodeEntities(m[1]).trim();
    if (href.startsWith('/')) href = `${origin}${href}`;
    if (!/^https?:\/\//i.test(href)) continue;
    if (source.linkPattern && !source.linkPattern.test(href)) continue;
    if (href === source.url || seen.has(href)) continue;

    const text = stripHtml(m[2]);
    const title = text.length >= 8 && text.length <= 180 ? text : slugToTitle(href);
    seen.add(href);

    items.push({
      sourceId: source.id,
      sourceName: source.name,
      tier: source.tier,
      sourceCategory: source.category,
      title,
      url: href,
      publishedAt: '',
      excerpt: '',
      categories: ['developer'],
    });
    if (items.length >= (source.maxItems || 12)) break;
  }
  return items;
}

/**
 * Hacker News Algolia API（points > 150）
 */
async function fetchHnSource(source, sinceMs) {
  const sinceSec = Math.floor(sinceMs / 1000);
  const minPoints = source.minPoints || 150;
  const apiUrl = `${source.url}?tags=story&numericFilters=points>${minPoints},created_at_i>${sinceSec}&hitsPerPage=${source.maxItems || 30}`;
  const data = await fetchJson(apiUrl, { label: source.id, timeoutMs: 20000 });
  const hits = Array.isArray(data?.hits) ? data.hits : [];

  return hits
    .filter((h) => h.title)
    .map((h) => {
      const hnUrl = `https://news.ycombinator.com/item?id=${h.objectID}`;
      return {
        sourceId: source.id,
        sourceName: source.name,
        tier: source.tier,
        sourceCategory: source.category,
        title: h.title.trim(),
        url: h.url && /^https?:\/\//i.test(h.url) ? h.url.trim() : hnUrl,
        discussionUrl: hnUrl,
        publishedAt: h.created_at || '',
        excerpt: `HN ${h.points || 0} points / ${h.num_comments || 0} comments. Discussion: ${hnUrl}`,
        points: h.points || 0,
        categories: ['hacker-news'],
      };
    });
}

/**
 * Hugging Face Daily Papers API
 */
async function fetchHfPapersSource(source) {
  const data = await fetchJson(source.url, { label: source.id, timeoutMs: 20000 });
  const list = Array.isArray(data) ? data : [];

  return list
    .map((entry) => {
      const paper = entry.paper || entry;
      const id = paper.id || '';
      const title = (paper.title || entry.title || '').replace(/\s+/g, ' ').trim();
      const summary = (paper.summary || entry.summary || '').replace(/\s+/g, ' ').trim();
      const upvotes = Number(paper.upvotes ?? entry.upvotes ?? 0);
      const url = id ? `https://huggingface.co/papers/${id}` : '';
      const githubRepo = paper.githubRepo || '';
      return {
        sourceId: source.id,
        sourceName: source.name,
        tier: source.tier,
        sourceCategory: source.category,
        title,
        url,
        publishedAt: entry.publishedAt || paper.publishedAt || '',
        excerpt: `[Upvotes: ${upvotes}${githubRepo ? ` | Code: ${githubRepo}` : ''}] ${summary}`.slice(0, 1200),
        upvotes,
        categories: ['paper', 'arxiv'],
      };
    })
    .filter((x) => x.title && x.url)
    .sort((a, b) => b.upvotes - a.upvotes)
    .slice(0, source.maxItems || 10);
}

/**
 * 统一入口：根据信源类型拉取条目
 */
export async function fetchSource(source, { days = 3 } = {}) {
  const sinceMs = Date.now() - days * 86400000;

  switch (source.type) {
    case 'rss':
    case 'atom': {
      const xml = await fetchText(source.url, { label: source.id });
      const items = parseFeedXml(xml, source);
      return items.filter((item) => {
        if (!item.publishedAt) return true;
        return new Date(item.publishedAt).getTime() >= sinceMs;
      });
    }
    case 'sitemap':
      return fetchSitemapSource(source, sinceMs);
    case 'web-list':
      return fetchWebListSource(source);
    case 'hn-api':
      return fetchHnSource(source, sinceMs);
    case 'hf-papers':
      return fetchHfPapersSource(source);
    default:
      throw new Error(`未知信源类型: ${source.type}`);
  }
}

/**
 * 提取单篇文章正文（优先 Jina Reader 转 Markdown，失败降级直连 HTML 提取）
 */
export async function fetchArticleContent(url, { maxChars = 10000 } = {}) {
  // 1. 尝试 Jina Reader（干净 Markdown，适合 Anthropic / OpenAI / Substack）
  try {
    const jinaUrl = `https://r.jina.ai/${url}`;
    const md = await fetchText(jinaUrl, {
      timeoutMs: 25000,
      retries: 1,
      headers: { Accept: 'text/markdown,text/plain;q=0.9' },
      label: `jina:${url}`,
    });
    const cleaned = md.trim();
    if (cleaned.length >= 400) {
      return cleaned.slice(0, maxChars);
    }
  } catch (err) {
    console.warn(`[fetch] Jina Reader 失败 (${url}): ${err.message}，尝试直连抓取...`);
  }

  // 2. 降级直连抓取 HTML 提取正文
  const html = await fetchText(url, { timeoutMs: 20000, retries: 1, label: `direct:${url}` });
  const articleMatch =
    html.match(/<article\b[\s\S]*?<\/article>/i) ||
    html.match(/<main\b[\s\S]*?<\/main>/i) ||
    html.match(/<body\b[\s\S]*?<\/body>/i);
  const text = stripHtml(articleMatch ? articleMatch[0] : html);
  return text.slice(0, maxChars);
}
