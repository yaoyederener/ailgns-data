// 运营费用发放公告：定时任务每 5 分钟调用一次，读 Anubis、Polygon 两个发放合约的新发放记录，攒起来每 8 小时汇总发一次，
// 发到「运营费用」专用 DeBox 群（只发这个群，和行情播报群分开）。写今日总收入和按 4:3:3 每份分多少（不写收款地址），并提醒 LGNS 及时换 DAI。
import { rpcFetchSlow } from "../../lib/rpcfetch.js";
import { RPCS, NODE_RPC } from "../../lib/teamlib.js";
import { sendDebox } from "../../lib/debox.js";
import { SUPPORT_USER } from "../../lib/support.js";
import { build as buildAdminStats } from "../../lib/adminstats.js";
import { build as buildPartner } from "../../lib/partner.js";
import { TODO } from "../../lib/todo.js";
import { pushInbox } from "../../lib/inbox.js";
import { alertOwner, jackpotAlert, dailyPoolAlert, fastPoolAlert, walletAlert, mmAlert, nodeAlert, nodeExtraAlerts, NODE_LAG_BLOCKS, genAlert, GEN_HOUR, hkTrafficAlert, lpmatchAlerts } from "../../lib/alert.js";
import { LPMATCH, reconcileEntriesWithRefundLedger, reconcileWithPayLedger } from "../../lib/lpmatch.js";
import { getRefundBlockInfo } from "../../lib/flagged.js";
import { calcUnsweptCnhPrincipal } from "../../lib/cnh-rev.js";

// 📝 站长待办实时推送（站长 2026-11-10：「带优化功能实时滚动推送给我，按当前运营状况推最紧急的」）
//    清单（lib/todo.js）一有更新就推一次；另外每天北京时间 8 点推一次当日最紧急 5 条。只推到站长自己的收件箱（+ 开了通知的手机 / 电脑），不发客户
const OWNER = "0xedb9c6900a11d2dd37da6b59f3604c35a39db1e6";
async function todoPush(kv) {
  const bj = new Date(Date.now() + 8 * 3600e3), day = bj.toISOString().slice(0, 10), hour = bj.getUTCHours();
  const st = (await kv.get("todo:pushed", "json")) || {};
  const changed = st.updated !== TODO.updated, daily = hour >= 8 && st.day !== day;
  if (!changed && !daily) return;
  const done = (await kv.get("todo:done", "json")) || {}, W = { "拍板": 0, "半成": 1, "跟进": 2, "长期": 3 }, P = { "高": 0, "中": 1, "低": 2 };
  const open = TODO.items.filter((x) => !done[x.id]).sort((a, b) => (P[a.pri] - P[b.pri]) || (W[a.st] - W[b.st]));
  const top = open.slice(0, 5), pick = open.filter((x) => x.st === "拍板").length;
  const head = changed ? "📝 待办清单更新了（" + TODO.updated + "）" : "📝 今日最紧急待办";
  const txt = head + "：" + open.length + " 条没做，" + pick + " 条等你一句话\n" + top.map((x, i) => (i + 1) + ". " + (x.st === "拍板" ? "🟣" : x.st === "半成" ? "🟠" : x.st === "跟进" ? "🟢" : "🔵") + " " + x.t + "\n   👉 " + x.next).join("\n") + "\n\n全部清单和「做完了」按钮在后台 📝 待办页。";
  await pushInbox(kv, OWNER, "sys", txt, "#/todo");
  await kv.put("todo:pushed", JSON.stringify({ updated: TODO.updated, day, at: Date.now() }));
}

// ⛽ 触发钱包 Gas 看门狗（站长 2026-11-07：没钱就一直提醒）：keeper 每 5 分钟调一次本接口，顺手查一下
// 低于 GAS_MIN DAI → 开一张 0 级工单（铃铛 + Mac 提醒会一直催）+ DeBox 私信站长；每 6 小时催一次，补够了自动安静
const KEEPER = "0x89dd06754bb239b6c4c92bc47c8fa72889084e27", GAS_MIN = 8;
async function gasWatch(ctx, kv) {
  const r = await rpcFetchSlow("https://rpc.anubispace.org", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [KEEPER, "latest"] }) }).then((x) => x.json());
  const bal = Number(BigInt(r.result || "0x0")) / 1e18;
  if (!(bal < GAS_MIN)) return;
  if (await kv.get("gas:nag")) return;
  await kv.put("gas:nag", "1", { expirationTtl: 6 * 3600 });
  const txt = "⛽ 触发钱包 Gas 快没了：0x89dd…4e27 只剩 " + bal.toFixed(2) + " DAI（低于 " + GAS_MIN + "）。退款、撮合、奖池、存证都靠它付 Gas，请马上转 30–50 DAI（Anubis 链）到 " + KEEPER + "。补够后提醒自动停。";
  const id = Number((await kv.get("tk:seq")) || "0") + 1;
  await kv.put("tk:seq", String(id));
  const t = { id, a: "system", txt, n: 0, t: Date.now(), st: "new", note: "", tri: { ok: true, lv: 0, cat: "资金", topic: "触发钱包Gas不足", why: "系统自动", dup: 0, ai: false } };
  await kv.put("tk:" + id, JSON.stringify(t), { expirationTtl: 180 * 86400 });
  await kv.put("tk:list", JSON.stringify(((await kv.get("tk:list", "json")) || []).concat(id).slice(-1000)));
  await sendDebox(ctx.env, SUPPORT_USER, txt + "\n\n工单 #" + id + " 👉 https://ailgns.dev/#/feedback/admin", "private").catch(() => {});
}

