// 🗄️ AiLGNS 站长作战台专用 D1（COCKPIT_DB）原子事务与状态读写层
import {
  planDateBj, applyReadFreshness, canFinishToday, isTerminalStepStatus,
  selectDailyFiveSlots, isStepTargetSatisfied, TIER_CAPS, DEFAULT_REVENUE_K_USD, MAX_FUTURE_SKEW_MS,
} from "./cockpit-core.js";

const CORE_META_KEYS = [
  "last_tick_at",
  "sg_last_seen_at",
  "revenue_k_usd",
  "last_plan_date",
  "last_manual_tick_at",
  "weekly_email_code",
  "email_alerts_paused",
  "email_quiet_hours",
];

export async function getMetaMap(db) {
  const placeholders = CORE_META_KEYS.map(() => "?").join(", ");
  const res = await db.prepare(`SELECT k, v, updated_at FROM ck_meta WHERE k IN (${placeholders})`).bind(...CORE_META_KEYS).all();
  const out = {};
  for (const r of (res && res.results) || []) out[r.k] = { v: r.v, updated_at: Number(r.updated_at || 0) };
  return out;
}

export async function setMeta(db, k, v, nowMs = Date.now()) {
  await db.prepare("INSERT INTO ck_meta (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at").bind(String(k), String(v), nowMs).run();
}

export async function upsertSignalSnapshot(db, evalSig, nowMs = Date.now()) {
  const prev = await db.prepare("SELECT * FROM ck_signal WHERE id = ?").bind(evalSig.id).first();
  const prevObs = Number((prev && prev.observed_at) || 0), newObs = Number(evalSig.observed_at || 0);
  const maxValidObs = nowMs + MAX_FUTURE_SKEW_MS;
  if (prev && prevObs > 0 && prevObs <= maxValidObs && newObs > 0 && newObs < prevObs) return { row: prev, accepted: false };

  const prevEp = Number((prev && prev.episode) || 0), prevStatus = prev ? prev.status : "UNKNOWN";
  const prevBreach = Number((prev && prev.breach_streak) || 0), prevOk = Number((prev && prev.ok_streak) || 0);
  const mode = (prev && prev.mode) || (evalSig.id === "tickets_open" ? "auto" : "shadow");
  let episode = prevEp, breachStreak = 0, okStreak = 0;

  if (evalSig.status === "BREACH") {
    breachStreak = prevBreach + 1;
    if (prevBreach === 0 || episode === 0) episode = prevEp + 1;
  } else if (evalSig.status === "UNKNOWN" && evalSig.is_p0) {
    breachStreak = prevBreach + 1;
    if (prevStatus === "OK" || prevBreach === 0 || episode === 0) episode = prevEp + 1;
  } else if (evalSig.status === "OK") {
    okStreak = prevOk + 1;
  } else {
    breachStreak = prevBreach;
  }

  const safeNewObs = (newObs > 0 && newObs <= maxValidObs) ? newObs : 0;
  const detailJson = JSON.stringify(Object.assign({}, evalSig.detail || {}, { owes_user: !!evalSig.owes_user, deadline_at: Number(evalSig.deadline_at || 0), is_p0: !!evalSig.is_p0 }));
  const res = await db.prepare(
    "INSERT INTO ck_signal (id, product_id, kind, title, status, reason_code, count_val, amount_str, need_str, observed_at, ttl_sec, heartbeat_at, episode, breach_streak, ok_streak, acked_episode, acked_at, mode, shadow_ok_days, shadow_batches, detail_json, evaluated_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 0, 0, ?, ?) ON CONFLICT(id) DO UPDATE SET " +
    "product_id = excluded.product_id, kind = excluded.kind, title = excluded.title, status = excluded.status, reason_code = excluded.reason_code, count_val = excluded.count_val, amount_str = excluded.amount_str, need_str = excluded.need_str, " +
    "observed_at = CASE WHEN excluded.observed_at > 0 THEN excluded.observed_at WHEN ck_signal.observed_at > ? THEN 0 ELSE ck_signal.observed_at END, " +
    "ttl_sec = excluded.ttl_sec, heartbeat_at = CASE WHEN excluded.heartbeat_at > 0 THEN excluded.heartbeat_at ELSE ck_signal.heartbeat_at END, " +
    "episode = MAX(ck_signal.episode, excluded.episode), breach_streak = excluded.breach_streak, ok_streak = excluded.ok_streak, detail_json = excluded.detail_json, evaluated_at = excluded.evaluated_at " +
    "WHERE ck_signal.observed_at = 0 OR ck_signal.observed_at > ? OR excluded.observed_at = 0 OR excluded.observed_at >= ck_signal.observed_at"
  ).bind(
    evalSig.id, evalSig.product_id, evalSig.kind, evalSig.title, evalSig.status, evalSig.reason_code || "",
    Number(evalSig.count_val || 0), String(evalSig.amount_str || "0"), String(evalSig.need_str || "0"),
    safeNewObs, Number(evalSig.ttl_sec || 180), Number(evalSig.heartbeat_at || 0), episode, breachStreak, okStreak,
    mode, detailJson, nowMs, maxValidObs, maxValidObs
  ).run();
  const accepted = !!(res && res.meta && Number(res.meta.changes || 0) >= 1);
  return { row: await db.prepare("SELECT * FROM ck_signal WHERE id = ?").bind(evalSig.id).first(), accepted };
}

export async function reconcileSignalSteps(db, evalSig, savedRow, productsById, nowMs = Date.now()) {
  if (!savedRow) return;
  const today = planDateBj(nowMs), episode = Number(savedRow.episode || 0), mode = savedRow.mode || "shadow";
  const adminRoute = (productsById[evalSig.product_id] && productsById[evalSig.product_id].admin_route) || "#/admin";

  await db.prepare("UPDATE ck_step SET status = 'open', snooze_until = 0, ver = ver + 1, updated_at = ? WHERE status = 'snoozed' AND snooze_until > 0 AND snooze_until <= ?").bind(nowMs, nowMs).run().catch(() => {});

  const shouldOpenP0 = evalSig.is_p0 && (evalSig.status === "BREACH" || (evalSig.status === "UNKNOWN" && Number(savedRow.breach_streak || 0) >= 2));
  if (shouldOpenP0) {
    const epForP0 = Math.max(1, episode), stepId = `${evalSig.id}#p0#${epForP0}`;
    const targetObj = { signalId: evalSig.id, episode: epForP0, day: evalSig.detail && evalSig.detail.day ? Number(evalSig.detail.day) : 0, batchIds: (evalSig.detail && evalSig.detail.batchIds) || [], reason: evalSig.reason_code || "" };
    const ins = await db.prepare(
      "INSERT OR IGNORE INTO ck_step (id, plan_date, slot, lane, product_id, signal_id, episode, title, action_hint, admin_route, verify_mode, owes_user, deadline_at, target_json, score, score_json, evidence_json, status, ver, created_at, updated_at) " +
      "VALUES (?, ?, 0, 'p0', ?, ?, ?, ?, 'P0 止血项：请立即前往对应子后台处理并核验', ?, ?, ?, ?, ?, 100, '{}', '{}', 'open', 1, ?, ?)"
    ).bind(stepId, today, evalSig.product_id, evalSig.id, epForP0, evalSig.title, adminRoute, mode, evalSig.owes_user ? 1 : 0, Number(evalSig.deadline_at || 0), JSON.stringify(targetObj), nowMs, nowMs).run();
    if (ins && ins.meta && Number(ins.meta.changes || 0) === 1) {
      await db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, 'system', 'p0_opened', ?, '', 'open', ?, ?)").bind(nowMs, stepId, evalSig.reason_code || "p0", JSON.stringify(targetObj)).run();
    }
  }

  if (savedRow.status === "OK") {
    const freshSig = applyReadFreshness(savedRow, nowMs);
    const openSteps = await db.prepare("SELECT * FROM ck_step WHERE signal_id = ? AND status IN ('open','doing','verifying','snoozed')").bind(evalSig.id).all();
    for (const st of (openSteps && openSteps.results) || []) {
      if (st.verify_mode !== "auto") continue;
      if ((evalSig.kind === "fund_health" || evalSig.kind === "watchdog") && Number(savedRow.ok_streak || 0) < 2) continue;
      const check = isStepTargetSatisfied(st, freshSig);
      if (!check.ok) continue;
      const evidence = JSON.stringify({ verifiedAt: nowMs, reason: check.reason, signalStatus: freshSig.effective_status, signalEvalAt: savedRow.evaluated_at });
      const upd = await db.prepare("UPDATE ck_step SET status = 'done', evidence_json = ?, ver = ver + 1, updated_at = ?, done_at = ? WHERE id = ? AND ver = ? AND status IN ('open','doing','verifying','snoozed')").bind(evidence, nowMs, nowMs, st.id, st.ver).run();
      if (upd && upd.meta && Number(upd.meta.changes || 0) === 1) {
        await db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, 'system', 'auto_verified_done', ?, ?, 'done', ?, ?)").bind(nowMs, st.id, st.status, check.reason, evidence).run();
      }
    }
  }
}

