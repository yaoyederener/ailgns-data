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
  sha256Hex,
  verifyCockpitAdminKey,
  issueCockpitSessionCookie,
  clearCockpitSessionCookie,
  verifyCockpitSessionCookie,
  verifyCockpitHumanAuth,
  normalizeClientIpBucket,
  reserveLoginAttempt,
  clearLoginFailures,
  LOGIN_RL_MAX_PER_IP,
  LOGIN_RL_MAX_GLOBAL,
  LOGIN_RL_WINDOW_SEC,
} from "../lib/cockpit-auth.js";
import { onRequestGet as cockpitGet, onRequestPost as cockpitPost } from "../functions/api/cockpit.js";
import { onRequestGet as enterGet } from "../functions/cockpit/enter.js";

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

test("回放 15：burn-pool.js 毫秒/秒心跳严格解析 + 真 SQLite 零迁移单事务单调高水位原子批量对账全回归", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { readFileSync } = await import("node:fs");
  const { reconcileDiscoveredAssets, claimAssetAtomic } = await import("../lib/cockpit-db.js");

  const mkBurn = (hbObj) => ({
    ok: true, status: 200,
    data: {
      ok: true, day: 93, serverNowMs: NOW,
      pool: { relayer: "0x6d40", relayerDai: 5882, relayerDaiWei: "5882000000000000000000", invariantOk: true },
      capacity: { maxUsers: 26 },
      schedule: { cutoffTs: Math.floor(NOW / 1000) + 7200, targetOpenTs: Math.floor(NOW / 1000) + 7290, blockTs: Math.floor(NOW / 1000) - 10 },
      hb: hbObj,
      tickets: [{ state: "queued" }],
    },
  });
  // 已下线（retired:true）：没有心跳不算故障；但合约资金对不上、数据不全，照样报
  const gone = (over) => { const r = mkBurn(null); r.data.retired = true; r.data.capacity.maxUsers = 0; Object.assign(r.data.pool, over || {}); return evalBurnPoolSignals(r, NOW); };
  assert.deepEqual(gone().map((x) => [x.status, x.reason_code]), [["OK", "retired"], ["OK", "retired"]]);
  assert.equal(gone({ invariantOk: false })[1].status, "BREACH");
  assert.equal(gone({ rpcError: "x" })[1].status, "UNKNOWN");
  assert.equal(evalBurnPoolSignals(mkBurn(null), NOW)[0].reason_code, "heartbeat_stale");
  // 13 位毫秒（burn-pool.js Date.now()）→ OK
  const [hMs, cMs] = evalBurnPoolSignals(mkBurn({ ts: NOW - 12000 }), NOW);
  assert.equal(hMs.status, "OK");
  assert.equal(cMs.status, "OK");
  // 10 位秒 → OK
  assert.equal(evalBurnPoolSignals(mkBurn({ ts: Math.floor(NOW / 1000) - 12 }), NOW)[0].status, "OK");
  // 显式存在 tsMs 键时（含 null/undefined/畸形串/数组/抛错对象）一律 fail-closed 不回退 ts，且不抛异常
  assert.equal(evalBurnPoolSignals(mkBurn({ tsMs: NOW - 5000, ts: 1 }), NOW)[0].status, "OK");
  assert.equal(evalBurnPoolSignals(mkBurn({ tsMs: Math.floor(NOW / 1000) }), NOW)[0].reason_code, "heartbeat_stale");
  assert.equal(evalBurnPoolSignals(mkBurn({ tsMs: null, ts: NOW - 5000 }), NOW)[0].reason_code, "heartbeat_stale");
  assert.equal(evalBurnPoolSignals(mkBurn({ tsMs: undefined, ts: NOW - 5000 }), NOW)[0].reason_code, "heartbeat_stale");
  assert.equal(evalBurnPoolSignals(mkBurn({ tsMs: "bad", ts: NOW - 5000 }), NOW)[0].reason_code, "heartbeat_stale");
  assert.equal(evalBurnPoolSignals(mkBurn({ tsMs: [NOW - 5000], ts: NOW - 5000 }), NOW)[0].reason_code, "heartbeat_stale");
  assert.equal(evalBurnPoolSignals(mkBurn({ tsMs: { valueOf() { throw new Error("boom"); } }, ts: NOW - 5000 }), NOW)[0].reason_code, "heartbeat_stale");
  // 未来毫秒与微秒 → 严格 clock_skew_future 拦截
  assert.equal(evalBurnPoolSignals(mkBurn({ ts: NOW + 120000 }), NOW)[0].reason_code, "clock_skew_future");
  assert.equal(evalBurnPoolSignals(mkBurn({ ts: NOW * 1000 }), NOW)[0].reason_code, "clock_skew_future");

  const mkD1 = (rawDb, hooks = {}) => {
    const batchSizes = [];
    return {
      batchSizes,
      prepare(sql) {
        return {
          sql, args: [],
          bind(...a) { this.args = a; return this; },
          async first() { return rawDb.prepare(this.sql).get(...this.args) || null; },
          async all() { return { results: rawDb.prepare(this.sql).all(...this.args) }; },
          async run() { const r = rawDb.prepare(this.sql).run(...this.args); return { meta: { changes: r.changes } }; },
        };
      },
      async batch(stmts) {
        batchSizes.push(stmts.length);
        rawDb.exec("BEGIN");
        try {
          const out = stmts.map((s, idx) => {
            if (hooks.failStmtIdx !== undefined && idx === hooks.failStmtIdx) {
              throw new Error("injected_mid_batch_error");
            }
            if (/^\s*SELECT\b/i.test(s.sql)) return { results: rawDb.prepare(s.sql).all(...s.args) };
            const r = rawDb.prepare(s.sql).run(...s.args);
            return { meta: { changes: r.changes } };
          });
          rawDb.exec("COMMIT");
          return out;
        } catch (e) { rawDb.exec("ROLLBACK"); throw e; }
      },
    };
  };

  // 直接使用未修改的基线 schema.sql（0 表结构改动、0 迁移！）
  const rawDb = new DatabaseSync(":memory:");
  rawDb.exec(readFileSync(new URL("../workers/cockpit-worker/schema.sql", import.meta.url), "utf8"));
  rawDb.exec(`
    INSERT INTO ck_product (id, name, icon, tier, impact, enabled) VALUES
      ('otc', 'OTC', '💱', 'S+', 100, 1),
      ('cnh', 'CNH', '💴', 'S', 100, 1),
      ('disabled_prod', 'Disabled', '🚫', 'B', 20, 0);
  `);
  const hooks = {};
  const d1 = mkD1(rawDb, hooks);
  const T0 = Date.now() - 30000;

  // 1) 入口强校验：拒绝空白/冒号 source、非数组 items、非布尔 isComplete、秒/微秒/NaN/超24h旧包/远未来 nowMs
  for (const badSrc of ["sg:bad", " sg_systemd ", "sg systemd", "sg\tsystemd", "sg\nsystemd", ""]) {
    await assert.rejects(() => reconcileDiscoveredAssets(d1, badSrc, [], true, T0), /invalid_asset_source/);
  }
  await assert.rejects(() => reconcileDiscoveredAssets(d1, "sg_systemd", null, true, T0), /invalid_items/);
  await assert.rejects(() => reconcileDiscoveredAssets(d1, "sg_systemd", "bad", true, T0), /invalid_items/);
  await assert.rejects(() => reconcileDiscoveredAssets(d1, "sg_systemd", [], "true", T0), /invalid_is_complete/);
  await assert.rejects(() => reconcileDiscoveredAssets(d1, "sg_systemd", [], 1, T0), /invalid_is_complete/);
  await assert.rejects(() => reconcileDiscoveredAssets(d1, "sg_systemd", [], true, Math.floor(T0 / 1000)), /invalid_now_ms/);
  await assert.rejects(() => reconcileDiscoveredAssets(d1, "sg_systemd", [], true, T0 * 1000), /invalid_now_ms/);
  await assert.rejects(() => reconcileDiscoveredAssets(d1, "sg_systemd", [], true, NaN), /invalid_now_ms/);
  await assert.rejects(() => reconcileDiscoveredAssets(d1, "sg_systemd", [], true, Date.now() - 25 * 3600 * 1000), /invalid_now_ms/);
  await assert.rejects(() => reconcileDiscoveredAssets(d1, "sg_systemd", [], true, Date.now() + 180000), /invalid_now_ms/);

  // 2) 170 项单事务多行 UPSERT：注入中途第 6 条 SQL 失败 → 全事务 0 残留回滚 → 重试成功且在唯一 1 次 batch 内完成
  const items = Array.from({ length: 170 }, (_, i) => ({ native_id: `svc-${i}.service`, kind: i === 2 ? 4 : 3, state: "active", age_s: 0 }));
  items.push({ native_id: "svc-0.service", kind: 3, state: "failed", age_s: 9 });
  hooks.failStmtIdx = 6;
  await assert.rejects(() => reconcileDiscoveredAssets(d1, "sg_systemd", items, true, T0), /injected_mid_batch_error/);
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_asset").get().c, 0);
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_meta").get().c, 0);
  delete hooks.failStmtIdx;
  d1.batchSizes.length = 0;
  const r1 = await reconcileDiscoveredAssets(d1, "sg_systemd", items, true, T0);
  assert.equal(r1.seen, 170);
  assert.equal(r1.newCount, 170);
  assert.equal(r1.replayed, false);
  assert.equal(r1.stale, false);
  assert.equal(d1.batchSizes.length, 1);
  // 首次写入即必须为严格 13 位纯数字文本（绝无 .0 REAL 污染）
  assert.match(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_wm:sg_systemd'").get().v, /^\d{13}$/);
  assert.equal(JSON.parse(rawDb.prepare("SELECT meta_json FROM ck_asset WHERE id = 'sg_systemd:svc-0.service'").get().meta_json).st, "failed");

  // 3) 跨状态重放与迟到旧包防护：
  //    完整扫描 T0+1000 推进高水位至 T0+1000；
  //    随后站长认领 svc-99 为 claimed：
  //    - 同时间戳 T0+1000 重放 3 次 → replayed=true、0 写入，svc-99 miss_count=0；
  //    - 任意更早迟到扫描 T0+200/T0+400/T0+600（无论含新资产还是缺失 svc-99）→ stale=true、0 写入！
  const rPre = await reconcileDiscoveredAssets(d1, "sg_systemd", [{ native_id: "svc-0.service", kind: 3, state: "active", age_s: 0 }], true, T0 + 1000);
  assert.equal(rPre.replayed, false);
  rawDb.prepare("UPDATE ck_asset SET state = 'claimed', product_id = 'otc' WHERE id = 'sg_systemd:svc-99.service'").run();
  for (let i = 0; i < 3; i++) {
    const rr = await reconcileDiscoveredAssets(d1, "sg_systemd", [{ native_id: "svc-0.service", kind: 3, state: "active", age_s: 0 }], true, T0 + 1000);
    assert.equal(rr.replayed, true);
    assert.equal(rr.stale, false);
  }
  for (const lateTs of [T0 + 200, T0 + 400, T0 + 600]) {
    const rLate = await reconcileDiscoveredAssets(d1, "sg_systemd", [{ native_id: "late-new.service", kind: 3, state: "active", age_s: 0 }], true, lateTs);
    assert.equal(rLate.stale, true);
    assert.equal(rLate.newCount, 0);
  }
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_asset WHERE id = 'sg_systemd:late-new.service'").get().c, 0);
  assert.equal(rawDb.prepare("SELECT miss_count FROM ck_asset WHERE id = 'sg_systemd:svc-99.service'").get().miss_count, 0);

  // 4) 认领 svc-0、svc-1、svc-2；畸形对象字段绝不抛 TypeError 且禁 sweep；超 300 条截断禁 sweep
  rawDb.prepare("UPDATE ck_asset SET state = 'claimed', product_id = 'otc' WHERE id IN ('sg_systemd:svc-0.service','sg_systemd:svc-1.service','sg_systemd:svc-2.service')").run();
  const rBad = await reconcileDiscoveredAssets(d1, "sg_systemd", [
    { native_id: "svc-0.service", kind: { toString: null } },
    { native_id: "svc-1.service", age_s: true },
    { native_id: "svc-2.service", state: ["ok"] },
  ], true, T0 + 1200);
  assert.equal(rBad.complete, false);
  assert.equal(rBad.invalidCount, 3);
  assert.equal(rawDb.prepare("SELECT miss_count FROM ck_asset WHERE id = 'sg_systemd:svc-1.service'").get().miss_count, 0);

  // 超 300 条严格前置拒绝（too_many_items）：0 资产入库、0 回执、不推进高水位，同时间戳改发合法 <=300 条可正常入库！
  const wmBeforeOver = Number(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_wm:sg_systemd'").get().v);
  const over300 = Array.from({ length: 305 }, (_, i) => ({ native_id: `ov-${i}.service`, kind: 3, state: "active", age_s: 0 }));
  await assert.rejects(() => reconcileDiscoveredAssets(d1, "sg_systemd", over300, true, T0 + 1400), /too_many_items/);
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_asset WHERE native_id LIKE 'ov-%'").get().c, 0);
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_meta WHERE k = ?").get(`asset_scan:sg_systemd:${T0 + 1400}`).c, 0);
  assert.equal(Number(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_wm:sg_systemd'").get().v), wmBeforeOver);
  const rAfterOverOk = await reconcileDiscoveredAssets(d1, "sg_systemd", [{ native_id: "svc-0.service", kind: 3, state: "active", age_s: 0 }], false, T0 + 1400);
  assert.equal(rAfterOverOk.replayed, false);
  assert.equal(rAfterOverOk.stale, false);
  assert.equal(rAfterOverOk.truncated, false);
  assert.equal(Number(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_wm:sg_systemd'").get().v), T0 + 1400);

  // 5) 同时间戳 T0+2000 冲突载荷原子回滚并抛 reconcile_replay_conflict；主键范围清理绝不误删 assetXscan:keep
  rawDb.prepare("INSERT INTO ck_meta (k, v, updated_at) VALUES ('assetXscan:keep', 'keep', 1)").run();
  const rFirst = await reconcileDiscoveredAssets(d1, "sg_systemd", [{ native_id: "svc-0.service", kind: 3, state: "active", age_s: 0 }], true, T0 + 2000);
  assert.equal(rFirst.replayed, false);
  assert.equal(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'assetXscan:keep'").get().v, "keep");
  await assert.rejects(
    () => reconcileDiscoveredAssets(d1, "sg_systemd", [{ native_id: "conflict-new.service", kind: 3, state: "active", age_s: 0 }], true, T0 + 2000),
    /reconcile_replay_conflict/
  );
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_asset WHERE id = 'sg_systemd:conflict-new.service'").get().c, 0);

  // 6) 完整缺失累计 + 同轮 A 恢复 B 离线精确返回 offlineFlagged=1 + 缺省 kind 保留既有 kind=4
  //    此时 svc-1 与 svc-99 均 miss=1，svc-2 miss=1
  await reconcileDiscoveredAssets(d1, "sg_systemd", [{ native_id: "svc-0.service", kind: 3, state: "active", age_s: 0 }, { native_id: "svc-2.service", state: "active", age_s: 0 }], true, T0 + 3000);
  assert.equal(rawDb.prepare("SELECT kind FROM ck_asset WHERE id = 'sg_systemd:svc-2.service'").get().kind, 4); // 省略 kind 保留原 kind=4
  const rOff = await reconcileDiscoveredAssets(d1, "sg_systemd", [{ native_id: "svc-0.service", kind: 3, state: "active", age_s: 0 }], true, T0 + 4000);
  assert.equal(rOff.offlineFlagged, 2); // svc-1 与 svc-99 满 3 次转 suspected_offline
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'sg_systemd:svc-1.service'").get().state, "suspected_offline");

  // 迟到包 T0+3500 (< 高水位 T0+4000) 企图恢复 svc-1 → 必判 stale=true、0 写入！
  const rLateRec = await reconcileDiscoveredAssets(d1, "sg_systemd", [{ native_id: "svc-1.service", kind: 3, state: "stale_active", age_s: 0 }], false, T0 + 3500);
  assert.equal(rLateRec.stale, true);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'sg_systemd:svc-1.service'").get().state, "suspected_offline");

  // T0+5000 svc-2 miss=2；T0+6000 同轮 svc-1 恢复 (-1) 且 svc-2 满 3 次离线 (+1) → offlineFlagged 精确为 1！
  await reconcileDiscoveredAssets(d1, "sg_systemd", [{ native_id: "svc-0.service", kind: 3, state: "active", age_s: 0 }], true, T0 + 5000);
  const rBoth = await reconcileDiscoveredAssets(d1, "sg_systemd", [{ native_id: "svc-0.service", kind: 3, state: "active", age_s: 0 }, { native_id: "svc-1.service", kind: 3, state: "recovered", age_s: 0 }], true, T0 + 6000);
  assert.equal(rBoth.offlineFlagged, 1);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'sg_systemd:svc-1.service'").get().state, "claimed");
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'sg_systemd:svc-2.service'").get().state, "suspected_offline");

  // 7) 隔离验证 MAX_RCPT_EXPR（GPT WARN 1）：
  //    在独立来源 src_rcpt 上，唯一资产 u.service 最后观测于 T0，随后 T0+1000 / T0+2000 / T0+3000 三次完整空扫描使其离线（MAX_SEEN 仍为 T0）；
  //    再删除或未来污染 asset_wm:src_rcpt → 发送介于 T0 与 T0+3000 之间的迟到包 T0+2500（> MAX_SEEN=T0 但 < D: 回执 T0+3000）必须仍判 stale=true、绝不误恢复！
  await reconcileDiscoveredAssets(d1, "src_rcpt", [{ native_id: "u.service", kind: 3, state: "active", age_s: 0 }], true, T0);
  await claimAssetAtomic(d1, { assetId: "src_rcpt:u.service", productId: "otc", nextState: "claimed", operationId: `claim_${T0 + 100}_rcpt01`, opCreatedAtMs: T0 + 100, expectedVersion: 0, actor: "owner", nowMs: T0 + 100 });
  for (const et of [T0 + 1000, T0 + 2000, T0 + 3000]) {
    await reconcileDiscoveredAssets(d1, "src_rcpt", [], true, et);
  }
  assert.equal(rawDb.prepare("SELECT state, last_seen_at FROM ck_asset WHERE id = 'src_rcpt:u.service'").get().state, "suspected_offline");
  assert.equal(rawDb.prepare("SELECT last_seen_at FROM ck_asset WHERE id = 'src_rcpt:u.service'").get().last_seen_at, T0);
  rawDb.prepare("UPDATE ck_meta SET v = '1800000000000000' WHERE k = 'asset_wm:src_rcpt'").run();
  const rRcptIso = await reconcileDiscoveredAssets(d1, "src_rcpt", [{ native_id: "u.service", state: "stale_rec", age_s: 0 }], false, T0 + 2500);
  assert.equal(rRcptIso.stale, true);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src_rcpt:u.service'").get().state, "suspected_offline");

  // 验证被未来微秒污染的 last_seen_at 行在更新扫描 T0+7000 时正常自愈恢复
  rawDb.prepare("UPDATE ck_asset SET last_seen_at = 1800000000000000, state = 'suspected_offline', miss_count = 3 WHERE id = 'sg_systemd:svc-2.service'").run();
  const rHeal = await reconcileDiscoveredAssets(d1, "sg_systemd", [{ native_id: "svc-2.service", state: "healed", age_s: 0 }], false, T0 + 7000);
  assert.equal(rHeal.stale, false);
  const s2Healed = rawDb.prepare("SELECT state, miss_count, last_seen_at FROM ck_asset WHERE id = 'sg_systemd:svc-2.service'").get();
  assert.equal(s2Healed.state, "claimed");
  assert.equal(s2Healed.miss_count, 0);
  assert.equal(s2Healed.last_seen_at, T0 + 7000);

  // 8) 认领时间边界 + 跨请求永久幂等回执 + 24h 首次创建窗 + 资产单调版本乐观锁 + 持久化 D:409E/D:409F/D:409V 全回归：
  //    (a) 全部使用合法 6+ 位随机后缀的 operationId，精准断言每个目标校验错误且未持久化前置校验严格返回 terminal:false！
  const rBad1 = await claimAssetAtomic(d1, { assetId: ["src2:a.service"], productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_bad001`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 });
  assert.equal(rBad1.status, 400); assert.equal(rBad1.terminal, false); assert.match(rBad1.error, /资产 ID/);
  const rBad2 = await claimAssetAtomic(d1, { assetId: { toString: null }, productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_bad002`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 });
  assert.equal(rBad2.status, 400); assert.equal(rBad2.terminal, false); assert.match(rBad2.error, /资产 ID/);
  const rBad3 = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: { toString: null }, nextState: "claimed", actor: "owner", operationId: `claim_${T0}_bad003`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 });
  assert.equal(rBad3.status, 400); assert.equal(rBad3.terminal, false); assert.match(rBad3.error, /产品 ID/);
  const rBad4 = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "bad id", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_bad004`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 });
  assert.equal(rBad4.status, 400); assert.equal(rBad4.terminal, false); assert.match(rBad4.error, /产品 ID/);
  const rBad5 = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_bad005`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: Date.now() + 180000 });
  assert.equal(rBad5.status, 400); assert.equal(rBad5.terminal, false); assert.match(rBad5.error, /无效时间戳/);
  const rBad6 = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", operationId: `claim_${T0}_bad006`, opCreatedAtMs: T0, expectedVersion: 0, actor: undefined, nowMs: T0 });
  assert.equal(rBad6.status, 400); assert.equal(rBad6.terminal, false); assert.match(rBad6.error, /操作者/);
  const rBad7 = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", operationId: `claim_${T0}_bad007`, opCreatedAtMs: T0, expectedVersion: 0, actor: 123, nowMs: T0 });
  assert.equal(rBad7.status, 400); assert.equal(rBad7.terminal, false); assert.match(rBad7.error, /操作者/);
  const rBad8 = await claimAssetAtomic(d1, { assetId: "src2:a.service\ninjected", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_bad008`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 });
  assert.equal(rBad8.status, 400); assert.equal(rBad8.terminal, false); assert.match(rBad8.error, /控制字符/);
  const rBad8b = await claimAssetAtomic(d1, { assetId: "\nsrc2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_bad08b`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 });
  assert.equal(rBad8b.status, 400); assert.equal(rBad8b.terminal, false); assert.match(rBad8b.error, /控制字符/);
  const rBad8c = await claimAssetAtomic(d1, { assetId: "src2:a.service\t\r", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_bad08c`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 });
  assert.equal(rBad8c.status, 400); assert.equal(rBad8c.terminal, false); assert.match(rBad8c.error, /控制字符/);
  const rBad9 = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", operationId: `claim_${T0}_bad009`, opCreatedAtMs: T0, expectedVersion: 0, actor: "owner\nq\nignored\nv", nowMs: T0 });
  assert.equal(rBad9.status, 400); assert.equal(rBad9.terminal, false); assert.match(rBad9.error, /操作者/);
  // 缺失必填自有属性：nextState / actor / claimed 时缺失或空或 null productId → 一律返回 400 terminal:false 且 0 写入！
  const rMissNext = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", actor: "owner", operationId: `claim_${T0}_mnext1`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 });
  assert.equal(rMissNext.status, 400); assert.equal(rMissNext.terminal, false); assert.match(rMissNext.error, /nextState/);
  const rMissActor = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", operationId: `claim_${T0}_mact01`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 });
  assert.equal(rMissActor.status, 400); assert.equal(rMissActor.terminal, false); assert.match(rMissActor.error, /actor/);
  for (const badProd of [{}, { productId: null }, { productId: "" }, { productId: "   " }]) {
    const rMissProd = await claimAssetAtomic(d1, { assetId: "src2:a.service", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_mprd01`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0, ...badProd });
    assert.equal(rMissProd.status, 400); assert.equal(rMissProd.terminal, false); assert.match(rMissProd.error, /productId/);
  }
  assert.equal((await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", expectedVersion: 0, nowMs: T0 })).status, 400); // 缺少 operationId
  assert.equal((await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: "short", opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 })).status, 400); // 太短
  assert.equal((await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: "op_no_timestamp_01", expectedVersion: 0, nowMs: T0 })).status, 400); // 既无 opCreatedAtMs 又无内嵌时间戳必拒
  assert.equal((await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_mismatch`, opCreatedAtMs: T0 + 1, expectedVersion: 0, nowMs: T0 })).status, 400); // 显式时间与 ID 内嵌时间不一致必拒
  // 缺失 opCreatedAtMs、显式 null opCreatedAtMs 或缺失 expectedVersion（操作 ID 本身合法，带全参仍可能准入）→
  // 必须返回 400 terminal:false，绝不谎报该 operationId 已永久终态！
  const rMissCreated = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_miss001`, expectedVersion: 0, nowMs: T0 });
  assert.equal(rMissCreated.status, 400); assert.equal(rMissCreated.terminal, false); assert.match(rMissCreated.error, /opCreatedAtMs/);
  const rNullCreated = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_null001`, opCreatedAtMs: null, expectedVersion: 0, nowMs: T0 });
  assert.equal(rNullCreated.status, 400); assert.equal(rNullCreated.terminal, false); assert.match(rNullCreated.error, /opCreatedAtMs/);
  const rMissVer = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_mver001`, opCreatedAtMs: T0, nowMs: T0 });
  assert.equal(rMissVer.status, 400); assert.equal(rMissVer.terminal, false); assert.match(rMissVer.error, /expectedVersion/);
  const r404 = await claimAssetAtomic(d1, { assetId: "src2:nonexistent.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_404test`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 });
  assert.equal(r404.status, 404);
  assert.equal(r404.replayed, false);
  assert.equal(r404.terminal, true);
  assert.equal(r404.operationId, `claim_${T0}_404test`);
  const r404Rep = await claimAssetAtomic(d1, { assetId: "src2:nonexistent.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0}_404test`, opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 });
  assert.equal(r404Rep.status, 404);
  assert.equal(r404Rep.replayed, true);
  assert.equal(r404Rep.terminal, true);
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_meta WHERE k = 'asset_claim_at:src2:nonexistent.service'").get().c, 0);

  //    (b) 新来源 src2 在 T0 发现 a.service 与 legacy-claimed.service（并显式断言含反斜杠 systemd 转义单元名成功入库、invalidCount===0、complete===true）：
  const rSrc2Init = await reconcileDiscoveredAssets(d1, "src2", [
    { native_id: "a.service", kind: 3, state: "active", age_s: 0 },
    { native_id: "legacy-claimed.service", kind: 3, state: "active", age_s: 0 },
    { native_id: "systemd-fsck@dev-disk-by\\x2dlabel-UEFI.service", kind: 3, state: "active", age_s: 0 },
  ], true, T0);
  assert.equal(rSrc2Init.invalidCount, 0);
  assert.equal(rSrc2Init.complete, true);
  assert.equal(rSrc2Init.seen, 3);
  assert.equal(
    rawDb.prepare("SELECT COUNT(*) AS c FROM ck_asset WHERE id = ?").get("src2:systemd-fsck@dev-disk-by\\x2dlabel-UEFI.service").c,
    1
  );
  // 无内嵌时间戳的 opaque ID（即便传了新鲜或过期的 opCreatedAtMs）在无历史回执时必被 400 terminal:true 拒绝，绝不允许刷新时间蒙混重试！
  const rOpaqueExpired = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: "op_opaque_no_ts_01", opCreatedAtMs: T0 - 25 * 3600 * 1000, expectedVersion: 0, nowMs: T0 });
  assert.equal(rOpaqueExpired.status, 400);
  assert.equal(rOpaqueExpired.terminal, true);
  const rOpaqueRefreshed = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: "op_opaque_no_ts_01", opCreatedAtMs: T0, expectedVersion: 0, nowMs: T0 });
  assert.equal(rOpaqueRefreshed.status, 400);
  assert.equal(rOpaqueRefreshed.terminal, true);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "unclaimed");

  // 从未提交且内嵌首次创建时间超过 24h 的旧操作 → 原子持久化 D:409E 返回 409 terminal:true + expired:true，重放仍 409 replayed:true，0 写入！
  const expiredTs = T0 - 25 * 3600 * 1000;
  const expOpId = `claim_${expiredTs}_stale25h`;
  const rExpired = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: expOpId, opCreatedAtMs: expiredTs, expectedVersion: 0, nowMs: T0 });
  assert.equal(rExpired.status, 409);
  assert.equal(rExpired.terminal, true);
  assert.equal(rExpired.expired, true);
  assert.equal(rExpired.replayed, false);
  assert.match(rawDb.prepare("SELECT v FROM ck_meta WHERE k = ?").get(`asset_op:${expOpId}`).v, /^D:409E:/);
  const rExpiredRep = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: expOpId, opCreatedAtMs: expiredTs, expectedVersion: 0, nowMs: T0 + 500 });
  assert.equal(rExpiredRep.status, 409);
  assert.equal(rExpiredRep.replayed, true);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "unclaimed");

  // 未来超窗 (+25h) 首次提交返回终态 409 (expired=false) 并原子持久化 D:409F 回执；重放仍永久返回 409 replayed:true 且 0 写入！
  const future25h = T0 + 25 * 3600 * 1000;
  const futOpId = `claim_${future25h}_fut25h01`;
  const rFut1 = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: futOpId, opCreatedAtMs: future25h, expectedVersion: 0, nowMs: T0 });
  assert.equal(rFut1.status, 409);
  assert.equal(rFut1.terminal, true);
  assert.equal(rFut1.expired, false);
  assert.equal(rFut1.replayed, false);
  assert.match(rawDb.prepare("SELECT v FROM ck_meta WHERE k = ?").get(`asset_op:${futOpId}`).v, /^D:409F:/);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "unclaimed");
  const rFut2 = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: futOpId, opCreatedAtMs: future25h, expectedVersion: 0, nowMs: T0 + 1000 });
  assert.equal(rFut2.status, 409);
  assert.equal(rFut2.terminal, true);
  assert.equal(rFut2.replayed, true);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "unclaimed");

  // 验证人为预置残留历史 P:<oldNonce>:<opSig> 绝不能绕过本次事务准入写库，必触发 409 冲突且 0 写入！
  const { createHash: mkHash } = await import("node:crypto");
  const staleOpId = `claim_${T0}_staleP01`;
  const staleSig = mkHash("sha256").update(JSON.stringify(["src2:a.service", "otc", "claimed", "owner", T0, 0])).digest("hex");
  rawDb.prepare("INSERT INTO ck_meta (k, v, updated_at) VALUES (?, ?, ?)").run(`asset_op:${staleOpId}`, `P:stale0000001:${staleSig}`, T0);
  const rStaleP = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", operationId: staleOpId, opCreatedAtMs: T0, expectedVersion: 0, actor: "owner", nowMs: T0 });
  assert.equal(rStaleP.status, 409);
  assert.equal(rStaleP.terminal, true);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "unclaimed");

  // 客户端轻微时钟前漂 (+30s，在 MAX_OP_FUTURE_SKEW_MS=70s 容差内) 正常受理，超过 70s 未来容差则触发 D:409F！
  const fastClientTs = T0 + 30 * 1000;
  const rFastClient = await claimAssetAtomic(d1, { assetId: "src2:nonexistent_fast.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${fastClientTs}_fast30s`, opCreatedAtMs: fastClientTs, expectedVersion: 0, nowMs: T0 });
  assert.equal(rFastClient.status, 404);
  assert.equal(rFastClient.terminal, true);

  // getMetaMap 精确按核心业务键点查，且 loadCockpitSnapshot 始终返回安全整数 serverNowMs 与资产 version
  const { getMetaMap, loadCockpitSnapshot } = await import("../lib/cockpit-db.js");
  rawDb.prepare("INSERT OR REPLACE INTO ck_meta (k, v, updated_at) VALUES ('last_tick_at', ?, ?)").run(String(T0), T0);
  const metaMap = await getMetaMap(d1);
  assert.equal(metaMap.last_tick_at.v, String(T0));
  assert.equal(metaMap[`asset_op:claim_${fastClientTs}_fast30s`], undefined);
  const snapCheck = await loadCockpitSnapshot(d1, T0);
  assert.equal(snapCheck.serverNowMs, T0);
  assert.ok(snapCheck.assets.length >= 100);
  assert.equal(snapCheck.assets.find((x) => x.id === "src2:a.service").version, 0);

  // 目标产品不存在或已停用时，单事务持久化 D:400P 返回 400 terminal:true，绝不修改资产且重放幂等！
  for (const badProd of ["ghost_prod", "disabled_prod"]) {
    const badProdOp = `claim_${T0 + 1200}_badp${badProd.slice(0, 5)}`;
    const rBp1 = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: badProd, nextState: "claimed", actor: "owner", operationId: badProdOp, opCreatedAtMs: T0 + 1200, expectedVersion: 0, nowMs: T0 + 1200 });
    assert.equal(rBp1.status, 400);
    assert.equal(rBp1.terminal, true);
    assert.equal(rBp1.replayed, false);
    assert.ok(Number.isSafeInteger(rBp1.serverNowMs));
    assert.match(rawDb.prepare("SELECT v FROM ck_meta WHERE k = ?").get(`asset_op:${badProdOp}`).v, /^D:400P:/);
    const rBp2 = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: badProd, nextState: "claimed", actor: "owner", operationId: badProdOp, opCreatedAtMs: T0 + 1200, expectedVersion: 0, nowMs: T0 + 1250 });
    assert.equal(rBp2.status, 400);
    assert.equal(rBp2.replayed, true);
    assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "unclaimed");
  }

  const origDateNow = Date.now;
  try {
    Date.now = () => origDateNow() + 150000;
    const skewedNow = origDateNow() + 150000;
    const rSkew = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${skewedNow}_skew01`, opCreatedAtMs: skewedNow, expectedVersion: 0, nowMs: skewedNow });
    assert.equal(rSkew.status, 503);
    assert.equal(rSkew.terminal, false); // 时钟临时偏移绝不标 terminal，防止前端误删未决 operationId！
    assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "unclaimed");
    assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_event WHERE ref_id = 'src2:a.service'").get().c, 0);
    assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_meta WHERE k = 'asset_claim_at:src2:a.service'").get().c, 0);
    assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_meta WHERE k = ?").get(`asset_op:claim_${skewedNow}_skew01`).c, 0);
    // 不存在资产 + 超前数据库时钟也返回 503 terminal:false 且 0 写入
    assert.equal((await claimAssetAtomic(d1, { assetId: "src2:missing.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${skewedNow}_skew02`, opCreatedAtMs: skewedNow, expectedVersion: 0, nowMs: skewedNow })).status, 503);
  } finally {
    Date.now = origDateNow;
  }
  // 首次认领 (v0 -> v1) 原子递增 asset_ver 并写 13 位 asset_claim_at
  const opFirst = `claim_${T0 + 3900}_first01`;
  const rFirstClaim = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: opFirst, opCreatedAtMs: T0 + 3900, expectedVersion: 0, nowMs: T0 + 3900 });
  assert.equal(rFirstClaim.ok, true);
  assert.equal(rFirstClaim.replayed, false);
  assert.equal(rFirstClaim.terminal, true);
  assert.equal(rFirstClaim.currentVersion, 1);
  assert.equal(rFirstClaim.operationId, opFirst);
  assert.match(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_claim_at:src2:a.service'").get().v, /^\d{13}$/);
  assert.equal(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_ver:src2:a.service'").get().v, "1");
  assert.equal(rawDb.prepare("SELECT actor FROM ck_event WHERE ref_id = 'src2:a.service' ORDER BY rowid DESC LIMIT 1").get().actor, "owner");

  // 双标签页反序提交防覆盖回归：标签页 A 在 v0 时发起的延迟相反操作 (ignore, expectedVersion=0) 晚到，
  // 此时版本已是 v1 → 原子持久化 D:409V 返回 409 versionConflict:true 且 0 写入，绝不覆盖刚刚成功的 claimed 状态！
  const opTabALate = `ignore_${T0 + 3850}_tabAlate`;
  const rVerConflict = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "", nextState: "ignored", operationId: opTabALate, opCreatedAtMs: T0 + 3850, expectedVersion: 0, actor: "owner", nowMs: T0 + 3910 });
  assert.equal(rVerConflict.status, 409);
  assert.equal(rVerConflict.terminal, true);
  assert.equal(rVerConflict.versionConflict, true);
  assert.equal(rVerConflict.replayed, false);
  assert.equal(rVerConflict.currentVersion, 1);
  assert.match(rawDb.prepare("SELECT v FROM ck_meta WHERE k = ?").get(`asset_op:${opTabALate}`).v, /^D:409V:/);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "claimed"); // 绝不覆盖！
  // 再次重放该冲突操作 → 永久返回 409 replayed:true
  const rVerConflictRep = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "", nextState: "ignored", operationId: opTabALate, opCreatedAtMs: T0 + 3850, expectedVersion: 0, actor: "owner", nowMs: T0 + 3920 });
  assert.equal(rVerConflictRep.status, 409);
  assert.equal(rVerConflictRep.replayed, true);

  // 同 operationId 不同参数 → 409 terminal:true 冲突且 0 写入！
  const rConflict = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "cnh", nextState: "claimed", actor: "owner", operationId: opFirst, opCreatedAtMs: T0 + 3900, expectedVersion: 0, nowMs: T0 + 3900 });
  assert.equal(rConflict.status, 409);
  assert.equal(rConflict.terminal, true);
  assert.equal(rawDb.prepare("SELECT product_id FROM ck_asset WHERE id = 'src2:a.service'").get().product_id, "otc");

  // 持有最新版本号 v1 执行第二次认领 (v1 -> v2)
  const opHeal = `claim_${T0 + 4000}_heal02`;
  rawDb.prepare("UPDATE ck_meta SET v = ? WHERE k = 'asset_claim_at:src2:a.service'").run(String(Date.now() + 600000)); // 污染未来 10 分钟
  const rHealClaim = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", operationId: opHeal, opCreatedAtMs: T0 + 4000, expectedVersion: 1, actor: "owner", nowMs: T0 + 4000 });
  assert.equal(rHealClaim.ok, true);
  assert.equal(rHealClaim.currentVersion, 2);
  assert.equal(rawDb.prepare("SELECT product_id FROM ck_asset WHERE id = 'src2:a.service'").get().product_id, "otc");
  assert.equal(Number(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_claim_at:src2:a.service'").get().v), T0 + 4000);
  // 模拟旧版仅写 ck_event 的存量认领
  rawDb.prepare("UPDATE ck_asset SET state = 'claimed', product_id = 'cnh', miss_count = 0 WHERE id = 'src2:legacy-claimed.service'").run();
  rawDb.prepare("INSERT INTO ck_event (ts, actor, type, ref_id, from_state, to_state, reason, data_json) VALUES (?, 'owner', 'claim_asset', 'src2:legacy-claimed.service', 'unclaimed', 'claimed', 'cnh', '{}')").run(T0 + 4000);

  //    (c) 连续收到 T0+1000 / T0+2000 / T0+3000 三次完整空扫描（高于旧水位 T0，但早于认领时间 T0+4000）→ a.service 与 legacy-claimed.service 均保持 miss_count=0 且版本保持 v2！
  for (const tsBeforeClaim of [T0 + 1000, T0 + 2000, T0 + 3000]) {
    const rbc = await reconcileDiscoveredAssets(d1, "src2", [], true, tsBeforeClaim);
    assert.equal(rbc.stale, false);
    assert.equal(rbc.offlineFlagged, 0);
  }
  assert.equal(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_ver:src2:a.service'").get().v, "2");
  for (const id of ["src2:a.service", "src2:legacy-claimed.service"]) {
    const row = rawDb.prepare("SELECT state, miss_count FROM ck_asset WHERE id = ?").get(id);
    assert.equal(row.state, "claimed");
    assert.equal(row.miss_count, 0);
  }
  //    (d) 晚于认领时刻的 T0+5000 (v2->v3, miss=1) / T0+6000 (v3->v4, miss=2) 两次完整空扫描 →
  //        (d1) 此前持旧版本 v2 发起的全新延迟认领请求必被 D:409V 拒绝且绝不清零 miss_count=2！（RED1 BLOCKER 1！）
  //        (d2) 但已提交过的原认领 opHeal 重放仍命中永久 D:200 返回 replayed:true、0 写入、绝不清零 miss_count=2！
  //        (d3) 第 3 次空扫描 T0+7000 (v4->v5) 正常将 a.service 转入 suspected_offline！
  await reconcileDiscoveredAssets(d1, "src2", [], true, T0 + 5000);
  await reconcileDiscoveredAssets(d1, "src2", [], true, T0 + 6000);
  assert.equal(rawDb.prepare("SELECT miss_count FROM ck_asset WHERE id = 'src2:a.service'").get().miss_count, 2);
  assert.equal(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_ver:src2:a.service'").get().v, "4");
  const rLateAfter2Miss = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0 + 4500}_late2m`, opCreatedAtMs: T0 + 4500, expectedVersion: 2, nowMs: T0 + 6100 });
  assert.equal(rLateAfter2Miss.status, 409);
  assert.equal(rLateAfter2Miss.versionConflict, true);
  assert.equal(rLateAfter2Miss.currentVersion, 4);
  assert.equal(rawDb.prepare("SELECT miss_count FROM ck_asset WHERE id = 'src2:a.service'").get().miss_count, 2); // 绝不清零！
  const evBeforeRep = rawDb.prepare("SELECT COUNT(*) AS c FROM ck_event WHERE ref_id = 'src2:a.service'").get().c;
  const rRepAfterMiss = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", operationId: opHeal, opCreatedAtMs: T0 + 4000, expectedVersion: 1, actor: "owner", nowMs: T0 + 6500 });
  assert.equal(rRepAfterMiss.ok, true);
  assert.equal(rRepAfterMiss.replayed, true);
  assert.equal(rawDb.prepare("SELECT miss_count FROM ck_asset WHERE id = 'src2:a.service'").get().miss_count, 2); // 绝不清零！
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_event WHERE ref_id = 'src2:a.service'").get().c, evBeforeRep); // 绝不重复写事件！
  const r3rdMiss = await reconcileDiscoveredAssets(d1, "src2", [], true, T0 + 7000);
  assert.equal(r3rdMiss.offlineFlagged, 2);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "suspected_offline");
  // 扫描离线 (claimed v4 -> suspected_offline v5) 必须原子递增 asset_ver！
  // 此前读到 v4 的延迟认领请求必被 D:409V 拒绝且绝不覆盖 suspected_offline 或清零 miss_count！
  assert.equal(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_ver:src2:a.service'").get().v, "5");
  const rStaleClaimAfterOff = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", operationId: `claim_${T0 + 6900}_lateoff`, opCreatedAtMs: T0 + 6900, expectedVersion: 4, actor: "owner", nowMs: T0 + 7100 });
  assert.equal(rStaleClaimAfterOff.status, 409);
  assert.equal(rStaleClaimAfterOff.versionConflict, true);
  assert.equal(rStaleClaimAfterOff.currentVersion, 5);
  assert.equal(rawDb.prepare("SELECT state, miss_count FROM ck_asset WHERE id = 'src2:a.service'").get().state, "suspected_offline");
  assert.equal(rawDb.prepare("SELECT miss_count FROM ck_asset WHERE id = 'src2:a.service'").get().miss_count, 3);

  // 扫描恢复 (suspected_offline v5 -> claimed v6) 同样原子递增 asset_ver！
  // 此前读到 v5 的延迟忽略请求必被 D:409V 拒绝且绝不覆盖恢复后的 claimed 状态！
  await reconcileDiscoveredAssets(d1, "src2", [{ native_id: "a.service", kind: 3, state: "active", age_s: 0 }], false, T0 + 7200);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "claimed");
  assert.equal(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_ver:src2:a.service'").get().v, "6");
  const rStaleIgnAfterRec = await claimAssetAtomic(d1, { assetId: "src2:a.service", nextState: "ignored", operationId: `ignore_${T0 + 7150}_laterec`, opCreatedAtMs: T0 + 7150, expectedVersion: 5, actor: "owner", nowMs: T0 + 7250 });
  assert.equal(rStaleIgnAfterRec.status, 409);
  assert.equal(rStaleIgnAfterRec.versionConflict, true);
  assert.equal(rStaleIgnAfterRec.currentVersion, 6);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "claimed");

  //    (e) 模拟 10 天后（>7天）：把 opHeal 的回执 updated_at 调为 10 天前再持 v6 执行新操作 ignore_asset (v6 -> v7，且 ignore 绝不改 product_id) →
  //        永久回执绝不被删除！随后旧认领 opHeal 重试仍命中 D:200 返回 replayed:true, currentState:"ignored", currentVersion:7 且绝不覆盖 ignored 状态！
  rawDb.prepare("UPDATE ck_meta SET updated_at = ? WHERE k = ?").run(T0 - 10 * 86400 * 1000, `asset_op:${opHeal}`);
  const rIgn = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "hack_prod", nextState: "ignored", operationId: `ignore_${T0 + 7500}_new003`, opCreatedAtMs: T0 + 7500, expectedVersion: 6, actor: "owner", nowMs: T0 + 7500 });
  assert.equal(rIgn.ok, true);
  assert.equal(rIgn.currentVersion, 7);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "ignored");
  assert.equal(rawDb.prepare("SELECT product_id FROM ck_asset WHERE id = 'src2:a.service'").get().product_id, "otc"); // ignore 绝不覆盖 product_id！
  assert.equal(rawDb.prepare("SELECT reason FROM ck_event WHERE ref_id = 'src2:a.service' ORDER BY rowid DESC LIMIT 1").get().reason, "otc"); // 审计 reason 亦保留原 product_id！
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_meta WHERE k = ?").get(`asset_op:${opHeal}`).c, 1); // 10 天后回执依然存在！
  const rOldClaimRep = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", operationId: opHeal, opCreatedAtMs: T0 + 4000, expectedVersion: 1, actor: "owner", nowMs: T0 + 7600 });
  assert.equal(rOldClaimRep.ok, true);
  assert.equal(rOldClaimRep.replayed, true);
  assert.equal(rOldClaimRep.currentState, "ignored");
  assert.equal(rOldClaimRep.currentVersion, 7);
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "ignored"); // 绝不覆盖！

  //    (f) 历史已落库 opaque ID 回执仅允许原参数集合只读重放；额外传入 expectedVersion / opCreatedAtMs（含显式 null 与 undefined！）必拒 400 terminal:true 绝不静默忽略！
  const { createHash } = await import("node:crypto");
  const legSig = createHash("sha256").update(JSON.stringify(["src2:a.service", "otc", "claimed", "owner"])).digest("hex");
  rawDb.prepare("INSERT INTO ck_meta (k, v, updated_at) VALUES ('asset_op:op_legacy_opaque_ok', ?, ?)").run(`D:200:${legSig}`, T0);
  for (const extra of [{ expectedVersion: 99 }, { opCreatedAtMs: T0 }, { expectedVersion: null }, { opCreatedAtMs: null }, { expectedVersion: undefined }]) {
    const rLegBad = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", operationId: "op_legacy_opaque_ok", actor: "owner", nowMs: T0 + 7700, ...extra });
    assert.equal(rLegBad.status, 400);
    assert.equal(rLegBad.terminal, true);
  }
  const rLegRep = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", operationId: "op_legacy_opaque_ok", actor: "owner", nowMs: T0 + 7700 });
  assert.equal(rLegRep.ok, true);
  assert.equal(rLegRep.replayed, true);
  assert.equal(rLegRep.currentState, "ignored");
  assert.equal(rawDb.prepare("SELECT state FROM ck_asset WHERE id = 'src2:a.service'").get().state, "ignored");

  //    (g) 跨越 1e9 边界连续 CAS（999999999 -> 1000000000 -> 1000000001）必须丝滑通过；
  //        内嵌 NUL ('0'||char(0)||'9') / 前导零 ('00') / 越界 ('9007199254740992') / BLOB / 乱码损坏版本全部返回 -1 且持久化 D:409X 拦截！
  //        触达 MAX_ASSET_VERSION 上限时明确区分 versionExhausted:true 与普通 versionConflict:false！
  const corruptCases = [
    ["nul09", () => rawDb.prepare("INSERT OR REPLACE INTO ck_meta (k, v, updated_at) VALUES ('asset_ver:src2:a.service', '0' || char(0) || '9', ?)").run(T0)],
    ["lead00", () => rawDb.prepare("INSERT OR REPLACE INTO ck_meta (k, v, updated_at) VALUES ('asset_ver:src2:a.service', '00', ?)").run(T0)],
    ["overMax", () => rawDb.prepare("INSERT OR REPLACE INTO ck_meta (k, v, updated_at) VALUES ('asset_ver:src2:a.service', '9007199254740992', ?)").run(T0)],
    ["blob0", () => rawDb.prepare("INSERT OR REPLACE INTO ck_meta (k, v, updated_at) VALUES ('asset_ver:src2:a.service', CAST('0' AS BLOB), ?)").run(T0)],
    ["textBad", () => rawDb.prepare("INSERT OR REPLACE INTO ck_meta (k, v, updated_at) VALUES ('asset_ver:src2:a.service', 'corrupt_ver', ?)").run(T0)],
  ];
  for (const [tag, seedFn] of corruptCases) {
    seedFn();
    const snapCor = await loadCockpitSnapshot(d1, T0);
    assert.equal(snapCor.assets.find((x) => x.id === "src2:a.service").version, -1, `snapshot must report -1 for ${tag}`);
    assert.equal(snapCor.assets.find((x) => x.id === "src2:systemd-fsck@dev-disk-by\\x2dlabel-UEFI.service").version, 0, "missing asset_ver row must stay 0");
    assert.equal(snapCor.assets.find((x) => x.id === "src2:legacy-claimed.service").version, 3);
    const corOpId = `claim_${T0 + 7750}_c${tag}`;
    const rCorruptVer = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: corOpId, opCreatedAtMs: T0 + 7750, expectedVersion: 0, nowMs: T0 + 7750 });
    assert.equal(rCorruptVer.status, 409, `must reject corrupt ${tag}`);
    assert.equal(rCorruptVer.versionCorrupt, true, `must flag versionCorrupt for ${tag}`);
    assert.equal(rCorruptVer.versionConflict, false);
    assert.equal(rCorruptVer.versionExhausted, false);
    assert.equal(rCorruptVer.currentVersion, -1);
    assert.equal(rCorruptVer.terminal, true);
    assert.match(rawDb.prepare("SELECT v FROM ck_meta WHERE k = ?").get(`asset_op:${corOpId}`).v, /^D:409X:/);
  }
  const MAX_VER = Number.MAX_SAFE_INTEGER - 1;
  const rExpAtMax = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0 + 7760}_atmax1`, opCreatedAtMs: T0 + 7760, expectedVersion: MAX_VER, nowMs: T0 + 7760 });
  assert.equal(rExpAtMax.status, 400);
  assert.equal(rExpAtMax.terminal, false);
  rawDb.prepare("INSERT OR REPLACE INTO ck_meta (k, v, updated_at) VALUES ('asset_ver:src2:a.service', ?, ?)").run(String(MAX_VER), T0);
  const rExhausted = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", actor: "owner", operationId: `claim_${T0 + 7770}_exhst1`, opCreatedAtMs: T0 + 7770, expectedVersion: 0, nowMs: T0 + 7770 });
  assert.equal(rExhausted.status, 409);
  assert.equal(rExhausted.versionExhausted, true);
  assert.equal(rExhausted.versionCorrupt, false);
  assert.equal(rExhausted.versionConflict, false);
  assert.equal(rExhausted.currentVersion, MAX_VER);
  assert.equal(rExhausted.terminal, true);
  rawDb.prepare("INSERT OR REPLACE INTO ck_meta (k, v, updated_at) VALUES ('asset_ver:src2:a.service', '999999999', ?)").run(T0);
  const rVerB1 = await claimAssetAtomic(d1, { assetId: "src2:a.service", productId: "otc", nextState: "claimed", operationId: `claim_${T0 + 7800}_v1e901`, opCreatedAtMs: T0 + 7800, expectedVersion: 999999999, actor: "owner", nowMs: T0 + 7800 });
  assert.equal(rVerB1.ok, true);
  assert.equal(rVerB1.currentVersion, 1000000000);
  const rVerB2 = await claimAssetAtomic(d1, { assetId: "src2:a.service", nextState: "ignored", operationId: `ignore_${T0 + 7850}_v1e902`, opCreatedAtMs: T0 + 7850, expectedVersion: 1000000000, actor: "owner", nowMs: T0 + 7850 });
  assert.equal(rVerB2.ok, true);
  assert.equal(rVerB2.currentVersion, 1000000001);
  assert.equal(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_ver:src2:a.service'").get().v, "1000000001");

  // 9) stale 与 replayed 双路径严格零写入验证 + 残留扫描 P: 令牌绝不能绕过高水位覆盖新观测（RED1 BLOCKER 1）！
  rawDb.prepare("INSERT INTO ck_meta (k, v, updated_at) VALUES ('asset_scan:other:1', 'D:old', 1)").run();
  const rStaleZero = await reconcileDiscoveredAssets(d1, "src2", [], true, T0 + 500);
  assert.equal(rStaleZero.stale, true);
  assert.equal(rStaleZero.complete, false);
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_meta WHERE k = 'asset_scan:other:1'").get().c, 1);
  const rReplayZero = await reconcileDiscoveredAssets(d1, "src2", [{ native_id: "a.service", kind: 3, state: "active", age_s: 0 }], false, T0 + 7200);
  assert.equal(rReplayZero.replayed, true);
  assert.equal(rReplayZero.complete, false);
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_meta WHERE k = 'asset_scan:other:1'").get().c, 1);
  // 人为预置落后于高水位 (T0+7200) 的同摘要残留 P: 令牌 (T0+5500) → 必抛 reconcile_replay_conflict 且 0 写入、绝不回退高水位！
  const oldScanItems = [{ native_id: "zombie-stale.service", kind: 3, state: "active", age_s: 0 }];
  const oldScanTs = T0 + 5500;
  const oldScanSig = createHash("sha256")
    .update(`src2\n${oldScanTs}\n1\n1\n0\nsrc2:zombie-stale.service\t3\t{"st":"active","age":0}`)
    .digest("hex");
  rawDb.prepare("INSERT INTO ck_meta (k, v, updated_at) VALUES (?, ?, ?)").run(`asset_scan:src2:${oldScanTs}`, `P:${oldScanSig}`, oldScanTs);
  await assert.rejects(() => reconcileDiscoveredAssets(d1, "src2", oldScanItems, true, oldScanTs), /reconcile_replay_conflict/);
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM ck_asset WHERE id = 'src2:zombie-stale.service'").get().c, 0);
  assert.equal(Number(rawDb.prepare("SELECT v FROM ck_meta WHERE k = 'asset_wm:src2'").get().v), T0 + 7200);

  rawDb.close();
});

