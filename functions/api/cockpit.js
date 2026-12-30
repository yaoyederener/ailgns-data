// 🧭 AiLGNS 站长每日一步步作战台主 API（/api/cockpit）
import {
  isAllowedCockpitHost,
  isAllowedCockpitOrigin,
  isCockpitKeyAuthConfigured,
  verifyCockpitAdminKey,
  issueCockpitSessionCookie,
  clearCockpitSessionCookie,
  hasCockpitSessionCookie,
  revokeCockpitSession,
  verifyCockpitHumanAuth,
  loginIpScope,
  reserveLoginAttempt,
  recordLoginFailureAudit,
  clearLoginFailures,
  jsonNoStore,
} from "../../lib/cockpit-auth.js";
import { loadCockpitSnapshot, updateProductTierChecked, ensureDailyPlanFrozen, setMeta, getMetaMap, claimAssetAtomic } from "../../lib/cockpit-db.js";
import { applyReadFreshness, isStepTargetSatisfied, isTerminalStepStatus, planDateBj, DEFAULT_REVENUE_K_USD } from "../../lib/cockpit-core.js";
import { readRescueGasWallets } from "../../lib/rescue-wallets.js";
import { TODO } from "../../lib/todo.js";

const MAX_POST_BYTES = 65536;

function isJsonContentType(request) {
  const ct = String(request.headers.get("content-type") || "").toLowerCase();
  return ct === "application/json" || ct.startsWith("application/json;");
}

// 严格按 UTF-8 真实字节流式上限读取请求体：先预检 Content-Length，再边读边累计 Uint8Array.byteLength，超 64 KiB 立即中断并返回 413
async function readBoundedUtf8Body(request, maxBytes = MAX_POST_BYTES) {
  const clRaw = String(request.headers.get("content-length") || "").trim();
  if (clRaw) {
    if (!/^\d+$/.test(clRaw)) return { ok: false, status: 400, error: "Content-Length 非法" };
    if (Number(clRaw) > maxBytes) return { ok: false, status: 413, error: "请求体过大" };
  }
  if (request.body && typeof request.body.getReader === "function") {
    const reader = request.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        const val = part.value instanceof Uint8Array ? part.value : new Uint8Array(part.value);
        total += val.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch (e) {}
          return { ok: false, status: 413, error: "请求体过大" };
        }
        chunks.push(val);
      }
    } catch (e) {
      return { ok: false, status: 400, error: "请求体读取失败" };
    }
    const merged = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { merged.set(c, off); off += c.byteLength; }
    try {
      return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(merged) };
    } catch (e) {
      return { ok: false, status: 400, error: "请求体非合法 UTF-8 编码" };
    }
  }
  try {
    const ab = await request.arrayBuffer();
    if (ab.byteLength > maxBytes) return { ok: false, status: 413, error: "请求体过大" };
    return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(ab)) };
  } catch (e) {
    return { ok: false, status: 400, error: "请求体读取失败" };
  }
}

async function requireCockpitAuth(request, env, needOrigin = false) {
  if (!isAllowedCockpitHost(request)) return { ok: false, resp: jsonNoStore({ ok: false, error: "请通过官方主域名 https://ailgns.dev 访问作战台" }, 403) };
  if (needOrigin && !isAllowedCockpitOrigin(request)) return { ok: false, resp: jsonNoStore({ ok: false, error: "非法请求来源（Origin 校验失败）" }, 403) };
  if (!env || !env.COCKPIT_DB) return { ok: false, resp: jsonNoStore({ ok: false, error: "COCKPIT_DB 未绑定" }, 503) };
  const auth = await verifyCockpitHumanAuth(request, env);
  if (!auth.ok) {
    const extra = hasCockpitSessionCookie(request) ? { "set-cookie": clearCockpitSessionCookie() } : {};
    return {
      ok: false,
      resp: jsonNoStore(
        { ok: false, authRequired: true, error: "请输入作战台专属 Key 登录", reason: auth.reason },
        401,
        extra
      ),
    };
  }
  return { ok: true, auth };
}

