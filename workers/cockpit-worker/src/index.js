// ⏱️ AiLGNS 站长作战台独立定时评估 Worker（ailgns-cockpit-worker）
import { EmailMessage } from "cloudflare:email";
import {
  bjTimeParts, planDateBj, evalCnhSignals, evalBurnPoolSignals, evalHistoricalBurnDay,
  evalFeedbackSignal, evalSgWatchdogSignal, applyReadFreshness, isStepTargetSatisfied,
  isP0AckActive, CORE_FUND_SIGNAL_IDS, DEFAULT_REVENUE_K_USD,
} from "../../../lib/cockpit-core.js";
import { signMachineHmac, randomNonceHex, jsonNoStore } from "../../../lib/cockpit-auth.js";
import { getMetaMap, setMeta, upsertSignalSnapshot, reconcileSignalSteps, ensureDailyPlanFrozen } from "../../../lib/cockpit-db.js";

const FETCH_TIMEOUT_MS = 3500;
const P0_EMAIL_ESCALATE_MS = 15 * 60 * 1000;
const P0_EMAIL_BUCKET_MS = 6 * 3600 * 1000; // 每 6 小时最多 1 封（原 30 分钟刷屏已废弃）
const P0_EMAIL_MAX_PER_EPISODE = 2; // 同一异常事件封顶 2 封邮件，彻底杜绝无限轰炸
const OWNER_TZ_OFFSET_MS = -7 * 3600 * 1000; // 站长本地时区（UTC-7）

function isQuietHours(nowMs, meta) {
  const mode = String((meta && meta.email_quiet_hours && meta.email_quiet_hours.v) || "23-09").trim().toLowerCase();
  if (mode === "off" || mode === "0" || mode === "none") return false;
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(mode);
  const startH = m ? Number(m[1]) : 23, endH = m ? Number(m[2]) : 9;
  const localH = new Date(Number(nowMs) + OWNER_TZ_OFFSET_MS).getUTCHours();
  return startH > endH ? (localH >= startH || localH < endH) : (localH >= startH && localH < endH);
}

async function fetchReadJson(url, readKey) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(url, { method: "GET", headers: { "x-cockpit-read": String(readKey || ""), accept: "application/json" }, redirect: "manual", signal: ctrl.signal });
    if (!resp.ok) return { ok: false, status: resp.status, reason: resp.status === 401 || resp.status === 403 ? "auth_err" : `http_${resp.status}` };
    if (!String(resp.headers.get("content-type") || "").toLowerCase().includes("application/json")) return { ok: false, status: resp.status, reason: "non_json" };
    const text = await resp.text();
    if (text.length > 512 * 1024) return { ok: false, status: resp.status, reason: "payload_too_large" };
    try { return { ok: true, status: resp.status, data: JSON.parse(text) }; } catch (pe) { return { ok: false, status: resp.status, reason: "json_parse_err" }; }
  } catch (e) {
    return { ok: false, status: 0, reason: (e && (e.name === "AbortError" || /abort/i.test(String(e.message || "")))) ? "timeout" : "network_err" };
  } finally {
    clearTimeout(timer);
  }
}

async function sendInboxNotify(env, { kind, title, body, link, openTicket, dedupeKey }) {
  const secret = env && env.COCKPIT_NOTIFY_SECRET ? String(env.COCKPIT_NOTIFY_SECRET) : "";
  if (!secret) return false;
  const origin = String((env && env.SITE_ORIGIN) || "https://ailgns.dev").replace(/\/+$/, ""), pathname = "/api/cockpit-notify";
  const bodyText = JSON.stringify({ kind, title, body, link, openTicket: !!openTicket, dedupeKey });
  const ts = Math.floor(Date.now() / 1000), nonce = randomNonceHex();
  const sig = await signMachineHmac(secret, "POST", pathname, ts, nonce, bodyText);
  const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const r = await fetch(origin + pathname, { method: "POST", headers: { "content-type": "application/json; charset=utf-8", "x-ck-ts": String(ts), "x-ck-nonce": nonce, "x-ck-sig": sig }, body: bodyText, signal: ctrl.signal });
    if (!r.ok) return false;
    const j = await r.json().catch(() => null);
    return !!(j && j.ok === true);
  } catch (e) { return false; } finally { clearTimeout(timer); }
}