test("回放 16：真实 ops.js 前端持久化生命周期（损坏存储阻断、矛盾 200 保活、状态快照不误删、并发乱序、±10m/±25h 时钟偏移锚定、刷新恢复）", async () => {
  const vm = await import("node:vm");
  const { readFileSync } = await import("node:fs");
  const opsSource = readFileSync(new URL("../ops.js", import.meta.url), "utf8");

  const mkStorage = () => {
    const map = new Map();
    const st = {
      failRead: false,
      failWrite: false,
      corruptReadback: false,
      get length() { return map.size; },
      key(i) { return Array.from(map.keys())[i] ?? null; },
      getItem(k) {
        if (st.failRead) throw new Error("SecurityError: read denied");
        return map.has(k) ? map.get(k) : null;
      },
      setItem(k, v) {
        if (st.failWrite) throw new Error("QuotaExceededError");
        map.set(k, st.corruptReadback ? "corrupted" : String(v));
      },
      removeItem(k) { map.delete(k); },
      _map: map,
    };
    return st;
  };

  const makeSnap = (assets, serverNowMs = Date.now()) => ({
    ok: true,
    ownerEmail: "boss@ailgns.dev",
    serverNowMs,
    planDate: "2026-12-28",
    planFrozen: true,
    revenueK: 1500,
    tickAgeSec: 10,
    sgAgeSec: 20,
    doneCount: 0,
    totalFrozen: 0,
    carriedOwesCount: 0,
    owesOpenCount: 0,
    canFinishToday: true,
    finishReason: "ok",
    p0Steps: [],
    frozenSteps: [],
    allActiveSteps: [],
    signals: [],
    products: [{ id: "cnh", name: "CNH", tier: "S+", admin_route: "#/cnh" }],
    assets: (assets || []).map((a) => ({ version: 0, ...a })),
    backlog: [],
    events: [],
  });

  const mountOps = ({ sessionStorage, fetchImpl, clockShiftMs = 0, getClockShiftMs = null }) => {
    let curHtml = "";
    let monoTick = 1000;
    const btnsByAttr = new Map();
    const parseButtons = (html) => {
      btnsByAttr.clear();
      const register = (attr) => {
        const re = new RegExp(`${attr}="([^"]+)"`, "g");
        const list = [];
        let m;
        while ((m = re.exec(html))) {
          const val = m[1];
          list.push({
            disabled: false,
            onclick: null,
            getAttribute(name) { return name === attr ? val : null; },
          });
        }
        btnsByAttr.set(attr, list);
      };
      register("data-ck-claim");
      register("data-ck-ignore");
      register("data-ck-tab");
    };
    const appEl = {
      get innerHTML() { return curHtml; },
      set innerHTML(v) { curHtml = String(v); parseButtons(curHtml); },
      querySelectorAll(sel) {
        const m = /^\[(data-[a-z0-9-]+)\]$/.exec(sel);
        return m ? (btnsByAttr.get(m[1]) || []) : [];
      },
      querySelector() { return null; },
    };
    const pages = {};
    const A = {
      app: appEl,
      pages,
      isCurrent() { return true; },
      esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); },
    };
    const RealDate = Date;
    const curShift = () => (typeof getClockShiftMs === "function" ? getClockShiftMs() : clockShiftMs);
    function FakeDate(...args) {
      if (args.length === 0) return new RealDate(RealDate.now() + curShift());
      return new RealDate(...args);
    }
    FakeDate.now = () => RealDate.now() + curShift();
    FakeDate.parse = RealDate.parse;
    FakeDate.UTC = RealDate.UTC;
    FakeDate.prototype = RealDate.prototype;

    const sandbox = {
      AIL: A,
      window: null,
      document: { getElementById() { return null; }, body: { contains() { return false; } }, hidden: false },
      location: { hash: "#/admin?tab=system" },
      sessionStorage,
      performance: { now: () => { monoTick += 5; return monoTick; } },
      fetch: fetchImpl,
      crypto: globalThis.crypto,
      Date: FakeDate,
      JSON,
      Object,
      Array,
      Number,
      String,
      Boolean,
      Math,
      RegExp,
      Promise,
      setTimeout,
      clearTimeout,
      console,
    };
    sandbox.window = sandbox;
    vm.runInNewContext(opsSource, sandbox, { filename: "ops.js" });
    pages.admin(1);
    return {
      get html() { return curHtml; },
      claimBtn(aid) { return (btnsByAttr.get("data-ck-claim") || []).find((b) => b.getAttribute("data-ck-claim") === aid); },
      ignoreBtn(aid) { return (btnsByAttr.get("data-ck-ignore") || []).find((b) => b.getAttribute("data-ck-ignore") === aid); },
    };
  };

  const flush = () => new Promise((r) => setTimeout(r, 15));
  const AID = "sg_systemd:test-bot.service";
  const assetKey = JSON.stringify(["boss@ailgns.dev", AID]);
  const SLOT_KEY = "ck_op_v5:" + assetKey;

  // (a) sessionStorage 写失败 / 读失败 / JSON 损坏 → 一律阻断发写请求且绝不覆盖原槽位！
  {
    const ss = mkStorage(); ss.failWrite = true;
    const posts = [];
    const ui = mountOps({
      sessionStorage: ss,
      fetchImpl: async (url, opt) => {
        if (opt && opt.method === "POST") { posts.push(JSON.parse(opt.body)); return { status: 200, ok: true, json: async () => ({ ok: true }) }; }
        return { status: 200, ok: true, json: async () => makeSnap([{ id: AID, state: "unclaimed", kind: 3, version: 0 }]) };
      },
    });
    await flush();
    ui.claimBtn(AID).onclick();
    await flush();
    assert.equal(posts.length, 0);
    assert.match(ui.html, /存储不可用|已满/);

    // 读失败阻断
    ss.failWrite = false;
    ss.setItem(SLOT_KEY, JSON.stringify({ id: `claim_${Date.now()}_keep001`, createdAt: Date.now(), action: "claim_asset", assetId: AID, productId: "cnh", expectedVersion: 0 }));
    ss.failRead = true;
    ui.claimBtn(AID).onclick();
    await flush();
    assert.equal(posts.length, 0);
    ss.failRead = false;
    assert.match(ss.getItem(SLOT_KEY), /keep001/);

    // 损坏 JSON 阻断且绝不覆写！
    ss.setItem(SLOT_KEY, "{broken_json");
    ui.claimBtn(AID).onclick();
    await flush();
    assert.equal(posts.length, 0);
    assert.equal(ss.getItem(SLOT_KEY), "{broken_json");
  }

  // (b) 损坏响应与矛盾 HTTP 200 响应（HTML 400 / 缺 terminal 的 404 / opId 不匹配的 409 / 201 假成功 / 200+terminal:false / 200+expired:true）全部严禁删除 operationId！
  const ssShared = mkStorage();
  const postBodies = [];
  let postResponder = async () => ({ status: 400, json: async () => { throw new SyntaxError("Unexpected token <"); } });
  let snapAssets = [{ id: AID, state: "unclaimed", kind: 3 }];
  const ui1 = mountOps({
    sessionStorage: ssShared,
    fetchImpl: async (url, opt) => {
      if (opt && opt.method === "POST") {
        const body = JSON.parse(opt.body);
        postBodies.push(body);
        return postResponder(body);
      }
      return { status: 200, ok: true, json: async () => makeSnap(snapAssets) };
    },
  });
  await flush();
  ui1.claimBtn(AID).onclick();
  await flush();
  assert.equal(postBodies.length, 1);
  const firstOpId = postBodies[0].operationId;
  const firstCreatedAt = postBodies[0].opCreatedAtMs;
  assert.match(firstOpId, /^claim_\d{13}_/);
  assert.equal(JSON.parse(ssShared.getItem(SLOT_KEY)).id, firstOpId);

  for (const badResp of [
    async (b) => ({ status: 404, json: async () => ({ ok: false, error: "proxy 404", operationId: b.operationId }) }),
    async () => ({ status: 409, json: async () => ({ ok: false, terminal: true, error: "other", operationId: "claim_other_999" }) }),
    async (b) => ({ status: 201, json: async () => ({ ok: true, terminal: true, operationId: b.operationId }) }),
    async (b) => ({ status: 200, json: async () => ({ ok: true, terminal: false, operationId: b.operationId }) }),
    async (b) => ({ status: 200, json: async () => ({ ok: true, terminal: true, expired: true, operationId: b.operationId }) }),
    async (b) => ({ status: 200, json: async () => ({ ok: true, terminal: true, error: "contradict", operationId: b.operationId }) }),
  ]) {
    postResponder = badResp;
    ui1.claimBtn(AID).onclick();
    await flush();
    assert.equal(postBodies[postBodies.length - 1].operationId, firstOpId);
    assert.equal(JSON.parse(ssShared.getItem(SLOT_KEY)).id, firstOpId);
  }

  // (c) 页面刷新后，即便快照里该资产显示为 claimed（可能被他人操作），未过期未决 operationId 绝不被凭状态静默删除！
  const uiClaimedSnap = mountOps({
    sessionStorage: ssShared,
    fetchImpl: async () => ({ status: 200, ok: true, json: async () => makeSnap([{ id: AID, state: "claimed", product_id: "cnh", kind: 3 }]) }),
  });
  await flush();
  assert.equal(JSON.parse(ssShared.getItem(SLOT_KEY)).id, firstOpId);

  // (d) 刷新恢复同一未决凭证；存储写失败时阻断重试；恢复后收到严格 200 + terminal:true + replayed:true 清除凭证！
  const postBodiesReload = [];
  const ui2 = mountOps({
    sessionStorage: ssShared,
    fetchImpl: async (url, opt) => {
      if (opt && opt.method === "POST") {
        const b = JSON.parse(opt.body);
        postBodiesReload.push(b);
        return { status: 200, json: async () => ({ ok: true, replayed: true, state: "claimed", currentState: "ignored", operationId: b.operationId, terminal: true }) };
      }
      return { status: 200, ok: true, json: async () => makeSnap(snapAssets) };
    },
  });
  await flush();
  ssShared.failWrite = true;
  ui2.claimBtn(AID).onclick();
  await flush();
  assert.equal(postBodiesReload.length, 0);
  assert.equal(JSON.parse(ssShared.getItem(SLOT_KEY)).id, firstOpId);

  ssShared.failWrite = false;
  ui2.claimBtn(AID).onclick();
  await flush();
  assert.equal(postBodiesReload.length, 1);
  assert.equal(postBodiesReload[0].operationId, firstOpId);
  assert.equal(postBodiesReload[0].opCreatedAtMs, firstCreatedAt);
  assert.equal(ssShared.getItem(SLOT_KEY), null);
  assert.match(ui2.html, /已确认历史提交记录/);

  // (e) 并发乱序防护（A 迟到回调绝不误删 B）+ 24h 过期清理
  {
    const ssC = mkStorage();
    let resolveSlowA;
    const reqsC = [];
    const uiC = mountOps({
      sessionStorage: ssC,
      fetchImpl: async (url, opt) => {
        if (opt && opt.method === "POST") {
          reqsC.push(JSON.parse(opt.body));
          return new Promise((res) => { resolveSlowA = res; });
        }
        return { status: 200, ok: true, json: async () => makeSnap([{ id: AID, state: "unclaimed", kind: 3 }]) };
      },
    });
    await flush();
    uiC.claimBtn(AID).onclick();
    await flush();
    const opA = reqsC[0].operationId;
    uiC.claimBtn(AID).onclick(); // 在途防并发重发
    await flush();
    assert.equal(reqsC.length, 1);

    const tsB = Date.now();
    const opB = `claim_${tsB}_opB99999`;
    ssC.setItem(SLOT_KEY, JSON.stringify({ id: opB, createdAt: tsB, action: "claim_asset", assetId: AID, productId: "cnh", expectedVersion: 0 }));
    resolveSlowA({ status: 200, json: async () => ({ ok: true, operationId: opA, terminal: true }) });
    await flush();
    assert.equal(JSON.parse(ssC.getItem(SLOT_KEY)).id, opB); // A 迟到回调绝不误删 B！

    // 跨过期边界（如应用服务器时钟领先数据库 5 分钟导致本地看超过 24h）：
    // 刷新页面绝不提前清槽！相反操作仍被拦截，点击原操作仍带原 id/createdAt/expectedVersion 向服务端确认，
    // 只有收到服务端匹配的明确终态（如 409 expired+terminal 或 200 replayed）后才释放槽位！
    const oldTs = Date.now() - (24 * 3600 * 1000 + 60 * 1000);
    const oldOpId = `claim_${oldTs}_old24h1m`;
    ssC.setItem(SLOT_KEY, JSON.stringify({ id: oldOpId, createdAt: oldTs, action: "claim_asset", assetId: AID, productId: "cnh", expectedVersion: 0 }));
    const oldPosts = [];
    const uiOld = mountOps({
      sessionStorage: ssC,
      fetchImpl: async (url, opt) => {
        if (opt && opt.method === "POST") {
          const b = JSON.parse(opt.body);
          oldPosts.push(b);
          return { status: 409, json: async () => ({ ok: false, terminal: true, expired: true, error: "已过期", operationId: b.operationId }) };
        }
        return { status: 200, ok: true, json: async () => makeSnap([{ id: AID, state: "unclaimed", kind: 3, version: 0 }]) };
      },
    });
    await flush();
    // 刷新加载快照绝不擅自清槽！
    assert.equal(JSON.parse(ssC.getItem(SLOT_KEY)).id, oldOpId);
    // 尝试点相反操作仍被互斥拦截
    uiOld.ignoreBtn(AID).onclick();
    await flush();
    assert.equal(oldPosts.length, 0);
    // 点击原操作向服务端权威确认 → 发出原 oldOpId + oldTs + expectedVersion=0，收到终态 409 后才清槽！
    uiOld.claimBtn(AID).onclick();
    await flush();
    assert.equal(oldPosts.length, 1);
    assert.equal(oldPosts[0].operationId, oldOpId);
    assert.equal(oldPosts[0].opCreatedAtMs, oldTs);
    assert.equal(oldPosts[0].expectedVersion, 0);
    assert.equal(ssC.getItem(SLOT_KEY), null);
  }

  // (e2) 资产级持久化互斥：认领 A 网络失败（结果未明）-> 点击同资产相反操作忽略 B（含刷新页面后再点 B）->
  //      严格拦截 B（绝不产生新 opId 乱序覆盖延迟落库的 A！）-> 必须重试 A 拿到终态回执清槽后才放行 B！
  {
    const ssMut = mkStorage();
    const sentMut = [];
    let failNet = true;
    const uiM1 = mountOps({
      sessionStorage: ssMut,
      fetchImpl: async (url, opt) => {
        if (opt && opt.method === "POST") {
          const b = JSON.parse(opt.body);
          sentMut.push(b);
          if (failNet) throw new Error("NetworkError");
          return { status: 200, json: async () => ({ ok: true, terminal: true, operationId: b.operationId, state: b.action === "claim_asset" ? "claimed" : "ignored", currentState: b.action === "claim_asset" ? "claimed" : "ignored" }) };
        }
        return { status: 200, ok: true, json: async () => makeSnap([{ id: AID, state: "unclaimed", kind: 3 }]) };
      },
    });
    await flush();
    // 1) 认领 A 网络失败 -> 保留未决槽位
    uiM1.claimBtn(AID).onclick();
    await flush();
    assert.equal(sentMut.length, 1);
    const opClaimA = sentMut[0].operationId;
    // 2) 同页立即点相反操作忽略 B -> 必被拦截！
    uiM1.ignoreBtn(AID).onclick();
    await flush();
    assert.equal(sentMut.length, 1);
    assert.match(uiM1.html, /未确认的「认领」操作/);
    // 3) 刷新页面（重新挂载）后再点相反操作忽略 B -> 从 sessionStorage 恢复资产级互斥，依然必被拦截！
    failNet = false;
    const uiM2 = mountOps({
      sessionStorage: ssMut,
      fetchImpl: async (url, opt) => {
        if (opt && opt.method === "POST") {
          const b = JSON.parse(opt.body);
          sentMut.push(b);
          return { status: 200, json: async () => ({ ok: true, terminal: true, operationId: b.operationId, state: b.action === "claim_asset" ? "claimed" : "ignored", currentState: b.action === "claim_asset" ? "claimed" : "ignored" }) };
        }
        return { status: 200, ok: true, json: async () => makeSnap([{ id: AID, state: "unclaimed", kind: 3 }]) };
      },
    });
    await flush();
    uiM2.ignoreBtn(AID).onclick();
    await flush();
    assert.equal(sentMut.length, 1);
    // 4) 重试原认领 A（严格复用 opClaimA）收到 200 终态清槽 -> 随后点忽略 B 正常以全新 opId 提交！
    uiM2.claimBtn(AID).onclick();
    await flush();
    assert.equal(sentMut.length, 2);
    assert.equal(sentMut[1].operationId, opClaimA);
    assert.equal(ssMut.getItem(SLOT_KEY), null);
    uiM2.ignoreBtn(AID).onclick();
    await flush();
    assert.equal(sentMut.length, 3);
    assert.equal(sentMut[2].action, "ignore_asset");
    assert.notEqual(sentMut[2].operationId, opClaimA);
  }

  // (f) 客户端本地时钟偏移 ±10 分钟、±25 小时 → 全部锚定 serverNowMs，生成的 opCreatedAtMs 与服务端时间偏差 < 5s！
  for (const shift of [10 * 60 * 1000, -10 * 60 * 1000, 25 * 3600 * 1000, -25 * 3600 * 1000]) {
    const ssSkew = mkStorage();
    const serverNow = Date.now();
    const sent = [];
    const uiS = mountOps({
      sessionStorage: ssSkew,
      clockShiftMs: shift,
      fetchImpl: async (url, opt) => {
        if (opt && opt.method === "POST") {
          const b = JSON.parse(opt.body);
          sent.push(b);
          return { status: 200, json: async () => ({ ok: true, terminal: true, operationId: b.operationId, state: "claimed" }) };
        }
        return { status: 200, ok: true, json: async () => makeSnap([{ id: AID, state: "unclaimed", kind: 3 }], serverNow) };
      },
    });
    await flush();
    uiS.claimBtn(AID).onclick();
    await flush();
    assert.equal(sent.length, 1);
    assert.ok(Math.abs(sent[0].opCreatedAtMs - serverNow) < 5000, `clock shift ${shift} must anchor to serverNowMs`);
    assert.equal(ssSkew.getItem(SLOT_KEY), null);
  }

  // (g) 运行中系统校时跳变防护：浏览器初始快 25h -> 提交后 500 保留凭证 -> 运行中系统时钟突然倒退 25h（恢复正常）->
  //     基于 performance.now() 的单调锚定时间绝不倒退，重试严格复用原 opId 绝不误判过期删除！
  {
    const ssJump = mkStorage();
    const serverNow = Date.now();
    let dynShift = 25 * 3600 * 1000;
    const sent = [];
    let attempt = 0;
    const uiJ = mountOps({
      sessionStorage: ssJump,
      getClockShiftMs: () => dynShift,
      fetchImpl: async (url, opt) => {
        if (opt && opt.method === "POST") {
          const b = JSON.parse(opt.body);
          sent.push(b);
          attempt++;
          if (attempt === 1) return { status: 500, json: async () => ({ ok: false, error: "500" }) };
          return { status: 200, json: async () => ({ ok: true, terminal: true, operationId: b.operationId, state: "claimed" }) };
        }
        return { status: 200, ok: true, json: async () => makeSnap([{ id: AID, state: "unclaimed", kind: 3 }], serverNow) };
      },
    });
    await flush();
    uiJ.claimBtn(AID).onclick();
    await flush();
    assert.equal(sent.length, 1);
    const savedId = sent[0].operationId;
    // 运行中系统时钟突然倒退 25 小时！
    dynShift = 0;
    uiJ.claimBtn(AID).onclick();
    await flush();
    assert.equal(sent.length, 2);
    assert.equal(sent[1].operationId, savedId); // 绝不误删、严格复用原 opId！
    assert.equal(ssJump.getItem(SLOT_KEY), null);
  }

  // (h) 异常快照版本号 (null / "" / false / -1 / MAX_ASSET_VERSION) 绝不被误放行；
  //     其中 -1 与 MAX_ASSET_VERSION 直接给出损坏/上限提示且不触发无效刷新！
  for (const badVer of [null, "", false, -1, Number.MAX_SAFE_INTEGER - 1]) {
    const ssBv = mkStorage();
    const sentBv = [];
    let getCount = 0;
    const uiBv = mountOps({
      sessionStorage: ssBv,
      fetchImpl: async (url, opt) => {
        if (opt && opt.method === "POST") { sentBv.push(JSON.parse(opt.body)); return { status: 200, json: async () => ({ ok: true }) }; }
        getCount++;
        return { status: 200, ok: true, json: async () => makeSnap([{ id: AID, state: "unclaimed", kind: 3, version: badVer }]) };
      },
    });
    await flush();
    const getBefore = getCount;
    uiBv.claimBtn(AID).onclick();
    await flush();
    assert.equal(sentBv.length, 0);
    assert.equal(ssBv.getItem(SLOT_KEY), null);
    if (badVer === -1 || badVer === Number.MAX_SAFE_INTEGER - 1) {
      assert.equal(getCount, getBefore, "corrupt/exhausted version must not loop snapshot refresh");
    }
  }

  // (i) 损坏的 claim_asset 凭证（缺失或非字符串或空白 productId）必被明确识别为损坏并给出恢复指引，绝不转成 "" 造成永久参数冲突！
  for (const badProdPayload of [
    { id: `claim_${Date.now()}_badp01`, createdAt: Date.now(), action: "claim_asset", assetId: AID, expectedVersion: 0 },
    { id: `claim_${Date.now()}_badp02`, createdAt: Date.now(), action: "claim_asset", assetId: AID, productId: 123, expectedVersion: 0 },
    { id: `claim_${Date.now()}_badp03`, createdAt: Date.now(), action: "claim_asset", assetId: AID, productId: "", expectedVersion: 0 },
  ]) {
    const ssCp = mkStorage();
    ssCp.setItem(SLOT_KEY, JSON.stringify(badProdPayload));
    const sentCp = [];
    const uiCp = mountOps({
      sessionStorage: ssCp,
      fetchImpl: async (url, opt) => {
        if (opt && opt.method === "POST") { sentCp.push(JSON.parse(opt.body)); return { status: 200, json: async () => ({ ok: true }) }; }
        return { status: 200, ok: true, json: async () => makeSnap([{ id: AID, state: "unclaimed", kind: 3, version: 0 }]) };
      },
    });
    await flush();
    uiCp.claimBtn(AID).onclick();
    await flush();
    assert.equal(sentCp.length, 0);
    assert.match(uiCp.html, /本地未决操作凭证已损坏.*关闭并重新打开/);
  }

  // (j) GET 快照缺失 serverNowMs 且本机时钟快 5 分钟 → 首次 POST 收到 409F + 权威 serverNowMs 后立即校准单调锚点并清槽，二次点击即成功！
  {
    const ssCal = mkStorage();
    const realServerNow = Date.now();
    const sentCal = [];
    const uiCal = mountOps({
      sessionStorage: ssCal,
      clockShiftMs: 5 * 60 * 1000,
      fetchImpl: async (url, opt) => {
        if (opt && opt.method === "POST") {
          const b = JSON.parse(opt.body);
          sentCal.push(b);
          if (b.opCreatedAtMs > realServerNow + 70000) {
            return { status: 409, json: async () => ({ ok: false, terminal: true, expired: false, error: "超出未来容差", serverNowMs: realServerNow, operationId: b.operationId }) };
          }
          return { status: 200, json: async () => ({ ok: true, terminal: true, state: "claimed", currentState: "claimed", serverNowMs: realServerNow, operationId: b.operationId }) };
        }
        const snapNoClock = makeSnap([{ id: AID, state: "unclaimed", kind: 3, version: 0 }], realServerNow);
        delete snapNoClock.serverNowMs;
        return { status: 200, ok: true, json: async () => snapNoClock };
      },
    });
    await flush();
    uiCal.claimBtn(AID).onclick();
    await flush();
    assert.equal(sentCal.length, 1);
    assert.ok(sentCal[0].opCreatedAtMs > realServerNow + 70000);
    assert.equal(ssCal.getItem(SLOT_KEY), null); // 收到 409F 终态已清槽且同步了 serverNowMs！
    uiCal.claimBtn(AID).onclick();
    await flush();
    assert.equal(sentCal.length, 2);
    assert.ok(Math.abs(sentCal[1].opCreatedAtMs - realServerNow) < 5000);
    assert.equal(ssCal.getItem(SLOT_KEY), null);
  }
});

