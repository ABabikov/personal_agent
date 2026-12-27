/**
 * Конфиг LLM/embedding-моделей и цепочки фоллбеков.
 * Провайдер: OpenRouter или Qwen (DashScope OpenAI-compatible).
 */

export type LlmProvider = "openrouter" | "dashscope";

/** Только /api/chat. Остальные функции сохраняют свой OpenAI-совместимый клиент. */
export function getChatProvider() {
  const mode = process.env.CHAT_PROVIDER?.trim().toLowerCase();
  if (mode === "cursor" || mode === "openrouter") return mode;
  if (mode) throw new Error("CHAT_PROVIDER: нужен cursor или openrouter");
  return process.env.CURSOR_API_KEY?.trim() ? "cursor" : "legacy";
}

/**
 * Явно: LLM_PROVIDER=qwen|dashscope|openrouter.
 * Ключ DashScope сам по себе чат не переключает: он нужен диктовке.
 * На Qwen уходим только по LLM_PROVIDER или если ключа OpenRouter нет.
 */
export function getLlmProvider(): LlmProvider {
  const explicit = process.env.LLM_PROVIDER?.trim().toLowerCase();
  if (explicit === "qwen" || explicit === "dashscope") return "dashscope";
  if (explicit === "openrouter") return "openrouter";

  if (process.env.OPENROUTER_API_KEY?.trim()) return "openrouter";

  if (process.env.DASHSCOPE_API_KEY?.trim() || process.env.QWEN_API_KEY?.trim()) {
    return "dashscope";
  }
  const base =
    process.env.LLM_BASE_URL?.trim() || process.env.OPENROUTER_BASE_URL?.trim() || "";
  if (/dashscope|aliyuncs|qwen/i.test(base)) return "dashscope";
  return "openrouter";
}

const DASHSCOPE_INTL_BASE =
  "https://dashscope-intl.aliyuncs.com/compatible-mode/v1";
const OPENROUTER_DEFAULT_BASE = "https://openrouter.ai/api/v1";

/** Base URL без завершающего слэша (…/v1). */
export function getLlmBaseUrl(provider: LlmProvider = getLlmProvider()): string {
  if (provider === "openrouter") {
    const openrouter = process.env.OPENROUTER_BASE_URL?.trim() || "";
    if (openrouter && !/dashscope|aliyuncs|qwen/i.test(openrouter)) {
      return openrouter.replace(/\/+$/, "");
    }
    return OPENROUTER_DEFAULT_BASE;
  }
  const override = process.env.LLM_BASE_URL?.trim();
  if (
    override &&
    (provider === getLlmProvider() || /dashscope|aliyuncs|qwen/i.test(override))
  ) {
    return override.replace(/\/+$/, "");
  }
  return DASHSCOPE_INTL_BASE;
}

/** @deprecated используй getLlmBaseUrl() — оставлен для старых импортов. */
export const OPENROUTER_BASE_URL = getLlmBaseUrl();

export function hasProviderApiKey(provider: LlmProvider): boolean {
  if (provider === "dashscope") {
    return Boolean(
      process.env.QWEN_API_KEY?.trim() || process.env.DASHSCOPE_API_KEY?.trim()
    );
  }
  return Boolean(process.env.OPENROUTER_API_KEY?.trim());
}

export function getApiKey(provider: LlmProvider = getLlmProvider()): string {
  if (provider === "dashscope") {
    const key =
      process.env.QWEN_API_KEY?.trim() || process.env.DASHSCOPE_API_KEY?.trim();
    if (!key) {
      throw new Error(
        "QWEN_API_KEY (или DASHSCOPE_API_KEY) is not set — нужен ключ Qwen/DashScope"
      );
    }
    return key;
  }
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key) {
    throw new Error("OPENROUTER_API_KEY is not set");
  }
  return key;
}

export function hasLlmApiKey(): boolean {
  try {
    getApiKey();
    return true;
  } catch {
    return false;
  }
}

/**
 * Бесплатные модели OpenRouter: длинный промпт и tool call проходят без кредитов.
 * poolside/laguna снята (404). Ultra и роутер free на reasoning-моделях
 * съедали max_tokens и возвращали пустой content — см. reasoning.enabled=false в клиенте.
 */
const FREE_OPENROUTER_CHAIN = [
  "openrouter/free",
  "cohere/north-mini-code:free",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
];

function defaultPrimaryLlm(): string {
  return getLlmProvider() === "dashscope" ? "qwen-plus" : FREE_OPENROUTER_CHAIN[0];
}

function defaultLlmFallbacks(): string[] {
  return getLlmProvider() === "dashscope" ? [] : FREE_OPENROUTER_CHAIN.slice(1);
}

/**
 * Эти id больше не вызываем.
 * Qwen: бесплатная квота кончилась, все три отвечают 403 FreeTierOnly.
 * Claude Sonnet 4 и Gemini 2.0 Flash на OpenRouter сняты (404).
 */
const DEAD_LLM_MODELS = new Set([
  "qwen-plus",
  "qwen-flash",
  "qwen-max",
  "qwen-turbo",
  "qwen-turbo-latest",
  "qwen-turbo-2025-04-28",
  "qwen-turbo-2024-11-01",
  "qwen3.7-flash",
  "anthropic/claude-sonnet-4",
  "google/gemini-2.0-flash-001",
  "google/gemini-2.0-flash",
  "poolside/laguna-s-2.1:free",
]);

const OPENROUTER_BUILTIN_CHAIN = [...FREE_OPENROUTER_CHAIN];

const DASHSCOPE_BUILTIN_CHAIN: string[] = [];

/** Цепочка другого провайдера, без моделей из env текущего. */
export function builtinLlmChain(provider: LlmProvider): string[] {
  return provider === "dashscope"
    ? [...DASHSCOPE_BUILTIN_CHAIN]
    : [...OPENROUTER_BUILTIN_CHAIN];
}

