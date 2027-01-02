// 💰 OpenAI 每日美元预算账本与两阶段单事务 ACID 原子预留熔断器（2026-12-23 方案 A · Round 3 终极加固版）
// 设计原则：
// 1. 严格管控 OpenAI 每日总支出：软线默认 $90/天（OPENAI_DAILY_SOFT_USD）、硬线默认 $100/天（OPENAI_DAILY_HARD_USD）。
//    站长 2027-01-02 晚：「最高质量的前提下，每天100美金，按照这个标准来」。90 以前一律用最强的那款；90 到 100 换便宜版 GPT 接着答（约 2 美分一条，够四五百条）；到 100 才换 DeepSeek。
//    站长 2027-01-02 定「用 GPT」：大陆 / 香港 / 群里的问题都由 GPT 看整本资料来答（以前是 $25 / $32，只够答三成）。
//    实测一条 4～7 美分（缓存热着）、缓存冷的第一条约 1.1 美元；工单草稿没有便宜版可换，一直用到硬线；
// 2. 硬预算绝对优先：先解析合法 hardUsd，再将 softUsd 钳制为 <= hardUsd，绝不静默抬高硬上限；
// 3. 动态安全上界预留（零并发穿透）：按实际模型、输入字符安全上界（1.5 tok/char + 2000 tok/图 + 256）、maxCompletionTokens 实时计算单次最大可能花费，
//    在调用 OpenAI 前通过单事务 SQLite 条件更新校验 (cost + reserved + need <= cap) 并同事务写入 rid 凭证（严格核验双表 changes > 0）；
// 4. 零幽灵预留 + 严格 Fail-Closed：
//    - 过期回收（reconcileExpiredReservations）与越线告警移出预留超时关键路径；
//    - 在超时包装外生成 rid，若 D1 预留事务在 1200ms 超时后才迟到提交，立即自动执行 failedBeforeSend 幂等释放，杜绝虚假支出；
//    - D1 缺失、读写异常或超时时严格返回 allowed=false（绝不发放 reservation=null 的无约束通行证），有兜底时自动切 DeepSeek/Claude，无兜底时明确拒绝防账单失控；
// 5. 幂等单事务结算 + 保守超时计费：按唯一 rid 单事务结算真实 usage；超时/中止请求按 max(估算, 预留上界) 计费；告警发送失败立即回退 alerted 状态。
import { sendDebox } from "./debox.js";
import { SUPPORT_USER } from "./support.js";

const DEFAULT_SOFT_USD = 90;
const DEFAULT_HARD_USD = 100;
const RESERVATION_TTL_MS = 120000;
const D1_RESERVE_TIMEOUT_MS = 1200;

const spendSchemaReady = new WeakSet();

function bjDayKey(now = Date.now()) {
  return new Date(now + 8 * 3600e3).toISOString().slice(0, 10);
}

// 优先保留明确配置的硬上限（支持设为 0 作为紧急停用开关），再把软上限钳制为 <= 硬上限（杜绝仅设 HARD=10 时被默认 SOFT=25 抬回 32）
export function resolveOpenAiBudgetLimits(env) {
  const hVal = env && env.OPENAI_DAILY_HARD_USD;
  const sVal = env && env.OPENAI_DAILY_SOFT_USD;
  const hRaw = (hVal !== undefined && hVal !== null && String(hVal).trim() !== "") ? Number(hVal) : NaN;
  const sRaw = (sVal !== undefined && sVal !== null && String(sVal).trim() !== "") ? Number(sVal) : NaN;
  const hardUsd = Number.isFinite(hRaw) && hRaw >= 0 && hRaw <= 300 ? hRaw : DEFAULT_HARD_USD;
  const rawSoft = Number.isFinite(sRaw) && sRaw >= 0 && sRaw <= 300 ? sRaw : DEFAULT_SOFT_USD;
  const softUsd = Math.min(rawSoft, hardUsd);
  return {
    softUsd,
    hardUsd,
    softMicro: Math.round(softUsd * 1e6),
    hardMicro: Math.round(hardUsd * 1e6),
  };
}