export async function ensureDailyPlanFrozen(db, { productsById, signalsById, revenueByProd = {}, K = DEFAULT_REVENUE_K_USD, nowMs = Date.now(), force = false }) {
  const today = planDateBj(nowMs);
  const meta = await getMetaMap(db);
  if (!force && meta.last_plan_date && meta.last_plan_date.v === today) return { created: 0, planDate: today, alreadyFrozen: true };

  const oldSteps = await db.prepare("SELECT id, status, ver, owes_user FROM ck_step WHERE plan_date != ? AND slot BETWEEN 1 AND 5 AND status IN ('open','doing','verifying','snoozed')").bind(today).all();
  for (const old of (oldSteps && oldSteps.results) || []) {
    if (Number(old.owes_user || 0) === 1) continue;
    const upd = await db.prepare("UPDATE ck_step SET status = 'expired', ver = ver + 1, updated_at = ? WHERE id = ? AND ver = ? AND status IN ('open','doing','verifying','snoozed')").bind(nowMs, old.id, old.ver).run();
    if (upd && upd.meta && Number(upd.meta.changes || 0) === 1) {
      await db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, 'system', 'day_rollover_expired', ?, ?, 'expired', 'new_plan_date', '{}')").bind(nowMs, old.id, old.status).run();
    }
  }

  const opsCandidates = [];
  for (const sig of Object.values(signalsById)) {
    const fresh = applyReadFreshness(sig, nowMs);
    if (!fresh || fresh.effective_status !== "BREACH") continue;
    const exAct = await db.prepare("SELECT id FROM ck_step WHERE signal_id = ? AND episode = ? AND status IN ('open','doing','verifying','snoozed')").bind(sig.id, sig.episode).first();
    if (exAct) continue;
    let detail = {};
    try { detail = JSON.parse(sig.detail_json || "{}"); } catch (e) {}
    const prod = productsById[sig.product_id] || {};
    opsCandidates.push({
      id: `${sig.id}#${sig.episode}@${today}`, product_id: sig.product_id, signal_id: sig.id, episode: sig.episode, title: sig.title,
      action_hint: "前往对应后台处理完毕后，点顶部浮条「核验并返回」", admin_route: prod.admin_route || "#/admin",
      verify_mode: sig.mode || "shadow", owes_user: (detail.owes_user === true || sig.kind === "fund_obligation") ? 1 : 0,
      deadline_at: Number(detail.deadline_at || (detail.cutoffTs ? detail.cutoffTs * 1000 : 0)) || (nowMs + 12 * 3600 * 1000),
      target_json: JSON.stringify({ signalId: sig.id, episode: sig.episode, day: Number(detail.day || 0), batchIds: detail.batchIds || detail.openIds || [] }),
    });
  }

  const unclaimed = await db.prepare("SELECT COUNT(*) AS cnt FROM ck_asset WHERE state = 'unclaimed'").first();
  const unclaimedCnt = Number((unclaimed && unclaimed.cnt) || 0);
  if (unclaimedCnt > 0) {
    opsCandidates.push({
      id: `asset_claim@${today}`, product_id: "growth", signal_id: null, episode: 0,
      title: `认领 ${unclaimedCnt} 个新发现资产（服务 / 路由 / 外围站）`, action_hint: "在「系统·后台」页签确认归属产品或标记忽略",
      admin_route: "#/admin?tab=system", verify_mode: "manual", owes_user: 0, deadline_at: nowMs + 48 * 3600 * 1000, target_json: JSON.stringify({ unclaimedCnt }),
    });
  }

  const blRes = await db.prepare("SELECT * FROM ck_backlog WHERE status = 'queued' ORDER BY created_at ASC LIMIT 200").all();
  const strategicCandidates = [];
  for (const row of (blRes && blRes.results) || []) {
    const prod = productsById[row.product_id] || {};
    const cand = {
      id: `bl:${row.id}@${today}`, backlog_id: row.id, product_id: row.product_id, signal_id: null, episode: 0, title: row.title,
      action_hint: row.action_hint || "推进该重点项目下一步里程碑，完成后填写下一项具体动作", admin_route: prod.admin_route || "#/admin",
      verify_mode: "manual", owes_user: 0, deadline_at: Number(row.deadline_at || 0), target_json: JSON.stringify({ backlogId: row.id }),
    };
    if (row.lane === "strategic") strategicCandidates.push(cand); else opsCandidates.push(cand);
  }

  const chosen = selectDailyFiveSlots({ opsCandidates, strategicCandidates, productsById, revenueByProd, K, nowMs });
  const batchStmts = chosen.map((item) =>
    db.prepare(
      "INSERT OR IGNORE INTO ck_step (id, plan_date, slot, lane, product_id, signal_id, episode, title, action_hint, admin_route, verify_mode, owes_user, deadline_at, target_json, score, score_json, evidence_json, status, ver, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 'open', 1, ?, ?)"
    ).bind(item.id, today, item.slot, item.lane, item.product_id, item.signal_id || null, Number(item.episode || 0), item.title, item.action_hint || "", item.admin_route || "#/admin", item.verify_mode || "manual", item.owes_user ? 1 : 0, Number(item.deadline_at || 0), item.target_json || "{}", Number(item.score || 0), JSON.stringify(item.score_obj || {}), nowMs, nowMs)
  );
  batchStmts.push(db.prepare("INSERT INTO ck_meta (k, v, updated_at) VALUES ('last_plan_date', ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at").bind(today, nowMs));

  const results = await db.batch(batchStmts);
  let created = 0;
  const evStmts = [];
  for (let i = 0; i < chosen.length; i++) {
    if (Number((results[i] && results[i].meta && results[i].meta.changes) || 0) === 1) {
      created++;
      evStmts.push(db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, 'system', 'plan_frozen_slot', ?, '', 'open', ?, ?)").bind(nowMs, chosen[i].id, `slot_${chosen[i].slot}_${chosen[i].lane}`, JSON.stringify({ planDate: today, score: chosen[i].score })));
    }
  }
  evStmts.push(db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, 'system', 'daily_plan_frozen', ?, '', 'frozen', ?, ?)").bind(nowMs, today, created === 0 ? "zero_candidates" : "frozen", JSON.stringify({ created })));
  if (evStmts.length) await db.batch(evStmts);
  return { created, planDate: today, alreadyFrozen: false };
}

