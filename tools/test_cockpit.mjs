// 🧪 AiLGNS 站长作战台 14 项防假绿灯故障回放与不变量测试（覆盖全部 L2 红蓝 6 核确认阻断项）
import test from "node:test";
import assert from "node:assert/strict";
import {
  planDateBj,
  scoreStep,
  applyReadFreshness,
  canFinishToday,
  isP0AckActive,
  evalCnhSignals,
  evalBurnPoolSignals,
  evalHistoricalBurnDay,
  evalFeedbackSignal,
  evalSgWatchdogSignal,
  selectDailyFiveSlots,
  isStepTargetSatisfied,
  CORE_FUND_SIGNAL_IDS,
  P0_ACK_MUTE_MS,
} from "../lib/cockpit-core.js";
import {
  signMachineHmac,
  verifyMachineHmac,
  randomNonceHex,
  isAllowedCockpitHost,
  isAllowedCockpitOrigin,
} from "../lib/cockpit-auth.js";

const NOW = Date.UTC(2026, 11, 28, 3, 50, 0); // 2026-12-28 11:50:00 北京时间

test("回放 1：上游超时 / 401 / stats=null / 缺字段一律 UNKNOWN，绝不判绿或抛错", () => {
  const cnhTimeout = evalCnhSignals({ ok: false, status: 0, reason: "timeout" }, NOW);
  assert.equal(cnhTimeout[0].status, "UNKNOWN");
  assert.equal(cnhTimeout[1].status, "UNKNOWN");

  // R3-2：stats=null 与 botState=null 绝不抛 TypeError
  const cnhNull = evalCnhSignals({ ok: true, status: 200, data: { ok: true, now: NOW, stats: null, botState: null, orders: [] } }, NOW);
  assert.equal(cnhNull[0].status, "UNKNOWN");
  assert.equal(cnhNull[1].status, "UNKNOWN");
  assert.equal(cnhNull[0].reason_code, "missing_field");

  const burn401 = evalBurnPoolSignals({ ok: false, status: 401, reason: "auth_err" }, NOW);
  assert.equal(burn401[0].status, "UNKNOWN");
  assert.equal(burn401[1].status, "UNKNOWN");

  const fbEmpty = evalFeedbackSignal({ ok: true, status: 200, data: {} }, NOW);
  assert.equal(fbEmpty.status, "UNKNOWN");
});

test("回放 2：CNY pending=0 但心跳失联/熔断，或存在缺 id 的已付款订单时，严禁判 OK", () => {
  const staleRes = {
    ok: true,
    status: 200,
    data: { ok: true, now: NOW, stats: { pending: 0, inFlightVolUsd: 0, todayFeeUsd: 120 }, botState: { circuitOpen: false, pausedByAdmin: false, updatedAt: NOW - 6 * 60 * 1000 }, orders: [] },
  };
  const [health, batch] = evalCnhSignals(staleRes, NOW);
  assert.equal(health.status, "UNKNOWN");
  assert.equal(health.is_p0, true);
  assert.equal(batch.status, "UNKNOWN");

  // R3-2：缺 id 的超时已付款订单绝不因 filter(Boolean) 变绿
  const badOrder = {
    ok: true,
    status: 200,
    data: {
      ok: true,
      now: NOW,
      stats: { pending: 1, inFlightVolUsd: 500, todayFeeUsd: 10 },
      botState: { circuitOpen: false, pausedByAdmin: false, updatedAt: NOW - 10 * 1000 },
      orders: [{ id: "", status: "paid_usdt", createdAt: NOW - 30 * 60 * 1000 }],
    },
  };
  const [, bBad] = evalCnhSignals(badOrder, NOW);
  assert.equal(bBad.status, "UNKNOWN");
  assert.equal(bBad.owes_user, true);
  assert.equal(bBad.reason_code, "malformed_order_id");
});