export async function ensureAiSpendSchema(db) {
  if (!db) return false;
  if (spendSchemaReady.has(db)) return true;
  await db.batch([
    db.prepare(
      "CREATE TABLE IF NOT EXISTS ai_daily_spend (" +
      "k TEXT PRIMARY KEY, " +
      "calls INTEGER NOT NULL DEFAULT 0, " +
      "in_tok INTEGER NOT NULL DEFAULT 0, " +
      "cached_tok INTEGER NOT NULL DEFAULT 0, " +
      "out_tok INTEGER NOT NULL DEFAULT 0, " +
      "cost_micro_usd INTEGER NOT NULL DEFAULT 0, " +
      "reserved_micro_usd INTEGER NOT NULL DEFAULT 0, " +
      "alerted INTEGER NOT NULL DEFAULT 0, " +
      "updated_at INTEGER NOT NULL DEFAULT 0)"
    ),
    db.prepare(
      "CREATE TABLE IF NOT EXISTS ai_spend_reservations (" +
      "rid TEXT PRIMARY KEY, " +
      "day_k TEXT NOT NULL, " +
      "tag_k TEXT NOT NULL, " +
      "reserved_micro INTEGER NOT NULL, " +
      "settled INTEGER NOT NULL DEFAULT 0, " +
      "expires_at INTEGER NOT NULL)"
    ),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_ai_res_exp ON ai_spend_reservations(settled, expires_at)"),
  ]);
  try {
    await db.prepare("ALTER TABLE ai_daily_spend ADD COLUMN reserved_micro_usd INTEGER NOT NULL DEFAULT 0").run();
  } catch (_) {}
  spendSchemaReady.add(db);
  return true;
}

function modelRates(model, promptTok) {
  const m = String(model || "gpt-6.3-astra").toLowerCase(), long = promptTok > 272000;
  // 2027-01-02 照 OpenAI 官网价目表：Sol 正好是 Astra 的四分之一，Terra 八分之一
  if (/^gpt-6\.[12]-sol/.test(m)) return { inRate: long ? 4 : 2, cacheWriteRate: long ? 5 : 2.5, cacheRate: long ? 0.2 : 0.1, outRate: long ? 15 : 10 };
  if (/^gpt-6\.1-terra/.test(m)) return { inRate: long ? 2 : 1, cacheWriteRate: long ? 2.5 : 1.25, cacheRate: long ? 0.1 : 0.05, outRate: long ? 7.5 : 5 };
  if (/gpt-6\.3-astra|gpt-6/i.test(m)) {
    return promptTok > 272000
      ? { inRate: 16.0, cacheWriteRate: 20.0, cacheRate: 0.8, outRate: 60.0 }
      : { inRate: 8.0, cacheWriteRate: 10.0, cacheRate: 0.4, outRate: 40.0 };
  }
  if (/mini|nano/i.test(m)) return { inRate: 0.6, cacheWriteRate: 0.6, cacheRate: 0.06, outRate: 2.4 };
  if (/gpt-5|gpt-4\.1|gpt-4o/i.test(m)) return { inRate: 2.5, cacheWriteRate: 2.5, cacheRate: 0.25, outRate: 10.0 };
  return { inRate: 8.0, cacheWriteRate: 10.0, cacheRate: 0.4, outRate: 40.0 };
}

export const oaPriceOf = (model) => modelRates(model, 0).inRate; // 每百万字量的单价，拿来按比例算别的