const MAX_ASSET_VERSION = Number.MAX_SAFE_INTEGER - 1; // 9007199254740990，递增后仍严格 <= Number.MAX_SAFE_INTEGER
// 仅验证「已有列值」是否为严格规范的非负安全整数文本（杜绝 SQLite length()/GLOB 在内嵌 NUL 处截断、非 text 类型、前导零或越界）；
// 缺行一律由外层 LEFT JOIN (m.k IS NULL) 或标量子查询外层 COALESCE(..., 0) 判定为 0，已有但无效/损坏的值统一返回 -1 哨兵！
const safeVerExpr = (col) =>
  `CASE WHEN typeof(${col}) = 'text' AND instr(${col}, char(0)) = 0 AND length(CAST(${col} AS BLOB)) BETWEEN 1 AND 16 AND ${col} NOT GLOB '*[^0-9]*' AND CAST(${col} AS INTEGER) >= 0 AND CAST(${col} AS INTEGER) <= ${Number.MAX_SAFE_INTEGER} AND CAST(CAST(${col} AS INTEGER) AS TEXT) = ${col} THEN CAST(${col} AS INTEGER) ELSE -1 END`;
// 严格 13 位毫秒时间戳文本校验（同防内嵌 NUL 截断与非 text 存量）
const safeMsCond = (col, maxExpr) =>
  `(typeof(${col}) = 'text' AND instr(${col}, char(0)) = 0 AND length(CAST(${col} AS BLOB)) = 13 AND ${col} NOT GLOB '*[^0-9]*' AND CAST(${col} AS INTEGER) > 0 AND CAST(${col} AS INTEGER) <= ${maxExpr} AND CAST(CAST(${col} AS INTEGER) AS TEXT) = ${col})`;

export async function loadCockpitSnapshot(db, nowMs = Date.now()) {
  const today = planDateBj(nowMs);
  const [meta, prodRes, sigRes, stepRes, assetRes, blRes, evRes] = await Promise.all([
    getMetaMap(db),
    db.prepare("SELECT * FROM ck_product WHERE enabled = 1 ORDER BY CASE tier WHEN 'S+' THEN 1 WHEN 'S' THEN 2 WHEN 'A' THEN 3 ELSE 4 END, id ASC").all(),
    db.prepare("SELECT * FROM ck_signal ORDER BY id ASC").all(),
    db.prepare("SELECT * FROM ck_step WHERE plan_date = ? OR (lane = 'p0' AND status NOT IN ('done','expired','superseded')) OR (owes_user = 1 AND status NOT IN ('done','expired','superseded')) ORDER BY CASE lane WHEN 'p0' THEN 0 ELSE 1 END, CASE WHEN plan_date < ? THEN 0 ELSE 1 END, slot ASC, created_at ASC").bind(today, today).all(),
    db.prepare(
      `SELECT a.*, CASE WHEN m.k IS NULL THEN 0 ELSE ${safeVerExpr("m.v")} END AS version ` +
      "FROM ck_asset a LEFT JOIN ck_meta m ON m.k = 'asset_ver:' || a.id " +
      "ORDER BY CASE a.state WHEN 'unclaimed' THEN 0 WHEN 'suspected_offline' THEN 1 WHEN 'claimed' THEN 2 ELSE 3 END, a.id ASC LIMIT 250"
    ).all(),
    db.prepare("SELECT * FROM ck_backlog WHERE status = 'queued' ORDER BY created_at ASC LIMIT 200").all(),
    db.prepare("SELECT * FROM ck_event ORDER BY seq DESC LIMIT 25").all(),
  ]);
  const products = (prodRes && prodRes.results) || [];
  const signals = ((sigRes && sigRes.results) || []).map((s) => applyReadFreshness(s, nowMs));
  const steps = (stepRes && stepRes.results) || [];
  const lastTickAt = Number((meta.last_tick_at && meta.last_tick_at.v) || 0);
  const sgLastSeenAt = Number((meta.sg_last_seen_at && meta.sg_last_seen_at.v) || 0);
  const K = Number((meta.revenue_k_usd && meta.revenue_k_usd.v) || DEFAULT_REVENUE_K_USD);
  const planFrozen = !!(meta.last_plan_date && meta.last_plan_date.v === today);
  const finishState = canFinishToday({ steps, signals, lastTickAt, planFrozen, nowMs });
  const p0Steps = steps.filter((s) => s.lane === "p0" && !isTerminalStepStatus(s.status));
  const carriedOwesSteps = steps.filter((s) => s.lane !== "p0" && s.plan_date !== today && Number(s.owes_user || 0) === 1 && !isTerminalStepStatus(s.status));
  const todayFrozenSteps = steps.filter((s) => s.plan_date === today && s.slot >= 1 && s.slot <= 5);
  return {
    ok: true, serverNowMs: nowMs, planDate: today, planFrozen, revenueK: K, lastTickAt, sgLastSeenAt,
    tickAgeSec: lastTickAt ? Math.max(0, Math.round((nowMs - lastTickAt) / 1000)) : -1,
    sgAgeSec: sgLastSeenAt ? Math.max(0, Math.round((nowMs - sgLastSeenAt) / 1000)) : -1,
    doneCount: todayFrozenSteps.filter((s) => s.status === "done").length, totalFrozen: todayFrozenSteps.length,
    carriedOwesCount: carriedOwesSteps.length,
    owesOpenCount: steps.filter((s) => Number(s.owes_user || 0) === 1 && !isTerminalStepStatus(s.status)).length,
    canFinishToday: finishState.ok, finishReason: finishState.reason,
    p0Steps, frozenSteps: carriedOwesSteps.concat(todayFrozenSteps), allActiveSteps: steps,
    signals, products, assets: (assetRes && assetRes.results) || [], backlog: (blRes && blRes.results) || [], events: (evRes && evRes.results) || [],
  };
}

const ASSET_SCAN_RETENTION_MS = 24 * 3600 * 1000;
const ASSET_SCAN_CLEANUP_GRACE_MS = 5 * 60 * 1000;
const DB_CLOCK_SKEW_MARGIN_MS = 10000;
if (!(Number.isFinite(MAX_FUTURE_SKEW_MS) && MAX_FUTURE_SKEW_MS + DB_CLOCK_SKEW_MARGIN_MS < ASSET_SCAN_CLEANUP_GRACE_MS)) {
  throw new Error("invalid_asset_watermark_constants");
}