test("回放 3：R3-3 销毁拼车缺少 tickets / invariantOk 非布尔 / maxUsers 非安全整数一律 UNKNOWN", () => {
  const nowSec = Math.floor(NOW / 1000);
  const badTickets = {
    ok: true, status: 200,
    data: { ok: true, serverNowMs: NOW, day: 93, schedule: { blockTs: nowSec - 5, cutoffTs: nowSec + 400 }, pool: { invariantOk: true }, capacity: { maxUsers: 10 }, hb: { tsMs: NOW - 5000 } },
  };
  assert.equal(evalBurnPoolSignals(badTickets, NOW)[1].status, "UNKNOWN");

  const badInv = {
    ok: true, status: 200,
    data: { ok: true, serverNowMs: NOW, day: 93, schedule: { blockTs: nowSec - 5, cutoffTs: nowSec + 400 }, pool: {}, capacity: { maxUsers: 10 }, tickets: [], hb: { tsMs: NOW - 5000 } },
  };
  assert.equal(evalBurnPoolSignals(badInv, NOW)[1].status, "UNKNOWN");

  const nanMax = {
    ok: true, status: 200,
    data: { ok: true, serverNowMs: NOW, day: 93, schedule: { blockTs: nowSec - 5, cutoffTs: nowSec + 400 }, pool: { invariantOk: true }, capacity: { maxUsers: "NaN" }, tickets: [{ state: "queued" }], hb: { tsMs: NOW - 5000 } },
  };
  assert.equal(evalBurnPoolSignals(nanMax, NOW)[1].status, "UNKNOWN");
});

test("回放 4：R3-1 收工门禁要求当日计划已冻结 + 全部 5 个核心信号齐全、新鲜且严格 OK", () => {
  const allCoreOk = CORE_FUND_SIGNAL_IDS.map((id) => ({ id, kind: "fund_health", status: "OK", observed_at: NOW - 10000, evaluated_at: NOW - 5000, ttl_sec: 180 }));

  // 未冻结（04:00-08:29）绝不可收工
  assert.equal(canFinishToday({ steps: [], signals: allCoreOk, lastTickAt: NOW - 5000, planFrozen: false, nowMs: NOW }).ok, false);
  // 缺任一核心信号绝不可收工
  assert.equal(canFinishToday({ steps: [], signals: allCoreOk.slice(0, 4), lastTickAt: NOW - 5000, planFrozen: true, nowMs: NOW }).ok, false);
  // 全部满足才可收工
  assert.equal(canFinishToday({ steps: [{ id: "s1", slot: 1, lane: "ops", status: "done" }], signals: allCoreOk, lastTickAt: NOW - 5000, planFrozen: true, nowMs: NOW }).ok, true);
});

test("回放 5：R3-4 机器人暂停恢复后未结订单仍留在 activePaidIds；工单转 doing 仍留在 allOpenIds；损坏 target_json 拒核销", () => {
  // CNY：订单 CNH-1 刚恢复暂停未满 15m，信号回 OK，但 activePaidIds 仍含 CNH-1，锁定批次绝不可判完成！
  const resOkWithActive = {
    ok: true, status: 200,
    data: {
      ok: true, now: NOW,
      stats: { pending: 1, inFlightVolUsd: 200, todayFeeUsd: 50 },
      botState: { circuitOpen: false, pausedByAdmin: false, updatedAt: NOW - 5000 },
      orders: [{ id: "CNH-1", status: "paid_usdt", createdAt: NOW - 5 * 60 * 1000 }],
    },
  };
  const [, cnhSig] = evalCnhSignals(resOkWithActive, NOW);
  assert.equal(cnhSig.status, "OK");
  assert.deepEqual(cnhSig.detail.activePaidIds, ["CNH-1"]);
  const cnhStep = { id: "cnh_pending_batch#1", signal_id: "cnh_pending_batch", target_json: JSON.stringify({ batchIds: ["CNH-1"] }) };
  assert.equal(isStepTargetSatisfied(cnhStep, Object.assign({}, cnhSig, { effective_status: "OK", detail_json: JSON.stringify(cnhSig.detail) })).ok, false);

  // 工单：编号 101 从 new 转为 doing（n=0, doing=1, allOpenIds=[101]），不可自动结案！
  const fbSig = evalFeedbackSignal({ ok: true, status: 200, data: { n: 0, doing: 1, urg: 0, openIds: [], allOpenIds: [101], openTruncated: false } }, NOW);
  const tkStep = { id: "tickets_open#1", signal_id: "tickets_open", target_json: JSON.stringify({ batchIds: [101] }) };
  assert.equal(isStepTargetSatisfied(tkStep, Object.assign({}, fbSig, { effective_status: "OK", detail_json: JSON.stringify(fbSig.detail) })).ok, false);

  // 101 真正 done 离开 allOpenIds → 可自动结案！
  const fbDone = evalFeedbackSignal({ ok: true, status: 200, data: { n: 0, doing: 0, urg: 0, openIds: [], allOpenIds: [], openTruncated: false } }, NOW);
  assert.equal(isStepTargetSatisfied(tkStep, Object.assign({}, fbDone, { effective_status: "OK", detail_json: JSON.stringify(fbDone.detail) })).ok, true);

  // 损坏 target_json 绝不退化为 signal_ok
  assert.equal(isStepTargetSatisfied({ id: "x", signal_id: "tickets_open", target_json: "{BAD" }, Object.assign({}, fbDone, { effective_status: "OK", detail_json: JSON.stringify(fbDone.detail) })).ok, false);
});