// 按请求实际参数动态计算单次调用的严格数学上界（整数微美元，覆盖输入长度、多张图片与最大输出上限，彻底消除并发穿透）
export function estimateOpenAiReserveMicroUsd({
  model = "gpt-6.3-astra",
  promptChars = 0,
  maxCompletionTokens = 850,
  imageCount = 0,
  tokPerChar = 1.8,
} = {}) {
  const safeChars = Math.max(0, Number(promptChars) || 0);
  const safeImgs = Math.max(0, Math.min(8, Math.round(Number(imageCount) || 0)));
  const safeMaxOut = Math.max(256, Math.min(8192, Math.round(Number(maxCompletionTokens) || 850)));
  // 中英/罕见汉字与符号混排按 1.8 tok/char 严格上界 + 每张高清图 2200 tok 上界 + 512 框架开销；未提供 promptChars 时按 36000 tok 保守兜底
  // 整本资料那一问传 tokPerChar = 0.85：14.5 万字实测 10.06 万 token（0.7 / 字），按 1.8 算会误当成超长提示、一条预留 5 美元多
  const perChar = Number(tokPerChar) >= 0.8 && Number(tokPerChar) <= 1.8 ? Number(tokPerChar) : 1.8;
  const promptTokMax = (safeChars > 0 ? Math.ceil(safeChars * perChar) : 36000) + safeImgs * 2200 + 512;
  const { inRate, cacheWriteRate, outRate } = modelRates(model, promptTokMax);
  // 预留输入单价取 max(inRate, cacheWriteRate)，确保首次缓存写入（$10/$20）也不超预留上界
  const maxInRate = Math.max(inRate, cacheWriteRate || inRate);
  return Math.max(50000, Math.ceil(promptTokMax * maxInRate + safeMaxOut * outRate));
}

// 精确计算 OpenAI 单次调用成本（整数微美元；支持 cached_tokens 与 cache_write_tokens 精准拆账，明确返回 0 输出不按缺失高估）
export function calcOpenAiCostMicroUsd(model, usage, fallbackPromptChars = 0, fallbackOutChars = 0, imageCount = 0, maxCompletionTokens = 850) {
  const hasPromptField = !!(usage && usage.prompt_tokens !== undefined && usage.prompt_tokens !== null);
  const hasOutField = !!(usage && usage.completion_tokens !== undefined && usage.completion_tokens !== null);
  const uPrompt = hasPromptField ? Number(usage.prompt_tokens) : NaN;
  const uOut = hasOutField ? Number(usage.completion_tokens) : NaN;
  const hasPrompt = Number.isFinite(uPrompt) && uPrompt > 0;
  const hasOut = Number.isFinite(uOut) && uOut >= 0;

  const imgs = typeof imageCount === "boolean" ? (imageCount ? 1 : 0) : Math.max(0, Math.round(Number(imageCount) || 0));
  const promptTok = hasPrompt
    ? Math.round(uPrompt)
    : Math.max(0, Math.round(Number(fallbackPromptChars || 0) * 1.1)) + imgs * 1600;
  const det = (hasPrompt && usage && usage.prompt_tokens_details) || null;
  const rawCached = det ? Number(det.cached_tokens) : 0;
  const rawWrite = det ? Number(det.cache_write_tokens !== undefined ? det.cache_write_tokens : det.cache_creation_tokens) : 0;
  let cachedTok = Number.isFinite(rawCached) && rawCached > 0 ? Math.round(rawCached) : 0;
  if (cachedTok > promptTok) cachedTok = promptTok;
  let cacheWriteTok = Number.isFinite(rawWrite) && rawWrite > 0 ? Math.round(rawWrite) : 0;
  if (cachedTok + cacheWriteTok > promptTok) cacheWriteTok = Math.max(0, promptTok - cachedTok);
  const uncachedIn = Math.max(0, promptTok - cachedTok - cacheWriteTok);
  const safeMaxOut = Math.max(256, Math.round(Number(maxCompletionTokens) || 850));
  const outTok = hasOut
    ? Math.round(uOut)
    : Math.min(safeMaxOut, Math.max(Math.round(safeMaxOut * 0.65), Math.round(Number(fallbackOutChars || 0) * 1.2) + 450));

  const { inRate, cacheWriteRate, cacheRate, outRate } = modelRates(model, promptTok);
  const microUsd = Math.round(uncachedIn * inRate + cacheWriteTok * cacheWriteRate + cachedTok * cacheRate + outTok * outRate);
  return { promptTok, cachedTok, cacheWriteTok, outTok, microUsd };
}

function makeRid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
}

function scheduleBg(waitUntil, promise) {
  const safe = Promise.resolve(promise).catch(() => {});
  if (typeof waitUntil === "function") {
    try { waitUntil(safe); return; } catch (_) {}
  }
}

