// OpenAI 旗舰模型配置与安全护栏（2026-12-23 升级：全站恢复全球最先进旗舰 gpt-6.3-astra，通过动态检索 + reasoning_effort + prompt_cache_key + 对齐超时 + KV 缓存将日成本压低 ~90%+）
// 如遇紧急异常需要临时关闭 OpenAI 通道，只需在环境变量设置 OPENAI_DISABLE=1 即可一键熔断（无缝切换 Claude Opus 5.6 / DeepSeek V4 Pro 旗舰）。

const DEFAULT_FLAGSHIP_OPENAI_MODEL = "gpt-6.3-astra";
const REASONING_MODEL_RE = /^(?:gpt-[56]|o[134])/i;

export function envFlag(v) {
  const s = String(v || "").trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes" || s === "on";
}

export function isOpenAIReasoningModel(model) {
  return REASONING_MODEL_RE.test(String(model || "").trim());
}

// 按场景选最优推理档位：问答/群聊/分诊基于精准原文，low 档回复 2~4 秒且隐性 $40/1M 推理费直降 ~75%；复杂工单深度排查给 medium。
export function openaiReasoningEffort(mode, env) {
  const override = String((env && env.OPENAI_REASONING_EFFORT) || "").trim().toLowerCase();
  if (override === "low" || override === "medium" || override === "high") return override;
  if (mode === "ticket_draft" || mode === "draft") return "medium";
  return "low";
}

export function resolveOpenAIModel(env, ticket) {
  if (!env || !env.OPENAI_API_KEY || envFlag(env.OPENAI_DISABLE)) return "";
  const raw = String((ticket ? env.TICKET_OPENAI_MODEL : "") || env.OPENAI_MODEL || "").trim();
  return raw || DEFAULT_FLAGSHIP_OPENAI_MODEL;
}

export function resolveChatOpenAIModel(env) {
  return resolveOpenAIModel(env, false);
}

// 客服问答平时用哪款：where = "web"（网站客服）或 "group"（群、DeBox 私聊）。站长 2027-01-02：「考题答案如果效果差不多好，优先用便宜最优惠的；如果效果没有高强度的好，那就选择高强度的」。
// 考法：126 道没见过的真问题（群 48、网站 78，含 10 张截图），两位判卷人盲判。答对：最强版 95.6%、便宜版（多想一会儿）93.7%；会误导客户的：1 条、2 条；价钱是四分之一
// 想换不用改代码：在 Cloudflare 设 OPENAI_WEB_MODEL / OPENAI_GROUP_MODEL = gpt-6.3-astra 或 gpt-6.2-sol
export function serviceModel(env, where) {
  const m = String((env && (where === "group" ? env.OPENAI_GROUP_MODEL : env.OPENAI_WEB_MODEL)) || "").trim();
  return /^gpt-6\.\d-(?:astra|sol)$/.test(m) ? m : where === "group" ? "gpt-6.2-sol" : "gpt-6.2-sol";
}

// 客服问答：最强的那款当天用到软线以后，由哪款接着答。空 = 不接（直接换 DeepSeek）；要关掉就在 Cloudflare 设 OPENAI_BACKUP_MODEL = off
export function backupOpenAIModel(env, main) {
  const m = String((env && env.OPENAI_BACKUP_MODEL) || "gpt-6.2-sol").trim();
  return !main || m === main || !/^gpt-6[.\d]*-[a-z]+$/.test(m) ? "" : m;
}

// capMs 严格封顶（支持按共享剩余截止时间截断），杜绝兜底模型或外层 Promise.race 超时放弃已付费请求；
// 未传 capMs 时下限 12s，避免旧的 OPENAI_TIMEOUT_MS=10000 过早掐断。
export function openaiTimeoutMs(env, fallback, capMs) {
  const n = Number(env && env.OPENAI_TIMEOUT_MS);
  const base = Number.isFinite(n) && n >= 12000 ? Math.min(Math.round(n), 55000) : fallback;
  return capMs && capMs > 0 ? Math.min(base, capMs) : base;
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
