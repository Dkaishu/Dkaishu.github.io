import { fetchJson } from './http.mjs';

const DEFAULT_BASE_URLS = {
  openai: 'https://api.openai.com/v1',
  deepseek: 'https://api.deepseek.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/openai',
};

function resolveTierConfig(tier) {
  const prefix = tier === 'smart' ? 'LLM_SMART' : 'LLM_FAST';
  const provider = (process.env[`${prefix}_PROVIDER`] || 'deepseek').toLowerCase().trim();
  const apiKey = (process.env[`${prefix}_API_KEY`] || '').trim();
  const model = (process.env[`${prefix}_MODEL`] || '').trim();
  const baseUrl = (process.env[`${prefix}_BASE_URL`] || DEFAULT_BASE_URLS[provider] || DEFAULT_BASE_URLS.openai)
    .trim()
    .replace(/\/$/, '');

  return { tier, provider, apiKey, model, baseUrl };
}

function extractJson(text) {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error(`模型返回内容不是合法 JSON:\n${trimmed.slice(0, 400)}`);
  }
}

async function callSingleTier(cfg, { system, user, temperature = 0.3, maxTokens = 4096 }) {
  if (!cfg.apiKey || !cfg.model) {
    throw new Error(`LLM ${cfg.tier} 档未配置 API_KEY 或 MODEL`);
  }

  const url = `${cfg.baseUrl}/chat/completions`;
  const payload = {
    model: cfg.model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    response_format: { type: 'json_object' },
  };

  // 部分推理模型（如 o1/o3/gpt-5 系列）不支持自定义 temperature 或使用 max_completion_tokens
  const isReasoningModel = /^(o[1-9]|gpt-5)/i.test(cfg.model);
  if (!isReasoningModel) {
    payload.temperature = temperature;
    payload.max_tokens = maxTokens;
  } else {
    payload.max_completion_tokens = Math.max(maxTokens, 8192);
  }

  console.log(`[llm] 调用 ${cfg.tier} 档 (${cfg.provider} / ${cfg.model})...`);
  const json = await fetchJson(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: payload,
    timeoutMs: 120000,
    retries: 2,
    label: `llm:${cfg.tier}:${cfg.model}`,
  });

  const content = json?.choices?.[0]?.message?.content;
  if (!content) throw new Error(`LLM ${cfg.tier} 返回空内容`);
  return extractJson(content);
}

/**
 * 调用指定档位 LLM 并返回解析后的 JSON；
 * 当 smart 档不可用或调用失败时，自动降级到 fast 档以保证自动化任务不中断。
 */
export async function callLlmJson(tier, prompt) {
  const primary = resolveTierConfig(tier);
  try {
    return await callSingleTier(primary, prompt);
  } catch (err) {
    if (tier === 'smart') {
      console.warn(`[llm] smart 档 (${primary.provider}/${primary.model}) 失败: ${err.message}`);
      console.warn('[llm] 自动降级到 fast 档重试...');
      const fallback = resolveTierConfig('fast');
      return await callSingleTier(fallback, prompt);
    }
    throw err;
  }
}