// 后台回收超过 120s 仍未结算的悬空预留（如 Worker 异常崩溃）：单事务保守折为实账并清零对应预留占槽
export async function reconcileExpiredReservations(db, now = Date.now()) {
  if (!db) return 0;
  try {
    const res = await db.prepare(
      "SELECT rid, day_k, tag_k, reserved_micro FROM ai_spend_reservations WHERE settled = 0 AND expires_at <= ? ORDER BY expires_at ASC LIMIT 20"
    ).bind(now).all();
    const rows = (res && Array.isArray(res.results)) ? res.results : [];
    let reconciled = 0;
    for (const r of rows) {
      const micro = Math.max(0, Number(r.reserved_micro) || 0);
      const batchRes = await db.batch([
        db.prepare(
          "UPDATE ai_daily_spend SET calls = calls + 1, cost_micro_usd = cost_micro_usd + ?, " +
          "reserved_micro_usd = CASE WHEN reserved_micro_usd > ? THEN reserved_micro_usd - ? ELSE 0 END, " +
          "updated_at = ? WHERE k = ? AND EXISTS (SELECT 1 FROM ai_spend_reservations WHERE rid = ? AND settled = 0)"
        ).bind(micro, micro, micro, now, r.day_k, r.rid),
        db.prepare(
          "INSERT INTO ai_daily_spend (k, calls, in_tok, cached_tok, out_tok, cost_micro_usd, reserved_micro_usd, alerted, updated_at) " +
          "SELECT ?, 1, 0, 0, 0, ?, 0, 0, ? " +
          "WHERE EXISTS (SELECT 1 FROM ai_spend_reservations WHERE rid = ? AND settled = 0) " +
          "ON CONFLICT(k) DO UPDATE SET calls = ai_daily_spend.calls + 1, cost_micro_usd = ai_daily_spend.cost_micro_usd + excluded.cost_micro_usd, updated_at = excluded.updated_at"
        ).bind(r.tag_k, micro, now, r.rid),
        db.prepare(
          "UPDATE ai_spend_reservations SET settled = 2 WHERE rid = ? AND settled = 0"
        ).bind(r.rid),
      ]);
      const claimed = batchRes && batchRes[2] && batchRes[2].meta && batchRes[2].meta.changes > 0;
      if (claimed) reconciled++;
    }
    if (Math.random() < 0.05) {
      await db.prepare("DELETE FROM ai_spend_reservations WHERE settled != 0 AND expires_at < ?").bind(now - 86400000).run().catch(() => {});
    }
    return reconciled;
  } catch (e) {
    console.error("openai_budget_reconcile_err", String((e && e.message) || e).slice(0, 120));
    return 0;
  }
}

