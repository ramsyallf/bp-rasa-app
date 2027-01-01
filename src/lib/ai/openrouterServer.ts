export type OpenRouterFailureReason =
  | 'NO_API_KEY'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'UPSTREAM_ERROR'
  | 'INVALID_JSON';

export type OpenRouterCallResult<T> =
  | { ok: true; data: T; modelUsed: string; cached: boolean }
  | { ok: false; reason: OpenRouterFailureReason; message: string };

interface CacheEntry {
  expiresAt: number;
  value: unknown;
  modelUsed: string;
}

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_CACHE_ENTRIES = 100;
const serverCache = new Map<string, CacheEntry>();

function pruneCache() {
  const now = Date.now();
  for (const [key, entry] of serverCache.entries()) {
    if (entry.expiresAt <= now) {
      serverCache.delete(key);
    }
  }
  while (serverCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = serverCache.keys().next().value;
    if (!oldestKey) break;
    serverCache.delete(oldestKey);
  }
}

function tryParseJsonObject<T>(candidate: string): T | null {
  const s = candidate.trim();
  if (!s) return null;
  try {
    const parsed = JSON.parse(s);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as T) : null;
  } catch {
    // Retry once after cleaning trailing commas before } or ]
    try {
      const cleaned = s.replace(/,\s*([}\]])/g, '$1');
      const parsed = JSON.parse(cleaned);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as T) : null;
    } catch {
      return null;
    }
  }
}

function findBalancedJsonObjects(text: string): string[] {
  const results: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && start !== -1) {
        results.push(text.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return results;
}

/**
 * Extracts and parses a JSON object from raw LLM output.
 * Handles <think> blocks, plain JSON, markdown fenced ```json blocks,
 * trailing commas, and text-wrapped outputs containing multiple {...} blocks.
 */
export function extractJsonObject<T = Record<string, unknown>>(rawText: string): T | null {
  if (!rawText) return null;

  // Strip closed <think>...</think> blocks emitted by reasoning models
  const stripped = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const candidatesText = stripped || rawText.trim();

  // 1. Direct parse
  const direct = tryParseJsonObject<T>(candidatesText);
  if (direct) return direct;

  // 2. Try all markdown fenced blocks, preferring the last valid JSON object
  const fenceMatches = Array.from(candidatesText.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi));
  for (let i = fenceMatches.length - 1; i >= 0; i -= 1) {
    const parsed = tryParseJsonObject<T>(fenceMatches[i][1]);
    if (parsed) return parsed;
  }

  // 3. Scan balanced {...} blocks from last to first (so final answer beats preamble examples)
  const blocks = findBalancedJsonObjects(candidatesText);
  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const parsed = tryParseJsonObject<T>(blocks[i]);
    if (parsed) return parsed;
  }

  return null;
}

function getConfig() {
  const primaryModel = process.env.OPENROUTER_MODEL?.trim() || 'google/gemma-4-26b-a4b-it:free';
  const rawFallback = process.env.OPENROUTER_FALLBACK_MODEL?.trim() ?? '';

  let fallbackModels: string[];
  if (rawFallback.includes(',')) {
    fallbackModels = rawFallback
      .split(',')
      .map((m) => m.trim())
      .filter(Boolean);
  } else if (rawFallback && rawFallback !== 'openrouter/free') {
    fallbackModels = [rawFallback, 'openrouter/free'];
  } else {
    // Prioritize strong free reasoning/extraction model before random openrouter/free routing
    fallbackModels = ['z-ai/glm-5.3:free', 'openrouter/free'];
  }

  // Strictly cap OpenRouter `models` fallback array at 3 entries (API hard limit)
  const modelCandidates = Array.from(new Set([primaryModel, ...fallbackModels])).slice(0, 3);

  return {
    apiKey: process.env.OPENROUTER_API_KEY?.trim() ?? '',
    primaryModel,
    fallbackModels: modelCandidates.slice(1),
    modelCandidates,
    siteUrl:
      process.env.OPENROUTER_SITE_URL?.trim() ||
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:3000'),
    appName: process.env.OPENROUTER_APP_NAME?.trim() || 'RASA Operational Intelligence',
  };
}

interface OpenRouterErrorBody {
  error?: {
    message?: string;
    code?: number | string;
    metadata?: {
      raw?: string;
      provider_name?: string;
    };
  };
}