async function sha256HexShort(text) {
  const bytes = new TextEncoder().encode(String(text));
  const dig = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(dig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const ASSET_OP_WINDOW_MS = 24 * 3600 * 1000;
const MAX_OP_FUTURE_SKEW_MS = MAX_FUTURE_SKEW_MS + DB_CLOCK_SKEW_MARGIN_MS;

function parseOpCreatedAtFromId(opId) {
  const m = /^[A-Za-z][A-Za-z0-9]{1,15}_(\d{13})_[A-Za-z0-9-]{6,48}$/.exec(opId);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) ? n : null;
}

export async function claimAssetAtomic(db, opts = {}) {
  const safeOpts = opts && typeof opts === "object" && !Array.isArray(opts) ? opts : {};
  const hasOwn = Object.prototype.hasOwnProperty;
  const assetId = safeOpts.assetId;
  const productId = safeOpts.productId;
  const hasOwnNextState = hasOwn.call(safeOpts, "nextState");
  const hasOwnActor = hasOwn.call(safeOpts, "actor");
  const hasOwnProductId = hasOwn.call(safeOpts, "productId");
  const nowMs = hasOwn.call(safeOpts, "nowMs") ? safeOpts.nowMs : Date.now();
  const operationIdRaw = safeOpts.operationId;
  const opCreatedAtRaw = safeOpts.opCreatedAtMs;
  const expectedVerRaw = safeOpts.expectedVersion;

  if (typeof operationIdRaw !== "string" || /[\u0000-\u001f\u007f]/.test(operationIdRaw)) {
    return { ok: false, error: "缺少合法幂等操作 ID (operationId)", operationId: "", terminal: true, status: 400 };
  }
  const opId = operationIdRaw.trim();
  if (!/^[A-Za-z0-9_.:-]{8,96}$/.test(opId)) {
    return { ok: false, error: "幂等操作 ID (operationId) 格式非法", operationId: "", terminal: true, status: 400 };
  }

  // 立即解析内嵌时间戳：
  // - 合法时间戳格式 ID (idEmbeddedTs !== null) 仍可能以完整合法参数重新准入，所有未持久化的前置参数校验失败一律返回 terminal:false；
  //   并且显式要求 nextState / actor / opCreatedAtMs / expectedVersion（以及 claimed 时的非空 productId）均为自有必填字段，绝不自动套用默认值；
  // - 旧版无时间戳 opaque ID (idEmbeddedTs === null) 永远不可新准入，仅支持不含 opCreatedAtMs / expectedVersion（包括显式 null/undefined）的原四字段只读重放！
  const idEmbeddedTs = parseOpCreatedAtFromId(opId);
  const preDbTerminal = idEmbeddedTs === null;

  const hasOwnCreatedKey = hasOwn.call(safeOpts, "opCreatedAtMs");
  const hasOwnVerKey = hasOwn.call(safeOpts, "expectedVersion");
  if (idEmbeddedTs === null && (hasOwnCreatedKey || hasOwnVerKey)) {
    return {
      ok: false,
      error: "旧版操作 ID 仅支持原参数集合只读重放，不可附带 opCreatedAtMs 或 expectedVersion",
      operationId: opId,
      terminal: true,
      status: 400,
    };
  }

  if (typeof assetId !== "string" || /[\u0000-\u001f\u007f]/.test(assetId)) {
    return { ok: false, error: "资产 ID 非法或包含控制字符", operationId: opId, terminal: preDbTerminal, status: 400 };
  }
  const aid = assetId.trim();
  if (!aid || aid.length > 160) {
    return { ok: false, error: "资产 ID 非法", operationId: opId, terminal: preDbTerminal, status: 400 };
  }

  if (idEmbeddedTs !== null && !hasOwnNextState) {
    return { ok: false, error: "新操作必须显式提供目标状态 (nextState)", operationId: opId, terminal: false, status: 400 };
  }
  const nextState = hasOwnNextState ? safeOpts.nextState : "claimed";
  if (nextState !== "claimed" && nextState !== "ignored") {
    return { ok: false, error: "无效状态", operationId: opId, terminal: preDbTerminal, status: 400 };
  }

  if (idEmbeddedTs !== null && !hasOwnActor) {
    return { ok: false, error: "新操作必须显式提供操作者 (actor)", operationId: opId, terminal: false, status: 400 };
  }
  const actor = hasOwnActor ? safeOpts.actor : "owner";
  if (typeof actor !== "string" || /[\u0000-\u001f\u007f]/.test(actor) || !actor.trim() || actor.length > 256) {
    return { ok: false, error: "无效操作者", operationId: opId, terminal: preDbTerminal, status: 400 };
  }
  const cleanActor = actor.trim();

  let pid = "";
  if (productId !== undefined && productId !== null) {
    if (typeof productId !== "string" || /[\u0000-\u001f\u007f]/.test(productId)) {
      return { ok: false, error: "产品 ID 非法", operationId: opId, terminal: preDbTerminal, status: 400 };
    }
    pid = productId.trim();
    if (pid && !/^[A-Za-z0-9_.-]{1,48}$/.test(pid)) {
      return { ok: false, error: "产品 ID 格式非法", operationId: opId, terminal: preDbTerminal, status: 400 };
    }
  }
  if (idEmbeddedTs !== null && nextState === "claimed") {
    if (!hasOwnProductId || typeof productId !== "string" || !pid) {
      return { ok: false, error: "认领资产必须提供非空合法产品 ID (productId)", operationId: opId, terminal: false, status: 400 };
    }
  }

  if (idEmbeddedTs !== null) {
    if (!hasOwnCreatedKey || typeof opCreatedAtRaw !== "number" || !Number.isSafeInteger(opCreatedAtRaw)) {
      return { ok: false, error: "新操作必须提供合法安全整数 opCreatedAtMs", operationId: opId, terminal: false, status: 400 };
    }
    if (opCreatedAtRaw !== idEmbeddedTs) {
      return { ok: false, error: "操作创建时间与操作 ID 内嵌时间不一致", operationId: opId, terminal: false, status: 400 };
    }
    if (idEmbeddedTs < 1577836800000 || idEmbeddedTs >= 4102444800000) {
      return { ok: false, error: "操作首次创建时间超出有效范围", operationId: opId, terminal: true, status: 400 };
    }
    if (!hasOwnVerKey || typeof expectedVerRaw !== "number" || !Number.isSafeInteger(expectedVerRaw) || expectedVerRaw < 0 || expectedVerRaw >= MAX_ASSET_VERSION) {
      return { ok: false, error: "新操作必须提供合法可提交资产版本号 (expectedVersion)", operationId: opId, terminal: false, status: 400 };
    }
  }
  const canAdmitNew = idEmbeddedTs !== null;
  const createdAtMs = idEmbeddedTs !== null ? idEmbeddedTs : 0;
  const expVer = idEmbeddedTs !== null ? expectedVerRaw : 0;

  const serverNow = Date.now();
  if (
    !Number.isSafeInteger(nowMs) ||
    nowMs < 1577836800000 ||
    nowMs >= 4102444800000 ||
    nowMs < serverNow - ASSET_SCAN_RETENTION_MS ||
    nowMs > serverNow + MAX_FUTURE_SKEW_MS
  ) {
    return { ok: false, error: "无效时间戳", operationId: opId, terminal: false, status: 400 };
  }
  const nowMsText = String(nowMs);
  const opKey = `asset_op:${opId}`;
  const verKey = `asset_ver:${aid}`;
  const sigPayload = idEmbeddedTs !== null
    ? [aid, pid, nextState, cleanActor, idEmbeddedTs, expVer]
    : [aid, pid, nextState, cleanActor];
  const opSig = await sha256HexShort(JSON.stringify(sigPayload));
  // 每次事务生成独立随机 txNonce 绑定在 P:<txNonce>:<opSig> 令牌中，
  // 密码学保证写入守卫仅认可本次合法准入申请的令牌，杜绝任何历史残留 P: 令牌绕过准入！
  const txNonce = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  const pendingOp = `P:${txNonce}:${opSig}`;
  const done200 = `D:200:${opSig}`;
  const done404 = `D:404:${opSig}`;
  const done400Prod = `D:400P:${opSig}`;
  const done409Exp = `D:409E:${opSig}`;
  const done409Fut = `D:409F:${opSig}`;
  const done409Ver = `D:409V:${opSig}`;
  const done409BadVer = `D:409X:${opSig}`;

  const DB_NOW_MS = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
  const DB_MAX_WM = `(${DB_NOW_MS} + ${MAX_FUTURE_SKEW_MS + DB_CLOCK_SKEW_MARGIN_MS})`;
  const VALID_META_MS = safeMsCond("ck_meta.v", DB_MAX_WM);
  const CUR_VER_EXPR = `COALESCE((SELECT ${safeVerExpr("v")} FROM ck_meta WHERE k = ?), 0)`;
  const HAS_PENDING_OP = "EXISTS (SELECT 1 FROM ck_meta WHERE k = ? AND v = ?)";

  // 全程单事务原子执行 + 跨请求永久幂等回执 + 资产单调版本乐观锁 + 产品启用校验（复用 ck_meta，零迁移）：
  // [0] 单条 CTE 语句内仅采样唯一一次 ctx.db_now / asset_exists / prod_valid / cur_ver，原子分类为：
  //     D:409E（过去超过 24h 过期）/ D:409F（未来超过 70s 容差）/ D:404（资产不存在）/ D:400P（目标产品不存在或已停用）/
  //     D:409X（资产版本损坏 -1 或已达安全上限）/ D:409V（普通版本冲突）/ P:<txNonce>:<opSig>（合法准入），
  //     所有拒绝结果均永久持久化，彻底杜绝跨时钟窗或跨标签页乱序复活执行！
  // [1] 读回 opKey 当前值、资产当前状态、当前版本号与 DB 时钟；
  // [2] 冲突断言：已有回执既非本次 pendingOp 也非同参数终态回执（含不同参数/不同 expectedVersion/残留 P:）→ 主键冲突整批回滚 409；
  // [3..6] 仅持有本次事务专属 pendingOp 时才写 ck_event（ignore 保持原 product_id 审计口径）、更新 ck_asset、递增 asset_ver:<aid>、写 asset_claim_at；
  // [7] 仅持有本次 pendingOp 时将令牌原子翻转为永久终态回执 D:200:<opSig>（或兜底 D:404:<opSig>）。
  const batch = [
    db.prepare(
      `WITH ctx(db_now, asset_exists, prod_valid, cur_ver) AS (` +
      `SELECT ${DB_NOW_MS}, EXISTS (SELECT 1 FROM ck_asset WHERE id = ?), ` +
      `CASE WHEN ? != 'claimed' THEN 1 ELSE EXISTS (SELECT 1 FROM ck_product WHERE id = ? AND enabled = 1) END, ` +
      `${CUR_VER_EXPR}` +
      `) ` +
      `INSERT OR IGNORE INTO ck_meta (k, v, updated_at) ` +
      `SELECT ?, CASE ` +
      `WHEN ? < (ctx.db_now - ${ASSET_OP_WINDOW_MS}) THEN ? ` +
      `WHEN ? > (ctx.db_now + ${MAX_OP_FUTURE_SKEW_MS}) THEN ? ` +
      `WHEN ctx.asset_exists = 0 THEN ? ` +
      `WHEN ctx.prod_valid = 0 THEN ? ` +
      `WHEN ctx.cur_ver < 0 OR ctx.cur_ver >= ${MAX_ASSET_VERSION} THEN ? ` +
      `WHEN ctx.cur_ver != ? THEN ? ` +
      `ELSE ? END, ctx.db_now ` +
      `FROM ctx ` +
      `WHERE ? = 1 AND ? >= (ctx.db_now - ${ASSET_OP_WINDOW_MS}) AND ? <= (ctx.db_now + ${MAX_FUTURE_SKEW_MS})`
    ).bind(
      aid, nextState, pid, verKey,
      opKey,
      createdAtMs, done409Exp,
      createdAtMs, done409Fut,
      done404,
      done400Prod,
      done409BadVer,
      expVer, done409Ver,
      pendingOp,
      canAdmitNew ? 1 : 0, nowMs, nowMs
    ),
    db.prepare(
      `SELECT (SELECT v FROM ck_meta WHERE k = ?) AS op_v, (SELECT state FROM ck_asset WHERE id = ?) AS cur_state, ${CUR_VER_EXPR} AS cur_ver, ${DB_NOW_MS} AS db_now`
    ).bind(opKey, aid, verKey),
    db.prepare(
      "INSERT INTO ck_meta (k, v, updated_at) SELECT ?, ?, 0 FROM ck_meta WHERE k = ? AND v != ? AND v != ? AND v != ? AND v != ? AND v != ? AND v != ? AND v != ? AND v != ?"
    ).bind(opKey, pendingOp, opKey, pendingOp, done200, done404, done400Prod, done409Exp, done409Fut, done409Ver, done409BadVer),
    db.prepare(
      `INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) ` +
      `SELECT ?, ?, ?, id, state, ?, CASE WHEN ? = 'claimed' THEN COALESCE(NULLIF(?, ''), NULLIF(product_id, ''), 'none') ELSE COALESCE(NULLIF(product_id, ''), 'none') END, '{}' FROM ck_asset WHERE id = ? AND ${HAS_PENDING_OP}`
    ).bind(nowMs, cleanActor, nextState === "claimed" ? "claim_asset" : "ignore_asset", nextState, nextState, pid, aid, opKey, pendingOp),
    db.prepare(
      `UPDATE ck_asset SET state = ?, product_id = CASE WHEN ? = 'claimed' THEN COALESCE(NULLIF(?, ''), product_id) ELSE product_id END, miss_count = 0 WHERE id = ? AND ${HAS_PENDING_OP}`
    ).bind(nextState, nextState, pid, aid, opKey, pendingOp),
    db.prepare(
      `INSERT INTO ck_meta (k, v, updated_at) SELECT ?, ?, ${DB_NOW_MS} FROM ck_asset WHERE id = ? AND ${HAS_PENDING_OP} ` +
      "ON CONFLICT(k) DO UPDATE SET " +
      `v = CASE WHEN ${safeVerExpr("ck_meta.v")} >= 0 AND ${safeVerExpr("ck_meta.v")} < ${MAX_ASSET_VERSION} THEN CAST(${safeVerExpr("ck_meta.v")} + 1 AS TEXT) ELSE ck_meta.v END, ` +
      "updated_at = excluded.updated_at"
    ).bind(verKey, String(Math.min(MAX_ASSET_VERSION, expVer + 1)), aid, opKey, pendingOp),
  ];
  const insIdx = 0;
  const selIdx = 1;
  const updIdx = 4;
  if (nextState === "claimed") {
    const claimKey = `asset_claim_at:${aid}`;
    batch.push(
      db.prepare(
        `INSERT INTO ck_meta (k, v, updated_at) SELECT ?, ?, ${DB_NOW_MS} FROM ck_asset WHERE id = ? AND ${HAS_PENDING_OP} ` +
        "ON CONFLICT(k) DO UPDATE SET " +
        `v = CAST(MAX(CASE WHEN ${VALID_META_MS} THEN CAST(ck_meta.v AS INTEGER) ELSE 0 END, CAST(excluded.v AS INTEGER)) AS TEXT), ` +
        "updated_at = excluded.updated_at"
      ).bind(claimKey, nowMsText, aid, opKey, pendingOp)
    );
  }
  batch.push(
    db.prepare(
      "UPDATE ck_meta SET v = CASE WHEN EXISTS (SELECT 1 FROM ck_asset WHERE id = ?) THEN ? ELSE ? END WHERE k = ? AND v = ?"
    ).bind(aid, done200, done404, opKey, pendingOp)
  );

  let resList;
  try {
    resList = await db.batch(batch);
  } catch (e) {
    const msg = String((e && e.message) || e) + " " + String((e && e.cause && e.cause.message) || "");
    if (/UNIQUE constraint failed:\s*ck_meta\.k|PRIMARY KEY constraint failed/i.test(msg)) {
      return { ok: false, error: "幂等操作 ID 参数冲突", serverNowMs: nowMs, operationId: opId, terminal: true, status: 409 };
    }
    throw e;
  }
  const justInserted = Number((resList[insIdx] && resList[insIdx].meta && resList[insIdx].meta.changes) || 0) === 1;
  const metaRow = resList[selIdx] && resList[selIdx].results && resList[selIdx].results[0] ? resList[selIdx].results[0] : {};
  const opV = metaRow.op_v || null;
  const curState = metaRow.cur_state || null;
  const rawCurVer = Number(metaRow.cur_ver);
  const curVer = Number.isSafeInteger(rawCurVer) ? rawCurVer : 0;
  const rawDbNow = Number(metaRow.db_now);
  const dbNow = Number.isSafeInteger(rawDbNow) && rawDbNow >= 1577836800000 && rawDbNow < 4102444800000 ? rawDbNow : nowMs;
  if (opV === done200) {
    return { ok: true, state: nextState, currentState: curState, currentVersion: curVer, serverNowMs: dbNow, operationId: opId, replayed: true, terminal: true, status: 200 };
  }
  if (opV === done404) {
    return { ok: false, error: "资产不存在", currentState: curState, currentVersion: curVer, serverNowMs: dbNow, operationId: opId, replayed: !justInserted, terminal: true, status: 404 };
  }
  if (opV === done400Prod) {
    return { ok: false, error: "目标产品不存在或已停用，请选择有效产品后重试", currentState: curState, currentVersion: curVer, serverNowMs: dbNow, operationId: opId, replayed: !justInserted, terminal: true, status: 400 };
  }
  if (opV === done409Exp) {
    return {
      ok: false,
      error: "操作已超过 24 小时重试有效期，已被永久拒绝，请刷新最新资产状态后重新发起",
      currentState: curState,
      currentVersion: curVer,
      serverNowMs: dbNow,
      operationId: opId,
      expired: true,
      replayed: !justInserted,
      terminal: true,
      status: 409,
    };
  }
  if (opV === done409Fut) {
    return {
      ok: false,
      error: "操作创建时间超出未来容差，已被永久拒绝，请刷新校准时间后重新发起",
      currentState: curState,
      currentVersion: curVer,
      serverNowMs: dbNow,
      operationId: opId,
      expired: false,
      replayed: !justInserted,
      terminal: true,
      status: 409,
    };
  }
  if (opV === done409BadVer) {
    const isCorrupt = curVer < 0;
    const isExhausted = curVer >= MAX_ASSET_VERSION;
    return {
      ok: false,
      error: isCorrupt
        ? "该资产版本元数据损坏（-1），为防止覆盖已被拒绝，请先排查修复数据库"
        : (isExhausted
          ? "该资产版本号已达安全上限，不可继续提交"
          : "该资产版本状态异常，已被永久拒绝"),
      currentState: curState,
      currentVersion: curVer,
      serverNowMs: dbNow,
      operationId: opId,
      versionConflict: false,
      versionCorrupt: isCorrupt,
      versionExhausted: isExhausted,
      replayed: !justInserted,
      terminal: true,
      status: 409,
    };
  }
  if (opV === done409Ver) {
    return {
      ok: false,
      error: "该资产状态已变更（版本冲突），为防止乱序覆盖已拒绝本次操作，请刷新最新状态后重试",
      currentState: curState,
      currentVersion: curVer,
      serverNowMs: dbNow,
      operationId: opId,
      versionConflict: true,
      versionCorrupt: false,
      versionExhausted: false,
      replayed: !justInserted,
      terminal: true,
      status: 409,
    };
  }
  if (opV !== pendingOp) {
    if (!canAdmitNew) {
      return {
        ok: false,
        error: "幂等操作 ID 必须包含有效首次创建时间 (prefix_<13位时间戳>_<随机串>)",
        currentState: curState,
        currentVersion: curVer,
        serverNowMs: dbNow,
        operationId: opId,
        terminal: true,
        status: 400,
      };
    }
    return { ok: false, error: "时间戳超出数据库时钟容差，请稍后重试", currentState: curState, currentVersion: curVer, serverNowMs: dbNow, operationId: opId, terminal: false, status: 503 };
  }
  const updChanges = Number((resList[updIdx] && resList[updIdx].meta && resList[updIdx].meta.changes) || 0);
  if (updChanges !== 1) return { ok: false, error: "资产不存在", currentState: null, currentVersion: curVer, serverNowMs: dbNow, operationId: opId, replayed: false, terminal: true, status: 404 };
  return { ok: true, state: nextState, currentState: nextState, currentVersion: curVer + 1, serverNowMs: dbNow, operationId: opId, replayed: false, terminal: true, status: 200 };
}

export async function reconcileDiscoveredAssets(db, source, items, isComplete = false, nowMs = Date.now()) {
  if (typeof source !== "string" || !/^[A-Za-z0-9_.-]{1,48}$/.test(source)) {
    throw new Error("invalid_asset_source");
  }
  if (!Array.isArray(items)) {
    throw new Error("invalid_items");
  }
  if (typeof isComplete !== "boolean") {
    throw new Error("invalid_is_complete");
  }
  const serverNow = Date.now();
  if (
    !Number.isSafeInteger(nowMs) ||
    nowMs < 1577836800000 ||
    nowMs >= 4102444800000 ||
    nowMs < serverNow - ASSET_SCAN_RETENTION_MS ||
    nowMs > serverNow + MAX_FUTURE_SKEW_MS
  ) {
    throw new Error("invalid_now_ms");
  }

  const MAX_ITEMS = 300;
  // 严格拒绝超限扫描（不截断、不写部分资产、不生成回执、不推进高水位），避免同时间戳前 300 项相同却尾项不同的假重放与永久停扫！
  if (items.length > MAX_ITEMS) {
    throw new Error("too_many_items");
  }

  // 严格原始类型校验并按 id 聚合去重（保留最后一条有效观测）；缺省/null 字段安全降级默认值，畸形类型计入 invalidCount 阻止误清理
  const hasOwn = Object.prototype.hasOwnProperty;
  const dedup = new Map();
  let invalidCount = 0;
  for (const it of items) {
    if (!it || typeof it !== "object" || Array.isArray(it)) { invalidCount++; continue; }
    const nativeId = typeof it.native_id === "string" ? it.native_id.trim() : "";
    if (!nativeId || !/^[a-zA-Z0-9@._:/#\\-]{1,96}$/.test(nativeId)) { invalidCount++; continue; }

    let kind = 3;
    let hasKind = 0;
    if (hasOwn.call(it, "kind") && it.kind !== undefined && it.kind !== null) {
      if (typeof it.kind !== "number" || !Number.isInteger(it.kind) || it.kind < 1 || it.kind > 99) {
        invalidCount++;
        continue;
      }
      kind = it.kind;
      hasKind = 1;
    }

    let age = 0;
    if (hasOwn.call(it, "age_s") && it.age_s !== undefined && it.age_s !== null) {
      if (typeof it.age_s !== "number" || !Number.isFinite(it.age_s) || it.age_s < 0) {
        invalidCount++;
        continue;
      }
      age = Math.min(86400 * 3650, Math.floor(it.age_s));
    }

    let st = "ok";
    if (hasOwn.call(it, "state") && it.state !== undefined && it.state !== null) {
      if (typeof it.state !== "string" || it.state.length > 32) {
        invalidCount++;
        continue;
      }
      st = it.state.trim().slice(0, 24) || "ok";
    }

    const id = `${source}:${nativeId}`;
    dedup.set(id, { id, nativeId, kind, hasKind, metaJson: JSON.stringify({ st, age }) });
  }

  const canSweep = isComplete === true && invalidCount === 0;
  const rows = Array.from(dedup.values()).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  // 零表结构迁移的单调高水位设计（复用既有 ck_meta，100% 兼容存量与新建 D1）：
  // - asset_wm:<source> 记录该来源已提交的最新单调高水位（无记录时自动取该来源已有资产可信 MAX(last_seen_at)）；
  // - 仅当 nowMs 落在 24h 可信接收窗内且严格大于当前高水位时，才写入待执行令牌 P:<sig> 并执行本批全部原子写入与失联统计；
  // - 任何早于或等于高水位的迟到旧包直接返回 stale:true（0 写入），绝不误恢复离线资产、不误增缺失计数、不污染认领状态；
  // - 同 source+nowMs 同摘要重放直接返回 replayed:true（0 写入）；同 source+nowMs 冲突载荷触发主键冲突原子回滚抛 reconcile_replay_conflict！
  const scanKey = `asset_scan:${source}:${nowMs}`;
  const scanPrefix = `asset_scan:${source}:`;
  const scanPrefixEnd = `asset_scan:${source};`;
  const wmKey = `asset_wm:${source}`;
  const scanSig = await sha256HexShort(
    `${source}\n${nowMs}\n${isComplete ? 1 : 0}\n${canSweep ? 1 : 0}\n${invalidCount}\n` +
    rows.map((r) => `${r.id}\t${r.hasKind ? r.kind : "-"}\t${r.metaJson}`).join("\n")
  );
  // 与 claimAssetAtomic 保持一致：每次扫描事务生成独立随机 txNonce，
  // 所有写入守卫仅认可本次合法准入生成的 P:<txNonce>:<scanSig>，杜绝残留 P: 令牌绕过水位准入！
  const scanTxNonce = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  const pendingVal = `P:${scanTxNonce}:${scanSig}`;
  const doneVal = `D:${scanSig}`;

  const DB_NOW_MS = "CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)";
  const DB_MAX_WM = `(${DB_NOW_MS} + ${MAX_FUTURE_SKEW_MS + DB_CLOCK_SKEW_MARGIN_MS})`;
  const DB_MIN_ACCEPT_MS = `(${DB_NOW_MS} - ${ASSET_SCAN_RETENTION_MS})`;
  const DB_CLEANUP_BEFORE_MS = `(${DB_NOW_MS} - ${ASSET_SCAN_RETENTION_MS + ASSET_SCAN_CLEANUP_GRACE_MS})`;
  const IN_DB_WINDOW = `(? >= ${DB_MIN_ACCEPT_MS} AND ? <= ${DB_MAX_WM})`;
  const HAS_PENDING_TOKEN = "EXISTS (SELECT 1 FROM ck_meta WHERE k = ? AND v = ?)";
  const STORED_WM_EXPR = `COALESCE((SELECT CASE WHEN ${safeMsCond("v", DB_MAX_WM)} THEN CAST(v AS INTEGER) ELSE 0 END FROM ck_meta WHERE k = ?), 0)`;
  const MAX_SEEN_EXPR = `COALESCE((SELECT MAX(last_seen_at) FROM ck_asset WHERE source = ? AND last_seen_at > 0 AND last_seen_at <= ${DB_MAX_WM}), 0)`;
  // 高水位键缺失或被污染时，同时从该来源已提交的 D:<64位hex> 回执键恢复最大已完成扫描时间戳（精确前缀 + 严格 13 位无 NUL 数字后缀）
  const RCPT_SUFFIX = "substr(m.k, length(?) + 1)";
  const MAX_RCPT_EXPR =
    `COALESCE((SELECT MAX(CAST(${RCPT_SUFFIX} AS INTEGER)) FROM ck_meta m ` +
    `WHERE m.k >= ? AND m.k < ? AND typeof(m.k) = 'text' AND instr(m.k, char(0)) = 0 ` +
    `AND typeof(m.v) = 'text' AND instr(m.v, char(0)) = 0 AND length(CAST(m.v AS BLOB)) = 66 AND substr(m.v, 1, 2) = 'D:' AND substr(m.v, 3) NOT GLOB '*[^0-9a-f]*' ` +
    `AND length(CAST(${RCPT_SUFFIX} AS BLOB)) = 13 AND ${RCPT_SUFFIX} NOT GLOB '*[^0-9]*' ` +
    `AND CAST(${RCPT_SUFFIX} AS INTEGER) > 0 AND CAST(${RCPT_SUFFIX} AS INTEGER) <= ${DB_MAX_WM} AND CAST(CAST(${RCPT_SUFFIX} AS INTEGER) AS TEXT) = ${RCPT_SUFFIX}), 0)`;
  const EFF_SRC_WM = `MAX(${STORED_WM_EXPR}, ${MAX_SEEN_EXPR}, ${MAX_RCPT_EXPR})`;
  const effWmBinds = [wmKey, source, scanPrefix, scanPrefix, scanPrefixEnd, scanPrefix, scanPrefix, scanPrefix, scanPrefix, scanPrefix, scanPrefix];

  // 每 12 行合并为 1 条带待执行令牌守卫的条件多行 UPSERT（12*6+2 = 74 参数 <= D1 100 参数上限）；
  // 凡扫描导致资产状态变更（suspected_offline -> claimed）或清零非零 miss_count，均先在同一事务内按同一 pendingVal 守卫原子递增 asset_ver:<id>，
  // 杜绝旧版本延迟人工操作（claim/ignore）跨状态或跨缺失计数乱序覆盖！
  const recoverVerStmts = [];
  const upsertStmts = [];
  const ROWS_PER_SQL = 12;
  const VER_BUMP_UPSERT =
    "ON CONFLICT(k) DO UPDATE SET " +
    `v = CASE WHEN ${safeVerExpr("ck_meta.v")} >= 0 AND ${safeVerExpr("ck_meta.v")} < ${MAX_ASSET_VERSION} THEN CAST(${safeVerExpr("ck_meta.v")} + 1 AS TEXT) ELSE ck_meta.v END, ` +
    "updated_at = excluded.updated_at";
  for (let i = 0; i < rows.length; i += ROWS_PER_SQL) {
    const grp = rows.slice(i, i + ROWS_PER_SQL);
    const idPlaceholders = grp.map(() => "(?)").join(", ");
    const idBinds = grp.map((r) => r.id);
    idBinds.push(scanKey, pendingVal);
    recoverVerStmts.push(
      db.prepare(
        `WITH ids(id) AS (VALUES ${idPlaceholders}) ` +
        `INSERT INTO ck_meta (k, v, updated_at) ` +
        `SELECT 'asset_ver:' || a.id, '1', ${DB_NOW_MS} FROM ck_asset a JOIN ids ON ids.id = a.id ` +
        `WHERE (a.state = 'suspected_offline' OR COALESCE(a.miss_count, 0) > 0) AND ${HAS_PENDING_TOKEN} ` +
        VER_BUMP_UPSERT
      ).bind(...idBinds)
    );
    const placeholders = grp.map(() => "(?, ?, ?, ?, ?, ?)").join(", ");
    const binds = [];
    for (const r of grp) binds.push(r.id, source, r.nativeId, r.kind, nowMs, r.metaJson);
    binds.push(scanKey, pendingVal);
    const sql =
      "WITH vals(id, source, native_id, kind, last_seen_at, meta_json) AS (VALUES " + placeholders + ") " +
      "INSERT INTO ck_asset (id, source, native_id, kind, product_id, state, miss_count, last_seen_at, meta_json) " +
      `SELECT id, source, native_id, kind, '', 'unclaimed', 0, last_seen_at, meta_json FROM vals WHERE ${HAS_PENDING_TOKEN} ` +
      "ON CONFLICT(id) DO UPDATE SET " +
      "state = CASE WHEN ck_asset.state = 'suspected_offline' THEN 'claimed' ELSE ck_asset.state END, " +
      "miss_count = 0, " +
      "last_seen_at = excluded.last_seen_at, " +
      "meta_json = excluded.meta_json";
    upsertStmts.push(db.prepare(sql).bind(...binds));
  }

  // 失联清理单事务原子 SQL：
  // 1) 凡本轮完整扫描实际递增 miss_count（包括第 1、2 次缺失及第 3 次转 suspected_offline）的 claimed 资产，
  //    均在同一事务内以同一 pendingVal 守卫先原子递增 asset_ver:<id>，彻底阻断延迟旧版本认领清零最新 miss_count！
  // 2) 严格要求 nowMs > 认领时间边界。
  const HEAL_SEEN = `(CASE WHEN last_seen_at IS NOT NULL AND last_seen_at > 0 AND last_seen_at <= ${DB_MAX_WM} THEN last_seen_at ELSE 0 END)`;
  const UNSEEN_COND = `(COALESCE(last_seen_at, 0) < ? OR last_seen_at > ${DB_MAX_WM})`;
  const CLAIM_META_EXPR = `COALESCE((SELECT CASE WHEN ${safeMsCond("m.v", DB_MAX_WM)} THEN CAST(m.v AS INTEGER) ELSE 0 END FROM ck_meta m WHERE m.k = 'asset_claim_at:' || ck_asset.id), 0)`;
  const CLAIM_EVENT_EXPR = `COALESCE((SELECT MAX(e.ts) FROM ck_event e WHERE e.ref_id = ck_asset.id AND e.type = 'claim_asset' AND e.to_state = 'claimed' AND e.ts > 0 AND e.ts <= ${DB_MAX_WM}), 0)`;
  const CLAIM_AT_EXPR = `MAX(${CLAIM_META_EXPR}, ${CLAIM_EVENT_EXPR})`;
  const sweepStmts = canSweep ? [
    db.prepare(
      `INSERT INTO ck_meta (k, v, updated_at) ` +
      `SELECT 'asset_ver:' || ck_asset.id, '1', ${DB_NOW_MS} FROM ck_asset ` +
      `WHERE ${HAS_PENDING_TOKEN} AND source = ? AND state = 'claimed' AND ${UNSEEN_COND} AND ? > ${CLAIM_AT_EXPR} ` +
      VER_BUMP_UPSERT
    ).bind(scanKey, pendingVal, source, nowMs, nowMs),
    db.prepare(
      `UPDATE ck_asset SET miss_count = COALESCE(miss_count, 0) + 1, state = 'suspected_offline', last_seen_at = ${HEAL_SEEN} ` +
      `WHERE ${HAS_PENDING_TOKEN} AND source = ? AND state = 'claimed' AND ${UNSEEN_COND} AND ? > ${CLAIM_AT_EXPR} AND COALESCE(miss_count, 0) + 1 >= 3`
    ).bind(scanKey, pendingVal, source, nowMs, nowMs),
    db.prepare(
      `UPDATE ck_asset SET miss_count = COALESCE(miss_count, 0) + 1, last_seen_at = ${HEAL_SEEN} ` +
      `WHERE ${HAS_PENDING_TOKEN} AND source = ? AND state = 'claimed' AND ${UNSEEN_COND} AND ? > ${CLAIM_AT_EXPR}`
    ).bind(scanKey, pendingVal, source, nowMs, nowMs),
  ] : [];

  const mkCountStmt = () => db.prepare("SELECT COUNT(*) AS total FROM ck_asset WHERE source = ?").bind(source);
  const readTotal = (res) => Number((res && res.results && res.results[0] && res.results[0].total) || 0);

  // 组装唯一 1 次全原子 db.batch 事务：
  // [0] 事务内【唯一一次】接收窗与高水位联合准入：同时检查 IN_DB_WINDOW 且 nowMs > EFF_SRC_WM（含已提交 D: 回执恢复），通过则插入 P:<txNonce>:<sig>；
  // [1] 读回 scanKey 当前值与当前高水位，精确区分新受理 / 同摘要重放 / 迟到 stale / 超窗 invalid_now_ms；
  // [2] 冲突断言（不重读时钟）：若 scanKey 已存在但 v 既非 P:<txNonce>:<sig> 也非 D:<sig>，触发主键冲突原子回滚抛 reconcile_replay_conflict；
  // [3..] 仅在持有 P:<txNonce>:<sig> 令牌时执行版本递增 / UPSERT / sweep / 推进高水位 / 清理超 24h5m 过期摘要 / 翻转 D:<sig>（stale 与 replayed 严格 0 写入！）。
  const batch = [
    db.prepare(
      `INSERT OR IGNORE INTO ck_meta (k, v, updated_at) SELECT ?, ?, ${DB_NOW_MS} WHERE ${IN_DB_WINDOW} AND ? > ${EFF_SRC_WM}`
    ).bind(scanKey, pendingVal, nowMs, nowMs, nowMs, ...effWmBinds),
    db.prepare(
      `SELECT (SELECT v FROM ck_meta WHERE k = ?) AS scan_v, ${EFF_SRC_WM} AS eff_wm`
    ).bind(scanKey, ...effWmBinds),
    db.prepare(
      "INSERT INTO ck_meta (k, v, updated_at) SELECT ?, ?, 0 FROM ck_meta WHERE k = ? AND v != ? AND v != ?"
    ).bind(scanKey, pendingVal, scanKey, pendingVal, doneVal),
  ];
  const admitIdx = 1;

  let beforeIdx = -1, afterIdx = -1, sweepOffIdx = -1;
  if (upsertStmts.length > 0) {
    beforeIdx = batch.length;
    batch.push(mkCountStmt());
    for (const s of recoverVerStmts) batch.push(s);
    for (const s of upsertStmts) batch.push(s);
    afterIdx = batch.length;
    batch.push(mkCountStmt());
  }
  if (sweepStmts.length > 0) {
    sweepOffIdx = batch.length + 1; // sweepStmts[0] 递增 asset_ver，sweepStmts[1] 为真正的 UPDATE suspected_offline
    for (const s of sweepStmts) batch.push(s);
  }
  // 仅当持有 P:<sig> 令牌时以严格 13 位纯数字文本单调推进 source 高水位、清理超过 24h5m 的过期扫描摘要、并将令牌原子翻转为 D:<sig>
  const nowMsText = String(nowMs);
  batch.push(
    db.prepare(
      `INSERT INTO ck_meta (k, v, updated_at) SELECT ?, ?, ${DB_NOW_MS} WHERE ${HAS_PENDING_TOKEN} ` +
      "ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at"
    ).bind(wmKey, nowMsText, scanKey, pendingVal),
    db.prepare(
      `DELETE FROM ck_meta WHERE ${HAS_PENDING_TOKEN} AND k >= 'asset_scan:' AND k < 'asset_scan;' AND updated_at < ${DB_CLEANUP_BEFORE_MS}`
    ).bind(scanKey, pendingVal)
  );
  const doneIdx = batch.length;
  batch.push(db.prepare("UPDATE ck_meta SET v = ? WHERE k = ? AND v = ?").bind(doneVal, scanKey, pendingVal));

  let resList;
  try {
    resList = await db.batch(batch);
  } catch (e) {
    const msg = String((e && e.message) || e) + " " + String((e && e.cause && e.cause.message) || "");
    if (/UNIQUE constraint failed:\s*ck_meta\.k|PRIMARY KEY constraint failed/i.test(msg)) {
      throw new Error("reconcile_replay_conflict");
    }
    throw e;
  }

  const admitRow = resList && resList[admitIdx] && resList[admitIdx].results && resList[admitIdx].results[0];
  const scanV = admitRow ? admitRow.scan_v : null;
  const effWm = Number((admitRow && admitRow.eff_wm) || 0);

  if (scanV === null || scanV === undefined) {
    if (nowMs <= effWm) {
      return {
        seen: dedup.size,
        newCount: 0,
        offlineFlagged: 0,
        replayed: false,
        stale: true,
        complete: false,
        invalidCount,
        truncated: false,
      };
    }
    throw new Error("invalid_now_ms");
  }

  const doneChanges = Number((resList[doneIdx] && resList[doneIdx].meta && resList[doneIdx].meta.changes) || 0);
  const replayed = doneChanges === 0;
  const newCount = (!replayed && beforeIdx >= 0 && afterIdx >= 0)
    ? Math.max(0, readTotal(resList[afterIdx]) - readTotal(resList[beforeIdx]))
    : 0;
  const offlineFlagged = (!replayed && sweepOffIdx >= 0)
    ? Number((resList[sweepOffIdx] && resList[sweepOffIdx].meta && resList[sweepOffIdx].meta.changes) || 0)
    : 0;

  return {
    seen: dedup.size,
    newCount,
    offlineFlagged,
    replayed,
    stale: false,
    complete: replayed ? false : canSweep,
    invalidCount,
    truncated: false,
  };
}

export async function updateProductTierChecked(db, { productId, tier, actor, nowMs = Date.now() }) {
  if (!["S+", "S", "A", "B"].includes(tier)) return { ok: false, error: "无效潜力档位" };
  const cur = await db.prepare("SELECT * FROM ck_product WHERE id = ?").bind(productId).first();
  if (!cur) return { ok: false, error: "产品不存在" };
  const nextReviewBy = nowMs + 30 * 86400 * 1000, cap = TIER_CAPS[tier];
  const upd = (cap && cur.tier !== tier)
    ? await db.prepare("UPDATE ck_product SET tier = ?, review_by = ?, updated_at = ? WHERE id = ? AND (SELECT COUNT(*) FROM ck_product WHERE enabled = 1 AND tier = ? AND id != ?) < ?").bind(tier, nextReviewBy, nowMs, productId, tier, productId, cap).run()
    : await db.prepare("UPDATE ck_product SET tier = ?, review_by = ?, updated_at = ? WHERE id = ?").bind(tier, nextReviewBy, nowMs, productId).run();
  if (!upd || !upd.meta || Number(upd.meta.changes || 0) !== 1) return { ok: false, error: `全站 ${tier} 档位已达硬上限（最多 ${cap} 个），请先调低其他产品再升档` };
  await db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, ?, 'product_tier_updated', ?, ?, ?, 'owner_review', '{}')").bind(nowMs, actor, productId, cur.tier, tier).run();
  return { ok: true, tier, reviewBy: nextReviewBy };
}