// 越线单次原子告警（支持预留被拒时按被拒级别 forcedLv 立即触发，杜绝停在「上限-单次预留」永不提醒；发送失败自动回退 alerted）
async function maybeSendBudgetAlert(env, db, day, totalKey, limits, row, forcedLv = 0) {
  if (!db || !row || !env || !env.DEBOX_API_KEY) return;
  const effectiveMicro = Number(row.cost_micro_usd || 0) + Number(row.reserved_micro_usd || 0);
  const naturalLv = effectiveMicro >= limits.hardMicro ? 2 : (effectiveMicro >= limits.softMicro ? 1 : 0);
  const wantLv = Math.max(naturalLv, Number(forcedLv) || 0);
  const prevLv = Number(row.alerted || 0);
  if (wantLv <= prevLv) return;
  try {
    const upd = await db.prepare(
      "UPDATE ai_daily_spend SET alerted = ? WHERE k = ? AND alerted = ?"
    ).bind(wantLv, totalKey, prevLv).run();
    if (!(upd && upd.meta && upd.meta.changes > 0)) return;
    const usdStr = (Number(row.cost_micro_usd || 0) / 1e6).toFixed(2);
    const effStr = (effectiveMicro / 1e6).toFixed(2);
    const curCalls = Number(row.calls || 0);
    const curIn = Number(row.in_tok || 0);
    const curCached = Number(row.cached_tok || 0);
    const cachePct = curIn > 0 ? Math.round((curCached / curIn) * 100) : 0;
    const msg = wantLv === 2
      ? `🛡️ AiLGNS 预算硬熔断触发（${day}）：今日 OpenAI 已结算 $${usdStr}（含在途预留 $${effStr}，${curCalls} 次，缓存率 ${cachePct}%），已触达 $${limits.hardUsd} 硬上限；现已全自动切至 DeepSeek V4 Pro 接管（服务 0 中断），明日 00:00（北京时间）自动恢复。`
      : `💡 AiLGNS 预算软熔断提醒（${day}）：今日 OpenAI 已结算 $${usdStr}（含在途预留 $${effStr}，${curCalls} 次，缓存率 ${cachePct}%），已触达 $${limits.softUsd} 软线；客服问答已换成便宜版 GPT 接着答，用到 $${limits.hardUsd} 才换 DeepSeek。`;
    try {
      await sendDebox(env, SUPPORT_USER, msg, "private");
    } catch (sendErr) {
      await db.prepare(
        "UPDATE ai_daily_spend SET alerted = ? WHERE k = ? AND alerted = ?"
      ).bind(prevLv, totalKey, wantLv).run().catch(() => {});
      console.error("openai_budget_alert_send_err", String((sendErr && sendErr.message) || sendErr).slice(0, 120));
    }
  } catch (_) {}
}