function parseErrorDetail(rawBody: string): { text: string; isAccountLimit: boolean; isDataPolicy: boolean } {
  let text = '';
  try {
    const parsed = JSON.parse(rawBody) as OpenRouterErrorBody;
    const msg = parsed.error?.message ?? '';
    const rawMeta = parsed.error?.metadata?.raw ?? '';
    const provider = parsed.error?.metadata?.provider_name ?? '';
    text = [msg, provider ? `(provider: ${provider})` : '', rawMeta].filter(Boolean).join(' ').trim();
  } catch {
    text = rawBody.slice(0, 220).trim();
  }

  const lower = text.toLowerCase();
  const isAccountLimit =
    lower.includes('free-models-per-day') ||
    lower.includes('free-models-per-min') ||
    lower.includes('credits') ||
    lower.includes('daily limit');
  const isDataPolicy = lower.includes('data policy') || lower.includes('free model publication');

  return { text, isAccountLimit, isDataPolicy };
}

async function requestModel(params: {
  apiKey: string;
  model: string;
  models?: string[];
  siteUrl: string;
  appName: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
  useResponseFormat: boolean;
  useLowReasoning?: boolean;
}): Promise<
  | { ok: true; content: string; reasoning: string; finishReason: string; modelUsed: string }
  | {
      ok: false;
      status?: number;
      isAccountLimit?: boolean;
      errorText?: string;
      reason: OpenRouterFailureReason;
      message: string;
    }
> {
  const body: Record<string, unknown> = {
    model: params.model,
    temperature: params.temperature,
    max_tokens: params.maxTokens,
    messages: [
      { role: 'system', content: params.systemPrompt },
      { role: 'user', content: params.userPrompt },
    ],
  };

  if (params.useLowReasoning !== false) {
    body.reasoning = { effort: 'low' };
  }

  if (params.models && params.models.length > 1) {
    body.models = params.models;
  }

  if (params.useResponseFormat) {
    body.response_format = { type: 'json_object' };
  }

  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'HTTP-Referer': params.siteUrl,
        'X-Title': params.appName,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60000),
    });

    if (!res.ok) {
      const rawErr = await res.text().catch(() => '');
      const detail = parseErrorDetail(rawErr);

      if (detail.isDataPolicy) {
        return {
          ok: false,
          status: res.status,
          isAccountLimit: true,
          reason: 'UPSTREAM_ERROR',
          message:
            'Pengaturan privasi OpenRouter memblokir model gratis. Aktifkan "Enable free endpoints" di openrouter.ai/settings/privacy. Menggunakan fallback berbasis aturan (rule-based).',
        };
      }

      if (res.status === 429) {
        return {
          ok: false,
          status: 429,
          isAccountLimit: detail.isAccountLimit,
          reason: 'RATE_LIMITED',
          message: detail.isAccountLimit
            ? 'Batas kuota harian/menit akun OpenRouter free tercapai (429). Menggunakan fallback berbasis aturan (rule-based).'
            : `Provider upstream sedang padat/rate-limited (429)${detail.text ? ` — ${detail.text.slice(0, 140)}` : ''}. Menggunakan fallback berbasis aturan (rule-based).`,
        };
      }

      return {
        ok: false,
        status: res.status,
        errorText: detail.text,
        reason: 'UPSTREAM_ERROR',
        message: `OpenRouter mengembalikan status ${res.status}${detail.text ? ` — ${detail.text.slice(0, 140)}` : ''}. Menggunakan fallback berbasis aturan (rule-based).`,
      };
    }

    const json = (await res.json()) as {
      model?: string;
      choices?: Array<{
        finish_reason?: string | null;
        message?: {
          content?: string | Array<{ text?: string }> | null;
          reasoning?: string | null;
          reasoning_content?: string | null;
        };
      }>;
    };

    const choice = json.choices?.[0];
    const rawContent = choice?.message?.content;
    const text =
      typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent)
        ? rawContent.map((part) => part.text ?? '').join('')
        : '';

    const reasoning =
      typeof choice?.message?.reasoning === 'string'
        ? choice.message.reasoning
        : typeof choice?.message?.reasoning_content === 'string'
        ? choice.message.reasoning_content
        : '';

    return {
      ok: true,
      content: text,
      reasoning,
      finishReason: choice?.finish_reason ?? 'unknown',
      modelUsed: json.model || params.model,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return {
      ok: false,
      reason: isTimeout ? 'TIMEOUT' : 'UPSTREAM_ERROR',
      message: isTimeout
        ? 'Koneksi ke OpenRouter melewati batas waktu (1 menit). Menggunakan fallback berbasis aturan (rule-based).'
        : 'Gagal terhubung ke OpenRouter. Menggunakan fallback berbasis aturan (rule-based).',
    };
  }
}

