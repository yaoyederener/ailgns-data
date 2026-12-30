// 🧭 AiLGNS 站长作战台核心纯逻辑（Workers / Pages / 故障回放测试共用，零副作用）
export const BJ_OFFSET_MS = 8 * 3600 * 1000;
export const DAY_CUTOFF_SHIFT_MS = 4 * 3600 * 1000; // 北京时间 04:00 日切
export const BOT_STALE_MS = 5 * 60 * 1000;
export const SNAPSHOT_MAX_STALE_MS = 3 * 60 * 1000;
export const MAX_FUTURE_SKEW_MS = 60 * 1000;
export const BLOCK_STALE_SEC = 180;
export const P0_ACK_MUTE_MS = 15 * 60 * 1000;
export const DEFAULT_REVENUE_K_USD = 100;
export const CORE_FUND_SIGNAL_IDS = [
  "cnh_bot_health",
  "cnh_pending_batch",
  "burn_relayer_health",
  "burn_relayer_cover",
  "sg_watchdog",
];

const TIER_ORDER = ["S+", "S", "A", "B"];
const TIER_WEIGHT = { "S+": 1.0, S: 0.8, A: 0.5, B: 0.2 };
export const TIER_CAPS = { "S+": 2, S: 3 };
const CNH_NON_OBLIGATION_STATUSES = new Set(["pending_usdt", "done", "canceled", "cancelled", "expired", "refunded", "rejected"]);
const BURN_TERMINAL_STATES = new Set(["won", "failed", "skipped", "canceled", "cancelled", "aborted"]);

const round1 = (x) => Math.round(Number(x || 0) * 10) / 10;
const isPlainObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isValidPastOrNearNowMs = (ts, nowMs) => {
  const n = Number(ts);
  return Number.isFinite(n) && n > 1577836800000 && n <= nowMs + MAX_FUTURE_SKEW_MS;
};

function mkSig(p) {
  const owes = !!p.owes_user;
  const dl = Number(p.deadline_at || 0);
  return {
    id: p.id,
    product_id: p.product_id,
    kind: p.kind,
    title: p.title,
    status: p.status,
    reason_code: p.reason_code || "",
    count_val: Number(p.count_val || 0),
    amount_str: String(p.amount_str || "0"),
    need_str: String(p.need_str || "0"),
    observed_at: Number(p.observed_at || 0),
    ttl_sec: Number(p.ttl_sec || 180),
    heartbeat_at: Number(p.heartbeat_at || 0),
    is_p0: !!p.is_p0,
    owes_user: owes,
    deadline_at: dl,
    detail: Object.assign({ owes_user: owes, deadline_at: dl }, p.detail || {}),
  };
}