test("回放 17：作战台专属 Key 鉴权、__Host-ck_sess 会话 Cookie、轮换即刻失效、原子防爆破与 /cockpit/enter 跳转", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const rawDb = new DatabaseSync(":memory:");
  rawDb.exec(`
    CREATE TABLE ck_nonce (scope TEXT NOT NULL, nonce TEXT NOT NULL, expires_at INTEGER NOT NULL, PRIMARY KEY (scope, nonce));
    CREATE TABLE ck_event (seq INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, actor TEXT NOT NULL, type TEXT NOT NULL, ref_id TEXT NOT NULL DEFAULT '', from_state TEXT NOT NULL DEFAULT '', to_state TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '', data_json TEXT NOT NULL DEFAULT '{}');
    CREATE TABLE ck_meta (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE ck_product (id TEXT PRIMARY KEY, name TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '📦', tier TEXT NOT NULL, impact INTEGER NOT NULL DEFAULT 60, revenue_key TEXT NOT NULL DEFAULT '', stage TEXT NOT NULL DEFAULT 'live', launch_at INTEGER NOT NULL DEFAULT 0, review_by INTEGER NOT NULL DEFAULT 0, admin_route TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE ck_signal (id TEXT PRIMARY KEY, product_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, reason_code TEXT NOT NULL DEFAULT '', count_val INTEGER NOT NULL DEFAULT 0, amount_str TEXT NOT NULL DEFAULT '0', need_str TEXT NOT NULL DEFAULT '0', observed_at INTEGER NOT NULL DEFAULT 0, ttl_sec INTEGER NOT NULL DEFAULT 180, heartbeat_at INTEGER NOT NULL DEFAULT 0, episode INTEGER NOT NULL DEFAULT 0, breach_streak INTEGER NOT NULL DEFAULT 0, ok_streak INTEGER NOT NULL DEFAULT 0, acked_episode INTEGER NOT NULL DEFAULT 0, acked_at INTEGER NOT NULL DEFAULT 0, mode TEXT NOT NULL DEFAULT 'shadow', shadow_ok_days INTEGER NOT NULL DEFAULT 0, shadow_batches INTEGER NOT NULL DEFAULT 0, detail_json TEXT NOT NULL DEFAULT '{}', evaluated_at INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE ck_step (id TEXT PRIMARY KEY, plan_date TEXT NOT NULL DEFAULT '', slot INTEGER NOT NULL DEFAULT 0, lane TEXT NOT NULL, product_id TEXT NOT NULL, signal_id TEXT, episode INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL, action_hint TEXT NOT NULL DEFAULT '', admin_route TEXT NOT NULL DEFAULT '', verify_mode TEXT NOT NULL DEFAULT 'shadow', owes_user INTEGER NOT NULL DEFAULT 0, deadline_at INTEGER NOT NULL DEFAULT 0, target_json TEXT NOT NULL DEFAULT '{}', score REAL NOT NULL DEFAULT 0, score_json TEXT NOT NULL DEFAULT '{}', evidence_json TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'open', snooze_until INTEGER NOT NULL DEFAULT 0, snooze_count INTEGER NOT NULL DEFAULT 0, ver INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, done_at INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE ck_backlog (id TEXT PRIMARY KEY, legacy_id TEXT UNIQUE, product_id TEXT NOT NULL, title TEXT NOT NULL, action_hint TEXT NOT NULL DEFAULT '', deadline_at INTEGER NOT NULL DEFAULT 0, lane TEXT NOT NULL DEFAULT 'strategic', status TEXT NOT NULL DEFAULT 'queued', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE ck_asset (id TEXT PRIMARY KEY, source TEXT NOT NULL, native_id TEXT NOT NULL, kind INTEGER NOT NULL, product_id TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT 'unclaimed', miss_count INTEGER NOT NULL DEFAULT 0, last_seen_at INTEGER NOT NULL DEFAULT 0, meta_json TEXT NOT NULL DEFAULT '{}', last_eval_at INTEGER NOT NULL DEFAULT 0, UNIQUE(source, native_id));
  `);
  const wrapStmt = (sql, params = []) => ({
    bind(...args) { return wrapStmt(sql, args); },
    async run() {
      const r = rawDb.prepare(sql).run(...params);
      return { success: true, meta: { changes: Number(r.changes || 0) } };
    },
    async first() { return rawDb.prepare(sql).get(...params) || null; },
    async all() { return { results: rawDb.prepare(sql).all(...params) }; },
  });
  let txChain = Promise.resolve();
  const db = {
    prepare(sql) { return wrapStmt(sql); },
    batch(stmts) {
      const runTx = async () => {
        rawDb.exec("BEGIN IMMEDIATE");
        try {
          const out = [];
          for (const s of stmts) out.push(await s.run());
          rawDb.exec("COMMIT");
          return out;
        } catch (e) { rawDb.exec("ROLLBACK"); throw e; }
      };
      const p = txChain.then(runTx, runTx);
      txChain = p.catch(() => {});
      return p;
    },
  };

  const goodKey = "ck_test_high_entropy_key_0123456789abcdef";
  const goodHash = await sha256Hex(goodKey);
  const sessSecret = "s".repeat(48);
  const env = {
    COCKPIT_DB: db,
    COCKPIT_ADMIN_KEY_SHA256: goodHash,
    COCKPIT_SESSION_SECRET: sessSecret,
    COCKPIT_OWNER_EMAIL: "boss@ailgns.dev",
    FEEDBACK_KEY: "legacy_feedback_key_must_never_work_123456",
  };

  // 1) 专属 Key 校验：正确 Key 通过；错误 Key、空/短 Key、FEEDBACK_KEY 一律拒绝
  assert.equal((await verifyCockpitAdminKey(goodKey, env)).ok, true);
  assert.equal((await verifyCockpitAdminKey("wrong_key_0123456789abcdef", env)).ok, false);
  assert.equal((await verifyCockpitAdminKey(env.FEEDBACK_KEY, env)).ok, false);
  assert.equal((await verifyCockpitAdminKey("short", env)).ok, false);
  assert.equal((await verifyCockpitAdminKey(goodKey, {})).ok, false);

  // 2) __Host-ck_sess Cookie 签发、验签、篡改拦截、过期拦截、轮换即刻失效
  const nowSec = Math.floor(Date.now() / 1000);
  const issued = await issueCockpitSessionCookie(env, nowSec);
  assert.match(issued.cookie, /^__Host-ck_sess=[^;]+; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000$/);
  const cookiePair = issued.cookie.split(";")[0];
  const reqWithCookie = new Request("https://ailgns.dev/api/cockpit", { headers: { cookie: cookiePair } });
  const vOk = await verifyCockpitSessionCookie(reqWithCookie, env, nowSec + 10);
  assert.equal(vOk.ok, true);
  assert.equal(vOk.email, "boss@ailgns.dev");

  // 篡改签名或载荷一律失败
  const tamperedCookie = cookiePair.slice(0, -1) + (cookiePair.endsWith("a") ? "b" : "a");
  assert.equal((await verifyCockpitSessionCookie(new Request("https://ailgns.dev/api/cockpit", { headers: { cookie: tamperedCookie } }), env, nowSec + 10)).ok, false);
  // 过期失败
  assert.equal((await verifyCockpitSessionCookie(reqWithCookie, env, nowSec + 30 * 86400 + 1)).ok, false);
  // 轮换 COCKPIT_ADMIN_KEY_SHA256 或 COCKPIT_SESSION_SECRET 立即失效全部旧会话
  const envRotKey = Object.assign({}, env, { COCKPIT_ADMIN_KEY_SHA256: await sha256Hex("ck_rotated_brand_new_key_0123456789abcdef") });
  assert.equal((await verifyCockpitSessionCookie(reqWithCookie, envRotKey, nowSec + 10)).ok, false);
  const envRotSess = Object.assign({}, env, { COCKPIT_SESSION_SECRET: "x".repeat(48) });
  assert.equal((await verifyCockpitSessionCookie(reqWithCookie, envRotSess, nowSec + 10)).ok, false);
  // 拒绝旧 Cloudflare Access Cookie 绕过
  assert.equal((await verifyCockpitHumanAuth(new Request("https://ailgns.dev/api/cockpit", { headers: { cookie: "CF_Authorization=a.b.c" } }), env, nowSec)).ok, false);

  // 3) POST /api/cockpit login & logout 端到端 + 域名/Origin/Content-Type/UTF-8 64KiB/action 类型强锁
  const postLogin = (bodyObj, headers = {}) => cockpitPost({
    request: new Request("https://ailgns.dev/api/cockpit", {
      method: "POST",
      headers: Object.assign({ origin: "https://ailgns.dev", "content-type": "application/json", "cf-connecting-ip": "1.2.3.4" }, headers),
      body: typeof bodyObj === "string" ? bodyObj : JSON.stringify(bodyObj),
    }),
    env,
  });
  // 非法 Origin / 非 JSON / 非字符串 action / 数组 action / 含中文超 64KiB UTF-8 请求体一律严格拦截
  assert.equal((await postLogin({ action: "login", key: goodKey }, { origin: "https://evil.com" })).status, 403);
  assert.equal((await postLogin({ action: "login", key: goodKey }, { "content-type": "text/plain" })).status, 415);
  assert.equal((await postLogin({ action: ["login"], key: goodKey })).status, 400);
  assert.equal((await postLogin({ action: { toString: null }, key: goodKey })).status, 400);
  assert.equal((await postLogin({ action: "login", key: "short" })).status, 400); // 非法短 Key 直接 400，不写 D1
  const bigUtf8Json = JSON.stringify({ action: "login", key: goodKey, pad: "中".repeat(25000) }); // ~75KB UTF-8 (<64K UTF-16 chars!)
  assert.ok(bigUtf8Json.length < 65536 && Buffer.byteLength(bigUtf8Json, "utf8") > 65536);
  assert.equal((await postLogin(bigUtf8Json)).status, 413);

  // IPv6 /64 归一化：同一 /64 不同主机位归入同一桶，防轮换绕过
  assert.equal(normalizeClientIpBucket("2001:db8:0:1::1"), normalizeClientIpBucket("2001:0db8:0000:0001:abcd::9999"));
  assert.equal(normalizeClientIpBucket("::ffff:1.2.3.4"), "1.2.3.4");

  // 单 IP 连续 8 次错 Key 均 401，第 9 次（及同一 IPv6 /64 换后缀）触发 429！
  for (let i = 0; i < LOGIN_RL_MAX_PER_IP; i++) {
    const r = await postLogin({ action: "login", key: "wrong_attempt_key_1234567890_" + i }, { "cf-connecting-ip": "2001:db8:0:1::" + (i + 1).toString(16) });
    assert.equal(r.status, 401);
  }
  const r429 = await postLogin({ action: "login", key: goodKey }, { "cf-connecting-ip": "2001:db8:0:1::ffff" });
  assert.equal(r429.status, 429);
  assert.equal(r429.headers.get("retry-after"), String(LOGIN_RL_WINDOW_SEC));

  // R2-1 核心回归：额外 5 个 IP 各刷满 8 次错 Key 占满全站 40 次计数后，新 IP 站长提交正确 Key 必须仍返回 200！且全局 login_failed 审计不超过 40 条！
  for (let ipIdx = 1; ipIdx <= 5; ipIdx++) {
    for (let j = 0; j < LOGIN_RL_MAX_PER_IP; j++) {
      const r = await postLogin({ action: "login", key: "wrong_distributed_key_0123456_" + ipIdx + "_" + j }, { "cf-connecting-ip": `10.0.${ipIdx}.1` });
      assert.equal(r.status, 401);
    }
  }
  const failEvents = rawDb.prepare("SELECT COUNT(*) AS c FROM ck_event WHERE type = 'login_failed'").get();
  assert.ok(Number(failEvents.c) <= LOGIN_RL_MAX_GLOBAL, `login_failed audit capped at ${LOGIN_RL_MAX_GLOBAL}, got ${failEvents.c}`);

  // 站长从干净 IP 登录必须成功拿 200 + Set-Cookie，且拿 Cookie 调 GET /api/cockpit 返回 200
  const rOk = await postLogin({ action: "login", key: goodKey }, { "cf-connecting-ip": "9.8.7.6" });
  assert.equal(rOk.status, 200);
  const sc = rOk.headers.get("set-cookie") || "";
  assert.match(sc, /^__Host-ck_sess=/);
  const cookieHeader = sc.split(";")[0];
  const gOk = await cockpitGet({
    request: new Request("https://ailgns.dev/api/cockpit", { headers: { cookie: cookieHeader } }),
    env,
  });
  assert.equal(gOk.status, 200);
  const gJson = await gOk.json();
  assert.equal(gJson.ok, true);
  assert.equal(gJson.ownerEmail, "boss@ailgns.dev");

  // 服务端 logout 必须吊销 jti：退出后再重放原 Cookie 必须返回 401（session_revoked）！
  const rOut = await postLogin({ action: "logout" }, { "cf-connecting-ip": "9.8.7.6", cookie: cookieHeader });
  assert.equal(rOut.status, 200);
  assert.equal(rOut.headers.get("set-cookie"), clearCockpitSessionCookie());
  const gRevoked = await cockpitGet({
    request: new Request("https://ailgns.dev/api/cockpit", { headers: { cookie: cookieHeader } }),
    env,
  });
  assert.equal(gRevoked.status, 401);

  // 4) 同一 scope 并发突发（12 并发）+ 同 scope 窗口过期后恢复验证
  const burstScope = "login_fail:burst_same_scope";
  const burstRes = await Promise.all(Array.from({ length: 12 }, () => reserveLoginAttempt(db, burstScope, nowSec)));
  assert.equal(burstRes.filter((x) => x.ok).length, LOGIN_RL_MAX_PER_IP);
  assert.equal(burstRes.filter((x) => !x.ok).length, 4);
  const stillBlocked = await reserveLoginAttempt(db, burstScope, nowSec + LOGIN_RL_WINDOW_SEC - 1);
  assert.equal(stillBlocked.ok, false);
  const recovered = await reserveLoginAttempt(db, burstScope, nowSec + LOGIN_RL_WINDOW_SEC + 1);
  assert.equal(recovered.ok, true);
  await clearLoginFailures(db, burstScope, recovered.attemptNonce, "boss@ailgns.dev", "ip:test", nowSec + LOGIN_RL_WINDOW_SEC + 1);

  // 5) /cockpit/enter 仅放行主域并 302 跳转至 /#/admin
  const eOk = await enterGet({ request: new Request("https://ailgns.dev/cockpit/enter") });
  assert.equal(eOk.status, 302);
  assert.equal(eOk.headers.get("location"), "https://ailgns.dev/#/admin");
  const eBad = await enterGet({ request: new Request("https://ailgns-data.pages.dev/cockpit/enter") });
  assert.equal(eBad.status, 403);
});