// 🤖 撮合机器人利润汇报（站长 2026-11-11：有利润后台推送汇报）：每 5 分钟读一次撮合合约的累计次数 / 累计利润，涨了就推站长收件箱 + DeBox 私信
const MATCHER = "0xdcc5354175d60ffc8364e71e792fcd66366f00fe", SRC_WALLET = OWNER, MATCH_FLOOR = 300; // 谷歌社交账号钱包里 DAI 少于这个数就顺带提醒（撮合本金从这里临时借）
async function matcherWatch(ctx, kv) {
  const call = (to, data) => rpcFetchSlow("https://rpc.anubispace.org", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data }, "latest"] }) }).then((x) => x.json()).then((j) => BigInt(j.result || "0x0"));
  const n = Number(await call(MATCHER, "0x2a5b1451")), p = Number(await call(MATCHER, "0x86001519")) / 1e18;
  const seen = (await kv.get("mt:seen", "json")) || null;
  if (!seen) { await kv.put("mt:seen", JSON.stringify({ n, p })); return; } // 第一次只记基线，不补发历史
  if (n <= seen.n) return;
  await kv.put("mt:seen", JSON.stringify({ n, p }));
  const bal = Number(await call("0x83fd06f0846d9d90b3016bf670efe2e0b11cde14", "0x70a08231" + SRC_WALLET.slice(2).padStart(64, "0"))) / 1e18;
  const txt = "🤖 撮合机器人刚赚了 " + amt(p - seen.p) + " DAI（" + (n - seen.n) + " 次）。累计 " + n + " 次 / " + amt(p) + " DAI。利润已进回购合约，机器人下一轮自动转回谷歌社交账号钱包。" +
    (bal < MATCH_FLOOR ? "\n⚠️ 谷歌社交账号钱包现在只有 " + amt(bal) + " DAI，撮合本金是从这里临时借的，低于 " + MATCH_FLOOR + " 可能吃不完大单，建议补到 500–1,000。" : "");
  await pushInbox(kv, OWNER, "sys", txt, "#/scan/" + MATCHER);
  // 站长 2026-11-11：在工单后台通知（常看工单）→ 开一张「系统」工单，和 Gas 看门狗同一套
  const id = Number((await kv.get("tk:seq")) || "0") + 1;
  await kv.put("tk:seq", String(id));
  await kv.put("tk:" + id, JSON.stringify({ id, a: "system", txt, n: 0, t: Date.now(), st: "new", note: "", tri: { ok: true, lv: 2, cat: "资金", topic: "撮合机器人利润", why: "系统自动", dup: 0, ai: false } }), { expirationTtl: 180 * 86400 });
  await kv.put("tk:list", JSON.stringify(((await kv.get("tk:list", "json")) || []).concat(id).slice(-1000)));
  await sendDebox(ctx.env, SUPPORT_USER, txt + "\n\n工单 #" + id + " 👉 https://ailgns.dev/#/feedback/admin", "private").catch(() => {});
}

// 🚨 站长实时提醒（2026-11-14）：读本站两个公开接口 + 收款钱包余额，够条件就提醒；每一项各管各的，一项读不到不影响别的
async function ownerWatch(ctx, kv) {
  const origin = new URL(ctx.request.url).origin, out = [];
  const fire = async (a) => { if (a && (await alertOwner(ctx.env, kv, a[0], a[1], a[2], a[3]))) out.push(a[0]); };
  const get = (p) => fetch(origin + p, { signal: AbortSignal.timeout(15000) }).then((r) => r.json());
  try { const o = await get("/api/oracle"); await fire(jackpotAlert(o)); await fire(dailyPoolAlert(o)); } catch (e) { /* 读不到下一轮再看 */ }
  try { await fire(fastPoolAlert(await get("/api/fast"))); } catch (e) { /* 同上 */ }
  try {
    const rpcBatch = async (calls) => {
      for (const u of RPCS) {
        try {
          const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(calls), signal: AbortSignal.timeout(4500) });
          if (!r.ok) continue;
          const j = await r.json();
          if (!Array.isArray(j)) continue;
          const out = {};
          j.forEach((x) => { if (x && !x.error && x.result !== undefined) out[x.id] = x.result; });
          if (Object.keys(out).length === calls.length) return out;
        } catch (e) {}
      }
      return {};
    };
    // 固定同一确认块高快照读取主钱包余额与 CNH 归集状态，杜绝跨块归集竞态把已转出本金错算成可清余额
    const bnRes = await rpcBatch([{ jsonrpc: "2.0", id: 0, method: "eth_blockNumber", params: [] }]);
    const blkHex = typeof bnRes[0] === "string" && /^0x[0-9a-fA-F]+$/.test(bnRes[0]) ? bnRes[0] : null;
    if (blkHex) {
      const [balRes, px, cnhUns] = await Promise.all([
        rpcBatch([
          { jsonrpc: "2.0", id: 0, method: "eth_call", params: [{ to: "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb", data: "0x70a08231" + OWNER.slice(2).padStart(64, "0") }, blkHex] },
          // Anubis 链原生 Gas 资产即 DAI（eth_getBalance 与 0x83fd06f0... ERC-20 DAI 预编译逐 wei 恒等，与 CNH 入金 DAI 同口径）
          { jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [OWNER, blkHex] }
        ]),
        prices(),
        calcUnsweptCnhPrincipal(ctx.env && ctx.env.CNH_DB, kv, rpcBatch, { blockTag: blkHex, requireBlockTag: true }).catch(() => ({ pendingDai: 0, pendingAil: 0, pendingN: 0, ok: false }))
      ]);
      if (typeof balRes[0] === "string" && /^0x[0-9a-fA-F]{64}$/.test(balRes[0]) && typeof balRes[1] === "string" && /^0x[0-9a-fA-F]+$/.test(balRes[1])) {
        await fire(walletAlert(
          Number(BigInt(balRes[0])) / 1e18,
          Number(BigInt(balRes[1])) / 1e18,
          px["AiLGNS（Anubis）"] || 0,
          new Date(Date.now() + 8 * 3600e3).getUTCHours(),
          cnhUns && cnhUns.pendingDai,
          !!(cnhUns && cnhUns.ok),
          cnhUns && cnhUns.pendingAil
        ));
      }
    }
  } catch (e) { /* 同上 */ }
  try { await fire(mmAlert(await mmInfo(kv, get))); } catch (e) { /* 同上 */ }
  try {
    const ni = await nodeInfo(kv);
    await fire(nodeAlert(ni));
    for (const a of nodeExtraAlerts(ni)) await fire(a);
  } catch (e) { /* 同上 */ }
  try { const p = await kv.get("ptn:res2", "json"); await fire(hkTrafficAlert(p && p.hkUse, Date.now())); } catch (e) { /* 同上 */ } // 📶 香港机本月流量到 70% / 85%
  // 2026-12-21：创世域名签到分红已停办并升级合并为统一奖池「幸运随机空投」，停止每日催转分红池提醒
  try { // 🤝 LP 拼车全自动到点叫醒哨兵（纯只读检查 KV + 专户涡轮/排放状态，按第 1/2/3/4 步提醒站长）
    const lpList = await lpmatchWatch(kv);
    for (const a of lpList) {
      if (a && (await alertOwner(ctx.env, kv, a[0], a[1], a[2], a[3], !!a[4]))) out.push(a[0]);
    }
  } catch (e) { /* 读不到下一轮再看 */ }
  return out;
}