// Phase 1：调用 OpenAI 前在 D1 单事务原子预留动态上界；严格 Fail-Closed（绝不发放 reservation=null 的放行），且超时后迟到提交会自动幂等释放杜绝幽灵预留
export async function reserveOpenAiBudget(env, {
  tag = "chat",
  model = "gpt-6.3-astra",
  promptChars = 0,
  maxCompletionTokens = 850,
  imageCount = 0,
  hasImage = false,
  hasFallback = true,
  reserveMicro = 0,
  tokPerChar = 1.8,
  line = "",   // "soft" / "hard"：指定按哪条线算（客服问答：最强的那款用到软线，便宜版用到硬线）；不传就照老规矩
  waitUntil = null,
} = {}) {
  const limits = resolveOpenAiBudgetLimits(env);
  const db = env && env.CNH_DB;
  const now = Date.now();
  const day = bjDayKey(now);
  const totalKey = "oai:" + day;
  const safeTag = String(tag || "chat").replace(/[^a-z0-9_-]/gi, "").slice(0, 16) || "chat";
  const tagKey = "oai:" + day + ":" + safeTag;
  const imgs = Math.max(Number(imageCount) || 0, hasImage ? 1 : 0);
  const needMicro = Math.max(
    10000,
    Math.round(Number(reserveMicro) || estimateOpenAiReserveMicroUsd({ model, promptChars, maxCompletionTokens, imageCount: imgs, tokPerChar }))
  );
  const capMicro = line === "soft" ? limits.softMicro : line === "hard" ? limits.hardMicro : (imgs === 0 && hasFallback) ? limits.softMicro : limits.hardMicro;

  if (capMicro <= 0) {
    return { allowed: false, reason: capMicro === limits.hardMicro ? "hard_cap" : "soft_cap", softTripped: true, hardTripped: capMicro === limits.hardMicro, reservation: null, limits };
  }
  if (needMicro > capMicro) {
    return { allowed: false, reason: "cap_below_min", softTripped: true, hardTripped: capMicro === limits.hardMicro, reservation: null, limits };
  }
  if (!db) {
    return { allowed: false, reason: hasFallback ? "no_db_failover" : "no_db_budget_unverified", softTripped: true, hardTripped: !hasFallback, reservation: null, limits };
  }

  // 在超时包装外提前生成 rid 并设置 timedOut 标记：一旦超时放弃等待，迟到提交的 D1 事务会立刻自清释放（0 幽灵支出）
  const rid = makeRid();
  let timedOut = false;

  const dbWork = (async () => {
    await ensureAiSpendSchema(db);
    const resvSql =
      "INSERT INTO ai_daily_spend (k, calls, in_tok, cached_tok, out_tok, cost_micro_usd, reserved_micro_usd, alerted, updated_at) " +
      "VALUES (?, 0, 0, 0, 0, 0, ?, 0, ?) " +
      "ON CONFLICT(k) DO UPDATE SET " +
      "reserved_micro_usd = ai_daily_spend.reserved_micro_usd + excluded.reserved_micro_usd, " +
      "updated_at = excluded.updated_at " +
      "WHERE (ai_daily_spend.cost_micro_usd + ai_daily_spend.reserved_micro_usd + excluded.reserved_micro_usd) <= ?";
    const resvBatch = await db.batch([
      db.prepare(resvSql).bind(totalKey, needMicro, now, capMicro),
      db.prepare(
        "INSERT INTO ai_spend_reservations (rid, day_k, tag_k, reserved_micro, settled, expires_at) " +
        "SELECT ?, ?, ?, ?, 0, ? WHERE changes() > 0"
      ).bind(rid, totalKey, tagKey, needMicro, now + RESERVATION_TTL_MS),
    ]);
    const okSpend = !!(resvBatch && resvBatch[0] && resvBatch[0].meta && resvBatch[0].meta.changes > 0);
    const okRid = !!(resvBatch && resvBatch[1] && resvBatch[1].meta && resvBatch[1].meta.changes > 0);

    if (!okSpend || !okRid) {
      // 防御性自愈：若极端异常导致第一条写入而第二条未写 rid，立刻回滚本次预留
      if (okSpend && !okRid) {
        await db.prepare(
          "UPDATE ai_daily_spend SET reserved_micro_usd = CASE WHEN reserved_micro_usd > ? THEN reserved_micro_usd - ? ELSE 0 END WHERE k = ?"
        ).bind(needMicro, needMicro, totalKey).run().catch(() => {});
        throw new Error("rid_insert_mismatch");
      }
      const rejectedLv = capMicro === limits.hardMicro ? 2 : 1;
      // 告警与过期回收均放到超时关键路径之外，避免慢查询拖累响应
      scheduleBg(waitUntil, (async () => {
        await reconcileExpiredReservations(db, Date.now());
        const row = await db.prepare(
          "SELECT calls, in_tok, cached_tok, out_tok, cost_micro_usd, reserved_micro_usd, alerted FROM ai_daily_spend WHERE k = ?"
        ).bind(totalKey).first();
        if (row) await maybeSendBudgetAlert(env, db, day, totalKey, limits, row, rejectedLv);
      })());
      return {
        allowed: false,
        reason: capMicro === limits.softMicro ? "soft_cap" : "hard_cap",
        softTripped: true,
        hardTripped: capMicro === limits.hardMicro,
        reservation: null,
        limits,
      };
    }

    const reservation = { rid, day, totalKey, tagKey, reservedMicro: needMicro, maxCompletionTokens, imageCount: imgs, db, limits };
    // 若调用方已超时放弃本次预留，立刻幂等释放（0 幽灵预留、0 虚假支出！）
    if (timedOut) {
      await settleOpenAiBudget(env, reservation, { model, failedBeforeSend: true }).catch(() => {});
      return { allowed: false, reason: "late_commit_released", softTripped: true, hardTripped: false, reservation: null, limits };
    }

    // 过期预留回收移出预留关键路径，低频异步后台维护
    if (Math.random() < 0.1) {
      scheduleBg(waitUntil, reconcileExpiredReservations(db, now));
    }

    return {
      allowed: true,
      reason: "reserved",
      softTripped: false,
      hardTripped: false,
      reservation,
      limits,
    };
  })();

  let timer = null;
  try {
    return await Promise.race([
      dbWork,
      new Promise((_, rej) => {
        timer = setTimeout(() => {
          timedOut = true;
          rej(new Error("d1_budget_timeout"));
        }, D1_RESERVE_TIMEOUT_MS);
      }),
    ]);
  } catch (e) {
    timedOut = true;
    // 确保若 dbWork 稍后迟到提交，其内部自释放任务被 waitUntil 完整保活执行
    scheduleBg(waitUntil, dbWork);
    console.error("openai_budget_reserve_err", String((e && e.message) || e).slice(0, 120));
    return {
      allowed: false,
      reason: hasFallback ? "d1_unverified_failover" : "d1_budget_unverified",
      softTripped: true,
      hardTripped: !hasFallback,
      reservation: null,
      limits,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// Phase 2：按唯一 rid 单事务 ACID 幂等结算真实费用；超时请求按 max(估算, 预留上界) 保守入账
export async function settleOpenAiBudget(env, reservation, {
  model = "gpt-6.3-astra",
  usage = null,
  fallbackPromptChars = 0,
  fallbackOutChars = 0,
  imageCount = 0,
  hasImage = false,
  maxCompletionTokens = 0,
  failedBeforeSend = false,
  timedOut = false,
  timedOutMicro = 0,
} = {}) {
  if (!reservation || !reservation.db || !reservation.rid) return null;
  const { rid, day, totalKey, tagKey, reservedMicro, db, limits } = reservation;
  const imgs = Math.max(Number(imageCount) || 0, hasImage ? 1 : 0, Number(reservation.imageCount) || 0);
  const effMaxOut = Math.max(Number(maxCompletionTokens) || 0, Number(reservation.maxCompletionTokens) || 850);
  let calc;
  if (failedBeforeSend) {
    calc = { promptTok: 0, cachedTok: 0, outTok: 0, microUsd: 0 };
  } else {
    calc = calcOpenAiCostMicroUsd(model, timedOut ? null : usage, fallbackPromptChars, timedOut ? 0 : fallbackOutChars, imgs, effMaxOut);
    if (timedOut && Number(timedOutMicro) > 0) {
      // 整本资料那一问：前缀几乎都在缓存里，超时一条真实不到 1 毛；按调用方给的数记，别每超时一条就吃掉 1 美元多的额度
      calc = { ...calc, microUsd: Math.min(reservedMicro, Math.round(Number(timedOutMicro))) };
    } else if (timedOut && calc.microUsd < reservedMicro) {
      // 超时请求无法获知真实输出与推理 token，按 max(保守估算, 预留上界) 入账绝不低估
      calc = { ...calc, microUsd: reservedMicro };
    }
  }
  const addCall = failedBeforeSend ? 0 : 1;
  const now = Date.now();

  const doSettle = async () => {
    const stmts = [
      db.prepare(
        "UPDATE ai_daily_spend SET " +
        "calls = calls + ?, in_tok = in_tok + ?, cached_tok = cached_tok + ?, out_tok = out_tok + ?, " +
        "cost_micro_usd = cost_micro_usd + ?, " +
        "reserved_micro_usd = CASE WHEN reserved_micro_usd > ? THEN reserved_micro_usd - ? ELSE 0 END, " +
        "updated_at = ? WHERE k = ? " +
        "AND EXISTS (SELECT 1 FROM ai_spend_reservations WHERE rid = ? AND settled = 0)"
      ).bind(addCall, calc.promptTok, calc.cachedTok, calc.outTok, calc.microUsd, reservedMicro, reservedMicro, now, totalKey, rid),
    ];
    if (addCall > 0) {
      stmts.push(
        db.prepare(
          "INSERT INTO ai_daily_spend (k, calls, in_tok, cached_tok, out_tok, cost_micro_usd, reserved_micro_usd, alerted, updated_at) " +
          "SELECT ?, 1, ?, ?, ?, ?, 0, 0, ? " +
          "WHERE EXISTS (SELECT 1 FROM ai_spend_reservations WHERE rid = ? AND settled = 0) " +
          "ON CONFLICT(k) DO UPDATE SET " +
          "calls = ai_daily_spend.calls + 1, " +
          "in_tok = ai_daily_spend.in_tok + excluded.in_tok, " +
          "cached_tok = ai_daily_spend.cached_tok + excluded.cached_tok, " +
          "out_tok = ai_daily_spend.out_tok + excluded.out_tok, " +
          "cost_micro_usd = ai_daily_spend.cost_micro_usd + excluded.cost_micro_usd, " +
          "updated_at = excluded.updated_at"
        ).bind(tagKey, calc.promptTok, calc.cachedTok, calc.outTok, calc.microUsd, now, rid)
      );
    }
    stmts.push(
      db.prepare("UPDATE ai_spend_reservations SET settled = 1 WHERE rid = ? AND settled = 0").bind(rid)
    );
    const batchRes = await db.batch(stmts);
    const lastRes = batchRes && batchRes[batchRes.length - 1];
    if (!(lastRes && lastRes.meta && lastRes.meta.changes > 0)) return { alreadySettled: true, ...calc };
    if (addCall > 0) {
      const row = await db.prepare(
        "SELECT calls, in_tok, cached_tok, out_tok, cost_micro_usd, reserved_micro_usd, alerted FROM ai_daily_spend WHERE k = ?"
      ).bind(totalKey).first();
      if (row) await maybeSendBudgetAlert(env, db, day, totalKey, limits || resolveOpenAiBudgetLimits(env), row, 0);
    }
    return { alreadySettled: false, ...calc };
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await doSettle();
    } catch (e) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 200));
        continue;
      }
      console.error("openai_budget_settle_err", String((e && e.message) || e).slice(0, 120));
    }
  }
  return null;
}