test("回放 6：R3-5 拼车步骤冻结轮次 day——次日新池 idle_zero_queue 绝不关闭昨日步骤；封单前暂足绝不提前关闭", () => {
  const nowSec = Math.floor(NOW / 1000);
  const cutoffSec = nowSec + 450;
  const baseData = {
    ok: true, serverNowMs: NOW, day: 93,
    schedule: { blockTs: nowSec - 10, cutoffTs: cutoffSec, targetOpenTs: cutoffSec + 90 },
    pool: { relayer: "0x6d40866773e7880d7157a50ddebca824ba3fc2fb", relayerDaiWei: "3000000000000000000000", relayerDai: 3000, invariantOk: true },
    capacity: { maxUsers: 20 },
    hb: { tsMs: NOW - 15 * 1000 },
    tickets: [{ user: "0x1", state: "queued" }],
    ticketsReadError: false,
  };
  const stepDay93 = { id: "burn_relayer_cover#1@2026-12-28", signal_id: "burn_relayer_cover", target_json: JSON.stringify({ day: 93 }) };

  // 封单前暂足 → 不可关闭
  const [, covOpen] = evalBurnPoolSignals({ ok: true, status: 200, data: baseData }, NOW);
  assert.equal(isStepTargetSatisfied(stepDay93, Object.assign({}, covOpen, { effective_status: "OK", detail_json: JSON.stringify(covOpen.detail) })).ok, false);

  // 次日 Day 94 空队列 → day 不匹配，绝不关闭 Day 93 步骤！
  const day94Data = structuredClone(baseData);
  day94Data.day = 94;
  day94Data.tickets = [];
  const [, covDay94] = evalBurnPoolSignals({ ok: true, status: 200, data: day94Data }, NOW);
  const crossDayCheck = isStepTargetSatisfied(stepDay93, Object.assign({}, covDay94, { effective_status: "OK", detail_json: JSON.stringify(covDay94.detail) }));
  assert.equal(crossDayCheck.ok, false);
  assert.match(crossDayCheck.reason, /pool_day_mismatch/);

  // 同日 Day 93 封单后（11:58:00 BJ）足额 → 允许核销！
  const sealedNow = (cutoffSec + 30) * 1000;
  const sealedData = structuredClone(baseData);
  sealedData.serverNowMs = sealedNow;
  sealedData.schedule.blockTs = cutoffSec + 25;
  sealedData.hb.tsMs = sealedNow - 10 * 1000;
  const [, covSealed] = evalBurnPoolSignals({ ok: true, status: 200, data: sealedData }, sealedNow);
  assert.equal(isStepTargetSatisfied(stepDay93, Object.assign({}, covSealed, { effective_status: "OK", detail_json: JSON.stringify(covSealed.detail) })).ok, true);
});

test("回放 7：R3-6 未来时间戳偏移判 clock_skew_future，读侧动态降 UNKNOWN", () => {
  const futureRes = {
    ok: true, status: 200,
    data: { ok: true, now: NOW + 300 * 1000, stats: { pending: 0 }, botState: { circuitOpen: false, updatedAt: NOW + 300 * 1000 }, orders: [] },
  };
  assert.equal(evalCnhSignals(futureRes, NOW)[0].status, "UNKNOWN");
  assert.equal(evalCnhSignals(futureRes, NOW)[0].reason_code, "clock_skew_future");

  const futureRow = { id: "cnh_bot_health", status: "OK", observed_at: NOW + 300 * 1000, evaluated_at: NOW, ttl_sec: 180 };
  assert.equal(applyReadFreshness(futureRow, NOW).effective_status, "UNKNOWN");
});