async function lpmatchWatch(kv) {
  let cfg, batches0, entries0, payouts0, rfLedger, payLedger, blRaw, rfBcRaw, payBcRaw;
  try {
    [cfg, batches0, entries0, payouts0, rfLedger, payLedger, blRaw, rfBcRaw, payBcRaw] = await Promise.all([
      kv.get("lpmatch:cfg", "json"),
      kv.get("lpmatch:batches", "json"),
      kv.get("lpmatch:entries", "json"),
      kv.get("lpmatch:payouts", "json"),
      kv.get("lpmatch:rf_ledger", "json"),
      kv.get("lpmatch:pay_ledger", "json"),
      kv.get("lpmatch:blacklist", "json"),
      kv.get("lpmatch:rf_broadcasts", "json"),
      kv.get("lpmatch:pay_broadcasts", "json")
    ]);
  } catch (e) {
    // KV 读取异常时不误报为「0 待办」，直接跳过本轮等待 5 分钟后重试
    return [];
  }
  const vault = String((cfg && cfg.vault) || "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(vault)) return [];

  let entries = Array.isArray(entries0) ? entries0 : [];
  let payouts = Array.isArray(payouts0) ? payouts0 : [];
  // 分页合并所有独立待打款/复投请求键（lpmatch:pay_req:），绝不遗漏新单
  const reqPayIdsExtra = [];
  try {
    const seenPy = new Set(payouts.map((p) => p && p.id).filter(Boolean));
    const reqKeyNames = [];
    let cursor = undefined;
    for (let pg = 0; pg < 5; pg++) {
      const lr = await kv.list(cursor ? { prefix: "lpmatch:pay_req:", limit: 1000, cursor } : { prefix: "lpmatch:pay_req:", limit: 1000 });
      for (const k of ((lr && lr.keys) || [])) if (k && k.name) reqKeyNames.push(k.name);
      if (!lr || lr.list_complete !== false || !lr.cursor) break;
      cursor = lr.cursor;
    }
    for (let i = 0; i < reqKeyNames.length && i < 300; i += 30) {
      const ch = reqKeyNames.slice(i, i + 30);
      const vals = await Promise.all(ch.map((n) => kv.get(n, "json")));
      vals.forEach((p, idx) => {
        const kid = ch[idx].slice("lpmatch:pay_req:".length);
        if (kid) reqPayIdsExtra.push(kid);
        if (p && p.id && !seenPy.has(p.id)) {
          payouts.unshift(p);
          seenPy.add(p.id);
        }
      });
    }
  } catch (e) { return []; }
  const reqPaySampleIds = [...new Set([
    ...payouts.filter((p) => p && p.status === "requested").map((p) => p.id),
    ...reqPayIdsExtra
  ].filter(Boolean))].slice(0, 300);
  const payStatesMap = {};
  if (reqPaySampleIds.length) {
    try {
      for (let i = 0; i < reqPaySampleIds.length; i += 30) {
        const ch = reqPaySampleIds.slice(i, i + 30);
        const stArr = await Promise.all(ch.map((id) => kv.get("lpmatch:pay_st:" + id, "json")));
        ch.forEach((id, idx) => { if (stArr[idx] && typeof stArr[idx] === "object") payStatesMap[id] = stArr[idx]; });
      }
    } catch (e) { return []; }
  }
  entries = reconcileEntriesWithRefundLedger(entries, rfLedger || { byEntry: {} }).entries;
  const payRec = reconcileWithPayLedger(entries, payouts, payLedger || { byPayout: {} }, payStatesMap, rfLedger || { byEntry: {} });
  entries = payRec.entries;
  payouts = payRec.payouts;
  // lpmatch:blacklist 存储为地址直接映射（兼顾历史 blRaw.map 包装）
  const blMap = (blRaw && typeof blRaw === "object" && !Array.isArray(blRaw))
    ? ((blRaw.map && typeof blRaw.map === "object" && !Array.isArray(blRaw.map)) ? blRaw.map : blRaw)
    : {};
  const batches = Array.isArray(batches0) ? batches0 : [];
  const nowMs = Date.now();

  const pendRefundCount = entries.filter((e) => e && e.status === "refund_requested" && !e.disputeHold && !getRefundBlockInfo(e.user, blMap)).length;
  const pendPayoutCount = payouts.filter((p) => {
    if (!p || p.status !== "requested" || String(p.to || "").toLowerCase() === vault || getRefundBlockInfo(p.to, blMap)) return false;
    const st = payStatesMap[p.id];
    return !(st && (st.state === "paid" || st.state === "broadcasting" || st.state === "broadcasted"));
  }).length;
  // Fable W9 + Astra W6：广播索引仅统计超时 >5 分钟的滞留批次；准备态复投统一读取 preparedAt||at / depositAt||at 并按 payoutId/reinvestId 去重！
  const stuckBroadcastCount =
    (Array.isArray(rfBcRaw) ? rfBcRaw.filter((x) => x && (Number(x.at) || 0) > 0 && (nowMs - (Number(x.at) || 0)) > 5 * 60e3).length : 0)
    + (Array.isArray(payBcRaw) ? payBcRaw.filter((x) => x && (Number(x.at) || 0) > 0 && (nowMs - (Number(x.at) || 0)) > 5 * 60e3).length : 0);
  const stuckReinvIds = new Set();
  for (const st of Object.values(payStatesMap)) {
    if (st && st.state === "prepared" && st.kind === "reinvest") {
      const ts = Number(st.preparedAt || st.at) || 0;
      if (ts > 0 && (nowMs - ts) > 5 * 60e3) stuckReinvIds.add(String(st.payoutId || st.entryId || ""));
    }
  }
  for (const e of entries) {
    if (e && e.status === "reinvest_pending") {
      const ts = Number(e.depositAt || e.at) || 0;
      if (ts > 0 && (nowMs - ts) > 5 * 60e3) stuckReinvIds.add(String(e.reinvestId || e.id || ""));
    }
  }
  const stuckPreparedReinvCount = stuckReinvIds.size;

  // Fable R8 B1 + W8：同步巡检超时 >5 分钟的在途拆池操作（executing/committing）与滞留 prepared 入账永久键，避免半提交状态无人察觉！
  let stuckExitOpCount = 0;
  let stuckPreparedJoinCount = 0;
  try {
    const exLr = await kv.list({ prefix: "lpmatch:exit_active_op:", limit: 100 });
    const exKeys = ((exLr && exLr.keys) || []).map((k) => k && k.name).filter(Boolean).slice(0, 60);
    if (exKeys.length) {
      const exVals = await Promise.all(exKeys.map((n) => kv.get(n, "json").catch(() => null)));
      for (const op of exVals) {
        if (!op || typeof op !== "object") continue;
        if (op.status === "executing" || op.status === "committing") {
          const ts = Number(op.executingAt || op.updatedAt || op.at) || 0;
          if (ts > 0 && (nowMs - ts) > 5 * 60e3) stuckExitOpCount++;
        }
      }
    }
    const txLr = await kv.list({ prefix: "lpmatch:tx:", limit: 120 });
    const txKeys = ((txLr && txLr.keys) || []).map((k) => k && k.name).filter(Boolean).slice(0, 120);
    for (let i = 0; i < txKeys.length; i += 30) {
      const ch = txKeys.slice(i, i + 30);
      const rawArr = await Promise.all(ch.map((n) => kv.get(n, "text").catch(() => null)));
      for (const raw of rawArr) {
        if (!raw || raw[0] !== "{") continue;
        try {
          const obj = JSON.parse(raw);
          if (obj && obj.state === "prepared") {
            const ts = Number(obj.at || (obj.entry && obj.entry.depositAt)) || 0;
            if (ts > 0 && (nowMs - ts) > 5 * 60e3) stuckPreparedJoinCount++;
          }
        } catch (e) {}
      }
    }
  } catch (e) { /* 辅助滞留巡检异常不影响主提醒输出 */ }

  let anyProcessingOrExpired = false;
  const launchReadyBatches = [];
  let settleDueCount = 0;
  for (const bt of batches) {
    if (!bt) continue;
    if (bt.status === "open") {
      const cAt = Number(bt.closeAt) || ((Number(bt.createdAt) || 0) + Math.round((Number(bt.countdownDays) || 2) * 86400e3));
      const pDays = bt.processDays !== undefined && bt.processDays !== null ? Number(bt.processDays) : LPMATCH.defaultProcessDays;
      const lAt = Number(bt.launchAt) || (cAt + Math.round(Math.max(0, pDays) * 86400e3));
      if (nowMs >= cAt) anyProcessingOrExpired = true;
      const bEntries = entries.filter((e) => e && e.batchId === bt.id);
      const bRfCnt = bEntries.filter((e) => e.status === "refund_requested").length;
      const hasAil = bEntries.some((e) => e.status === "queued" && e.side === "ail");
      const hasB = bEntries.some((e) => e.status === "queued" && e.side === "tokB");
      if (nowMs >= lAt && bRfCnt === 0 && hasAil && hasB) {
        launchReadyBatches.push({ id: bt.id, title: bt.title || bt.id });
      }
    } else if (bt.status === "active") {
      if (Number(bt.nextSettleAt) > 0 && nowMs >= Number(bt.nextSettleAt)) settleDueCount++;
    }
  }

  // 只读一次链上批量查询：两池待领排放 + 涡轮待激活 + 最近 25 笔涡轮锁仓是否满 24h 可解锁（与前端一致）
  const padV = vault.slice(2).padStart(64, "0");
  const padG = LPMATCH.pools.glgns.pair.slice(2).toLowerCase().padStart(64, "0");
  const padL = LPMATCH.pools.lgns.pair.slice(2).toLowerCase().padStart(64, "0");
  const ethBatch = async (calls) => {
    const payload = calls.map((c, i) => ({ jsonrpc: "2.0", id: i, method: "eth_call", params: [{ to: c[0], data: c[1] }, "latest"] }));
    const r = await rpcFetchSlow(RPCS[0], { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    if (!r.ok) throw new Error("RPC_HTTP_" + r.status);
    const arr = await r.json();
    if (!Array.isArray(arr) || arr.length !== calls.length) throw new Error("RPC_BATCH_BAD");
    const out = new Array(calls.length);
    for (const x of arr) {
      if (!x || typeof x.id !== "number" || x.error || typeof x.result !== "string") throw new Error("RPC_ITEM_ERR");
      out[x.id] = x.result;
    }
    return out;
  };
  const strictU256 = (h) => {
    if (typeof h !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(h)) throw new Error("RPC_BAD_U256");
    return BigInt(h);
  };
  const wdStrict = (h, i) => {
    const seg = "0x" + String(h || "").slice(2 + i * 64, 66 + i * 64);
    if (!/^0x[0-9a-fA-F]{64}$/.test(seg)) throw new Error("RPC_BAD_WORD");
    return BigInt(seg);
  };

  let chainOk = false;
  let pendGlgns = 0, pendLgns = 0, turbClaimed = 0, readyLockAmt = 0;
  try {
    const r1 = await ethBatch([
      [LPMATCH.contracts.gaugeMgr, "0xb3204c26" + padG + padV],
      [LPMATCH.contracts.gaugeMgr, "0xb3204c26" + padL + padV],
      [LPMATCH.contracts.turbine,  "0x9886c2a5" + padV],
      [LPMATCH.contracts.turbine,  "0xc3f9ab58" + padV]
    ]);
    pendGlgns = Number(strictU256(r1[0])) / 1e18;
    pendLgns = Number(strictU256(r1[1])) / 1e18;
    turbClaimed = Number(strictU256(r1[2])) / 1e18;
    const hex = r1[3] || "";
    if (!/^0x([0-9a-fA-F]{64}){2,}$/.test(hex)) throw new Error("RPC_BAD_LOCKLIST");
    const n = Number(wdStrict(hex, 1));
    if (!Number.isInteger(n) || n < 0 || hex.length < 2 + (2 + n) * 64) throw new Error("RPC_TRUNC_LOCKLIST");
    const ids = [];
    for (let i = Math.max(0, n - 25); i < n; i++) ids.push(wdStrict(hex, 2 + i));
    if (ids.length) {
      const r2 = await ethBatch(ids.map((id) => [LPMATCH.contracts.turbine, "0x632a4861" + id.toString(16).padStart(64, "0")]));
      const nowSec = Math.floor(nowMs / 1000);
      let readyW = 0n;
      for (const h of r2) {
        if (!/^0x([0-9a-fA-F]{64}){4,}$/.test(String(h || ""))) throw new Error("RPC_BAD_LOCKITEM");
        const amtW = wdStrict(h, 1), atSec = Number(wdStrict(h, 2)), done = wdStrict(h, 3) > 0n;
        if (!done && amtW > 0n && atSec <= nowSec) readyW += amtW;
      }
      readyLockAmt = Number(readyW) / 1e18;
    }
    chainOk = true;
  } catch (e) { chainOk = false; /* 链读或解码异常时明确标 chainOk=false，绝不将坏数据当 0 放行 */ }

  return lpmatchAlerts({
    vault,
    chainOk,
    pendRefundCount,
    anyProcessingOrExpired,
    launchReadyBatches,
    settleDueCount,
    pendGlgns,
    pendLgns,
    turbClaimed,
    readyLockAmt,
    pendPayoutCount,
    stuckBroadcastCount,
    stuckPreparedReinvCount,
    stuckExitOpCount,
    stuckPreparedJoinCount
  }, nowMs);
}
// 本站自建备用节点真实健康检查（2026-12-22）：优先直读 /healthz（本地 geth 8557 真实块高/同步/版本/磁盘），绝不被 nginx 公网代理兜底蒙蔽
async function nodeInfo(kv) {
  const head = (u) => fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }), signal: AbortSignal.timeout(8000) }).then((r) => r.json()).then((j) => { const n = parseInt(j.result, 16); if (!(n > 0)) throw new Error("no head"); return n; });
  const now = Date.now(), since = Number(await kv.get("node:bad")) || 0;
  let hz = null;
  try {
    const r = await fetch(NODE_RPC + "/healthz", { headers: { "user-agent": "ailgns-ops-watch/1" }, signal: AbortSignal.timeout(6000) });
    if (r.ok) hz = await r.json();
  } catch (e) {}
  if (hz && typeof hz.ts === "number" && (now - hz.ts * 1000) < 5 * 60e3) {
    const behind = typeof hz.behind === "number" ? hz.behind : null;
    const extra = {
      verMismatch: !!hz.verMismatch,
      localTag: String(hz.localTag || ""),
      pubTag: String(hz.pubTag || ""),
      diskPct: typeof hz.diskPct === "number" ? hz.diskPct : null,
      diskAvailGb: typeof hz.diskAvailGb === "number" ? hz.diskAvailGb : null,
    };
    const healthy = hz.promoted === true && hz.syncing === false && typeof hz.localBlock === "number" && hz.localBlock > 0 && (behind == null || behind < NODE_LAG_BLOCKS) && !hz.err;
    if (healthy) {
      if (since) await kv.delete("node:bad");
      return Object.assign({ mins: 0, behind: behind || 0, reason: "" }, extra);
    }
    const reason = !hz.promoted
      ? "本地自建节点已降级为公网代理，未独立同步"
      : hz.syncing
        ? ("本地自建节点正在同步追块（落后 " + (behind != null ? behind : "?") + " 块）")
        : hz.err
          ? ("本地自建节点异常：" + String(hz.err).slice(0, 60))
          : ("比官方节点落后约 " + (behind != null ? behind : "?") + " 个块");
    if (!since) { await kv.put("node:bad", String(now), { expirationTtl: 7 * 86400 }); return Object.assign({ mins: 0, behind, reason }, extra); }
    return Object.assign({ mins: (now - since) / 60000, behind, reason }, extra);
  }
  // /healthz 不可达或探针停更 >5 分钟：仍对比官方块高并按异常累计计时提醒
  let pub = 0;
  for (let k = 0; k < 3 && !pub; k++) pub = await head(RPCS[k]).catch(() => 0);
  if (!pub) return null;
  const mine = await head(NODE_RPC).catch(() => 0), behind = mine ? pub - mine : null;
  const reason = hz ? "自建节点健康探针已超 5 分钟未更新" : (mine ? "自建节点健康探针 /healthz 无响应" : "自建节点连不上");
  if (!since) { await kv.put("node:bad", String(now), { expirationTtl: 7 * 86400 }); return { mins: 0, behind, reason }; }
  return { mins: (now - since) / 60000, behind, reason };
}
// 官方做市机器人现在有没有买单挂着；没有的话已经连续多久了（开始的时刻记在 KV mm:idle，有单了就清掉）
const MM_BOT = "0x06cc2a46d7ad17496c2de9c61362808e06b44437";
async function mmInfo(kv, get) {
  const call = (m, p) => fetch("https://rpc.anubispace.org", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: m, params: p }), signal: AbortSignal.timeout(10000) }).then((r) => r.json()).then((j) => j.result);
  const bk = await get("/api/book?m=ailgns");
  if (!bk || !bk.orders || bk.orders.length < 130) return null; // 盘口读不到：这一轮不判断
  const w = bk.orders.slice(2).match(/.{64}/g) || [], n = parseInt(w[1], 16), now = Date.now();
  let has = false;
  for (let i = 0; i < n && !has; i++) {
    const o = w.slice(2 + i * 7, 9 + i * 7); if (o.length < 7) break;
    has = "0x" + o[0].slice(24) === MM_BOT && parseInt(o[1], 16) === 0 && parseInt(o[2], 16) === 1 && parseInt(o[3], 16) * 1000 > now && BigInt("0x" + o[6]) > 0n;
  }
  const since = Number(await kv.get("mm:idle")) || 0;
  if (has) { if (since) await kv.delete("mm:idle"); return { mins: 0 }; }
  if (!since) { await kv.put("mm:idle", String(now), { expirationTtl: 7 * 86400 }); return { mins: 0 }; }
  const head = Number(await call("eth_blockNumber", []));
  const [b1, b0, dai] = await Promise.all([call("eth_getBlockByNumber", ["0x" + head.toString(16), false]), call("eth_getBlockByNumber", ["0x" + (head - 20).toString(16), false]), call("eth_getBalance", [MM_BOT, "latest"])]);
  const t1 = Number(b1.timestamp), per = (t1 - Number(b0.timestamp)) / 20;
  return { mins: (now - since) / 60000, slow: per > 4 || now / 1000 - t1 > 60, per, dai: Number(dai) / 1e18 };
}

