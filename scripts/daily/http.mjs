import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * 加载项目根目录的 .env（不覆盖已存在的环境变量）
 */
export function loadEnv() {
  const envPath = join(ROOT, '.env');
  if (!existsSync(envPath)) return;
  const raw = readFileSync(envPath, 'utf8').replace(/\r\n/g, '\n');
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined || process.env[key] === '') {
      process.env[key] = val;
    }
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 提取 fetch / undici 异常的真实底层原因链（如 UND_ERR_CONNECT_TIMEOUT / ECONNREFUSED）
 */
export function formatFetchError(err) {
  if (!err) return 'Unknown error';
  const parts = [];
  const seen = new Set();
  let cur = err;
  while (cur && !seen.has(cur) && parts.length < 5) {
    seen.add(cur);
    const code = cur.code ? `${cur.code}: ` : '';
    const msg = cur.message || String(cur);
    const item = `${code}${msg}`.trim();
    if (item && !parts.includes(item)) parts.push(item);
    if (Array.isArray(cur.errors) && cur.errors.length) {
      const sub = cur.errors
        .slice(0, 3)
        .map((e) => `${e?.code ? `${e.code}: ` : ''}${e?.message || String(e)}`)
        .join('; ');
      if (sub) parts.push(`[${sub}]`);
    }
    cur = cur.cause;
  }
  return parts.join(' -> ');
}

// 各域名最小请求间隔（毫秒），防止触发限流/风控
const HOST_MIN_INTERVAL = {
  'query1.finance.yahoo.com': 450,
  'query2.finance.yahoo.com': 450,
  'finnhub.io': 1150, // 免费版 60 req/min，控制在 ~52 req/min 以内
  'api.tavily.com': 500,
  'api-one-wscn.awtmt.com': 500,
};

const hostQueues = new Map();
const hostLastCall = new Map();

/**
 * 按 host 串行排队并保证最小间隔
 */
function scheduleHost(host, fn) {
  const minGap = HOST_MIN_INTERVAL[host] ?? 200;
  const prev = hostQueues.get(host) ?? Promise.resolve();
  const next = prev.then(async () => {
    const last = hostLastCall.get(host) ?? 0;
    const wait = minGap - (Date.now() - last);
    if (wait > 0) await sleep(wait);
    hostLastCall.set(host, Date.now());
    return fn();
  });
  hostQueues.set(host, next.catch(() => {}));
  return next;
}

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * 带域名限流、超时、429/5xx 指数退避重试的 JSON 请求
 */
export async function fetchJson(url, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    timeoutMs = 20000,
    retries = 3,
    label = url,
  } = options;
  const host = new URL(url).host;

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await scheduleHost(host, () =>
        fetch(url, {
          method,
          headers: {
            'User-Agent': DEFAULT_UA,
            Accept: 'application/json',
            ...headers,
          },
          body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
          signal: AbortSignal.timeout(timeoutMs),
        }),
      );

      if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
        const retryAfter = Number(res.headers.get('retry-after')) || 0;
        const backoff = retryAfter > 0 ? retryAfter * 1000 : Math.min(2000 * 2 ** attempt, 15000);
        if (attempt < retries) {
          console.warn(`[http] ${label} 返回 ${res.status}，${backoff}ms 后重试 (${attempt + 1}/${retries})`);
          await sleep(backoff);
          continue;
        }
      }

      if (!res.ok) {
        const text = (await res.text().catch(() => '')).slice(0, 300);
        throw new Error(`HTTP ${res.status} (${label}): ${text}`);
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      const detail = formatFetchError(err);
      if (attempt < retries) {
        const backoff = Math.min(1500 * 2 ** attempt, 10000);
        console.warn(`[http] ${label} 请求异常: ${detail}，${backoff}ms 后重试 (${attempt + 1}/${retries})`);
        await sleep(backoff);
      } else {
        const wrapped = new Error(`${label} 请求失败: ${detail}`, { cause: err });
        lastErr = wrapped;
      }
    }
  }
  throw lastErr;
}

/**
 * 按日期缓存中间结果到 .cache/daily/<date>/<name>.json，避免调试重跑重复打接口
 */
export async function withCache(day, name, fetcher, { refresh = false } = {}) {
  const dir = join(ROOT, '.cache', 'daily', day);
  const file = join(dir, `${name}.json`);
  if (!refresh && existsSync(file)) {
    return JSON.parse(readFileSync(file, 'utf8'));
  }
  const data = await fetcher();
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify(data, null, 2));
  return data;
}

/**
 * 格式化时间戳为美东日期 YYYY-MM-DD
 */
export function toEtDate(unixSeconds) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(unixSeconds * 1000));
}