test("回放 8：R3-14 P0「我知道了」严格静音 15 分钟后自动到期，绝非永久静音", () => {
  const sig = { acked_episode: 2, acked_at: NOW - 10 * 60 * 1000 };
  assert.equal(isP0AckActive(sig, 2, NOW), true);
  assert.equal(isP0AckActive(sig, 2, NOW + 6 * 60 * 1000), false); // 满 16 分钟自动到期！
  assert.equal(isP0AckActive({ acked_episode: 1, acked_at: NOW - 1000 }, 2, NOW), false);
  assert.equal(P0_ACK_MUTE_MS, 15 * 60 * 1000);
});

test("回放 9：04:00 日切 + 固定基准 K 评分（含 impact=0 显式零分）+ 战略位保护", () => {
  assert.equal(planDateBj(Date.UTC(2026, 11, 27, 19, 59, 0)), "2026-12-27");
  assert.equal(planDateBj(Date.UTC(2026, 11, 27, 20, 0, 0)), "2026-12-28");

  const scZeroImp = scoreStep({ rev7Avg: 0, rev30Avg: 0, revKnown: false, K: 100, tier: "B", impact: 0, deadlineAt: 0, nowMs: NOW });
  assert.equal(scZeroImp.parts.imp, 0);

  const products = {
    cnh: { tier: "S+", impact: 100, review_by: NOW + 86400e3 },
    otc: { tier: "S", impact: 100, review_by: NOW + 86400e3 },
    zodiac: { tier: "S+", impact: 60, launch_at: NOW + 5 * 86400e3, review_by: NOW + 86400e3 },
  };
  const ops = [1, 2, 3, 4, 5].map((n) => ({ id: "op" + n, product_id: n <= 2 ? "cnh" : "otc", title: "运营" + n, owes_user: 0 }));
  const strats = [{ id: "st1", product_id: "zodiac", title: "生肖NFT上线排期" }];
  const picked = selectDailyFiveSlots({ opsCandidates: ops, strategicCandidates: strats, productsById: products, revenueByProd: { cnh: { rev7Avg: 500, rev30Avg: 500, revKnown: true }, otc: { rev7Avg: 800, rev30Avg: 800, revKnown: true } }, K: 100, nowMs: NOW });
  assert.equal(picked.length, 5);
  assert.equal(picked[4].lane, "strategic");
  assert.equal(picked[4].product_id, "zodiac");
});

test("回放 10：B-2-1 机器 Nonce HMAC 同秒双发不自锁 + 篡改拦截 + pages.dev 强封堵", async () => {
  const sec = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  const body = '{"units":[]}';
  const ts = 1798470000;
  const n1 = randomNonceHex();
  const n2 = randomNonceHex();
  assert.notEqual(n1, n2);

  const s1 = await signMachineHmac(sec, "POST", "/api/cockpit-notify", ts, n1, body);
  const s2 = await signMachineHmac(sec, "POST", "/api/cockpit-notify", ts, n2, body);
  // 同秒两条不同 Nonce 合法通知均可验签通过（不再自锁！）
  assert.equal((await verifyMachineHmac({ method: "POST", pathname: "/api/cockpit-notify", tsHeader: String(ts), nonceHeader: n1, sigHeader: s1, bodyText: body, secret: sec, nowSec: ts + 1 })).ok, true);
  assert.equal((await verifyMachineHmac({ method: "POST", pathname: "/api/cockpit-notify", tsHeader: String(ts), nonceHeader: n2, sigHeader: s2, bodyText: body, secret: sec, nowSec: ts + 1 })).ok, true);

  // 篡改 body 拒绝
  assert.equal((await verifyMachineHmac({ method: "POST", pathname: "/api/cockpit-notify", tsHeader: String(ts), nonceHeader: n1, sigHeader: s1, bodyText: '{"units":[1]}', secret: sec, nowSec: ts + 1 })).ok, false);
  // 过期时间窗拒绝
  assert.equal((await verifyMachineHmac({ method: "POST", pathname: "/api/cockpit-notify", tsHeader: String(ts - 200), nonceHeader: n1, sigHeader: s1, bodyText: body, secret: sec, nowSec: ts })).ok, false);

  assert.equal(isAllowedCockpitHost(new Request("https://ailgns.dev/api/cockpit")), true);
  assert.equal(isAllowedCockpitHost(new Request("https://ailgns-data.pages.dev/api/cockpit")), false);
  assert.equal(isAllowedCockpitOrigin(new Request("https://ailgns.dev/api/cockpit", { headers: { origin: "https://evil.com" } })), false);
});