function buildRawRfc822Email({ from, to, subject, text }) {
  const b64Subj = btoa(unescape(encodeURIComponent(subject)));
  return [
    `From: AiLGNS Cockpit <${from}>`, `To: <${to}>`, `Subject: =?UTF-8?B?${b64Subj}?=`,
    `Message-ID: <ck-${Date.now()}-${crypto.randomUUID()}@juzhang.org>`,
    `Date: ${new Date().toUTCString()}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "", text,
  ].join("\r\n");
}

async function sendFallbackEmail(env, subject, text) {
  if (!env || !env.EMAIL_OUT) return false;
  const from = String(env.FROM_EMAIL || "cockpit@juzhang.org"), to = String(env.OWNER_EMAIL || "juzhang666888@gmail.com");
  try { await env.EMAIL_OUT.send(new EmailMessage(from, to, buildRawRfc822Email({ from, to, subject, text }))); return true; }
  catch (e) { console.error("EMAIL_OUT send failed:", e && e.message ? e.message : String(e)); return false; }
}

async function deliverOnceWithOutbox(db, dedupeKey, channel, episode, nowMs, metaObj, sendFn) {
  const leaseUntil = nowMs + 60 * 1000;
  await db.prepare("DELETE FROM ck_outbox WHERE dedupe_key = ? AND sent_at = 0 AND acked_at > 0 AND acked_at <= ?").bind(dedupeKey, nowMs).run().catch(() => {});
  const claim = await db.prepare("INSERT OR IGNORE INTO ck_outbox (dedupe_key, channel, episode, sent_at, acked_at, meta_json) VALUES (?, ?, ?, 0, ?, ?)").bind(dedupeKey, channel, Number(episode || 0), leaseUntil, JSON.stringify(metaObj || {})).run();
  if (!claim || !claim.meta || Number(claim.meta.changes || 0) !== 1) return { attempted: false, ok: false };
  let ok = false;
  try { ok = !!(await sendFn()); } catch (e) { ok = false; }
  if (ok) {
    await db.prepare("UPDATE ck_outbox SET sent_at = ?, acked_at = 0 WHERE dedupe_key = ?").bind(nowMs, dedupeKey).run();
    return { attempted: true, ok: true };
  }
  await db.prepare("DELETE FROM ck_outbox WHERE dedupe_key = ? AND sent_at = 0").bind(dedupeKey).run().catch(() => {});
  return { attempted: true, ok: false };
}

async function loadProductsMap(db) {
  const res = await db.prepare("SELECT * FROM ck_product WHERE enabled = 1").all();
  const map = {};
  for (const p of (res && res.results) || []) map[p.id] = p;
  return map;
}

async function evaluateSources(env, sourceFilter = null, nowMs = Date.now()) {
  const origin = String((env && env.SITE_ORIGIN) || "https://ailgns.dev").replace(/\/+$/, "");
  const readKey = String((env && env.COCKPIT_READ_KEY) || ""), db = env.COCKPIT_DB;
  const [meta, productsById] = await Promise.all([getMetaMap(db), loadProductsMap(db)]);
  const want = (k) => !sourceFilter || sourceFilter === k;
  const tasks = [];

  if (want("cnh")) tasks.push(fetchReadJson(`${origin}/api/cnh?admin=1`, readKey).then((r) => evalCnhSignals(r, nowMs)).catch(() => evalCnhSignals({ ok: false, status: 0, reason: "eval_exception" }, nowMs)));
  if (want("burn_pool")) {
    tasks.push(fetchReadJson(`${origin}/api/burn-pool?admin=panel`, readKey).then(async (r) => {
      const sigs = evalBurnPoolSignals(r, nowMs);
      const covSig = sigs[1], obsDay = covSig && covSig.detail ? Number(covSig.detail.day || 0) : 0;
      if (covSig && covSig.status === "OK" && obsDay > 1) {
        const openBurn = await db.prepare("SELECT id, target_json FROM ck_step WHERE signal_id = 'burn_relayer_cover' AND status IN ('open','doing','verifying','snoozed')").all().catch(() => null);
        const pastDays = new Set();
        for (const st of (openBurn && openBurn.results) || []) {
          try { const td = Number(JSON.parse(st.target_json || "{}").day || 0); if (Number.isSafeInteger(td) && td > 0 && td < obsDay && obsDay - td <= 14) pastDays.add(td); } catch (e) {}
        }
        if (pastDays.size > 0) {
          const verifiedHistoricalDays = {};
          for (const pd of pastDays) verifiedHistoricalDays[String(pd)] = evalHistoricalBurnDay(await fetchReadJson(`${origin}/api/burn-pool?admin=panel&day=${pd}`, readKey), pd, nowMs);
          covSig.detail.verifiedHistoricalDays = verifiedHistoricalDays;
        }
      }
      return sigs;
    }).catch(() => evalBurnPoolSignals({ ok: false, status: 0, reason: "eval_exception" }, nowMs)));
  }
  if (want("feedback")) tasks.push(fetchReadJson(`${origin}/api/feedback?pending=1`, readKey).then((r) => [evalFeedbackSignal(r, nowMs)]).catch(() => [evalFeedbackSignal({ ok: false, status: 0, reason: "eval_exception" }, nowMs)]));

  const allEvalSigs = [];
  for (const sigs of await Promise.all(tasks)) if (Array.isArray(sigs)) allEvalSigs.push(...sigs);
  if (want("sg_watchdog")) allEvalSigs.push(evalSgWatchdogSignal(Number((meta.sg_last_seen_at && meta.sg_last_seen_at.v) || 0), nowMs));

  const savedById = {};
  for (const sig of allEvalSigs) {
    const { row, accepted } = await upsertSignalSnapshot(db, sig, nowMs);
    savedById[sig.id] = row;
    if (accepted && row) await reconcileSignalSteps(db, sig, row, productsById, nowMs);
  }
  if (!sourceFilter) await setMeta(db, "last_tick_at", String(nowMs), nowMs);
  return { meta, productsById, savedById, evalSigs: allEvalSigs };
}

async function runScheduledTick(env, nowMs = Date.now()) {
  const db = env.COCKPIT_DB;
  const { meta, productsById, evalSigs } = await evaluateSources(env, null, nowMs);
  const sigRows = await db.prepare("SELECT * FROM ck_signal").all();
  const signalsById = {};
  for (const r of (sigRows && sigRows.results) || []) signalsById[r.id] = r;

  const bj = bjTimeParts(nowMs), today = planDateBj(nowMs);
  const K = Number((meta.revenue_k_usd && meta.revenue_k_usd.v) || DEFAULT_REVENUE_K_USD);

  if (bj.hhmm >= 830) {
    await ensureDailyPlanFrozen(db, { productsById, signalsById, K, nowMs });
    const morningKey = `morning:${today}`;
    const [p0CntRow, topStep, cntRow] = await Promise.all([
      db.prepare("SELECT COUNT(*) AS cnt FROM ck_step WHERE lane = 'p0' AND status NOT IN ('done','expired','superseded')").first(),
      db.prepare("SELECT slot, title FROM ck_step WHERE plan_date = ? AND slot BETWEEN 1 AND 5 ORDER BY slot ASC LIMIT 1").bind(today).first(),
      db.prepare("SELECT COUNT(*) AS cnt FROM ck_step WHERE plan_date = ? AND slot BETWEEN 1 AND 5").bind(today).first(),
    ]);
    const activeP0Cnt = Number((p0CntRow && p0CntRow.cnt) || 0), total = Number((cntRow && cntRow.cnt) || 0);
    let nonOkCoreCnt = 0;
    for (const cid of CORE_FUND_SIGNAL_IDS) {
      const fs = applyReadFreshness(signalsById[cid], nowMs);
      if (!fs || fs.effective_status !== "OK") nonOkCoreCnt++;
    }
    const body = (activeP0Cnt > 0 || nonOkCoreCnt > 0)
      ? `🚨 当前存在 ${activeP0Cnt} 项 P0 止血、${nonOkCoreCnt} 项核心信号非绿灯（今日常规步骤 ${total} 步）。\n请立即打开 https://ailgns.dev/#/admin 优先处置！`
      : total > 0
        ? `今日作战清单已锁定（共 ${total} 步，全部核心资金信号绿灯在线）。\n第 1 步：${topStep ? topStep.title : "查看作战台"}\n打开 https://ailgns.dev/#/admin 逐项推进。`
        : "全部 5 项核心资金与看门狗信号新鲜绿灯，今日无待处理运营步骤（云端巡检正常，此早报兼作每日存活心跳）。";
    await deliverOnceWithOutbox(db, morningKey, "inbox", 0, nowMs, { total, activeP0Cnt, nonOkCoreCnt }, () =>
      sendInboxNotify(env, { kind: "morning", title: `🧭 站长作战台早报（${today}）`, body, link: "#/admin", openTicket: false, dedupeKey: morningKey })
    );
  }

  const emailPaused = String((meta.email_alerts_paused && meta.email_alerts_paused.v) || "0").trim() === "1";
  const quietNow = isQuietHours(nowMs, meta);

  const activeP0s = await db.prepare("SELECT id, signal_id, episode, title, created_at FROM ck_step WHERE lane = 'p0' AND status NOT IN ('done','expired','superseded')").all();
  for (const p0 of (activeP0s && activeP0s.results) || []) {
    const liveSig = signalsById[p0.signal_id];
    const muted = isP0AckActive(liveSig, p0.episode, nowMs);
    const inboxKey = `p0:inbox:${p0.signal_id}:${p0.episode}`;
    await deliverOnceWithOutbox(db, inboxKey, "inbox", p0.episode, nowMs, { stepId: p0.id }, () =>
      sendInboxNotify(env, { kind: "p0", title: `🚨 作战台 P0 止血：${p0.title}`, body: `触发信号：${p0.signal_id}（第 ${p0.episode} 次异常）\n请立即前往作战台核查：https://ailgns.dev/#/admin`, link: "#/admin", openTicket: true, dedupeKey: inboxKey })
    );
    // 已暂停邮件 / 夜间免打扰 / 实时信号已恢复 OK / 同一事件已达上限 => 一律不再发邮件
    const sigStillBad = !liveSig || liveSig.status !== "OK";
    if (!emailPaused && !quietNow && sigStillBad && !muted && nowMs - Number(p0.created_at || nowMs) >= P0_EMAIL_ESCALATE_MS) {
      const prefix = `p0:email:${p0.signal_id}:${p0.episode}:%`;
      const sentCntRow = await db.prepare("SELECT COUNT(*) AS cnt FROM ck_outbox WHERE channel = 'email' AND dedupe_key LIKE ? AND sent_at > 0").bind(prefix).first().catch(() => null);
      if (Number((sentCntRow && sentCntRow.cnt) || 0) < P0_EMAIL_MAX_PER_EPISODE) {
        const emailKey = `p0:email:${p0.signal_id}:${p0.episode}:${Math.floor(nowMs / P0_EMAIL_BUCKET_MS)}`;
        await deliverOnceWithOutbox(db, emailKey, "email", p0.episode, nowMs, { stepId: p0.id }, () =>
          sendFallbackEmail(env, `[AiLGNS P0 止血未确认] ${p0.title}`, `AiLGNS 作战台紧急提醒：\n事件：${p0.title}\n信号：${p0.signal_id} (#${p0.episode})\n已超 15 分钟未确认（6 小时冷却，单事件封顶 2 封，夜间 23:00-09:00 免打扰）。\n请登录：https://ailgns.dev/cockpit/enter`)
        );
      }
    }
  }

  if (bj.hhmm >= 2130 && bj.hhmm <= 2145) {
    const openCntRow = await db.prepare("SELECT COUNT(*) AS cnt FROM ck_step WHERE (plan_date = ? AND slot BETWEEN 1 AND 5 AND status NOT IN ('done','expired','superseded')) OR (lane = 'p0' AND status NOT IN ('done','expired','superseded')) OR (owes_user = 1 AND status NOT IN ('done','expired','superseded'))").bind(today).first();
    const remain = Number((openCntRow && openCntRow.cnt) || 0);
    if (remain > 0) {
      const eveKey = `evening:${today}`;
      await deliverOnceWithOutbox(db, eveKey, "inbox", 0, nowMs, { remain }, () =>
        sendInboxNotify(env, { kind: "evening", title: `🌙 作战台晚间收尾（尚余 ${remain} 项）`, body: `今日尚有 ${remain} 项待办或未结风险：https://ailgns.dev/#/admin`, link: "#/admin", openTicket: false, dedupeKey: eveKey })
      );
    }
  }

  if (!emailPaused && bj.dow === 0 && bj.hhmm >= 900 && bj.hhmm <= 915) {
    const testKey = `weekly_email_test:${today}`;
    await deliverOnceWithOutbox(db, testKey, "email", 0, nowMs, {}, async () => {
      const bytes = new Uint8Array(4);
      crypto.getRandomValues(bytes);
      const code = String(((bytes[0] << 16) | (bytes[1] << 8) | bytes[2]) % 1000000).padStart(6, "0");
      await setMeta(db, "weekly_email_code", code, nowMs);
      return sendFallbackEmail(env, `[AiLGNS 作战台] 每周应急邮件自检（${code}）`, `本周独立应急邮件通道自检通过，核对码：${code}。`);
    });
  }
  return { ok: true, planDate: today, evaluated: evalSigs.length, nowMs };
}

