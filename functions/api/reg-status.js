// ⚡ 代点实时进度（2026-12-27 深度修复并完成 L2 审查加固）：
//   切至 https://svc.ailgns.dev/regbot/status（绕开 rpc.ailgns.dev WAF 403）
//   严格字段边界校验：缺失健康布尔值返回 null（不伪造 true），数字字段校验非负安全整数范围。
// GET ?id=委托编号 → { s, n, done, fail, stage, updatedAt, botAlive, chainOk, rpcMode, queueDepth, activeOrder, errHint }
// GET ?health=1   → { ok, botAlive, chainOk, rpcMode, queueDepth, activeOrder, errHint }
const json = (o) => Response.json(o, { headers: { "cache-control": "no-store" } });
const ALLOWED_S = ["queued", "working", "done", "cancelled", "expired", "unknown"];
const BOT_BASE = "https://svc.ailgns.dev/regbot";
const withTimeout = (ms) => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? { signal: AbortSignal.timeout(ms) } : {});

function nonNegInt(v, max) {
  if (typeof v !== "number" && typeof v !== "string") return 0;
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0) return 0;
  return Math.min(n, max);
}
function optBool(v) {
  return typeof v === "boolean" ? v : null;
}

const UNKNOWN_IDLE = {
  s: "unknown",
  n: 0,
  done: [],
  fail: [],
  stage: "",
  updatedAt: 0,
  botAlive: null,
  chainOk: null,
  rpcMode: "",
  queueDepth: 0,
  activeOrder: false,
  errHint: "",
};

const DOWN_FALLBACK = {
  s: "unknown",
  n: 0,
  done: [],
  fail: [],
  stage: "",
  updatedAt: 0,
  botAlive: false,
  chainOk: false,
  rpcMode: "",
  queueDepth: 0,
  activeOrder: false,
  errHint: "机器人暂未响应",
};

export async function onRequestGet(ctx) {
  const sp = new URL(ctx.request.url).searchParams;
  if (sp.get("health") === "1") {
    try {
      const r = await fetch(BOT_BASE + "/health", Object.assign({ cf: { cacheTtl: 0 } }, withTimeout(3000)));
      if (!r.ok) return json({ ok: false, botAlive: false, chainOk: false, rpcMode: "", queueDepth: 0, activeOrder: false, errHint: "机器人健康探针无响应" });
      const j = await r.json();
      if (!j || typeof j !== "object") return json({ ok: false, botAlive: false, chainOk: false, rpcMode: "", queueDepth: 0, activeOrder: false, errHint: "机器人健康探针数据异常" });
      const botAlive = optBool(j.botAlive);
      const chainOk = optBool(j.chainOk);
      return json({
        ok: j.ok === true && botAlive === true && chainOk === true,
        botAlive,
        chainOk,
        rpcMode: typeof j.rpcMode === "string" ? j.rpcMode.slice(0, 24) : "",
        queueDepth: nonNegInt(j.queueDepth, 10000),
        activeOrder: j.activeOrder === true,
        errHint: typeof j.errHint === "string" ? j.errHint.slice(0, 120) : "",
      });
    } catch (e) {
      return json({ ok: false, botAlive: false, chainOk: false, rpcMode: "", queueDepth: 0, activeOrder: false, errHint: "机器人健康探针超时" });
    }
  }
  const id = sp.get("id") || "";
  if (!/^[0-9a-z]{6,24}$/.test(id)) return json(UNKNOWN_IDLE);
  try {
    const r = await fetch(BOT_BASE + "/status?id=" + encodeURIComponent(id), Object.assign({ cf: { cacheTtl: 0 } }, withTimeout(3000)));
    if (!r.ok) return json(DOWN_FALLBACK);
    const j = await r.json();
    if (!j || typeof j !== "object") return json(DOWN_FALLBACK);
    return json({
      s: ALLOWED_S.includes(j.s) ? j.s : "unknown",
      n: nonNegInt(j.n, 5000),
      done: Array.isArray(j.done) ? j.done.map(String).slice(0, 2000) : [],
      fail: Array.isArray(j.fail) ? j.fail.map(String).slice(0, 2000) : [],
      stage: typeof j.stage === "string" ? j.stage.slice(0, 120) : "",
      updatedAt: nonNegInt(j.updatedAt, 4102444800000),
      botAlive: optBool(j.botAlive),
      chainOk: optBool(j.chainOk),
      rpcMode: typeof j.rpcMode === "string" ? j.rpcMode.slice(0, 24) : "",
      queueDepth: nonNegInt(j.queueDepth, 10000),
      activeOrder: j.activeOrder === true,
      errHint: typeof j.errHint === "string" ? j.errHint.slice(0, 120) : "",
    });
  } catch (e) {
    return json(DOWN_FALLBACK);
  }
}