test("回放 11：新加坡看门狗断联与未来时钟偏移处理", () => {
  assert.equal(evalSgWatchdogSignal(NOW - 6 * 60 * 1000, NOW).status, "BREACH");
  assert.equal(evalSgWatchdogSignal(NOW - 45 * 1000, NOW).status, "OK");
  assert.equal(evalSgWatchdogSignal(NOW + 5 * 60 * 1000, NOW).status, "UNKNOWN");
});

test("回放 12：R3-5 跨日销毁拼车 P0 结案闭环——Day 93 开 P0，Day 94 滚池后单独空队列不结案；拉取 Day 93 历史面板确认 0 排队且守恒正常即可闭环停邮", () => {
  const nowSec = Math.floor(NOW / 1000);
  const cutoffSec = nowSec + 450;
  const stepDay93P0 = {
    id: "burn_relayer_cover#p0#1",
    signal_id: "burn_relayer_cover",
    lane: "p0",
    target_json: JSON.stringify({ signalId: "burn_relayer_cover", episode: 1, day: 93 }),
  };

  // Day 94 滚池空队列（无 Day 93 历史凭证）：绝不误结案
  const day94Sig = {
    id: "burn_relayer_cover",
    effective_status: "OK",
    evaluated_at: NOW,
    detail_json: JSON.stringify({ day: 94, phase: "idle_zero_queue", queuedCount: 0 }),
  };
  assert.equal(isStepTargetSatisfied(stepDay93P0, day94Sig).ok, false);

  // Worker 查 Day 93 历史面板仍有 1 户 queued → 仍不可结案
  const histStillQueued = evalHistoricalBurnDay({
    ok: true, status: 200,
    data: { ok: true, day: 93, ticketsReadError: false, pool: { invariantOk: true }, tickets: [{ state: "queued" }] },
  }, 93, NOW);
  assert.equal(histStillQueued.ok, false);
  assert.equal(isStepTargetSatisfied(stepDay93P0, day94Sig, histStillQueued).ok, false);

  // Worker 查 Day 93 历史面板全部离开 queued/claimed 且守恒正常 → 干净结案并停止升级邮件！
  const histSettled = evalHistoricalBurnDay({
    ok: true, status: 200,
    data: { ok: true, day: 93, ticketsReadError: false, pool: { invariantOk: true }, tickets: [{ state: "won" }, { state: "failed" }] },
  }, 93, NOW);
  assert.equal(histSettled.ok, true);
  const day94WithHist = {
    id: "burn_relayer_cover",
    effective_status: "OK",
    evaluated_at: NOW,
    detail_json: JSON.stringify({ day: 94, phase: "idle_zero_queue", queuedCount: 0, verifiedHistoricalDays: { "93": histSettled } }),
  };
  const finalCheck = isStepTargetSatisfied(stepDay93P0, day94WithHist);
  assert.equal(finalCheck.ok, true);
  assert.equal(finalCheck.reason, "historical_day_settled:93");
});