export function planDateBj(nowMs = Date.now()) {
  const d = new Date(Number(nowMs) + DAY_CUTOFF_SHIFT_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function bjTimeParts(nowMs = Date.now()) {
  const d = new Date(Number(nowMs) + BJ_OFFSET_MS);
  return {
    year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
    dow: d.getUTCDay(), hour: d.getUTCHours(), minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(), hhmm: d.getUTCHours() * 100 + d.getUTCMinutes(),
  };
}

export function effectiveTier(tier, reviewByMs, nowMs = Date.now()) {
  let idx = TIER_ORDER.indexOf(String(tier || "B"));
  if (idx < 0) idx = 3;
  const rb = Number(reviewByMs || 0);
  if (rb > 0 && nowMs > rb) idx = Math.min(TIER_ORDER.length - 1, idx + Math.max(1, Math.ceil((nowMs - rb) / (30 * 86400 * 1000))));
  return TIER_ORDER[idx];
}

export function scoreStep({ rev7Avg = 0, rev30Avg = 0, revKnown = false, K = DEFAULT_REVENUE_K_USD, tier = "B", reviewBy = 0, impact = 60, deadlineAt = 0, nowMs = Date.now() }) {
  const safeK = Math.max(1, Number(K) || DEFAULT_REVENUE_K_USD);
  const rawR = 0.7 * Number(rev7Avg || 0) + 0.3 * Number(rev30Avg || 0);
  const r = Math.max(0, Number.isFinite(rawR) ? rawR : 0);
  const R = revKnown ? r / (r + safeK) : 0;
  const effT = effectiveTier(tier, reviewBy, nowMs);
  const P = TIER_WEIGHT[effT] != null ? TIER_WEIGHT[effT] : 0.2;
  const impNum = impact == null ? 60 : Number(impact);
  const I = impNum >= 90 ? 1.0 : impNum >= 50 ? 0.6 : impNum > 0 ? 0.2 : 0;
  let U = 0;
  const dl = Number(deadlineAt || 0);
  if (dl > 0) {
    const remMs = dl - nowMs;
    U = remMs <= 24 * 3600 * 1000 ? 1.0 : remMs <= 7 * 86400 * 1000 ? 0.5 : 0;
  }
  const revPts = round1(35 * R), potPts = round1(30 * P), impPts = round1(20 * I), urgPts = round1(15 * U);
  const total = round1(revPts + potPts + impPts + urgPts);
  return {
    score: total, effTier: effT, revKnown: !!revKnown,
    parts: { rev: revPts, pot: potPts, imp: impPts, urg: urgPts },
    summary: `总分 ${total} = ${revKnown ? "赚钱 " + revPts : "赚钱 0(未接入)"} + 潜力 ${potPts}(${effT}) + 重要 ${impPts} + 紧急 ${urgPts}`,
  };
}

export function applyReadFreshness(sig, nowMs = Date.now()) {
  if (!sig) return null;
  const ttlMs = Math.max(60, Number(sig.ttl_sec || 180)) * 1000;
  const evalAt = Number(sig.evaluated_at || 0);
  const obsAt = Number(sig.observed_at || 0);
  const out = Object.assign({}, sig);
  if (!evalAt || evalAt > nowMs + MAX_FUTURE_SKEW_MS || nowMs - evalAt > ttlMs) {
    out.effective_status = "UNKNOWN";
    out.effective_reason = evalAt > nowMs + MAX_FUTURE_SKEW_MS ? "future_evaluated_at" : "snapshot_expired";
    out.stale = true;
    return out;
  }
  if (obsAt > nowMs + MAX_FUTURE_SKEW_MS) {
    out.effective_status = "UNKNOWN"; out.effective_reason = "future_observed_at"; out.stale = true; return out;
  }
  if (sig.status === "OK" && (!obsAt || nowMs - obsAt > ttlMs * 2)) {
    out.effective_status = "UNKNOWN"; out.effective_reason = "source_stale"; out.stale = true; return out;
  }
  if (sig.status !== "OK" && sig.status !== "BREACH" && sig.status !== "UNKNOWN") {
    out.effective_status = "UNKNOWN"; out.effective_reason = "invalid_status"; out.stale = true; return out;
  }
  out.effective_status = sig.status;
  out.effective_reason = sig.reason_code || "";
  out.stale = false;
  return out;
}

export function isTerminalStepStatus(st) {
  return st === "done" || st === "expired" || st === "superseded";
}

export function isP0AckActive(sig, episode, nowMs = Date.now()) {
  if (!sig) return false;
  const ackAt = Number(sig.acked_at || 0);
  return Number(sig.acked_episode || 0) >= Number(episode || 0) && ackAt > 0 && (nowMs - ackAt) < P0_ACK_MUTE_MS;
}

export function canFinishToday({ steps = [], signals = [], lastTickAt = 0, planFrozen = false, nowMs = Date.now() }) {
  if (!planFrozen) return { ok: false, reason: "plan_not_frozen_yet" };
  if (!lastTickAt || Number(lastTickAt) > nowMs + MAX_FUTURE_SKEW_MS || nowMs - Number(lastTickAt) > SNAPSHOT_MAX_STALE_MS) {
    return { ok: false, reason: "evaluator_stale" };
  }
  if (steps.some((s) => s.lane === "p0" && !isTerminalStepStatus(s.status))) return { ok: false, reason: "active_p0" };
  if (steps.some((s) => Number(s.owes_user || 0) === 1 && !isTerminalStepStatus(s.status))) return { ok: false, reason: "open_user_obligations" };
  if (steps.some((s) => s.slot >= 1 && s.slot <= 5 && !isTerminalStepStatus(s.status))) return { ok: false, reason: "open_steps" };
  const byId = Object.create(null);
  for (const rawSig of signals) if (rawSig && rawSig.id) byId[rawSig.id] = applyReadFreshness(rawSig, nowMs);
  for (const coreId of CORE_FUND_SIGNAL_IDS) {
    const s = byId[coreId];
    if (!s) return { ok: false, reason: "missing_core_signal:" + coreId };
    if (s.effective_status !== "OK") return { ok: false, reason: "core_signal_" + String(s.effective_status || "UNKNOWN").toLowerCase() + ":" + coreId };
  }
  return { ok: true, reason: "all_clear" };
}

export function evalCnhSignals(fetchResult, nowMs = Date.now()) {
  const mkUnknown = (reason, owesUser = false) => [
    mkSig({ id: "cnh_bot_health", product_id: "cnh", kind: "fund_health", title: "CNY 自动打款引擎健康（待确认）", status: "UNKNOWN", reason_code: reason, is_p0: true, detail: { reason } }),
    mkSig({ id: "cnh_pending_batch", product_id: "cnh", kind: "fund_obligation", title: "CNY 已付款待结汇订单（状态未知）", status: "UNKNOWN", reason_code: reason, owes_user: owesUser, detail: { reason, batchIds: [], activePaidIds: [], truncated: false } }),
  ];
  if (!fetchResult || !fetchResult.ok) {
    return mkUnknown((fetchResult && (fetchResult.status === 401 || fetchResult.status === 403)) ? "auth_err" : ((fetchResult && fetchResult.reason) || "fetch_err"));
  }
  const d = fetchResult.data;
  if (!isPlainObj(d) || d.ok !== true || !isPlainObj(d.stats) || !isPlainObj(d.botState) || !Array.isArray(d.orders)) {
    return mkUnknown("missing_field");
  }
  const rawSrvNow = d.now != null ? Number(d.now) : nowMs;
  if (!isValidPastOrNearNowMs(rawSrvNow, nowMs)) return mkUnknown("clock_skew_future");
  const obsAt = Math.min(rawSrvNow, nowMs);
  const bot = d.botState;
  const hbAt = Number(bot.updatedAt || 0);
  const hbFuture = hbAt > nowMs + MAX_FUTURE_SKEW_MS;
  const hbAgeMs = (!hbAt || hbFuture) ? Infinity : Math.max(0, nowMs - hbAt);
  const circuitOpen = bot.circuitOpen === true;
  const paused = bot.pausedByAdmin === true;
  const hbStale = !hbAt || hbFuture || hbAgeMs > BOT_STALE_MS;

  const paidPending = [];
  let missingIdCount = 0;
  for (let i = 0; i < d.orders.length; i++) {
    const o = d.orders[i];
    if (!isPlainObj(o)) continue;
    if (!CNH_NON_OBLIGATION_STATUSES.has(String(o.status || "").trim())) {
      paidPending.push(o);
      if (typeof o.id !== "string" || !o.id.trim()) missingIdCount++;
    }
  }
  const visiblePaidIdSet = new Set(paidPending.map((o) => String(o.id || "").trim()).filter(Boolean));
  const activeIdSet = new Set(visiblePaidIdSet);
  if (Array.isArray(d.stats.activeObligationIds)) {
    for (let i = 0; i < d.stats.activeObligationIds.length; i++) {
      const aid = String(d.stats.activeObligationIds[i] || "").trim();
      if (aid) activeIdSet.add(aid);
    }
  }
  const activePaidIds = Array.from(activeIdSet).sort();
  const hiddenActiveIds = activePaidIds.filter((id) => !visiblePaidIdSet.has(id));
  const truncated = typeof d.stats.activeObligationTruncated === "boolean" ? d.stats.activeObligationTruncated : paidPending.length >= 120;

  let oldestMs = 0;
  const needHuman = [];
  for (let i = 0; i < paidPending.length; i++) {
    const o = paidPending[i];
    const cAt = Number(o.createdAt || 0);
    const ageMs = (cAt > 0 && cAt <= nowMs + MAX_FUTURE_SKEW_MS) ? Math.max(0, nowMs - cAt) : BOT_STALE_MS * 4;
    if (circuitOpen || paused || hbStale || ageMs >= 15 * 60 * 1000) {
      needHuman.push(o);
      if (ageMs > oldestMs) oldestMs = ageMs;
    }
  }

  const hbSec = Number.isFinite(hbAgeMs) ? Math.round(hbAgeMs / 1000) : -1;
  const healthSig = circuitOpen
    ? mkSig({ id: "cnh_bot_health", product_id: "cnh", kind: "fund_health", title: "CNY 自动打款引擎已熔断", status: "BREACH", reason_code: "circuit_open", count_val: 1, observed_at: obsAt, heartbeat_at: hbFuture ? 0 : hbAt, is_p0: true, deadline_at: nowMs + 15 * 60 * 1000, detail: { circuitOpen: true, paused, hbAgeSec: hbSec } })
    : hbStale
      ? mkSig({ id: "cnh_bot_health", product_id: "cnh", kind: "fund_health", title: hbFuture ? "CNY 引擎心跳时钟异常" : "CNY 自动打款引擎心跳失联", status: "UNKNOWN", reason_code: hbFuture ? "clock_skew_future" : "heartbeat_stale", count_val: 1, observed_at: obsAt, is_p0: true, deadline_at: nowMs + 15 * 60 * 1000, detail: { circuitOpen: false, paused, hbAgeSec: hbSec } })
      : mkSig({ id: "cnh_bot_health", product_id: "cnh", kind: "fund_health", title: "CNY 自动打款引擎健康", status: "OK", reason_code: paused ? "paused_by_admin" : "healthy", observed_at: obsAt, heartbeat_at: hbAt, detail: { circuitOpen: false, paused, hbAgeSec: hbSec } });

  if (missingIdCount > 0) {
    return [healthSig, mkSig({ id: "cnh_pending_batch", product_id: "cnh", kind: "fund_obligation", title: `CNY 存在 ${missingIdCount} 笔缺少编号的已付款订单（待核查）`, status: "UNKNOWN", reason_code: "malformed_order_id", count_val: paidPending.length, amount_str: String(Math.round(Number(d.stats.inFlightVolUsd || 0) * 100)), need_str: String(paidPending.length), observed_at: obsAt, heartbeat_at: hbFuture ? 0 : hbAt, is_p0: true, owes_user: true, deadline_at: nowMs + 30 * 60 * 1000, detail: { batchIds: activePaidIds, activePaidIds, missingIdCount, paidPendingTotal: paidPending.length, truncated } })];
  }
  if (needHuman.length > 0 || hiddenActiveIds.length > 0) {
    const needIds = Array.from(new Set(needHuman.map((o) => String(o.id).trim()).concat(hiddenActiveIds))).sort();
    const isHidden = hiddenActiveIds.length > 0;
    return [healthSig, mkSig({ id: "cnh_pending_batch", product_id: "cnh", kind: "fund_obligation", title: `核验并处理 ${needIds.length} 笔 CNY 待出金订单` + (isHidden ? `（含 ${hiddenActiveIds.length} 笔超窗旧单）` : ""), status: "BREACH", reason_code: isHidden ? "cnh_hidden_active_obligation" : (oldestMs >= 60 * 60 * 1000 ? "cnh_overdue_60m" : "cnh_pending_human"), count_val: needIds.length, amount_str: String(Math.round(Number(d.stats.inFlightVolUsd || 0) * 100)), need_str: String(needIds.length), observed_at: obsAt, heartbeat_at: hbFuture ? 0 : hbAt, is_p0: isHidden || oldestMs >= 60 * 60 * 1000 || circuitOpen, owes_user: true, deadline_at: nowMs + 30 * 60 * 1000, detail: { batchIds: needIds, activePaidIds, hiddenActiveCount: hiddenActiveIds.length, paidPendingTotal: Math.max(paidPending.length, activePaidIds.length), truncated, oldestMin: Math.round(oldestMs / 60000), todayFeeUsd: Number(d.stats.todayFeeUsd || 0) } })];
  }
  if (truncated) {
    return [healthSig, mkSig({ id: "cnh_pending_batch", product_id: "cnh", kind: "fund_obligation", title: "CNY 活跃未结订单队列超上限（状态待人工核查）", status: "UNKNOWN", reason_code: "active_obligations_truncated", count_val: activePaidIds.length, amount_str: String(Math.round(Number(d.stats.inFlightVolUsd || 0) * 100)), need_str: String(activePaidIds.length), observed_at: obsAt, heartbeat_at: hbFuture ? 0 : hbAt, is_p0: true, owes_user: true, deadline_at: nowMs + 30 * 60 * 1000, detail: { batchIds: activePaidIds, activePaidIds, paidPendingTotal: activePaidIds.length, truncated: true } })];
  }
  if (circuitOpen || hbStale) {
    return [healthSig, mkSig({ id: "cnh_pending_batch", product_id: "cnh", kind: "fund_obligation", title: "CNY 待出金状态无法确认（引擎异常）", status: "UNKNOWN", reason_code: circuitOpen ? "circuit_open_unverifiable" : "bot_stale_unverifiable", count_val: activePaidIds.length, need_str: String(activePaidIds.length), observed_at: obsAt, owes_user: activePaidIds.length > 0, detail: { batchIds: [], activePaidIds, paidPendingTotal: activePaidIds.length, truncated } })];
  }
  return [healthSig, mkSig({ id: "cnh_pending_batch", product_id: "cnh", kind: "fund_obligation", title: "CNY 已付款待结汇订单", status: "OK", reason_code: activePaidIds.length > 0 ? "bot_handling_within_sla" : "clear", observed_at: obsAt, heartbeat_at: hbAt, detail: { batchIds: [], activePaidIds, paidPendingTotal: activePaidIds.length, truncated, todayFeeUsd: Number(d.stats.todayFeeUsd || 0) } })];
}

export function evalBurnPoolSignals(fetchResult, nowMs = Date.now()) {
  const mkUnknown = (reason) => [
    mkSig({ id: "burn_relayer_health", product_id: "burn_pool", kind: "fund_health", title: "11:59 销毁拼车守护进程健康（待确认）", status: "UNKNOWN", reason_code: reason, is_p0: true, detail: { reason } }),
    mkSig({ id: "burn_relayer_cover", product_id: "burn_pool", kind: "fund_cover", title: "11:59 销毁拼车热中继备款（状态未知）", status: "UNKNOWN", reason_code: reason, detail: { reason } }),
  ];
  if (!fetchResult || !fetchResult.ok) {
    return mkUnknown((fetchResult && (fetchResult.status === 401 || fetchResult.status === 403)) ? "auth_err" : ((fetchResult && fetchResult.reason) || "fetch_err"));
  }
  const d = fetchResult.data;
  if (!isPlainObj(d) || d.ok !== true || !isPlainObj(d.pool) || d.pool.rpcError || d.ticketsReadError || !isPlainObj(d.schedule) || !Array.isArray(d.tickets) || typeof d.pool.invariantOk !== "boolean" || !isPlainObj(d.capacity)) {
    return mkUnknown(d && d.pool && d.pool.rpcError ? "rpc_err" : "missing_field");
  }
  const maxUsers = Number(d.capacity.maxUsers), poolDay = Number(d.day), cutoffTs = Number(d.schedule.cutoffTs), targetOpenTs = Number(d.schedule.targetOpenTs || 0), blockTs = Number(d.schedule.blockTs);
  if (!Number.isSafeInteger(maxUsers) || maxUsers < 0 || !Number.isSafeInteger(poolDay) || poolDay <= 0 || !Number.isSafeInteger(cutoffTs) || cutoffTs <= 0 || !Number.isSafeInteger(blockTs) || blockTs <= 0) {
    return mkUnknown("invalid_numeric_field");
  }
  const rawSrvNow = d.serverNowMs != null ? Number(d.serverNowMs) : nowMs;
  if (!isValidPastOrNearNowMs(rawSrvNow, nowMs)) return mkUnknown("clock_skew_future");
  const obsAt = Math.min(rawSrvNow, nowMs);
  const nowSec = Math.floor(nowMs / 1000);
  if (blockTs > nowSec + 60) return mkUnknown("clock_skew_future");
  if (nowSec - blockTs > BLOCK_STALE_SEC) return mkUnknown("block_stale");

  const parseNumField = (v) => {
    if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
    if (typeof v === "string" && /^\s*\d+(?:\.\d+)?\s*$/.test(v)) return Number(v);
    return NaN;
  };
  const hb = isPlainObj(d.hb) ? d.hb : null;
  // 显式存在 tsMs 键时一律严格按毫秒解析（含 null/undefined/畸形值直接 fail-closed 不回退 ts）；仅在 tsMs 键缺失时解析 hb.ts 兼容 Date.now() 毫秒与旧版秒
  let hbAt = 0;
  if (hb && Object.prototype.hasOwnProperty.call(hb, "tsMs")) {
    const v = parseNumField(hb.tsMs);
    hbAt = Number.isFinite(v) && v > 0 ? v : 0;
  } else if (hb && Object.prototype.hasOwnProperty.call(hb, "ts")) {
    const v = parseNumField(hb.ts);
    hbAt = Number.isFinite(v) && v > 0 ? (v > 1e11 ? v : v * 1000) : 0;
  }
  const hbFuture = hbAt > nowMs + MAX_FUTURE_SKEW_MS;
  const hbAgeMs = (!hbAt || hbFuture) ? Infinity : Math.max(0, nowMs - hbAt);
  const hbStale = !hbAt || hbFuture || hbAgeMs > BOT_STALE_MS;
  const hbSec = Number.isFinite(hbAgeMs) ? Math.round(hbAgeMs / 1000) : -1;
  const dlMs = cutoffTs * 1000;

  // 站长 2026-12-29 下线销毁拼车：发车程序停着是正常的，不再按心跳报警。上面的数据校验、下面的合约资金守恒照查，客户押金取完之前不能省。
  const retired = d.retired === true;
  const healthSig = retired
    ? mkSig({ id: "burn_relayer_health", product_id: "burn_pool", kind: "fund_health", title: "11:59 销毁拼车已下线（发车程序停着是正常的）", status: "OK", reason_code: "retired", observed_at: obsAt, detail: { hbAgeSec: hbSec, day: poolDay, cutoffTs } })
    : hbStale
    ? mkSig({ id: "burn_relayer_health", product_id: "burn_pool", kind: "fund_health", title: hbFuture ? "11:59 销毁拼车守护时钟异常" : "11:59 销毁拼车守护心跳失联", status: "UNKNOWN", reason_code: hbFuture ? "clock_skew_future" : "heartbeat_stale", count_val: 1, observed_at: obsAt, is_p0: true, deadline_at: dlMs, detail: { hbAgeSec: hbSec, day: poolDay, cutoffTs } })
    : mkSig({ id: "burn_relayer_health", product_id: "burn_pool", kind: "fund_health", title: "11:59 销毁拼车守护进程健康", status: "OK", reason_code: "healthy", observed_at: obsAt, heartbeat_at: hbAt, detail: { hbAgeSec: hbSec, day: poolDay, cutoffTs } });

  const queuedCount = d.tickets.filter((t) => !isPlainObj(t) || !BURN_TERMINAL_STATES.has(String(t.state || "").trim())).length;
  const relayerDaiWei = String(d.pool.relayerDaiWei || "0");
  const relayerDai = Number(d.pool.relayerDai || 0);
  const isSealed = nowSec >= cutoffTs;
  const baseDet = { day: poolDay, cutoffTs, targetOpenTs, relayer: d.pool.relayer, queuedCount, maxUsers, relayerDai, sealed: isSealed };

  if (d.pool.invariantOk !== true) {
    return [healthSig, mkSig({ id: "burn_relayer_cover", product_id: "burn_pool", kind: "fund_cover", title: "11:59 销毁拼车合约资金守恒异常", status: "BREACH", reason_code: "pool_invariant_broken", count_val: queuedCount, amount_str: relayerDaiWei, need_str: String(queuedCount), observed_at: obsAt, heartbeat_at: hbFuture ? 0 : hbAt, is_p0: true, owes_user: true, deadline_at: dlMs, detail: Object.assign({ phase: "invariant_broken" }, baseDet) })];
  }
  if (retired) {
    return [healthSig, mkSig({ id: "burn_relayer_cover", product_id: "burn_pool", kind: "fund_cover", title: "11:59 销毁拼车已下线（不发车，不用备款）", status: "OK", reason_code: "retired", count_val: queuedCount, amount_str: relayerDaiWei, observed_at: obsAt, detail: baseDet })];
  }
  if (queuedCount > 0 && queuedCount > maxUsers) {
    return [healthSig, mkSig({ id: "burn_relayer_cover", product_id: "burn_pool", kind: "fund_cover", title: `给 11:59 销毁拼车中继补款（Day ${poolDay} 已排 ${queuedCount} 户，仅够 ${maxUsers} 户）`, status: "BREACH", reason_code: "relayer_underfunded_queued", count_val: queuedCount - maxUsers, amount_str: relayerDaiWei, need_str: String(queuedCount), observed_at: obsAt, heartbeat_at: hbFuture ? 0 : hbAt, is_p0: true, owes_user: true, deadline_at: dlMs, detail: Object.assign({ phase: isSealed ? "sealed_shortfall" : "open_shortfall" }, baseDet) })];
  }
  if (maxUsers < 3 && nowSec < cutoffTs && (cutoffTs - nowSec) <= 2 * 3600) {
    return [healthSig, mkSig({ id: "burn_relayer_cover", product_id: "burn_pool", kind: "fund_cover", title: `11:59 拼车中继余量偏低（Day ${poolDay} 仅够 ${maxUsers} 户，建议提前补款）`, status: "BREACH", reason_code: "low_headroom_before_cutoff", count_val: Math.max(1, 3 - maxUsers), amount_str: relayerDaiWei, need_str: "3", observed_at: obsAt, heartbeat_at: hbFuture ? 0 : hbAt, deadline_at: dlMs, detail: Object.assign({ phase: "low_headroom" }, baseDet) })];
  }
  if (hbStale) {
    return [healthSig, mkSig({ id: "burn_relayer_cover", product_id: "burn_pool", kind: "fund_cover", title: "11:59 销毁拼车备款状态无法确认（守护失联）", status: "UNKNOWN", reason_code: "hb_stale_unverifiable", count_val: queuedCount, amount_str: relayerDaiWei, need_str: String(queuedCount), observed_at: obsAt, owes_user: queuedCount > 0, deadline_at: dlMs, detail: baseDet })];
  }
  const phase = queuedCount === 0 ? "idle_zero_queue" : isSealed ? "sealed_covered" : "open_sufficient";
  return [healthSig, mkSig({ id: "burn_relayer_cover", product_id: "burn_pool", kind: "fund_cover", title: "11:59 销毁拼车热中继备款", status: "OK", reason_code: phase, count_val: queuedCount, amount_str: relayerDaiWei, need_str: String(queuedCount), observed_at: obsAt, heartbeat_at: hbAt, deadline_at: dlMs, detail: Object.assign({ phase }, baseDet) })];
}

export function evalFeedbackSignal(fetchResult, nowMs = Date.now()) {
  const mkU = (reason, title) => mkSig({ id: "tickets_open", product_id: "feedback", kind: "ops_queue", title, status: "UNKNOWN", reason_code: reason, ttl_sec: 300, detail: { reason, openIds: [], allOpenIds: [], truncated: false } });
  if (!fetchResult || !fetchResult.ok) return mkU((fetchResult && (fetchResult.status === 401 || fetchResult.status === 403)) ? "auth_err" : ((fetchResult && fetchResult.reason) || "fetch_err"), "客户待处理工单（状态未知）");
  const d = fetchResult.data;
  if (!isPlainObj(d) || typeof d.n !== "number" || typeof d.doing !== "number" || typeof d.urg !== "number") return mkU("missing_field", "客户待处理工单（字段缺失）");
  const nNew = Math.max(0, Math.floor(d.n)), nDoing = Math.max(0, Math.floor(d.doing)), nUrg = Math.max(0, Math.floor(d.urg));
  const lv0 = Array.isArray(d.lv) ? Math.max(0, Math.floor(Number(d.lv[0] || 0))) : 0;
  const openIds = Array.isArray(d.openIds) ? d.openIds.map(Number).filter((x) => Number.isSafeInteger(x) && x > 0).sort((a, b) => a - b) : [];
  const allOpenIds = Array.isArray(d.allOpenIds) ? d.allOpenIds.map(Number).filter((x) => Number.isSafeInteger(x) && x > 0).sort((a, b) => a - b) : openIds;
  const truncated = !!d.openTruncated;
  if (nNew > 0 || nUrg > 0 || lv0 > 0) {
    const parts = [];
    if (lv0 > 0) parts.push(`0级系统 ${lv0} 张`);
    if (nUrg > 0) parts.push(`加急 ${nUrg} 张`);
    if (nNew > 0) parts.push(`新单 ${nNew} 张`);
    const dl = nowMs + (nUrg > 0 || lv0 > 0 ? 2 * 3600 * 1000 : 12 * 3600 * 1000);
    return mkSig({ id: "tickets_open", product_id: "feedback", kind: "ops_queue", title: `处理客户工单（${parts.join(" · ")}）`, status: "BREACH", reason_code: lv0 > 0 ? "sys_lv0_ticket" : nUrg > 0 ? "urgent_ticket" : "new_ticket", count_val: nNew + nUrg, need_str: String(openIds.length || nNew), observed_at: nowMs, ttl_sec: 300, heartbeat_at: nowMs, deadline_at: dl, detail: { nNew, nDoing, nUrg, lv0, openIds, allOpenIds, truncated, topId: d.top ? Number(d.top.id || 0) : 0 } });
  }
  return mkSig({ id: "tickets_open", product_id: "feedback", kind: "ops_queue", title: "客户待处理工单", status: "OK", reason_code: nDoing > 0 ? "all_triaged_in_progress" : "clear", observed_at: nowMs, ttl_sec: 300, heartbeat_at: nowMs, detail: { nNew: 0, nDoing, nUrg: 0, lv0: 0, openIds, allOpenIds, truncated } });
}

export function evalSgWatchdogSignal(sgLastSeenAt, nowMs = Date.now()) {
  const ts = Number(sgLastSeenAt || 0);
  if (!ts || ts > nowMs + MAX_FUTURE_SKEW_MS) {
    return mkSig({ id: "sg_watchdog", product_id: "cnh", kind: "watchdog", title: ts > nowMs + MAX_FUTURE_SKEW_MS ? "新加坡看门狗时间戳异常" : "新加坡主控看门狗尚未首次上报", status: "UNKNOWN", reason_code: ts > nowMs + MAX_FUTURE_SKEW_MS ? "clock_skew_future" : "sg_never_seen", ttl_sec: 300, detail: { ageSec: -1 } });
  }
  const ageMs = Math.max(0, nowMs - ts);
  if (ageMs > BOT_STALE_MS) {
    return mkSig({ id: "sg_watchdog", product_id: "cnh", kind: "watchdog", title: `新加坡主控看门狗失联（${Math.round(ageMs / 60000)} 分钟无心跳）`, status: "BREACH", reason_code: "sg_offline", count_val: 1, observed_at: nowMs, ttl_sec: 300, heartbeat_at: ts, is_p0: true, deadline_at: nowMs + 15 * 60 * 1000, detail: { ageSec: Math.round(ageMs / 1000) } });
  }
  return mkSig({ id: "sg_watchdog", product_id: "cnh", kind: "watchdog", title: "新加坡主控看门狗在线", status: "OK", reason_code: "healthy", observed_at: nowMs, ttl_sec: 300, heartbeat_at: ts, detail: { ageSec: Math.round(ageMs / 1000) } });
}

export function selectDailyFiveSlots({ opsCandidates = [], strategicCandidates = [], productsById = {}, revenueByProd = {}, K = DEFAULT_REVENUE_K_USD, nowMs = Date.now() }) {
  const enrich = (cand) => {
    const p = productsById[cand.product_id] || { tier: "B", impact: 60, review_by: 0, launch_at: 0, stage: "live" };
    const rev = revenueByProd[cand.product_id] || { rev7Avg: 0, rev30Avg: 0, revKnown: false };
    const sc = scoreStep({ rev7Avg: rev.rev7Avg, rev30Avg: rev.rev30Avg, revKnown: rev.revKnown, K, tier: p.tier, reviewBy: p.review_by, impact: p.impact, deadlineAt: cand.deadline_at || 0, nowMs });
    const launchAt = Number(p.launch_at || 0);
    return Object.assign({}, cand, { score: sc.score, score_obj: sc, effTier: sc.effTier, nearLaunch14d: launchAt > 0 && Math.abs(launchAt - nowMs) <= 14 * 86400 * 1000 && (sc.effTier === "S+" || sc.effTier === "S") });
  };
  const ops = opsCandidates.map(enrich).sort((a, b) => {
    if ((b.owes_user ? 1 : 0) !== (a.owes_user ? 1 : 0)) return (b.owes_user ? 1 : 0) - (a.owes_user ? 1 : 0);
    if (b.score !== a.score) return b.score - a.score;
    const da = a.deadline_at || Number.MAX_SAFE_INTEGER, db = b.deadline_at || Number.MAX_SAFE_INTEGER;
    return da !== db ? da - db : String(a.id).localeCompare(String(b.id));
  });
  const strats = strategicCandidates.map(enrich).sort((a, b) => {
    if ((b.nearLaunch14d ? 1 : 0) !== (a.nearLaunch14d ? 1 : 0)) return (b.nearLaunch14d ? 1 : 0) - (a.nearLaunch14d ? 1 : 0);
    const pa = TIER_WEIGHT[a.effTier] != null ? TIER_WEIGHT[a.effTier] : 0.2;
    const pb = TIER_WEIGHT[b.effTier] != null ? TIER_WEIGHT[b.effTier] : 0.2;
    if (pb !== pa) return pb - pa;
    return b.score !== a.score ? b.score - a.score : String(a.id).localeCompare(String(b.id));
  });
  const picked = [], perProd = Object.create(null);
  for (const item of ops) {
    if (picked.length >= 4) break;
    if ((perProd[item.product_id] || 0) >= 2) continue;
    perProd[item.product_id] = (perProd[item.product_id] || 0) + 1;
    picked.push(Object.assign({}, item, { slot: picked.length + 1, lane: "ops" }));
  }
  if (strats.length > 0) {
    picked.push(Object.assign({}, strats[0], { slot: picked.length + 1, lane: "strategic" }));
  } else {
    for (const item of ops) {
      if (picked.length >= 5) break;
      if (picked.some((x) => x.id === item.id) || (perProd[item.product_id] || 0) >= 2) continue;
      perProd[item.product_id] = (perProd[item.product_id] || 0) + 1;
      picked.push(Object.assign({}, item, { slot: picked.length + 1, lane: "ops" }));
    }
  }
  return picked;
}

export function evalHistoricalBurnDay(fetchResult, targetDay, nowMs = Date.now()) {
  const wantDay = Number(targetDay || 0);
  if (!Number.isSafeInteger(wantDay) || wantDay <= 0) return { ok: false, reason: "invalid_target_day" };
  if (!fetchResult || !fetchResult.ok || !isPlainObj(fetchResult.data)) return { ok: false, reason: (fetchResult && fetchResult.reason) || "hist_fetch_err" };
  const d = fetchResult.data;
  if (d.ok !== true || Number(d.day) !== wantDay || d.ticketsReadError || !Array.isArray(d.tickets) || !isPlainObj(d.pool) || d.pool.rpcError || d.pool.invariantOk !== true) {
    return { ok: false, reason: "hist_day_unverified" };
  }
  const activeCount = d.tickets.filter((t) => !isPlainObj(t) || !BURN_TERMINAL_STATES.has(String(t.state || "").trim())).length;
  if (activeCount > 0) return { ok: false, day: wantDay, activeCount, invariantOk: true, reason: "hist_day_active_remaining:" + activeCount };
  return { ok: true, day: wantDay, activeCount: 0, invariantOk: true, verifiedAt: nowMs, reason: "historical_day_settled" };
}

export function isStepTargetSatisfied(step, freshSignal, histBurnCheck = null) {
  if (!step || !freshSignal) return { ok: false, reason: "missing_signal" };
  if (freshSignal.effective_status !== "OK") return { ok: false, reason: "signal_not_ok:" + (freshSignal.effective_status || "UNKNOWN") };
  let target, detail;
  try { target = JSON.parse(step.target_json || "{}"); if (!isPlainObj(target)) return { ok: false, reason: "corrupt_target" }; } catch (e) { return { ok: false, reason: "corrupt_target" }; }
  try { detail = typeof freshSignal.detail_json === "string" ? JSON.parse(freshSignal.detail_json || "{}") : (freshSignal.detail || {}); if (!isPlainObj(detail)) return { ok: false, reason: "corrupt_detail" }; } catch (e) { return { ok: false, reason: "corrupt_detail" }; }

  if (freshSignal.id === "burn_relayer_cover") {
    const targetDay = Number(target.day || 0), obsDay = Number(detail.day || 0);
    if (!Number.isSafeInteger(targetDay) || targetDay <= 0 || !Number.isSafeInteger(obsDay) || obsDay <= 0) return { ok: false, reason: "pool_day_invalid:" + targetDay + "!=" + obsDay };
    if (obsDay > targetDay) {
      const cand = histBurnCheck || (isPlainObj(detail.verifiedHistoricalDays) ? detail.verifiedHistoricalDays[String(targetDay)] : null);
      if (cand && cand.ok === false && Number(cand.activeCount || 0) > 0) return { ok: false, reason: "hist_day_active_remaining:" + Number(cand.activeCount) };
      const evalAt = Number(freshSignal.evaluated_at || 0);
      const histFresh = !!(cand && cand.ok === true && Number(cand.day) === targetDay && cand.invariantOk === true && Number(cand.activeCount) === 0 && (!evalAt || !cand.verifiedAt || Math.abs(evalAt - Number(cand.verifiedAt)) <= 10 * 60 * 1000));
      return histFresh ? { ok: true, reason: "historical_day_settled:" + targetDay } : { ok: false, reason: "pool_day_mismatch:" + targetDay + "!=" + obsDay };
    }
    if (obsDay < targetDay) return { ok: false, reason: "pool_day_mismatch:" + targetDay + "!=" + obsDay };
    if (detail.phase === "open_sufficient") return { ok: false, reason: "awaiting_115730_seal" };
    return (detail.phase === "sealed_covered" || detail.phase === "idle_zero_queue") ? { ok: true, reason: detail.phase } : { ok: false, reason: "unverified_burn_phase" };
  }
  if (freshSignal.id === "cnh_pending_batch") {
    const activeSet = new Set(Array.isArray(detail.activePaidIds) ? detail.activePaidIds.map(String) : []);
    if (Array.isArray(target.batchIds) && target.batchIds.length > 0) {
      const rem = target.batchIds.filter((id) => activeSet.has(String(id)));
      if (rem.length > 0) return { ok: false, reason: "batch_remaining:" + rem.length };
      return detail.truncated ? { ok: false, reason: "upstream_truncated" } : { ok: true, reason: "batch_cleared" };
    }
    if (activeSet.size > 0 || Number(detail.paidPendingTotal || 0) > 0) return { ok: false, reason: "active_paid_orders_remaining" };
    return detail.truncated ? { ok: false, reason: "upstream_truncated" } : { ok: true, reason: "cnh_all_cleared" };
  }
  if (freshSignal.id === "tickets_open") {
    const allOpenSet = new Set(Array.isArray(detail.allOpenIds) ? detail.allOpenIds.map(String) : []);
    if (Array.isArray(target.batchIds) && target.batchIds.length > 0) {
      const rem = target.batchIds.filter((id) => allOpenSet.has(String(id)));
      if (rem.length > 0) return { ok: false, reason: "tickets_still_open:" + rem.length };
      return detail.truncated ? { ok: false, reason: "upstream_truncated" } : { ok: true, reason: "batch_cleared" };
    }
    if (allOpenSet.size > 0) return { ok: false, reason: "tickets_still_open:" + allOpenSet.size };
    return detail.truncated ? { ok: false, reason: "upstream_truncated" } : { ok: true, reason: "tickets_all_cleared" };
  }
  return { ok: true, reason: "signal_ok" };
}