export default {
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(runScheduledTick(env, Date.now()).catch((e) => console.error("cockpit scheduled tick error:", e && e.stack ? e.stack : String(e))));
  },
  async fetch(request, env) {
    const url = new URL(request.url), nowMs = Date.now();
    if (request.method === "POST" && url.pathname === "/internal/tick") {
      try { return jsonNoStore(await runScheduledTick(env, nowMs), 200); }
      catch (e) { return jsonNoStore({ ok: false, error: String((e && e.message) || e) }, 500); }
    }
    if (request.method === "POST" && url.pathname === "/internal/verify-step") {
      try {
        const stepId = String(((await request.json().catch(() => ({}))).stepId) || "").trim();
        if (!stepId) return jsonNoStore({ ok: false, error: "missing stepId" }, 400);
        const db = env.COCKPIT_DB, step = await db.prepare("SELECT * FROM ck_step WHERE id = ?").bind(stepId).first();
        if (!step) return jsonNoStore({ ok: false, error: "步骤不存在" }, 404);
        if (step.status === "done") return jsonNoStore({ ok: true, alreadyDone: true, status: "done" }, 200);
        if (!step.signal_id) return jsonNoStore({ ok: true, manualRequired: true, status: step.status, message: "该步骤为人工确认项，请直接点击确认完成" }, 200);
        const srcMap = { cnh_bot_health: "cnh", cnh_pending_batch: "cnh", burn_relayer_health: "burn_pool", burn_relayer_cover: "burn_pool", tickets_open: "feedback", sg_watchdog: "sg_watchdog" };
        await evaluateSources(env, srcMap[step.signal_id] || null, nowMs);
        const [freshRow, updatedStep] = await Promise.all([db.prepare("SELECT * FROM ck_signal WHERE id = ?").bind(step.signal_id).first(), db.prepare("SELECT * FROM ck_step WHERE id = ?").bind(stepId).first()]);
        const freshSig = applyReadFreshness(freshRow, nowMs), check = isStepTargetSatisfied(updatedStep || step, freshSig);
        return jsonNoStore({ ok: true, stepId, stepStatus: updatedStep ? updatedStep.status : step.status, verifyMode: updatedStep ? updatedStep.verify_mode : step.verify_mode, signalStatus: freshSig ? freshSig.effective_status : "UNKNOWN", signalReason: freshSig ? freshSig.effective_reason : "missing", targetSatisfied: check.ok, checkReason: check.reason, needsShadowConfirm: !!(updatedStep && updatedStep.verify_mode === "shadow" && updatedStep.status !== "done" && check.ok) }, 200);
      } catch (e) { return jsonNoStore({ ok: false, error: String((e && e.message) || e) }, 500); }
    }
    return jsonNoStore({ ok: false, error: "not_found" }, 404);
  },
};