test("回放 13：CNY 120 笔已完成订单不误标 upstream_truncated；未知订单状态保守算未结义务", () => {
  const done120 = Array.from({ length: 120 }, (_, i) => ({ id: "CNH-DONE-" + i, status: "done", createdAt: NOW - 3600e3 }));
  const res120 = {
    ok: true, status: 200,
    data: {
      ok: true, now: NOW,
      stats: { pending: 0, inFlightVolUsd: 0, todayFeeUsd: 500, activeObligationIds: [], activeObligationTruncated: false },
      botState: { circuitOpen: false, pausedByAdmin: false, updatedAt: NOW - 5000 },
      orders: done120,
    },
  };
  const [, cnhOk] = evalCnhSignals(res120, NOW);
  assert.equal(cnhOk.status, "OK");
  assert.equal(cnhOk.detail.truncated, false);
  const oldStep = { id: "cnh_pending_batch#1", signal_id: "cnh_pending_batch", target_json: JSON.stringify({ batchIds: ["CNH-OLD-1"] }) };
  assert.equal(isStepTargetSatisfied(oldStep, Object.assign({}, cnhOk, { effective_status: "OK", detail_json: JSON.stringify(cnhOk.detail) })).ok, true);

  // 未识别状态 manual_review 必须保守计为活跃用户义务，不得误判清除！
  const resUnknownSt = {
    ok: true, status: 200,
    data: {
      ok: true, now: NOW,
      stats: { pending: 0, inFlightVolUsd: 100, todayFeeUsd: 50, activeObligationIds: ["CNH-REV-1"], activeObligationTruncated: false },
      botState: { circuitOpen: false, pausedByAdmin: false, updatedAt: NOW - 5000 },
      orders: [{ id: "CNH-REV-1", status: "manual_review", createdAt: NOW - 20 * 60 * 1000 }],
    },
  };
  const [, cnhRev] = evalCnhSignals(resUnknownSt, NOW);
  assert.equal(cnhRev.status, "BREACH");
  assert.equal(cnhRev.owes_user, true);
  assert.deepEqual(cnhRev.detail.activePaidIds, ["CNH-REV-1"]);
});

test("回放 14：R3-2 120 行 done 之外存在已知隐藏未结单 X 时必报 P0 BREACH（且不可收工）；历史回查仍有未结票据返回 hist_day_active_remaining 禁人工兜底", () => {
  const done120 = Array.from({ length: 120 }, (_, i) => ({ id: "CNH-DONE-" + i, status: "done", createdAt: NOW - 3600e3 }));
  const hiddenRes = {
    ok: true, status: 200,
    data: {
      ok: true, now: NOW,
      stats: { pending: 0, inFlightVolUsd: 500, todayFeeUsd: 500, activeObligationIds: ["CNH-HIDDEN-OLD"], activeObligationTruncated: false },
      botState: { circuitOpen: false, pausedByAdmin: false, updatedAt: NOW - 5000 },
      orders: done120,
    },
  };
  const [hSig, bSig] = evalCnhSignals(hiddenRes, NOW);
  assert.equal(bSig.status, "BREACH");
  assert.equal(bSig.is_p0, true);
  assert.equal(bSig.owes_user, true);
  assert.equal(bSig.count_val, 1);
  assert.deepEqual(bSig.detail.batchIds, ["CNH-HIDDEN-OLD"]);

  // 且 canFinishToday 必须返回 false
  const allSigs = [
    hSig, bSig,
    { id: "burn_relayer_health", status: "OK", observed_at: NOW - 5000, evaluated_at: NOW - 5000, ttl_sec: 180 },
    { id: "burn_relayer_cover", status: "OK", observed_at: NOW - 5000, evaluated_at: NOW - 5000, ttl_sec: 180 },
    { id: "sg_watchdog", status: "OK", observed_at: NOW - 5000, evaluated_at: NOW - 5000, ttl_sec: 180 },
  ];
  assert.equal(canFinishToday({ steps: [], signals: allSigs, lastTickAt: NOW - 5000, planFrozen: true, nowMs: NOW }).ok, false);

  // 历史回查已确认 Day 93 仍有 2 张未结票据（含未知状态）→ 必须返回 hist_day_active_remaining:2，绝不退化为 pool_day_mismatch！
  const histUnsettled = evalHistoricalBurnDay({
    ok: true, status: 200,
    data: { ok: true, day: 93, ticketsReadError: false, pool: { invariantOk: true }, tickets: [{ state: "queued" }, { state: "unknown_new_st" }] },
  }, 93, NOW);
  assert.equal(histUnsettled.ok, false);
  assert.equal(histUnsettled.activeCount, 2);
  const resCheck = isStepTargetSatisfied(
    { id: "burn_relayer_cover#p0#1", signal_id: "burn_relayer_cover", target_json: JSON.stringify({ day: 93 }) },
    { id: "burn_relayer_cover", effective_status: "OK", evaluated_at: NOW, detail_json: JSON.stringify({ day: 94, phase: "idle_zero_queue", verifiedHistoricalDays: { "93": histUnsettled } }) }
  );
  assert.equal(resCheck.ok, false);
  assert.equal(resCheck.reason, "hist_day_active_remaining:2");
});