/** Провайдеры, у которых после вырезания мёртвых моделей осталась цепочка. */
export function llmProvidersToTry(): LlmProvider[] {
  const primary = getLlmProvider();
  const alt: LlmProvider = primary === "dashscope" ? "openrouter" : "dashscope";
  const ordered = [primary];
  if (hasProviderApiKey(alt)) ordered.push(alt);
  return ordered.filter((provider) => buildLlmChain(null, provider).length > 0);
}

function rewriteRetiredModel(model: string): string {
  return model.trim();
}

function defaultEmbeddingModel(): string {
  // pgvector в проекте = 1536. У Qwen доступен text-embedding-v3 (≤1024) —
  // для совместимости эмбеддинги по умолчанию остаются на OpenRouter.
  return "openai/text-embedding-3-large";
}

/**
 * Эндпоинт для embeddings. При чате через Qwen память всё равно идёт через OpenRouter
 * (нужны 1536 dims под существующий pgvector), если есть OPENROUTER_API_KEY.
 */
export function getEmbeddingEndpoint(): { baseUrl: string; apiKey: string } {
  const force = process.env.EMBEDDING_PROVIDER?.trim().toLowerCase();
  const openrouterKey = process.env.OPENROUTER_API_KEY?.trim();

  const useOpenRouter =
    force === "openrouter" ||
    (force !== "dashscope" &&
      getLlmProvider() === "dashscope" &&
      Boolean(openrouterKey));

  if (useOpenRouter) {
    if (!openrouterKey) {
      throw new Error(
        "OPENROUTER_API_KEY нужен для embeddings (1536d). Либо задай ключ, либо EMBEDDING_PROVIDER=dashscope"
      );
    }
    return { baseUrl: OPENROUTER_DEFAULT_BASE, apiKey: openrouterKey };
  }

  return { baseUrl: getLlmBaseUrl(), apiKey: getApiKey() };
}

export const EMBEDDING_FALLBACKS: string[] = [
  "openai/text-embedding-3-small",
];

/** Primary LLM-модель для агента. */
export const PRIMARY_LLM_MODEL =
  process.env.OPENROUTER_LLM_MODEL?.trim() || defaultPrimaryLlm();

/**
 * Цепочка фоллбеков.
 * Переопределение: OPENROUTER_LLM_FALLBACKS=m1,m2,m3
 */
function parseFallbacksFromEnv(): string[] | null {
  const raw = process.env.OPENROUTER_LLM_FALLBACKS?.trim();
  if (!raw) return null;
  const list = raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : null;
}

export const LLM_FALLBACKS: string[] =
  parseFallbacksFromEnv() ?? defaultLlmFallbacks();

/**
 * Потолок completion-токенов на один запрос. 4096 — чтобы развёрнутый тренерский разбор не
 * обрезался по finish_reason="length".
 * При малом балансе можно уменьшить через OPENROUTER_MAX_COMPLETION_TOKENS.
 */
const DEFAULT_MAX_COMPLETION_TOKENS = 4096;

export function getAgentMaxCompletionTokens(): number {
  const raw = process.env.OPENROUTER_MAX_COMPLETION_TOKENS?.trim();
  if (!raw) return DEFAULT_MAX_COMPLETION_TOKENS;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) return DEFAULT_MAX_COMPLETION_TOKENS;
  return Math.min(8192, Math.max(64, n));
}

const DEFAULT_AGENT_TEMPERATURE = 0.4;

export function getAgentTemperature(): number {
  const raw = process.env.OPENROUTER_TEMPERATURE?.trim();
  if (!raw) return DEFAULT_AGENT_TEMPERATURE;
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n)) return DEFAULT_AGENT_TEMPERATURE;
  return Math.min(2, Math.max(0, n));
}

export const PRIMARY_EMBEDDING_MODEL =
  process.env.OPENROUTER_EMBEDDING_MODEL?.trim() || defaultEmbeddingModel();

export const EMBEDDING_DIMENSIONS = 1536;

/** HTTP-статусы, при которых уходим на следующую модель и НЕ падаем. 403 — квота/free tier. */
export const RETRYABLE_STATUSES = new Set([402, 403, 404, 429, 503]);

/** Потолок max_tokens на запрос (учитывает OPENROUTER_MAX_COMPLETION_TOKENS и суффикс :free). */
export function pickMaxTokens(model: string, requested: number): number {
  const budget = getAgentMaxCompletionTokens();
  let cap = Math.min(requested, budget);
  if (/:free\b|\/free$/i.test(model)) {
    cap = Math.min(cap, 2048);
  }
  return Math.max(64, cap);
}

/** Полная цепочка моделей (primary + фоллбеки без дублей) */
export function buildLlmChain(
  primary?: string | null,
  provider: LlmProvider = getLlmProvider()
): string[] {
  if (provider !== getLlmProvider()) return builtinLlmChain(provider);
  const raw = [primary?.trim() || PRIMARY_LLM_MODEL, ...LLM_FALLBACKS]
    .map(rewriteRetiredModel)
    .filter((model) => model.length > 0 && !DEAD_LLM_MODELS.has(model));
  const unique = raw.filter((model, index) => raw.indexOf(model) === index);
  if (unique.length > 0) return unique;
  return provider === "openrouter" ? [...FREE_OPENROUTER_CHAIN] : [];
}

export function buildEmbeddingChain(primary?: string | null): string[] {
  const p = primary?.trim() || PRIMARY_EMBEDDING_MODEL;
  return [p, ...EMBEDDING_FALLBACKS.filter((m) => m !== p)];
}

export const DEFAULT_HTTP_TIMEOUT_MS = 180_000;