export async function callOpenRouterJson<T>(params: {
  cacheKey: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
}): Promise<OpenRouterCallResult<T>> {
  const cfg = getConfig();
  if (!cfg.apiKey) {
    return {
      ok: false,
      reason: 'NO_API_KEY',
      message: 'OPENROUTER_API_KEY belum diatur pada environment server (mode fallback berbasis aturan aktif).',
    };
  }

  pruneCache();
  const cached = serverCache.get(params.cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      ok: true,
      data: cached.value as T,
      modelUsed: cached.modelUsed,
      cached: true,
    };
  }

  const maxTokens = Math.max(params.maxTokens ?? 3000, 3000);
  const temperature = params.temperature ?? 0.15;
  const { modelCandidates, fallbackModels } = cfg;

  // Primary call uses OpenRouter native `models` fallback array (max 3 strictly free models)
  let res = await requestModel({
    apiKey: cfg.apiKey,
    model: cfg.primaryModel,
    models: modelCandidates,
    siteUrl: cfg.siteUrl,
    appName: cfg.appName,
    systemPrompt: params.systemPrompt,
    userPrompt: params.userPrompt,
    maxTokens,
    temperature,
    useResponseFormat: false,
    useLowReasoning: true,
  });

  // Clean retry without `reasoning` only if HTTP 400 explicitly rejects the reasoning parameter
  if (
    !res.ok &&
    res.status === 400 &&
    (res.errorText ?? '').toLowerCase().includes('reasoning')
  ) {
    res = await requestModel({
      apiKey: cfg.apiKey,
      model: cfg.primaryModel,
      models: modelCandidates,
      siteUrl: cfg.siteUrl,
      appName: cfg.appName,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      maxTokens,
      temperature,
      useResponseFormat: false,
      useLowReasoning: false,
    });
  }

  // Secondary retry ONLY on upstream provider 429 (NOT account daily limit) or 404/5xx
  const shouldRetryFallback =
    !res.ok &&
    !res.isAccountLimit &&
    res.status !== undefined &&
    [404, 429, 500, 502, 503, 504].includes(res.status) &&
    fallbackModels.length > 0;

  if (shouldRetryFallback) {
    res = await requestModel({
      apiKey: cfg.apiKey,
      model: fallbackModels[0],
      models: fallbackModels.length > 1 ? fallbackModels : undefined,
      siteUrl: cfg.siteUrl,
      appName: cfg.appName,
      systemPrompt: params.systemPrompt,
      userPrompt: params.userPrompt,
      maxTokens,
      temperature,
      useResponseFormat: false,
      useLowReasoning: true,
    });
  }

  if (!res.ok) {
    return {
      ok: false,
      reason: res.reason,
      message: res.message,
    };
  }

  let parsed =
    extractJsonObject<T>(res.content) ??
    (res.reasoning ? extractJsonObject<T>(res.reasoning) : null);

  // If a tiny/random model returned empty content or finish_reason: length, retry once with next candidate
  if (!parsed && fallbackModels.length > 0) {
    const failedSlug = res.modelUsed.toLowerCase();
    const retryModel =
      fallbackModels.find((m) => !failedSlug.includes(m.replace(':free', '').split('/').pop() ?? m)) ??
      fallbackModels[fallbackModels.length - 1];

    if (retryModel && retryModel !== res.modelUsed) {
      const retryRes = await requestModel({
        apiKey: cfg.apiKey,
        model: retryModel,
        siteUrl: cfg.siteUrl,
        appName: cfg.appName,
        systemPrompt: params.systemPrompt,
        userPrompt: params.userPrompt,
        maxTokens,
        temperature,
        useResponseFormat: false,
        useLowReasoning: true,
      });

      if (retryRes.ok) {
        res = retryRes;
        parsed =
          extractJsonObject<T>(retryRes.content) ??
          (retryRes.reasoning ? extractJsonObject<T>(retryRes.reasoning) : null);
      }
    }
  }

  if (!parsed) {
    const modelLabel = res.modelUsed.replace(':free', '').split('/').pop() ?? res.modelUsed;
    return {
      ok: false,
      reason: 'INVALID_JSON',
      message: `Model ${modelLabel} tidak mengembalikan JSON valid (finish_reason: ${res.finishReason}${res.content.trim() ? '' : ', content kosong'}). Menggunakan fallback berbasis aturan (rule-based).`,
    };
  }

  serverCache.set(params.cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    value: parsed,
    modelUsed: res.modelUsed,
  });

  return {
    ok: true,
    data: parsed,
    modelUsed: res.modelUsed,
    cached: false,
  };
}
