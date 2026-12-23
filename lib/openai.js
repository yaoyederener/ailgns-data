// OpenAI 调用闸门（2026-12-23）：OPENAI_API_KEY 仍可留在 Cloudflare Pages，但默认不再请求 gpt-6.3-astra。
// 只有显式设置了模型环境变量才会走 OpenAI；未设置时客服 / 分诊 / 工单草稿走原来的 DeepSeek、Gemini、Claude 低成本链路。
// 若要把 Astra 重新打开：同时设置 OPENAI_ALLOW_ASTRA=1 以及 OPENAI_MODEL 或 TICKET_OPENAI_MODEL=gpt-6.3-astra。

const ASTRA_RE = /gpt-6\.3-astra/i;

export function envFlag(v) {
  const s = String(v || "").trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes" || s === "on";
}

export function resolveOpenAIModel(env, ticket) {
  if (!env || !env.OPENAI_API_KEY) return "";
  const raw = String((ticket ? env.TICKET_OPENAI_MODEL : "") || env.OPENAI_MODEL || "").trim();
  if (!raw) return "";
  if (ASTRA_RE.test(raw) && !envFlag(env.OPENAI_ALLOW_ASTRA)) return "";
  return raw;
}

// 客服热路径：只有显式模型才调用。若站点只配了 OpenAI 密钥、没有 DeepSeek / Claude，才用便宜的 gpt-4o-mini 兜底，避免接口直接 502。
export function resolveChatOpenAIModel(env) {
  const explicit = resolveOpenAIModel(env, false);
  if (explicit) return explicit;
  if (env && env.OPENAI_API_KEY && !env.DEEPSEEK_API_KEY && !env.ANTHROPIC_API_KEY) return "gpt-4o-mini";
  return "";
}

export function openaiTimeoutMs(env, fallback) {
  const n = Number(env && env.OPENAI_TIMEOUT_MS);
  if (Number.isFinite(n) && n >= 15000) return Math.min(Math.round(n), 55000);
  return fallback;
}

export function openaiHeaders(env) {
  return Object.assign(
    { authorization: "Bearer " + env.OPENAI_API_KEY, "content-type": "application/json" },
    env.OPENAI_RELAY_URL && env.OPENAI_RELAY_SECRET ? { "x-relay-secret": env.OPENAI_RELAY_SECRET } : {}
  );
}

export function openaiUrl(env) {
  return env.OPENAI_RELAY_URL || "https://api.openai.com/v1/chat/completions";
}
