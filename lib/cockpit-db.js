// 🗄️ AiLGNS 站长作战台专用 D1（COCKPIT_DB）原子事务与状态读写层
import {
  planDateBj, applyReadFreshness, canFinishToday, isTerminalStepStatus,
  selectDailyFiveSlots, isStepTargetSatisfied, TIER_CAPS, DEFAULT_REVENUE_K_USD, MAX_FUTURE_SKEW_MS,
} from "./cockpit-core.js";

export async function getMetaMap(db) {
  const res = await db.prepare("SELECT k, v, updated_at FROM ck_meta").all();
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

export async function loadCockpitSnapshot(db, nowMs = Date.now()) {
  const today = planDateBj(nowMs);
  const [meta, prodRes, sigRes, stepRes, assetRes, blRes, evRes] = await Promise.all([
    getMetaMap(db),
    db.prepare("SELECT * FROM ck_product WHERE enabled = 1 ORDER BY CASE tier WHEN 'S+' THEN 1 WHEN 'S' THEN 2 WHEN 'A' THEN 3 ELSE 4 END, id ASC").all(),
    db.prepare("SELECT * FROM ck_signal ORDER BY id ASC").all(),
    db.prepare("SELECT * FROM ck_step WHERE plan_date = ? OR (lane = 'p0' AND status NOT IN ('done','expired','superseded')) OR (owes_user = 1 AND status NOT IN ('done','expired','superseded')) ORDER BY CASE lane WHEN 'p0' THEN 0 ELSE 1 END, CASE WHEN plan_date < ? THEN 0 ELSE 1 END, slot ASC, created_at ASC").bind(today, today).all(),
    db.prepare("SELECT * FROM ck_asset ORDER BY CASE state WHEN 'unclaimed' THEN 0 WHEN 'suspected_offline' THEN 1 WHEN 'claimed' THEN 2 ELSE 3 END, id ASC LIMIT 250").all(),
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

export async function reconcileDiscoveredAssets(db, source, items, isComplete = false, nowMs = Date.now()) {
  const seenIds = new Set();
  let newCount = 0;
  for (const it of items) {
    const nativeId = String(it.native_id || "").trim();
    if (!nativeId || !/^[a-zA-Z0-9@._:/#-]{1,96}$/.test(nativeId)) continue;
    const id = `${source}:${nativeId}`;
    seenIds.add(id);
    const metaJson = JSON.stringify({ st: String(it.state || "ok").slice(0, 24), age: Number(it.age_s || 0) });
    const ex = await db.prepare("SELECT id, state FROM ck_asset WHERE id = ?").bind(id).first();
    if (!ex) {
      await db.prepare("INSERT OR IGNORE INTO ck_asset (id, source, native_id, kind, product_id, state, miss_count, last_seen_at, meta_json) VALUES (?, ?, ?, ?, '', 'unclaimed', 0, ?, ?)").bind(id, source, nativeId, Number(it.kind || 3), nowMs, metaJson).run();
      newCount++;
    } else {
      await db.prepare("UPDATE ck_asset SET state = ?, miss_count = 0, last_seen_at = ?, meta_json = ? WHERE id = ?").bind(ex.state === "suspected_offline" ? "claimed" : ex.state, nowMs, metaJson, id).run();
    }
  }
  let offlineFlagged = 0;
  if (isComplete === true) {
    const curRows = await db.prepare("SELECT id, state, miss_count FROM ck_asset WHERE source = ? AND state = 'claimed'").bind(source).all();
    for (const r of (curRows && curRows.results) || []) {
      if (seenIds.has(r.id)) continue;
      const nextMiss = Number(r.miss_count || 0) + 1;
      const nextState = nextMiss >= 3 ? "suspected_offline" : "claimed";
      if (nextState === "suspected_offline") offlineFlagged++;
      await db.prepare("UPDATE ck_asset SET miss_count = ?, state = ? WHERE id = ?").bind(nextMiss, nextState, r.id).run();
    }
  }
  return { seen: seenIds.size, newCount, offlineFlagged, complete: isComplete === true };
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