const OPS_GROUP = "uqw6tsqb"; // 运营费用公告群（不要和行情群 oes8etcm、fvg4wksw 混用）
const SPLIT = "0xb1fafb8bf72e6705dba1b22c347f53d50b1b8539bc5f9ce17a1cf52973dfbe79"; // Split(token, amount, toPayee1, toPayee2, toPayee3, by)
const BUYBACK = "0x99f47ca8e7ed873e01a337aefc5b75f5328d2da3"; // 回购分账合约（Anubis，2026-11-03 部署）；它分的是买到的 AiLGNS，三份都转出去
const CHAINS = {
  anubis: { name: "Anubis", contract: "0xeee877c1b6285b82890bdcd027d2715f658ecf23", rpcs: RPCS, tx: "https://ailgns.dev/#/scan/", span: 5000 },
  polygon: { name: "Polygon", contract: "0xcc274e07847a6a86917b6ccd4e67706170d4036f", rpcs: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"], tx: "https://polygonscan.com/tx/", span: 9000 },
};
const TOKENS = {
  "0x4d1d808a081fdac440703b3765fc61f8028c06b8": ["LGNS", 9], "0x256edb652db43e721ec6a12b6b51b6967d3bb8cb": ["AiLGNS", 18],
  "0x83fd06f0846d9d90b3016bf670efe2e0b11cde14": ["DAI", 18], "0x8f3cf7ad23cd3cadbd9735aff958023239c6a063": ["DAI", 18],
  "0xeb51d9a39ad5eef215dc0bf39a8821ff804a0f01": ["LGNS", 9],
};

async function rpc(c, method, params) {
  for (let k = 0; k < c.rpcs.length * 2; k++) {
    try {
      const r = await rpcFetchSlow(c.rpcs[k % c.rpcs.length], { method: "POST", headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 ailgns" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      const j = await r.json();
      if (j.error) throw new Error(j.error.message);
      return j.result;
    } catch (e) { if (k === c.rpcs.length * 2 - 1) throw e; }
  }
}
const amt = (v) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 6 : 2 });
const bjTime = (sec) => new Date(sec * 1000).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });

// 一天发 1 次汇总（站长 2026-11-05 定）：北京时间 0 点过后第一次运行，把前一天全天的运营费用发到运营群
const SKIP_DAYS = ["2026-11-06"]; // 站长 2026-11-06：今天先停收入汇总（这一天的分账记录照常记账，只是不发公告）
const SLOT = 86400; // 一天一段，按北京时间 0 点切
const slotOf = (sec) => Math.floor((sec + 8 * 3600) / 86400) * 86400 - 8 * 3600; // 这一秒所在的北京日 0 点
const bjDate = (sec) => new Date(sec * 1000).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric" });
const bjHour = (sec) => new Date(sec * 1000).toLocaleTimeString("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hour12: false });
const dayKey = (sec) => new Date((sec + 8 * 3600) * 1000).toISOString().slice(0, 10); // 北京时间的日期
// 按「币种（链）」加总
// total：这笔收入的总数（分账前）；旧记录只存了转出去的部分 out（40% + 30%），按 70% 倒推
const totalOf = (it) => (it.total !== undefined ? it.total : it.out / 0.7);
function sum(items) {
  const m = {};
  for (const it of items) { const k = it.sym + "（" + it.chain + "）"; m[k] = (m[k] || 0) + totalOf(it); }
  return m;
}
const SHARES = [["40% 份", 0.4], ["30% 份（每人）", 0.3]]; // 4 : 3 : 3，两个 30% 一样多，合成一行
const shareLines = (m) => SHARES.map(([name, r]) => `· ${name}：` + Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${amt(v * r)} ${k}`).join("、"));
const listSum = (m) => Object.entries(m).sort((a, b) => b[1] - a[1]).map(([k, v]) => `· ${amt(v)} ${k}`);
// 折合 DAI：按各自 DEX 池子的现价（DAI 本身按 1）；key 和 sum() 里的「币种（链）」一样
const PAIRS = { "LGNS（Anubis）": ["anubis", "0x32a4586797e3f561f41c0f47ca57ed08d64f3dc0", 1, 9], "LGNS（Polygon）": ["polygon", "0x882df4b0fb50a229c3b4124eb18c759911485bfb", 0, 9],
  "AiLGNS（Anubis）": ["anubis", "0x0a1Cce65d995C6C5100e6F5bA3c388Ef34CEcaf0", 1, 18] };
async function prices() {
  const out = { "DAI（Anubis）": 1, "DAI（Polygon）": 1 };
  await Promise.all(Object.entries(PAIRS).map(async ([k, [chain, pair, daiIdx, dec]]) => {
    try {
      const w = (await rpc(CHAINS[chain], "eth_call", [{ to: pair, data: "0x0902f1ac" }, "latest"])).slice(2).match(/.{64}/g);
      out[k] = (Number(BigInt("0x" + w[daiIdx])) / 1e18) / (Number(BigInt("0x" + w[1 - daiIdx])) / 10 ** dec);
    } catch (e) { /* 读不到这个币的价格就不折算它 */ }
  }));
  return out;
}
const daiOf = (m, px) => Object.entries(m).reduce((t, [k, v]) => t + (px[k] ? v * px[k] : 0), 0);
const dai2 = (v) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// items：这一批的发放（带链上链接）；day：全天合计（按币种）；end < start + 1 天 就是「到现在」的临时汇总
function notice(items, start, end, day, px, dayCount) {
  const partial = end - start < 86400, d = bjDate(start), n = dayCount || items.length;
  const lines = ["📋 AiLGNS 运营费用发放公告", "", `⏱ 统计时段：${d} ${partial ? "00:00–" + bjHour(end) + "（到现在）" : "全天 00:00–24:00"}（北京时间）`, "",
    `💰 ${d} ${partial ? "今天到现在" : "全天"}收入 ${n} 笔，合计：`, ...listSum(day)];
  const total = daiOf(day, px || {});
  if (total) lines.push(`≈ 折合约 ${dai2(total)} DAI（按 DEX 现价）`);
  lines.push("", "👥 按 4 : 3 : 3 分配，每份：", ...shareLines(day).map((l, i) => (total ? l + `（≈ ${dai2(total * SHARES[i][1])} DAI）` : l)));
  if (items.some((it) => it.link)) lines.push("", "🔗 转账记录（打开 https://ailgns.dev 账本可查）：");
  items.filter((it) => it.link).slice(-5).forEach((it) => {
    const h = String(it.tx || (it.link || "").split("/").pop() || "");
    const tag = /^0x[0-9a-fA-F]{16,}$/.test(h) ? (h.slice(0, 10) + "…" + h.slice(-6)) : "https://ailgns.dev";
    lines.push(`· ${amt(totalOf(it))} ${it.sym}（交易 ${tag}）`);
  });
  if (items.length > 5 && items.some((it) => it.link)) lines.push(`  （只列最近 5 笔，共 ${items.length} 笔，都可在链上查询）`);
  // 内部运营群：我们是坚定的布道者（站长 2026-11-05 定），不写风险提醒，只写信念
  lines.push("", "💎 布道者宣言：请想尽一切办法多囤 AiLGNS！", "· 收到的每一份运营费，第一时间换成 AiLGNS，一枚都不要卖", "· 我们的目标：AiLGNS 未来价值 100 万美金一枚", "· 拿得住的人才配得上这个结果，坚定信心，一起见证 👉 https://ailgns.dev");
  lines.push("", "运营费用来自 AiLGNS 服务站的会员服务与 OTC 交易服务费。", "—— AiLGNS 服务站");
  return lines.join("\n");
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function scan(c, from, latest, items) {
  for (let b = from; b <= latest; b += c.span) {
    const to = Math.min(latest, b + c.span - 1);
    const logs = await rpc(c, "eth_getLogs", [{ address: [c.contract, c.name === "Anubis" && BUYBACK].filter(Boolean), fromBlock: "0x" + b.toString(16), toBlock: "0x" + to.toString(16), topics: [SPLIT] }]);
    for (const l of logs) {
      const tok = "0x" + l.topics[1].slice(26), [sym, dec] = TOKENS[tok] || ["?", 18], d = l.data.slice(2).match(/.{64}/g);
      const bb = l.address.toLowerCase() === BUYBACK; // 回购合约三份都转出去；旧合约第三份留在原钱包
      const out = (Number(BigInt("0x" + d[1])) + Number(BigInt("0x" + d[2])) + (bb ? Number(BigInt("0x" + d[3])) : 0)) / 10 ** dec;
      const blk = await rpc(c, "eth_getBlockByNumber", [l.blockNumber, false]);
      items.push({ chain: c.name, sym, out, total: Number(BigInt("0x" + d[0])) / 10 ** dec, link: c.tx + l.transactionHash, time: parseInt(blk.timestamp, 16) });
    }
  }
}

// 每 5 分钟：把新的发放记录攒进 opsw:pending；过了北京 0 点，把前一天全天的汇总发到运营群
export async function onRequestGet(ctx) {
  const kv = ctx.env.TEAM_KV;
  if (!kv) return new Response("no kv", { status: 503 });
  ctx.waitUntil(gasWatch(ctx, kv).catch(() => {}));
  ctx.waitUntil(matcherWatch(ctx, kv).catch(() => {})); // 🤖 撮合利润汇报
  ctx.waitUntil(todoPush(kv).catch(() => {})); // 📝 站长待办推送
  ctx.waitUntil(ownerWatch(ctx, kv).catch(() => {})); // 🚨 站长实时提醒
  // 🤝 合伙人面板：先刷新站长日表，再持 ptn:lock 短锁并在统一 22s 预算内构建 ptn:res2（与手动 ?fresh=1 互不撞车，出错落盘 ptn:err）
  ctx.waitUntil((async () => {
    const dl = Date.now() + 22000;
    await buildAdminStats(ctx.env, kv, ctx, { deadline: Math.min(dl - 14000, Date.now() + 7500) }).catch(() => {});
    if (await kv.get("ptn:lock").catch(() => null)) return;
    const lockTok = "ops:" + Date.now() + ":" + Math.random().toString(36).slice(2, 10);
    await kv.put("ptn:lock", lockTok, { expirationTtl: 60 }).catch(() => {});
    try {
      const prev = await kv.get("ptn:res2", "json").catch(() => null);
      await buildPartner(ctx.env, kv, ctx, { deadline: dl, prevRes: prev });
      await kv.delete("ptn:err").catch(() => {});
    } catch (e) {
      await kv.put("ptn:err", JSON.stringify({ at: Date.now(), kind: "ops_watch", msg: String((e && e.message) || e).slice(0, 300) }), { expirationTtl: 86400 }).catch(() => {});
    } finally {
      try { if ((await kv.get("ptn:lock")) === lockTok) await kv.delete("ptn:lock"); } catch (e) {}
    }
  })());
  const url = new URL(ctx.request.url), dry = url.searchParams.get("dry") === "1"; // dry=1[&anubisFrom=区块&polygonFrom=区块]：只看汇总的文字，不发、不记进度
  const now = Math.floor(Date.now() / 1000), slot = slotOf(now); // 今天北京 0 点
  // today=1 / day=2026-11-02：站长想马上看效果，把今天到现在（或前两天里某一整天）的汇总立刻发一次；每个日期最多手动发 3 次，防止被人刷群
  const pickDay = url.searchParams.get("day");
  if (url.searchParams.get("today") === "1" || /^\d{4}-\d{2}-\d{2}$/.test(pickDay || "")) {
    const today0 = Math.floor((now + 8 * 3600) / 86400) * 86400 - 8 * 3600;
    const dayStart = pickDay ? Date.parse(pickDay + "T00:00:00+08:00") / 1000 : today0, day = dayKey(dayStart), flag = "opsw:manual:" + day;
    if (!(dayStart <= today0 && dayStart >= today0 - 2 * 86400)) return Response.json({ error: "只能发今天或前两天" }, { status: 400 });
    const end = dayStart === today0 ? now : dayStart + 86400;
    const used = parseInt((await kv.get(flag)) || "0", 10);
    if (used >= 3) return Response.json({ error: "这个日期已经手动发过 3 次了" }, { status: 429 });
    const sent0 = (await kv.get("opsw:day:" + day, "json")) || [], pend = ((await kv.get("opsw:pending", "json")) || []).filter((x) => x.time >= dayStart && x.time < end);
    const all = sent0.concat(pend);
    if (!all.length) return Response.json({ error: "这天没有收入" });
    const text = notice(all, dayStart, end, sum(all), await prices());
    await kv.put(flag, String(used + 1), { expirationTtl: 3 * 86400 });
    await sendDebox(ctx.env, OPS_GROUP, text, "group");
    return Response.json({ sent: true, text });
  }
  const pending = (await kv.get("opsw:pending", "json")) || [], seen = new Set(pending.map((x) => x.link)), fresh = [];
  // 以前发送失败留下的区块段（旧版逻辑），并进来
  const retry = dry ? [] : (await kv.get("opsw:retry", "json")) || [];
  for (const r of retry) await scan(CHAINS[r.key], r.from, r.to, fresh);
  const ranges = {};
  for (const [key, c] of Object.entries(CHAINS)) {
    const latest = parseInt(await rpc(c, "eth_blockNumber", []), 16);
    let from = dry && url.searchParams.get(key + "From") ? parseInt(url.searchParams.get(key + "From"), 10) : parseInt((await kv.get("opsw:" + key)) || "0", 10) + 1; // 预览可指定起始区块
    if (from <= 1) from = latest - 50;
    ranges[key] = [from, latest];
    await scan(c, from, latest, fresh);
    if (!dry) await kv.put("opsw:" + key, String(latest));
  }
  // 改成 8 小时汇总的那天：把这一段（北京 0 点起）已经单独发过的发放也补进来，让第一条汇总和今日累计是完整的
  if (!dry && !(await kv.get("opsw:v2"))) {
    for (const [key, c] of Object.entries(CHAINS)) await scan(c, ranges[key][1] - (key === "polygon" ? 16000 : 8000), ranges[key][0] - 1, fresh);
    await kv.put("opsw:v2", "1");
  }
  for (const it of fresh) if (!seen.has(it.link) && (it.time >= slot || dry)) { seen.add(it.link); pending.push(it); }
  pending.sort((a, b) => a.time - b.time);
  if (!dry) { await kv.put("opsw:pending", JSON.stringify(pending)); if (retry.length) await kv.put("opsw:retry", "[]"); }

  let last = parseInt((await kv.get("opsw:slot")) || "0", 10);
  if (!last) { last = slot; if (!dry) await kv.put("opsw:slot", String(slot)); } // 第一次运行：从这一段开始攒
  const due = pending.filter((x) => x.time < slot && x.time >= slot - SLOT); // 昨天（北京时间）全天的发放
  if (!dry && (slot <= last || !due.length)) {
    if (slot > last) { await kv.put("opsw:slot", String(slot)); await kv.put("opsw:pending", JSON.stringify(pending.filter((x) => x.time >= slot))); } // 昨天没有发放：不发公告
    return Response.json({ ranges, pending: pending.length, next: slot + SLOT });
  }
  // 预览：把攒着的全部当作一段来看
  const batch = dry ? pending.filter((x) => x.time >= slot) : due, start = dry ? slot : slot - SLOT, end = dry ? slot + SLOT : slot;
  if (!batch.length) return Response.json({ ranges, pending: 0, text: null });
  const day = dayKey(start), dayItems = ((await kv.get("opsw:day:" + day, "json")) || []).concat(dry ? [] : batch.map((x) => ({ sym: x.sym, chain: x.chain, out: x.out, total: totalOf(x) })));
  const text = notice(batch, start, dry ? now : end, sum(dry ? dayItems.concat(batch) : dayItems), await prices(), dry ? dayItems.length + batch.length : dayItems.length);
  if (dry) return Response.json({ ranges, pending: pending.length, text });
  let sent = true, err = null; // 2026-11-07 站长：运营费用公告暂停（分账也停了），记录照常落盘，后台看 // 停发的那天：当作已发，记录照常落盘
  for (let k = 0; k < 3 && !sent; k++) { // DeBox 限流时等几秒再试；还不行就下一轮（5 分钟后）再发
    if (k) await sleep(4000 * k);
    try { await sendDebox(ctx.env, OPS_GROUP, text, "group"); sent = true; } catch (e) { err = String(e.message || e).slice(0, 200); }
  }
  if (sent) {
    await kv.put("opsw:day:" + day, JSON.stringify(dayItems), { expirationTtl: 3 * 86400 });
    await kv.put("opsw:pending", JSON.stringify(pending.filter((x) => x.time >= slot)));
    await kv.put("opsw:slot", String(slot));
  }
  return Response.json({ ranges, items: batch.length, sent, err: sent ? null : err });
}