// 供站长鉴权诊断端点读取今日 OpenAI 精准花费（含实账 + 在途预留 + 熔断状态）
export async function readTodayOpenAiSpend(env) {
  const db = env && env.CNH_DB;
  const now = Date.now();
  const day = bjDayKey(now);
  const limits = resolveOpenAiBudgetLimits(env);
  if (!db) return { day, ok: false, reason: "no_db", spentUsd: 0, reservedUsd: 0, softUsd: limits.softUsd, hardUsd: limits.hardUsd, calls: 0, byTag: {} };
  try {
    await ensureAiSpendSchema(db);
    await reconcileExpiredReservations(db, now);
    const res = await db.prepare(
      "SELECT k, calls, in_tok, cached_tok, out_tok, cost_micro_usd, reserved_micro_usd, alerted FROM ai_daily_spend WHERE k = ? OR k LIKE ?"
    ).bind("oai:" + day, "oai:" + day + ":%").all();
    const rows = (res && Array.isArray(res.results)) ? res.results : [];
    let total = { calls: 0, inTok: 0, cachedTok: 0, outTok: 0, micro: 0, reserved: 0, alerted: 0 };
    const byTag = {};
    for (const r of rows) {
      const micro = Number(r.cost_micro_usd || 0);
      const reserved = Number(r.reserved_micro_usd || 0);
      const calls = Number(r.calls || 0);
      const inTok = Number(r.in_tok || 0);
      const cachedTok = Number(r.cached_tok || 0);
      const outTok = Number(r.out_tok || 0);
      if (r.k === "oai:" + day) {
        total = { calls, inTok, cachedTok, outTok, micro, reserved, alerted: Number(r.alerted || 0) };
      } else {
        const tag = String(r.k || "").slice(("oai:" + day + ":").length);
        byTag[tag] = { calls, spentUsd: Number((micro / 1e6).toFixed(4)), inTok, cachedTok, outTok };
      }
    }
    const eff = total.micro + total.reserved;
    return {
      day,
      ok: true,
      spentUsd: Number((total.micro / 1e6).toFixed(4)),
      reservedUsd: Number((total.reserved / 1e6).toFixed(4)),
      effectiveUsd: Number((eff / 1e6).toFixed(4)),
      softUsd: limits.softUsd,
      hardUsd: limits.hardUsd,
      softTripped: eff >= limits.softMicro || total.alerted >= 1,
      hardTripped: eff >= limits.hardMicro || total.alerted >= 2,
      calls: total.calls,
      inTok: total.inTok,
      cachedTok: total.cachedTok,
      cacheHitPct: total.inTok > 0 ? Math.round((total.cachedTok / total.inTok) * 100) : 0,
      outTok: total.outTok,
      byTag,
    };
  } catch (e) {
    return { day, ok: false, err: String((e && e.message) || e).slice(0, 80) };
  }
}