export async function onRequestGet({ request, env }) {
  const check = await requireCockpitAuth(request, env, false);
  if (!check.ok) return check.resp;
  const [snap, rescueWallets] = await Promise.all([
    loadCockpitSnapshot(env.COCKPIT_DB, Date.now()),
    readRescueGasWallets(2400).catch(() => null),
  ]);
  const reclaimedSet = new Set((snap.backlog || []).map((b) => b.legacy_id).filter(Boolean));
  const legacyItems = (TODO.items || []).map((x) => ({ id: String(x.id || ""), title: String(x.t || ""), st: String(x.st || ""), note: String(x.d || "").slice(0, 140), reclaimed: reclaimedSet.has(String(x.id || "")) }));
  return jsonNoStore(Object.assign({}, snap, { ownerEmail: check.auth.email, legacyUpdated: String(TODO.updated || ""), legacyTodo: legacyItems, rescueWallets }), 200);
}

export async function onRequestPost({ request, env }) {
  if (!isAllowedCockpitHost(request)) return jsonNoStore({ ok: false, error: "请通过官方主域名 https://ailgns.dev 访问作战台" }, 403);
  if (!isAllowedCockpitOrigin(request)) return jsonNoStore({ ok: false, error: "非法请求来源（Origin 校验失败）" }, 403);
  if (!isJsonContentType(request)) return jsonNoStore({ ok: false, error: "仅接受 application/json 请求" }, 415);
  if (!env || !env.COCKPIT_DB) return jsonNoStore({ ok: false, error: "COCKPIT_DB 未绑定" }, 503);

  const readRes = await readBoundedUtf8Body(request, MAX_POST_BYTES);
  if (!readRes.ok) return jsonNoStore({ ok: false, error: readRes.error }, readRes.status);
  let body;
  try { body = JSON.parse(readRes.text); } catch (e) { return jsonNoStore({ ok: false, error: "请求体非合法 JSON" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return jsonNoStore({ ok: false, error: "请求参数为空" }, 400);
  if (typeof body.action !== "string" || !body.action.trim()) return jsonNoStore({ ok: false, error: "请求动作参数无效" }, 400);

  const action = body.action.trim();
  const db = env.COCKPIT_DB;

  if (action === "logout") {
    const curAuth = await verifyCockpitHumanAuth(request, env);
    if (curAuth.ok && curAuth.jti) {
      try { await revokeCockpitSession(db, curAuth.jti, curAuth.exp); } catch (e) {}
    }
    return jsonNoStore({ ok: true, loggedOut: true }, 200, { "set-cookie": clearCockpitSessionCookie() });
  }

  if (action === "login") {
    if (!isCockpitKeyAuthConfigured(env)) {
      return jsonNoStore({ ok: false, error: "作战台专属 Key 尚未在服务端配置完成，请稍后重试" }, 503);
    }
    const keyTrimmed = typeof body.key === "string" ? body.key.trim() : "";
    if (keyTrimmed.length < 16 || keyTrimmed.length > 256) {
      return jsonNoStore({ ok: false, authRequired: true, error: "专属 Key 格式不正确，请完整复制 1Password 中的作战台专属口令" }, 400);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const { scope: ipScope, tag: ipTag } = await loginIpScope(request);
    const rl = await reserveLoginAttempt(db, ipScope, nowSec);
    if (!rl.ok) {
      return jsonNoStore(
        { ok: false, authRequired: true, error: "当前网络错误尝试次数过多，请 10 分钟后再试", retryAfterSec: rl.retryAfterSec },
        429,
        { "retry-after": String(rl.retryAfterSec) }
      );
    }
    const vKey = await verifyCockpitAdminKey(keyTrimmed, env);
    if (!vKey.ok) {
      if (!rl.globalSaturated) {
        try { await recordLoginFailureAudit(db, ipTag, nowSec); } catch (e) {}
      }
      return jsonNoStore(
        { ok: false, authRequired: true, error: "专属 Key 不正确，请核对 1Password 中的作战台专属口令后重试" },
        401
      );
    }
    const issued = await issueCockpitSessionCookie(env, nowSec);
    try { await clearLoginFailures(db, ipScope, rl.attemptNonce, issued.email, ipTag, nowSec); } catch (e) {}
    return jsonNoStore(
      { ok: true, loggedIn: true, ownerEmail: issued.email, exp: issued.exp },
      200,
      { "set-cookie": issued.cookie }
    );
  }

  const check = await requireCockpitAuth(request, env, true);
  if (!check.ok) return check.resp;
  const actor = check.auth.email, nowMs = Date.now();

  if (action === "refresh_now") {
    const meta = await getMetaMap(db);
    if (nowMs - Number((meta.last_manual_tick_at && meta.last_manual_tick_at.v) || 0) < 15000) return jsonNoStore({ ok: false, error: "刷新太频繁，请 15 秒后再试" }, 429);
    if (!env.COCKPIT_SVC) return jsonNoStore({ ok: false, error: "评估服务绑定未就绪" }, 503);
    await setMeta(db, "last_manual_tick_at", String(nowMs), nowMs);
    const r = await env.COCKPIT_SVC.fetch("https://cockpit-internal/internal/tick", { method: "POST" });
    return jsonNoStore({ ok: r.ok, tick: await r.json().catch(() => ({})) }, r.ok ? 200 : 502);
  }

  if (action === "start_step") {
    const step = await db.prepare("SELECT * FROM ck_step WHERE id = ?").bind(String(body.stepId || "").trim()).first();
    if (!step) return jsonNoStore({ ok: false, error: "步骤不存在" }, 404);
    if (isTerminalStepStatus(step.status)) return jsonNoStore({ ok: true, status: step.status, alreadyTerminal: true }, 200);
    if (step.status === "doing") return jsonNoStore({ ok: true, status: "doing", changed: 0 }, 200);
    const upd = await db.prepare("UPDATE ck_step SET status = 'doing', ver = ver + 1, updated_at = ? WHERE id = ? AND ver = ? AND status IN ('open','snoozed','verifying')").bind(nowMs, step.id, step.ver).run();
    if (!upd || !upd.meta || Number(upd.meta.changes || 0) !== 1) return jsonNoStore({ ok: false, error: "步骤状态刚刚被其他设备修改，请刷新" }, 409);
    await db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, ?, 'step_started', ?, ?, 'doing', 'owner_start', '{}')").bind(nowMs, actor, step.id, step.status).run();
    return jsonNoStore({ ok: true, changed: 1, status: "doing" }, 200);
  }

  if (action === "verify_step") {
    const stepId = String(body.stepId || "").trim();
    if (!stepId) return jsonNoStore({ ok: false, error: "缺少 stepId" }, 400);
    if (!env.COCKPIT_SVC) return jsonNoStore({ ok: false, error: "评估服务绑定未就绪" }, 503);
    const r = await env.COCKPIT_SVC.fetch("https://cockpit-internal/internal/verify-step", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stepId }) });
    return jsonNoStore(await r.json().catch(() => ({ ok: false, error: "核验响应解析失败" })), r.status);
  }

  if (action === "manual_done") {
    const step = await db.prepare("SELECT * FROM ck_step WHERE id = ?").bind(String(body.stepId || "").trim()).first();
    if (!step) return jsonNoStore({ ok: false, error: "步骤不存在" }, 404);
    if (isTerminalStepStatus(step.status)) return jsonNoStore({ ok: true, status: step.status, alreadyDone: step.status === "done" }, 200);
    if (step.verify_mode !== "manual" || step.signal_id || Number(step.owes_user || 0) === 1) return jsonNoStore({ ok: false, error: "资金或系统监控步骤禁止人工盲点完成，请通过实时核验闭环" }, 403);
    const note = String(body.note || "").trim().slice(0, 200), nextAction = String(body.nextAction || "").trim().slice(0, 120);
    const ev = JSON.stringify({ manualNote: note || "站长人工确认完成", nextAction });
    const upd = await db.prepare("UPDATE ck_step SET status = 'done', evidence_json = ?, ver = ver + 1, updated_at = ?, done_at = ? WHERE id = ? AND ver = ? AND status IN ('open','doing','verifying','snoozed')").bind(ev, nowMs, nowMs, step.id, step.ver).run();
    if (!upd || !upd.meta || Number(upd.meta.changes || 0) !== 1) return jsonNoStore({ ok: false, error: "步骤状态刚刚已变更，请刷新确认" }, 409);
    const followStmts = [db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, ?, 'manual_done', ?, ?, 'done', 'owner_confirm', ?)").bind(nowMs, actor, step.id, step.status, ev)];
    let target = {};
    try { target = JSON.parse(step.target_json || "{}"); } catch (e) {}
    if (target.backlogId) followStmts.push(db.prepare("UPDATE ck_backlog SET status = 'done', updated_at = ? WHERE id = ?").bind(nowMs, target.backlogId));
    if (step.lane === "strategic" && nextAction) {
      followStmts.push(db.prepare("INSERT INTO ck_backlog (id, legacy_id, product_id, title, action_hint, deadline_at, lane, status, created_at, updated_at) VALUES (?, NULL, ?, ?, '', ?, 'strategic', 'queued', ?, ?)").bind(`strat-${step.product_id}-${nowMs}`, step.product_id, nextAction, nowMs + 7 * 86400 * 1000, nowMs, nowMs));
    }
    await db.batch(followStmts);
    return jsonNoStore({ ok: true, status: "done" }, 200);
  }

  if (action === "confirm_shadow") {
    if (typeof body.agree !== "boolean") return jsonNoStore({ ok: false, error: "参数 agree 必须为显式布尔值" }, 400);
    const step = await db.prepare("SELECT * FROM ck_step WHERE id = ?").bind(String(body.stepId || "").trim()).first();
    if (!step) return jsonNoStore({ ok: false, error: "步骤不存在" }, 404);
    if (step.verify_mode !== "shadow" || !step.signal_id) return jsonNoStore({ ok: false, error: "该步骤不在影子观察模式" }, 400);
    if (isTerminalStepStatus(step.status)) return jsonNoStore({ ok: true, status: step.status, alreadyTerminal: true }, 200);
    if (!body.agree) {
      await db.batch([
        db.prepare("UPDATE ck_signal SET shadow_ok_days = 0, shadow_batches = 0 WHERE id = ?").bind(step.signal_id),
        db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, ?, 'shadow_mismatch_flagged', ?, ?, ?, 'owner_reported_mismatch', '{}')").bind(nowMs, actor, step.id, step.status, step.status),
      ]);
      return jsonNoStore({ ok: true, flagged: true, message: "已记录偏差并重置该信号的影子观察期" }, 200);
    }
    const sigRow = await db.prepare("SELECT * FROM ck_signal WHERE id = ?").bind(step.signal_id).first();
    const check = isStepTargetSatisfied(step, applyReadFreshness(sigRow, nowMs));
    if (!check.ok) return jsonNoStore({ ok: false, error: "当前实时观测尚未满足结案条件（" + check.reason + "），不可关闭", checkReason: check.reason }, 409);
    const evidence = JSON.stringify({ shadowVerifiedBy: actor, at: nowMs, reason: check.reason, signalEvalAt: sigRow ? sigRow.evaluated_at : 0 });
    const upd = await db.prepare("UPDATE ck_step SET status = 'done', evidence_json = ?, ver = ver + 1, updated_at = ?, done_at = ? WHERE id = ? AND ver = ? AND status IN ('open','doing','verifying','snoozed')").bind(evidence, nowMs, nowMs, step.id, step.ver).run();
    if (!upd || !upd.meta || Number(upd.meta.changes || 0) !== 1) return jsonNoStore({ ok: false, error: "步骤状态刚刚已变更，请刷新确认" }, 409);
    await db.batch([
      db.prepare("UPDATE ck_signal SET shadow_batches = shadow_batches + 1 WHERE id = ?").bind(step.signal_id),
      db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, ?, 'shadow_confirmed_done', ?, ?, 'done', ?, ?)").bind(nowMs, actor, step.id, step.status, check.reason, evidence),
    ]);
    return jsonNoStore({ ok: true, status: "done" }, 200);
  }

  if (action === "reconcile_close") {
    const proofNote = String(body.proofNote || "").trim().slice(0, 240);
    if (proofNote.length < 8) return jsonNoStore({ ok: false, error: "历史/截断对账结案必须填写至少 8 字凭证说明（如交易哈希或对账结论）" }, 400);
    const step = await db.prepare("SELECT * FROM ck_step WHERE id = ?").bind(String(body.stepId || "").trim()).first();
    if (!step || !step.signal_id) return jsonNoStore({ ok: false, error: "步骤不存在" }, 404);
    if (isTerminalStepStatus(step.status)) return jsonNoStore({ ok: true, status: step.status, alreadyTerminal: true }, 200);
    const sigRow = await db.prepare("SELECT * FROM ck_signal WHERE id = ?").bind(step.signal_id).first();
    const freshSig = applyReadFreshness(sigRow, nowMs);
    if (!freshSig || freshSig.effective_status !== "OK") return jsonNoStore({ ok: false, error: "当前信号尚未恢复新鲜 OK，严禁走历史对账结案" }, 409);
    const check = isStepTargetSatisfied(step, freshSig);
    const allowedFallback = !check.ok && (String(check.reason || "").startsWith("pool_day_mismatch:") || check.reason === "upstream_truncated");
    if (!check.ok && !allowedFallback) return jsonNoStore({ ok: false, error: "当前步骤不满足历史/截断兜底结案条件（" + check.reason + "）" }, 409);
    const evidence = JSON.stringify({ reconciledBy: actor, at: nowMs, proofNote, priorReason: check.reason, signalEvalAt: sigRow ? sigRow.evaluated_at : 0 });
    const upd = await db.prepare("UPDATE ck_step SET status = 'done', evidence_json = ?, ver = ver + 1, updated_at = ?, done_at = ? WHERE id = ? AND ver = ? AND status IN ('open','doing','verifying','snoozed')").bind(evidence, nowMs, nowMs, step.id, step.ver).run();
    if (!upd || !upd.meta || Number(upd.meta.changes || 0) !== 1) return jsonNoStore({ ok: false, error: "步骤状态刚刚已变更，请刷新确认" }, 409);
    await db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, ?, 'reconcile_closed_by_owner', ?, ?, 'done', ?, ?)").bind(nowMs, actor, step.id, step.status, check.reason, evidence).run();
    return jsonNoStore({ ok: true, status: "done" }, 200);
  }

  if (action === "ack_p0") {
    const step = await db.prepare("SELECT * FROM ck_step WHERE id = ?").bind(String(body.stepId || "").trim()).first();
    if (!step || step.lane !== "p0" || !step.signal_id) return jsonNoStore({ ok: false, error: "P0 步骤不存在" }, 404);
    if (isTerminalStepStatus(step.status)) return jsonNoStore({ ok: false, error: "该 P0 步骤已结案" }, 409);
    await db.batch([
      db.prepare("UPDATE ck_signal SET acked_episode = ?, acked_at = ? WHERE id = ?").bind(step.episode, nowMs, step.signal_id),
      db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, ?, 'p0_acked', ?, ?, ?, 'owner_ack_mute_15m', '{}')").bind(nowMs, actor, step.id, step.status, step.status),
    ]);
    return jsonNoStore({ ok: true, ackedAt: nowMs, muteMin: 15 }, 200);
  }

  if (action === "snooze_step") {
    const hours = Math.max(1, Math.min(24, Number(body.hours || 4)));
    const step = await db.prepare("SELECT * FROM ck_step WHERE id = ?").bind(String(body.stepId || "").trim()).first();
    if (!step) return jsonNoStore({ ok: false, error: "步骤不存在" }, 404);
    if (isTerminalStepStatus(step.status)) return jsonNoStore({ ok: false, error: "已完成或已结束的步骤不可延后" }, 409);
    if (step.lane === "p0" || Number(step.owes_user || 0) === 1) return jsonNoStore({ ok: false, error: "止血项或欠用户义务严禁点「今天不做」" }, 403);
    if (Number(step.snooze_count || 0) >= 3) return jsonNoStore({ ok: false, error: "该步骤已延后 3 次，请决定立即完成或拆小推进" }, 409);
    const until = nowMs + hours * 3600 * 1000;
    if (Number(step.deadline_at || 0) > 0 && until > Number(step.deadline_at)) return jsonNoStore({ ok: false, error: "不能延后超过最迟截止时间" }, 409);
    const upd = await db.prepare("UPDATE ck_step SET status = 'snoozed', snooze_until = ?, snooze_count = snooze_count + 1, ver = ver + 1, updated_at = ? WHERE id = ? AND ver = ? AND status IN ('open','doing','verifying')").bind(until, nowMs, step.id, step.ver).run();
    if (!upd || !upd.meta || Number(upd.meta.changes || 0) !== 1) return jsonNoStore({ ok: false, error: "步骤状态刚刚已变更，请刷新" }, 409);
    await db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, ?, 'step_snoozed', ?, ?, 'snoozed', ?, '{}')").bind(nowMs, actor, step.id, step.status, `snooze_${hours}h`).run();
    return jsonNoStore({ ok: true, snoozeUntil: until }, 200);
  }

  if (action === "reclaim_todo") {
    const legacyId = String(body.legacyId || "").trim(), productId = String(body.productId || "otc").trim(), days = Math.max(1, Math.min(30, Number(body.days || 7)));
    const orig = (TODO.items || []).find((x) => String(x.id) === legacyId);
    if (!orig) return jsonNoStore({ ok: false, error: "旧待办条目不存在" }, 404);
    const title = String(body.title || orig.t || "").trim().slice(0, 120);
    if (!title) return jsonNoStore({ ok: false, error: "标题不能为空" }, 400);
    const id = `legacy-${legacyId}`;
    const res = await db.prepare("INSERT OR IGNORE INTO ck_backlog (id, legacy_id, product_id, title, action_hint, deadline_at, lane, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'strategic', 'queued', ?, ?)").bind(id, legacyId, productId, title, String(orig.d || "").slice(0, 160), nowMs + days * 86400 * 1000, nowMs, nowMs).run();
    const inserted = Number((res && res.meta && res.meta.changes) || 0);
    if (inserted === 1) await db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, ?, 'legacy_reclaimed', ?, 'cold', 'queued', ?, '{}')").bind(nowMs, actor, id, productId).run();
    return jsonNoStore({ ok: true, inserted }, 200);
  }

  if (action === "add_backlog") {
    const productId = String(body.productId || "otc").trim(), title = String(body.title || "").trim().slice(0, 120);
    const lane = body.lane === "ops" ? "ops" : "strategic", days = Math.max(1, Math.min(60, Number(body.days || 7)));
    if (!title) return jsonNoStore({ ok: false, error: "请填写具体动词标题" }, 400);
    const id = `bl-${nowMs}-${crypto.randomUUID().slice(0, 6)}`;
    await db.batch([
      db.prepare("INSERT INTO ck_backlog (id, legacy_id, product_id, title, action_hint, deadline_at, lane, status, created_at, updated_at) VALUES (?, NULL, ?, ?, '', ?, ?, 'queued', ?, ?)").bind(id, productId, title, nowMs + days * 86400 * 1000, lane, nowMs, nowMs),
      db.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, ?, 'backlog_added', ?, '', 'queued', ?, '{}')").bind(nowMs, actor, id, productId),
    ]);
    return jsonNoStore({ ok: true, id }, 200);
  }

  if (action === "claim_asset" || action === "ignore_asset") {
    const hasOpId = Object.prototype.hasOwnProperty.call(body, "operationId");
    const opId = hasOpId ? body.operationId : request.headers.get("Idempotency-Key");
    const hasCreatedAt = Object.prototype.hasOwnProperty.call(body, "opCreatedAtMs");
    const hasExpectedVer = Object.prototype.hasOwnProperty.call(body, "expectedVersion");
    const res = await claimAssetAtomic(db, {
      assetId: body.assetId,
      productId: body.productId,
      nextState: action === "claim_asset" ? "claimed" : "ignored",
      operationId: opId,
      ...(hasCreatedAt ? { opCreatedAtMs: body.opCreatedAtMs } : {}),
      ...(hasExpectedVer ? { expectedVersion: body.expectedVersion } : {}),
      actor,
      nowMs,
    });
    return jsonNoStore(
      res.ok
        ? {
            ok: true,
            state: res.state,
            currentState: res.currentState != null ? res.currentState : null,
            currentVersion: Number(res.currentVersion || 0),
            serverNowMs: Number.isSafeInteger(res.serverNowMs) ? res.serverNowMs : nowMs,
            operationId: res.operationId || "",
            replayed: Boolean(res.replayed),
            terminal: true,
          }
        : {
            ok: false,
            error: res.error,
            currentState: res.currentState != null ? res.currentState : null,
            currentVersion: Number.isSafeInteger(res.currentVersion) ? res.currentVersion : null,
            serverNowMs: Number.isSafeInteger(res.serverNowMs) ? res.serverNowMs : nowMs,
            operationId: res.operationId || "",
            replayed: Boolean(res.replayed),
            expired: Boolean(res.expired),
            versionConflict: Boolean(res.versionConflict),
            versionCorrupt: Boolean(res.versionCorrupt),
            versionExhausted: Boolean(res.versionExhausted),
            terminal: Boolean(res.terminal),
          },
      res.status || 400
    );
  }

  if (action === "update_tier") {
    const res = await updateProductTierChecked(db, { productId: String(body.productId || "").trim(), tier: String(body.tier || "").trim(), actor, nowMs });
    return jsonNoStore(res, res.ok ? 200 : 400);
  }

  if (action === "freeze_today") {
    const [prodRes, sigRes, meta] = await Promise.all([db.prepare("SELECT * FROM ck_product WHERE enabled = 1").all(), db.prepare("SELECT * FROM ck_signal").all(), getMetaMap(db)]);
    const productsById = {}, signalsById = {};
    for (const p of (prodRes && prodRes.results) || []) productsById[p.id] = p;
    for (const s of (sigRes && sigRes.results) || []) signalsById[s.id] = s;
    const out = await ensureDailyPlanFrozen(db, { productsById, signalsById, K: Number((meta.revenue_k_usd && meta.revenue_k_usd.v) || DEFAULT_REVENUE_K_USD), nowMs });
    return jsonNoStore({ ok: true, planDate: planDateBj(nowMs), result: out }, 200);
  }

  return jsonNoStore({ ok: false, error: "不支持的操作类型" }, 400);
}
